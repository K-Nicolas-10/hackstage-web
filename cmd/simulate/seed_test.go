package main

import (
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

func TestSeedVisitsMatchRecordedPositions(t *testing.T) {
	s := simulate.Demo()
	keys := make([]simulate.BraceletKey, 50)
	for i := range keys {
		keys[i] = simulate.BraceletKey{ID: int64(i + 1), Key: make([]byte, 16)}
	}
	zones := make([]int64, len(s.Zones))
	for i := range zones {
		zones[i] = int64(i + 100)
	}
	start := time.Unix(1000, 0)
	end := start.Add(time.Hour)
	type sample struct {
		id int64
		at time.Time
	}
	positions := map[sample]int64{}
	visits := map[sample]int64{}
	batches := 0
	err := generateHistory(s, keys, zones, start, end, 42, func(ps []database.InsertPositionsParams, vs []database.InsertVisitsParams) error {
		batches++
		for _, p := range ps {
			if p.ZoneID != nil {
				positions[sample{p.BraceletID, p.At}] = *p.ZoneID
			}
		}
		for _, v := range vs {
			if v.LeftAt == nil || !v.LeftAt.After(v.EnteredAt) || v.LeftAt.After(end) {
				t.Fatalf("invalid visit: %v", v)
			}
			for at := v.EnteredAt; at.Before(*v.LeftAt); at = at.Add(10 * time.Second) {
				key := sample{v.BraceletID, at}
				if visits[key] != 0 {
					t.Fatal("overlapping visits")
				}
				visits[key] = v.ZoneID
			}
		}
		return nil
	})
	if err != nil || batches < 2 || len(positions) == 0 || len(visits) != len(positions) {
		t.Fatalf("batches %d, visits %d, positions %d: %v", batches, len(visits), len(positions), err)
	}
	for k, z := range positions {
		if visits[k] != z {
			t.Fatalf("missing visit %v at %v", z, k)
		}
	}
}
