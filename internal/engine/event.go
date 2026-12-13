package engine

import (
	"cmp"
	"context"
	"math"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	"github.com/bmardale/hackstage-web/internal/privacy"
)

type eventState struct {
	*privacy.Event
	open      []database.Alert
	decisions map[int64]time.Time
	lastFrame time.Time
	recent    map[int64]Visit
	recap     map[int64]time.Time
	hour      time.Time
	buckets   map[route]map[int64]uint32
	// minimum is the smallest group the engine shows. The demo individuals setting lowers it to one.
	minimum uint32
}

type route struct{ from, to int64 }

// EnergeticMin is the bracelet energy at which a recap minute counts as dancing.
const EnergeticMin = 60

// EnergySlot is the recap energy resolution. PeakEnergy reads six slots as the night's peak 30 minutes.
const EnergySlot = 5 * time.Minute

func NewEvent(db DB, pub Publisher, event *privacy.Event) *Engine {
	e := New(db, pub, DefaultConfig())
	e.event = &eventState{Event: event, decisions: map[int64]time.Time{}, recent: map[int64]Visit{}, recap: map[int64]time.Time{}, buckets: map[route]map[int64]uint32{}}
	return e
}

func (e *Engine) eventStep(ctx context.Context, now time.Time, site *Site, gateways []database.EngineGatewaysRow, zones []database.Zone) error {
	p := e.event
	p.Lock()
	defer p.Unlock()
	q := database.New(e.db)
	policy, err := q.GetPolicy(ctx)
	if err != nil {
		return err
	}
	demo, err := q.GetDemoSettings(ctx)
	if err != nil {
		return err
	}
	p.minimum = privacy.Minimum
	if demo.Individuals {
		p.minimum = 1
	}
	running := policy.EndsAt != nil && now.Before(*policy.EndsAt) && !policy.Retired
	if !running {
		e.tracker = NewTracker(e.cfg)
		p.open = nil
		e.samples = nil
		clear(p.recent)
		clear(p.recap)
		clear(p.decisions)
		if !p.hour.IsZero() {
			if err := p.flush(ctx, q); err != nil {
				return err
			}
		}
		frame := snapshot(now, Result{}, gateways, zones)
		frame.Crowd = &v1.Crowd{}
		e.pub.Publish(frame)
		return nil
	}
	participants, err := q.Participants(ctx)
	if err != nil {
		return err
	}
	active := map[int64]database.ParticipantsRow{}
	for _, d := range participants {
		if d.DecidedAt != nil {
			active[d.ID] = d
		}
	}
	for id, at := range p.decisions {
		d := active[id]
		if d.DecidedAt == nil || !at.Equal(*d.DecidedAt) {
			delete(e.tracker.bracelets, id)
			delete(p.recent, id)
			delete(p.recap, id)
			delete(p.decisions, id)
			for _, counts := range p.buckets {
				delete(counts, id)
			}
		}
	}
	for id, d := range active {
		p.decisions[id] = *d.DecidedAt
	}
	var sightings []Sighting
	for _, r := range p.Recent(now.Add(-e.cfg.Window)) {
		if d := active[r.ID]; d.DecidedAt != nil && !r.At.Before(*d.DecidedAt) {
			sightings = append(sightings, Sighting{GatewayID: r.Gateway, BraceletID: r.ID, RSSI: r.RSSI, Energy: r.Energy, SeenAt: r.At})
		}
	}
	res := e.tracker.Update(now, sightings, site)
	hour := now.UTC().Truncate(time.Hour)
	if !p.hour.IsZero() && !hour.Equal(p.hour) {
		if err := p.flush(ctx, q); err != nil {
			return err
		}
	}
	p.hour = hour
	p.updateCounts(now, res)
	for _, v := range res.Left {
		delete(p.recap, v.BraceletID)
	}
	for _, v := range res.Entered {
		if active[v.BraceletID].Participation == "wrapped" {
			p.recap[v.BraceletID] = v.At
		}
	}
	for id, at := range p.recap {
		st := e.tracker.bracelets[id]
		if st == nil || st.zone == 0 {
			delete(p.recap, id)
			continue
		}
		if st.lastInZone.Sub(at) >= time.Minute {
			energetic := int32(0)
			if st.energy >= EnergeticMin {
				energetic = 1
			}
			if err := q.AddRecapMinutes(ctx, database.AddRecapMinutesParams{
				BraceletID: id, ZoneID: st.zone, Decision: active[id].DecidedAt, Energetic: energetic,
				SlotAt: at.UTC().Truncate(EnergySlot), Energy: int32(max(st.energy, 0)),
			}); err != nil {
				return err
			}
			if err := q.AddRecapSetMinutes(ctx, database.AddRecapSetMinutesParams{
				BraceletID: id, ZoneID: st.zone, At: at, Decision: active[id].DecidedAt, Energy: int32(max(st.energy, 0)),
			}); err != nil {
				return err
			}
			p.recap[id] = at.Add(time.Minute)
		}
	}
	counts, crowd := aggregate(res, p.minimum)
	var frame *v1.WatchResponse
	if demo.Individuals {
		// Without Crowd the dashboard draws each bracelet and exact counts, as in DEMO mode.
		frame = snapshot(now, res, gateways, zones)
	} else {
		frame = snapshot(now, Result{Occupancy: counts}, gateways, zones)
		frame.Crowd = crowd
	}
	changes := e.evaluate(now, zones, counts, p.open, frame)
	current := make(map[int64]database.Alert, len(p.open))
	for _, a := range p.open {
		current[a.ZoneID] = a
	}
	for _, a := range changes {
		current[a.ZoneID] = a
	}
	p.open = p.open[:0]
	for _, z := range zones {
		if a, ok := current[z.ID]; ok && a.ClosedAt == nil {
			p.open = append(p.open, a)
		}
	}
	bucket := now.UTC().Truncate(10 * time.Second)
	if !bucket.Equal(p.lastFrame) {
		payload, err := proto.Marshal(&v1.ReplayFrame{At: timestamppb.New(bucket), Zones: frame.Zones, Crowd: crowd})
		if err != nil {
			return err
		}
		if err := q.SaveCrowdFrame(ctx, database.SaveCrowdFrameParams{At: bucket, Total: int32(crowd.Total), Payload: payload}); err != nil {
			return err
		}
		p.lastFrame = bucket
	}
	e.pub.Publish(frame)
	return nil
}

