package engine_test

import (
	"math/rand/v2"
	"slices"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/engine"
	"github.com/bmardale/hackstage-web/internal/geo"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

// TestAccuracyOnDemo runs the demo scenario through the tracker and compares it with the simulator's ground truth.
func TestAccuracyOnDemo(t *testing.T) {
	const (
		duration = 30 * time.Minute
		warmUp   = 2 * time.Minute
		// settled leaves time for the 5 s window, smoothing, and the 10 s entry delay.
		settled     = 45 * time.Second
		minAccuracy = 0.9
		// minCoverage is the share of positions inside the uncertainty radius.
		minCoverage = 0.6
	)
	scenario := simulate.Demo()
	rng := rand.New(rand.NewPCG(42, 42))
	keys := make([]simulate.BraceletKey, scenario.Bracelets)
	for i := range keys {
		keys[i] = simulate.BraceletKey{ID: int64(i + 1), Key: beacon.NewKey()}
	}
	world := simulate.NewWorld(scenario, rng, keys, beacon.RotationInterval)

	var gateways []engine.Gateway
	for i, g := range scenario.Gateways {
		pos := g.Position()
		gateways = append(gateways, engine.Gateway{ID: g.ID, Position: &pos, RSSI1m: g.RSSI1m, PathLossN: g.PathLossN, ZoneID: int64(scenario.GatewayZone(i) + 1)})
	}
	var zones []engine.Zone
	for i, z := range scenario.Zones {
		zones = append(zones, engine.Zone{ID: int64(i + 1), Polygon: z.Polygon})
	}
	site := engine.NewSite(gateways, zones)
	tracker := engine.NewTracker(engine.DefaultConfig())

	start := time.Date(2026, 7, 4, 18, 0, 0, 0, time.UTC)
	var window []engine.Sighting
	var checked, correct, covered int
	var errorsM []float64
	for sec := 1; sec <= int(duration.Seconds()); sec++ {
		world.Step(1)
		now := start.Add(time.Duration(sec) * time.Second)
		tagToID := map[beacon.Tag]int64{}
		for _, k := range world.Keys() {
			tag, _ := beacon.Compute(k.Key, k.Counter)
			tagToID[tag] = k.ID
		}
		for _, g := range scenario.Gateways {
			for _, s := range world.Sightings(g) {
				window = append(window, engine.Sighting{
					GatewayID:  g.ID,
					BraceletID: tagToID[beacon.Tag(s.Tag)],
					RSSI:       float64(s.RssiMean),
					SeenAt:     now.Add(-time.Duration(s.AgeMs) * time.Millisecond),
				})
			}
		}
		window = slices.DeleteFunc(window, func(s engine.Sighting) bool { return !s.SeenAt.After(now.Add(-engine.DefaultConfig().Window)) })
		res := tracker.Update(now, window, site)
		if now.Sub(start) < warmUp {
			continue
		}
		estimates := map[int64]engine.Estimate{}
		for _, e := range res.Estimates {
			estimates[e.BraceletID] = e
		}
		for _, truth := range world.Truth() {
			e, ok := estimates[truth.ID]
			if !ok {
				continue
			}
			errorM := geo.Dist(e.Position, truth.Point)
			errorsM = append(errorsM, errorM)
			if errorM <= e.RadiusM {
				covered++
			}
			if truth.Zone >= 0 && truth.InZone >= settled {
				checked++
				if e.ZoneID == int64(truth.Zone+1) {
					correct++
				}
			}
		}
	}
	slices.Sort(errorsM)
	accuracy := float64(correct) / float64(checked)
	coverage := float64(covered) / float64(len(errorsM))
	t.Logf("zone accuracy %.3f over %d checks; position error median %.1f m, p90 %.1f m; radius coverage %.2f",
		accuracy, checked, errorsM[len(errorsM)/2], errorsM[len(errorsM)*9/10], coverage)
	if accuracy < minAccuracy {
		t.Errorf("zone accuracy %.3f below %.2f", accuracy, minAccuracy)
	}
	if coverage < minCoverage {
		t.Errorf("radius coverage %.2f below %.2f", coverage, minCoverage)
	}
}
