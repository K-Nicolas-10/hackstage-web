package engine

import (
	"cmp"
	"maps"
	"math"
	"slices"
	"time"

	"github.com/bmardale/hackstage-web/internal/geo"
)

// Config holds the positioning parameters from the spec.
type Config struct {
	Window            time.Duration
	Smoothing         float64
	PolygonMaxRadiusM float64
	EnterAfter        time.Duration
	LeaveAfter        time.Duration
	LostAfter         time.Duration
}

func DefaultConfig() Config {
	return Config{
		// Gateways batch and retry sends, so readings often reach the server up to 10 s old.
		// 15 s keeps more of them, but it shrinks the position radius below the accuracy test's bar.
		Window:            10 * time.Second,
		Smoothing:         0.3,
		PolygonMaxRadiusM: 8,
		EnterAfter:        10 * time.Second,
		LeaveAfter:        30 * time.Second,
		LostAfter:         60 * time.Second,
	}
}

type Gateway struct {
	ID string
	// Position is nil until an admin places the gateway. Such a gateway only gives a fallback zone.
	Position  *geo.Point
	RSSI1m    float64
	PathLossN float64
	// ZoneID is the fallback zone, or 0.
	ZoneID int64
}

type Zone struct {
	ID      int64
	Polygon geo.Polygon
}

type Site struct {
	gateways map[string]Gateway
	zones    []Zone
	lo, hi   geo.Point
}

// siteMarginM lets positions fall a little outside the gateways and zones. The map size arrives with site setup.
const siteMarginM = 20

func NewSite(gateways []Gateway, zones []Zone) *Site {
	s := &Site{gateways: map[string]Gateway{}, zones: zones}
	s.lo, s.hi = geo.Point{X: math.Inf(1), Y: math.Inf(1)}, geo.Point{X: math.Inf(-1), Y: math.Inf(-1)}
	include := func(p geo.Point) {
		s.lo = geo.Point{X: min(s.lo.X, p.X), Y: min(s.lo.Y, p.Y)}
		s.hi = geo.Point{X: max(s.hi.X, p.X), Y: max(s.hi.Y, p.Y)}
	}
	for _, g := range gateways {
		s.gateways[g.ID] = g
		if g.Position != nil {
			include(*g.Position)
		}
	}
	for _, z := range zones {
		for _, p := range z.Polygon {
			include(p)
		}
	}
	s.lo = geo.Point{X: max(0, s.lo.X-siteMarginM), Y: max(0, s.lo.Y-siteMarginM)}
	s.hi = geo.Point{X: s.hi.X + siteMarginM, Y: s.hi.Y + siteMarginM}
	return s
}

func (s *Site) zoneAt(p geo.Point) int64 {
	for _, z := range s.zones {
		if z.Polygon.Contains(p) {
			return z.ID
		}
	}
	return 0
}

type Sighting struct {
	GatewayID  string
	BraceletID int64
	RSSI       float64
	// Energy is the bracelet's 0 to 100 movement average, or -1 when unknown.
	Energy int16
	SeenAt time.Time
}

// Visit is a zone change. At is entered_at for an entry and left_at for an exit.
type Visit struct {
	BraceletID int64
	ZoneID     int64
	At         time.Time
}

type Estimate struct {
	BraceletID int64
	Position   geo.Point
	RadiusM    float64
	// ZoneID is the zone of the open visit, or 0.
	ZoneID int64
}

type Result struct {
	// Left comes before Entered when both hold the same bracelet, so at most one visit per bracelet is open.
	Left      []Visit
	Entered   []Visit
	Estimates []Estimate
	// Occupancy counts open visits per zone, also of bracelets without a position.
	Occupancy map[int64]uint32
}

type braceletState struct {
	position   geo.Point
	radiusM    float64
	hasPos     bool
	zone       int64
	lastInZone time.Time
	// candidate is the zone of the latest reading. It becomes the zone after Config.EnterAfter of steady readings.
	candidate      int64
	candidateKnown bool
	candidateSince time.Time
	lastSeen       time.Time
	// energy is the latest 0 to 100 movement average, or -1 when unknown.
	energy int16
}

// Tracker turns sightings into positions and zone visits. It is not safe for concurrent use.
type Tracker struct {
	cfg       Config
	bracelets map[int64]*braceletState
}

func NewTracker(cfg Config) *Tracker {
	return &Tracker{cfg: cfg, bracelets: map[int64]*braceletState{}}
}

// Restore puts back an open visit after a restart. The visit counts as ongoing until lastSeen.
func (t *Tracker) Restore(braceletID, zoneID int64, lastSeen time.Time) {
	t.bracelets[braceletID] = &braceletState{zone: zoneID, lastInZone: lastSeen, lastSeen: lastSeen}
}

