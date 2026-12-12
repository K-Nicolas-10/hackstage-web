// Package simulate models bracelets that walk between festival zones and the sightings gateways report for them.
package simulate

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"regexp"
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
	WidthM          float64   `json:"width_m"`
	HeightM         float64   `json:"height_m"`
	Bracelets       int       `json:"bracelets"`
	FirstBraceletID uint32    `json:"first_bracelet_id"`
	MeanDwellS      float64   `json:"mean_dwell_s"`
	Gateways        []Gateway `json:"gateways"`
	Zones           []Zone    `json:"zones"`
}

type Gateway struct {
	ID        string  `json:"id"`
	X         float64 `json:"x"`
	Y         float64 `json:"y"`
	RSSI1m    float64 `json:"rssi_1m"`
	PathLossN float64 `json:"path_loss_n"`
}

type Zone struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
	// Weight is the relative chance that a bracelet picks this zone as its next destination.
	Weight  float64      `json:"weight"`
	Polygon [][2]float64 `json:"polygon"`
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
	if uint64(s.FirstBraceletID)+uint64(s.Bracelets)-1 > math.MaxUint32 {
		return errors.New("bracelet IDs overflow uint32")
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
	}
	for _, z := range s.Zones {
		if len(z.Polygon) < 3 || polygonArea(z.Polygon) == 0 {
			return fmt.Errorf("zone %q: polygon needs 3 or more points and a non-zero area", z.Name)
		}
		if z.Weight < 0 {
			return fmt.Errorf("zone %q: weight must not be negative", z.Name)
		}
		for _, p := range z.Polygon {
			if !s.contains(p[0], p[1]) {
				return fmt.Errorf("zone %q: point %v outside the site", z.Name, p)
			}
		}
	}
	return nil
}

func (s *Scenario) contains(x, y float64) bool {
	return x >= 0 && y >= 0 && x <= s.WidthM && y <= s.HeightM
}

func polygonArea(poly [][2]float64) float64 {
	var sum float64
	for i, p := range poly {
		q := poly[(i+1)%len(poly)]
		sum += p[0]*q[1] - q[0]*p[1]
	}
	return math.Abs(sum) / 2
}

func insidePolygon(poly [][2]float64, x, y float64) bool {
	inside := false
	for i, j := 0, len(poly)-1; i < len(poly); j, i = i, i+1 {
		xi, yi, xj, yj := poly[i][0], poly[i][1], poly[j][0], poly[j][1]
		if (yi > y) != (yj > y) && x < (xj-xi)*(y-yi)/(yj-yi)+xi {
			inside = !inside
		}
	}
	return inside
}
