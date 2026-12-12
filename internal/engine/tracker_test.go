package engine

import (
	"math"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/geo"
)

func TestDistanceM(t *testing.T) {
	if got := DistanceM(-59, -59, 2.5); got != 1 {
		t.Fatalf("at rssi_1m: got %v", got)
	}
	if got := DistanceM(-79, -59, 2); math.Abs(got-10) > 1e-9 {
		t.Fatalf("20 dB at n=2: got %v", got)
	}
}

func TestLocate(t *testing.T) {
	truth := geo.Point{X: 30, Y: 40}
	gateways := []geo.Point{{X: 0, Y: 0}, {X: 100, Y: 0}, {X: 0, Y: 100}, {X: 100, Y: 100}}
	var readings []rangeReading
	for _, g := range gateways {
		readings = append(readings, rangeReading{at: g, distanceM: geo.Dist(truth, g)})
	}
	lo, hi := geo.Point{}, geo.Point{X: 100, Y: 100}
	p, radius, ok := locate(readings, lo, hi, nil)
	if !ok || geo.Dist(p, truth) > 0.05 {
		t.Fatalf("4 exact ranges: got %v, want %v", p, truth)
	}
	if want := relativeRangeError * 50; math.Abs(radius-want) > 0.1 {
		t.Fatalf("radius: got %v, want about %v", radius, want)
	}
	p, _, _ = locate(readings[:2], lo, hi, nil)
	if p.Y != 0 || math.Abs(p.X-100*50/(50+geo.Dist(truth, gateways[1]))) > 1e-9 {
		t.Fatalf("2 ranges: got %v", p)
	}
	p, radius, _ = locate(readings[:1], lo, hi, nil)
	if p != gateways[0] || radius != 50*(1+relativeRangeError) {
		t.Fatalf("1 range: got %v radius %v", p, radius)
	}
	if _, _, ok := locate(nil, lo, hi, nil); ok {
		t.Fatal("no ranges: got a position")
	}
}

// One gateway per zone and no gateway positions, so every zone decision comes from the fallback zone.
func TestTrackerHysteresis(t *testing.T) {
	site := NewSite([]Gateway{
		{ID: "a", RSSI1m: -59, PathLossN: 2, ZoneID: 1},
		{ID: "b", RSSI1m: -59, PathLossN: 2, ZoneID: 2},
	}, nil)
	tr := NewTracker(DefaultConfig())
	start := time.Date(2026, 7, 4, 18, 0, 0, 0, time.UTC)
	var entered, left []Visit
	step := func(sec int, gateway string) {
		t.Helper()
		now := start.Add(time.Duration(sec) * time.Second)
		var sightings []Sighting
		if gateway != "" {
			sightings = []Sighting{{GatewayID: gateway, BraceletID: 7, RSSI: -60, SeenAt: now}}
		}
		res := tr.Update(now, sightings, site)
		entered = append(entered, res.Entered...)
		left = append(left, res.Left...)
	}
	at := func(sec int) time.Time { return start.Add(time.Duration(sec) * time.Second) }

	for sec := 0; sec < 10; sec++ {
		step(sec, "a")
	}
	if len(entered) != 0 {
		t.Fatalf("entered before 10 s: %v", entered)
	}
	step(10, "a")
	if len(entered) != 1 || entered[0] != (Visit{BraceletID: 7, ZoneID: 1, At: at(0)}) {
		t.Fatalf("enter A: got %v", entered)
	}

	for sec := 11; sec <= 30; sec++ {
		step(sec, "b")
	}
	if len(entered) != 2 || entered[1] != (Visit{BraceletID: 7, ZoneID: 2, At: at(11)}) {
		t.Fatalf("enter B: got %v", entered)
	}
	if len(left) != 1 || left[0] != (Visit{BraceletID: 7, ZoneID: 1, At: at(10)}) {
		t.Fatalf("leave A: got %v", left)
	}

	for sec := 31; sec < 60; sec++ {
		step(sec, "")
	}
	if len(left) != 1 {
		t.Fatalf("left B before 30 s of silence: %v", left)
	}
	step(60, "")
	if len(left) != 2 || left[1] != (Visit{BraceletID: 7, ZoneID: 2, At: at(30)}) {
		t.Fatalf("leave B: got %v", left)
	}
	step(89, "")
	if _, ok := tr.bracelets[7]; !ok {
		t.Fatal("lost before 60 s")
	}
	step(90, "")
	if _, ok := tr.bracelets[7]; ok {
		t.Fatal("not lost after 60 s")
	}
}

func TestTrackerKeepsEnergy(t *testing.T) {
	site := NewSite([]Gateway{{ID: "a", RSSI1m: -59, PathLossN: 2, ZoneID: 1}}, nil)
	tr := NewTracker(DefaultConfig())
	now := time.Date(2026, 7, 4, 18, 0, 0, 0, time.UTC)
	tr.Update(now, []Sighting{{GatewayID: "a", BraceletID: 7, RSSI: -60, Energy: 72, SeenAt: now}}, site)
	if got := tr.bracelets[7].energy; got != 72 {
		t.Fatalf("energy: got %d, want 72", got)
	}
	tr.Update(now.Add(time.Second), []Sighting{{GatewayID: "a", BraceletID: 7, RSSI: -60, Energy: -1, SeenAt: now.Add(time.Second)}}, site)
	if got := tr.bracelets[7].energy; got != 72 {
		t.Fatalf("energy after an unknown reading: got %d, want 72", got)
	}
}

func TestTrackerRestoreClosesLostVisit(t *testing.T) {
	tr := NewTracker(DefaultConfig())
	lastSeen := time.Date(2026, 7, 4, 18, 0, 0, 0, time.UTC)
	tr.Restore(3, 1, lastSeen)
	res := tr.Update(lastSeen.Add(30*time.Second), nil, NewSite(nil, nil))
	if len(res.Left) != 1 || res.Left[0] != (Visit{BraceletID: 3, ZoneID: 1, At: lastSeen}) {
		t.Fatalf("got %v", res.Left)
	}
}
