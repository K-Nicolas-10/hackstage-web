// Package simulate models bracelets that walk between festival zones and the sightings gateways report for them.
package simulate

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"regexp"
	"slices"

	"github.com/bmardale/hackstage-web/internal/geo"
)

const (
	// MaxBracelets keeps every gateway batch within the ingest limit of 256 sightings.
	MaxBracelets = 256

	defaultBracelets  = 100
	defaultMeanDwellS = 120
	defaultRSSI1m     = -59
	defaultPathLossN  = 2.5
)

var validGatewayID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,31}$`)

// Scenario describes a site in metres from the map top-left, with y pointing down.
type Scenario struct {
	WidthM     float64   `json:"width_m"`
	HeightM    float64   `json:"height_m"`
	Bracelets  int       `json:"bracelets"`
	MeanDwellS float64   `json:"mean_dwell_s"`
	Gateways   []Gateway `json:"gateways"`
	Zones      []Zone    `json:"zones"`
}

type Gateway struct {
	ID        string  `json:"id"`
	X         float64 `json:"x"`
	Y         float64 `json:"y"`
	RSSI1m    float64 `json:"rssi_1m"`
	PathLossN float64 `json:"path_loss_n"`
	// Zone names the fallback zone. Empty means the zone that contains the gateway, or the nearest one.
	Zone string `json:"zone"`
}

func (g Gateway) Position() geo.Point { return geo.Point{X: g.X, Y: g.Y} }

type Zone struct {
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	Capacity int    `json:"capacity"`
	// Weight is the relative chance that a bracelet picks this zone as its next destination.
	Weight  float64     `json:"weight"`
	Polygon geo.Polygon `json:"polygon"`
}

// ZoneColors gives each zone kind its default map colour.
var ZoneColors = map[string]string{
	"stage": "#d1495b", "bar": "#edae49", "food": "#66a182",
	"camping": "#00798c", "entrance": "#30638e", "other": "#8d99ae",
}

var zoneKinds = map[string]bool{"stage": true, "bar": true, "food": true, "camping": true, "entrance": true, "other": true}

//go:embed demo.json
var demoScenario []byte

// Demo returns the built-in demo scenario: 5 gateways, 6 zones, 100 bracelets.
func Demo() *Scenario {
	s, err := LoadScenario(bytes.NewReader(demoScenario))
	if err != nil {
		panic(err)
	}
	return s
}

// GatewayZone returns the index of the fallback zone of gateway i.
func (s *Scenario) GatewayZone(i int) int {
	g := s.Gateways[i]
	best, bestDist := 0, math.Inf(1)
	for j, z := range s.Zones {
		if z.Name == g.Zone {
			return j
		}
		if d := z.Polygon.Distance(g.Position()); d < bestDist {
			best, bestDist = j, d
		}
	}
	return best
}

// LoadScenario decodes a scenario, fills defaults for omitted fields, and validates it.
func LoadScenario(r io.Reader) (*Scenario, error) {
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	var s Scenario
	if err := dec.Decode(&s); err != nil {
		return nil, fmt.Errorf("decode scenario: %w", err)
	}
	if s.Bracelets == 0 {
		s.Bracelets = defaultBracelets
	}
	if s.MeanDwellS == 0 {
		s.MeanDwellS = defaultMeanDwellS
	}
	for i := range s.Gateways {
		g := &s.Gateways[i]
		if g.RSSI1m == 0 {
			g.RSSI1m = defaultRSSI1m
		}
		if g.PathLossN == 0 {
			g.PathLossN = defaultPathLossN
		}
	}
	for i := range s.Zones {
		if s.Zones[i].Weight == 0 {
			s.Zones[i].Weight = 1
		}
	}
	if err := s.Validate(); err != nil {
		return nil, err
	}
	return &s, nil
}

func (s *Scenario) Validate() error {
	if s.WidthM <= 0 || s.HeightM <= 0 {
		return errors.New("width_m and height_m must be positive")
	}
	if s.Bracelets < 1 || s.Bracelets > MaxBracelets {
		return fmt.Errorf("bracelets must be from 1 to %d", MaxBracelets)
	}
	if s.MeanDwellS <= 0 {
		return errors.New("mean_dwell_s must be positive")
	}
	if len(s.Gateways) == 0 || len(s.Zones) == 0 {
		return errors.New("need at least one gateway and one zone")
	}
	ids := map[string]bool{}
	for _, g := range s.Gateways {
		if !validGatewayID.MatchString(g.ID) || ids[g.ID] {
			return fmt.Errorf("gateway %q: ID invalid or repeated", g.ID)
		}
		ids[g.ID] = true
		if !s.contains(g.X, g.Y) {
			return fmt.Errorf("gateway %s: outside the site", g.ID)
		}
		if g.PathLossN <= 0 || g.RSSI1m >= 0 {
			return fmt.Errorf("gateway %s: path_loss_n must be positive and rssi_1m negative", g.ID)
		}
		if g.Zone != "" && !slices.ContainsFunc(s.Zones, func(z Zone) bool { return z.Name == g.Zone }) {
			return fmt.Errorf("gateway %s: unknown zone %q", g.ID, g.Zone)
		}
	}
	names := map[string]bool{}
	for _, z := range s.Zones {
		if z.Name == "" || names[z.Name] {
			return fmt.Errorf("zone %q: name empty or repeated", z.Name)
		}
		names[z.Name] = true
		if !zoneKinds[z.Kind] {
			return fmt.Errorf("zone %q: unknown kind %q", z.Name, z.Kind)
		}
		if z.Capacity < 0 {
			return fmt.Errorf("zone %q: capacity must not be negative", z.Name)
		}
		if len(z.Polygon) < 3 || z.Polygon.Area() == 0 {
			return fmt.Errorf("zone %q: polygon needs 3 or more points and a non-zero area", z.Name)
		}
		if z.Weight < 0 {
			return fmt.Errorf("zone %q: weight must not be negative", z.Name)
		}
		for _, p := range z.Polygon {
			if !s.contains(p.X, p.Y) {
				return fmt.Errorf("zone %q: point %v outside the site", z.Name, p)
			}
		}
	}
	return nil
}

func (s *Scenario) contains(x, y float64) bool {
	return x >= 0 && y >= 0 && x <= s.WidthM && y <= s.HeightM
}
