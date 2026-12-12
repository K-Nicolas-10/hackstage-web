package simulate

import (
	"math"
	"math/rand/v2"
	"strings"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
)

const testScenario = `{
  "width_m": 300, "height_m": 100, "bracelets": 50,
  "gateways": [{ "id": "gw-a", "x": 10, "y": 50 }],
  "zones": [
    { "name": "Near", "kind": "stage", "polygon": [[0, 40], [20, 40], [20, 60], [0, 60]] },
    { "name": "Far", "kind": "camping", "polygon": [[280, 40], [300, 40], [300, 60], [280, 60]] }
  ]
}`

func TestDemo(t *testing.T) {
	s := Demo()
	for i, g := range s.Gateways {
		t.Logf("%s falls back to %s", g.ID, s.Zones[s.GatewayZone(i)].Name)
	}
}

func TestLoadScenarioDefaults(t *testing.T) {
	s, err := LoadScenario(strings.NewReader(testScenario))
	if err != nil {
		t.Fatal(err)
	}
	g := s.Gateways[0]
	if s.MeanDwellS != defaultMeanDwellS || g.RSSI1m != defaultRSSI1m || g.PathLossN != defaultPathLossN || s.Zones[0].Weight != 1 {
		t.Fatalf("defaults not applied: %+v", s)
	}
}

func TestLoadScenarioRejects(t *testing.T) {
	tests := map[string]struct{ old, new string }{
		"unknown field":      {`"bracelets": 50`, `"bracelets": 50, "extra": 1`},
		"too many bracelets": {`"bracelets": 50`, `"bracelets": 257`},
		"gateway outside":    {`"x": 10`, `"x": 301`},
		"bad gateway id":     {`"gw-a"`, `"GW A"`},
		"flat polygon":       {`[[0, 40], [20, 40], [20, 60], [0, 60]]`, `[[0, 40], [10, 40], [20, 40]]`},
		"zone outside":       {`[300, 60]`, `[301, 60]`},
		"unknown kind":       {`"stage"`, `"arena"`},
		"repeated zone":      {`"Far"`, `"Near"`},
		"unknown gw zone":    {`"y": 50 }`, `"y": 50, "zone": "Nowhere" }`},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			if _, err := LoadScenario(strings.NewReader(strings.Replace(testScenario, tt.old, tt.new, 1))); err == nil {
				t.Fatal("expected an error")
			}
		})
	}
}

func TestExpectedRSSI(t *testing.T) {
	if got := ExpectedRSSI(-59, 2.5, 1); got != -59 {
		t.Fatalf("at 1 m: got %v", got)
	}
	if got := ExpectedRSSI(-59, 2, 10); math.Abs(got-(-79)) > 1e-9 {
		t.Fatalf("at 10 m: got %v", got)
	}
}

func TestWorld(t *testing.T) {
	s, err := LoadScenario(strings.NewReader(testScenario))
	if err != nil {
		t.Fatal(err)
	}
	var keys []BraceletKey
	for i := range s.Bracelets {
		keys = append(keys, BraceletKey{ID: int64(i + 1), Key: beacon.NewKey(), Counter: 100})
	}
	const rotate = 10 * time.Second
	w := NewWorld(s, rand.New(rand.NewPCG(1, 2)), keys, rotate)
	const steps = 600
	for step := range steps {
		w.Step(1)
		gw := s.Gateways[0]
		seen := map[int64]bool{}
		for _, sg := range w.Sightings(gw) {
			b := braceletByTag(t, w, sg.Tag)
			_, mask := beacon.Compute(b.Key, b.Counter)
			if sg.RssiMean < -127 || sg.RssiMax > 0 || sg.RssiMax < sg.RssiMean || sg.Count < 1 || sg.Count > 4 ||
				sg.AgeMs > 1000 || byte(sg.SealedBattery)^mask > 100 || seen[b.ID] {
				t.Fatalf("step %d: invalid sighting %v", step, sg)
			}
			seen[b.ID] = true
		}
		for _, b := range w.bracelets {
			if !s.contains(b.x, b.y) {
				t.Fatalf("step %d: bracelet %d left the site at (%v, %v)", step, b.ID, b.x, b.y)
			}
			farFromGateway := math.Hypot(b.x-gw.X, b.y-gw.Y) > 250
			if farFromGateway && seen[b.ID] {
				t.Fatalf("step %d: gateway saw bracelet %d at %v m", step, b.ID, math.Hypot(b.x-gw.X, b.y-gw.Y))
			}
		}
	}
	near := 0
	for _, b := range w.bracelets {
		if b.zone == 0 {
			near++
		}
	}
	if near == 0 || near == len(w.bracelets) {
		t.Fatalf("bracelets do not spread over zones: %d of %d near", near, len(w.bracelets))
	}
	for _, k := range w.Keys() {
		if rotations := k.Counter - 100; rotations < steps/10-1 || rotations > steps/10 {
			t.Fatalf("bracelet %d rotated %d times in %d s, want about %d", k.ID, rotations, steps, steps/10)
		}
	}
}

func braceletByTag(t *testing.T, w *World, tag []byte) *bracelet {
	t.Helper()
	for _, b := range w.bracelets {
		want, _ := beacon.Compute(b.Key, b.Counter)
		if string(want[:]) == string(tag) {
			return b
		}
	}
	t.Fatalf("tag %x matches no bracelet", tag)
	return nil
}