// Update takes the sightings of the last Config.Window and advances every bracelet to now.
func (t *Tracker) Update(now time.Time, sightings []Sighting, site *Site) Result {
	byBracelet := map[int64]map[string][]float64{}
	lastSeen := map[int64]time.Time{}
	lastEnergy := map[int64]int16{}
	for _, s := range sightings {
		if _, ok := site.gateways[s.GatewayID]; !ok {
			continue
		}
		if byBracelet[s.BraceletID] == nil {
			byBracelet[s.BraceletID] = map[string][]float64{}
		}
		byBracelet[s.BraceletID][s.GatewayID] = append(byBracelet[s.BraceletID][s.GatewayID], s.RSSI)
		if s.SeenAt.After(lastSeen[s.BraceletID]) {
			lastSeen[s.BraceletID] = s.SeenAt
		}
		if s.Energy >= 0 {
			lastEnergy[s.BraceletID] = s.Energy
		}
	}

	res := Result{Occupancy: map[int64]uint32{}}
	for id, perGateway := range byBracelet {
		st := t.bracelets[id]
		if st == nil {
			st = &braceletState{}
			t.bracelets[id] = st
		}
		if lastSeen[id].After(st.lastSeen) {
			st.lastSeen = lastSeen[id]
		}
		if e, ok := lastEnergy[id]; ok {
			st.energy = e
		}
		t.observe(id, st, now, perGateway, site, &res)
	}

	for _, id := range slices.Sorted(maps.Keys(t.bracelets)) {
		st := t.bracelets[id]
		if _, seen := byBracelet[id]; !seen {
			st.candidateKnown = false
		}
		if st.zone != 0 && now.Sub(st.lastInZone) >= t.cfg.LeaveAfter {
			res.Left = append(res.Left, Visit{BraceletID: id, ZoneID: st.zone, At: st.lastInZone})
			st.zone = 0
		}
		if now.Sub(st.lastSeen) >= t.cfg.LostAfter {
			if st.zone != 0 {
				res.Left = append(res.Left, Visit{BraceletID: id, ZoneID: st.zone, At: st.lastInZone})
			}
			delete(t.bracelets, id)
			continue
		}
		if st.zone != 0 {
			res.Occupancy[st.zone]++
		}
		if st.hasPos {
			res.Estimates = append(res.Estimates, Estimate{BraceletID: id, Position: st.position, RadiusM: st.radiusM, ZoneID: st.zone})
		}
	}
	slices.SortFunc(res.Left, func(a, b Visit) int { return cmp.Compare(a.BraceletID, b.BraceletID) })
	slices.SortFunc(res.Entered, func(a, b Visit) int { return cmp.Compare(a.BraceletID, b.BraceletID) })
	return res
}

func (t *Tracker) observe(id int64, st *braceletState, now time.Time, perGateway map[string][]float64, site *Site, res *Result) {
	var readings []rangeReading
	strongest, strongestRSSI := Gateway{}, math.Inf(-1)
	for gatewayID, rssis := range perGateway {
		g := site.gateways[gatewayID]
		rssi := median(rssis)
		if rssi > strongestRSSI || (rssi == strongestRSSI && g.ID < strongest.ID) {
			strongest, strongestRSSI = g, rssi
		}
		if g.Position != nil {
			readings = append(readings, rangeReading{at: *g.Position, distanceM: DistanceM(rssi, g.RSSI1m, g.PathLossN), rssi: rssi})
		}
	}
	slices.SortFunc(readings, func(a, b rangeReading) int { return cmp.Compare(b.rssi, a.rssi) })
	// Keep the strongest reading even when it is weak, so a lone gateway still places the bracelet.
	if strong := slices.IndexFunc(readings, func(r rangeReading) bool { return r.rssi < weakRSSIDBm }); strong >= 1 {
		readings = readings[:strong]
	}
	var previous *geo.Point
	if st.hasPos {
		previous = &st.position
	}
	if p, radius, ok := locate(readings, site.lo, site.hi, previous); ok {
		if st.hasPos {
			a := t.cfg.Smoothing
			p = geo.Point{X: st.position.X + a*(p.X-st.position.X), Y: st.position.Y + a*(p.Y-st.position.Y)}
			radius = st.radiusM + a*(radius-st.radiusM)
		}
		st.position, st.radiusM, st.hasPos = p, radius, true
	}

	candidate := strongest.ZoneID
	if st.hasPos && st.radiusM <= t.cfg.PolygonMaxRadiusM {
		candidate = site.zoneAt(st.position)
	}
	if !st.candidateKnown || candidate != st.candidate {
		st.candidate, st.candidateKnown, st.candidateSince = candidate, true, now
	}
	if candidate == st.zone && st.zone != 0 {
		st.lastInZone = now
		return
	}
	if candidate != 0 && candidate != st.zone && now.Sub(st.candidateSince) >= t.cfg.EnterAfter {
		if st.zone != 0 {
			res.Left = append(res.Left, Visit{BraceletID: id, ZoneID: st.zone, At: st.lastInZone})
		}
		res.Entered = append(res.Entered, Visit{BraceletID: id, ZoneID: candidate, At: st.candidateSince})
		st.zone, st.lastInZone = candidate, now
	}
}

func median(values []float64) float64 {
	sorted := slices.Sorted(slices.Values(values))
	n := len(sorted)
	if n%2 == 1 {
		return sorted[n/2]
	}
	return (sorted[n/2-1] + sorted[n/2]) / 2
}