func grouped(n, minimum uint32) uint32 { return n / minimum * minimum }

func aggregate(r Result, minimum uint32) (map[int64]uint32, *v1.Crowd) {
	counts := map[int64]uint32{}
	for id, n := range r.Occupancy {
		counts[id] = grouped(n, minimum)
	}
	const size = 20
	cells := map[[2]float64]uint32{}
	for _, b := range r.Estimates {
		cells[[2]float64{math.Floor(b.Position.X/size)*size + size/2, math.Floor(b.Position.Y/size)*size + size/2}]++
	}
	crowd := &v1.Crowd{Total: grouped(uint32(len(r.Estimates)), minimum)}
	for xy, n := range cells {
		if n >= minimum {
			crowd.Cells = append(crowd.Cells, &v1.DensityCell{XM: xy[0], YM: xy[1], Count: grouped(n, minimum)})
		}
	}
	return counts, crowd
}

func (p *eventState) updateCounts(now time.Time, r Result) {
	for _, v := range r.Left {
		p.recent[v.BraceletID] = v
	}
	for _, v := range r.Entered {
		p.increment(route{to: v.ZoneID}, v.BraceletID)
		last, ok := p.recent[v.BraceletID]
		if ok && last.ZoneID != v.ZoneID && !last.At.After(v.At) && v.At.Sub(last.At) <= 5*time.Minute {
			p.increment(route{last.ZoneID, v.ZoneID}, v.BraceletID)
		}
		delete(p.recent, v.BraceletID)
	}
	for id, v := range p.recent {
		if now.Sub(v.At) > 5*time.Minute+10*time.Second {
			delete(p.recent, id)
		}
	}
}

func (p *eventState) increment(key route, id int64) {
	if p.buckets[key] == nil {
		p.buckets[key] = map[int64]uint32{}
	}
	p.buckets[key][id]++
}

func (p *eventState) report() *v1.GetReportResponse {
	out := &v1.GetReportResponse{AggregateOnly: true}
	minimum := cmp.Or(p.minimum, privacy.Minimum)
	for pair, visitors := range p.buckets {
		if uint32(len(visitors)) < minimum {
			continue
		}
		var n uint32
		for _, v := range visitors {
			n += v
		}
		if pair.from == 0 {
			out.Hourly = append(out.Hourly, &v1.VisitBucket{ZoneId: pair.to, At: timestamppb.New(p.hour), Entries: grouped(n, minimum), Visitors: grouped(uint32(len(visitors)), minimum)})
		} else {
			out.Flows = append(out.Flows, &v1.ZoneFlow{SourceZone: pair.from, TargetZone: pair.to, Moves: grouped(n, minimum)})
		}
	}
	return out
}

func (p *eventState) flush(ctx context.Context, q *database.Queries) error {
	data, err := proto.Marshal(p.report())
	if err != nil {
		return err
	}
	if err := q.SaveCrowdReport(ctx, database.SaveCrowdReportParams{HourAt: p.hour, Payload: data}); err != nil {
		return err
	}
	clear(p.buckets)
	p.hour = time.Time{}
	return nil
}
