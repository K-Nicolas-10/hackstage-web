package engine

import (
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/geo"
	"github.com/bmardale/hackstage-web/internal/privacy"
)

func TestCrowdSuppression(t *testing.T) {
	r := Result{Occupancy: map[int64]uint32{1: 4, 2: 9}}
	for i := range 11 {
		r.Estimates = append(r.Estimates, Estimate{BraceletID: int64(i + 1), Position: geo.Point{X: float64(i * 3), Y: 1}})
	}
	zones, crowd := aggregate(r, privacy.Minimum)
	if zones[1] != 0 || zones[2] != 5 || crowd.Total != 10 || len(crowd.Cells) != 1 {
		t.Fatalf("zones %v crowd %v", zones, crowd)
	}
	cell := crowd.Cells[0]
	if cell.Count != 5 || cell.XM != 10 || cell.YM != 10 {
		t.Fatal(cell)
	}
}

func TestIndividualsShowExactCounts(t *testing.T) {
	r := Result{Occupancy: map[int64]uint32{1: 4, 2: 9}}
	for i := range 11 {
		r.Estimates = append(r.Estimates, Estimate{BraceletID: int64(i + 1), Position: geo.Point{X: float64(i * 3), Y: 1}})
	}
	zones, crowd := aggregate(r, 1)
	if zones[1] != 4 || zones[2] != 9 || crowd.Total != 11 || len(crowd.Cells) != 2 {
		t.Fatalf("zones %v crowd %v", zones, crowd)
	}
}

func TestReportsRequireDistinctBraceletsPerRoute(t *testing.T) {
	p := eventState{hour: time.Now().UTC().Truncate(time.Hour), buckets: map[route]map[int64]uint32{}, recent: map[int64]Visit{}}
	move := func(id int64) {
		p.updateCounts(p.hour, Result{Left: []Visit{{BraceletID: id, ZoneID: 1, At: p.hour}}, Entered: []Visit{{BraceletID: id, ZoneID: 2, At: p.hour}}})
	}
	for range 10 {
		move(1)
	}
	for id := int64(2); id <= 4; id++ {
		move(id)
	}
	if r := p.report(); len(r.Hourly) != 0 || len(r.Flows) != 0 {
		t.Fatal(r)
	}
	move(5)
	r := p.report()
	if !r.AggregateOnly || len(r.Hourly) != 1 || r.Hourly[0].Visitors != 5 || r.Hourly[0].Entries != 10 || len(r.Flows) != 1 || r.Flows[0].Moves != 10 {
		t.Fatal(r)
	}
}
