package main

import (
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/simulate"
)

func TestDemoScenario(t *testing.T) {
	if _, err := loadScenario(""); err != nil {
		t.Fatal(err)
	}
}

func TestFollowLineupBoostsOnlyPlayingStages(t *testing.T) {
	s := simulate.Demo()
	base := []float64{4, 2, 2, 2, 0.5, 1}
	now := time.Now()
	sets := []simulate.Set{
		{Zone: 0, Start: now.Add(-time.Minute), End: now.Add(time.Minute)},
		{Zone: 1, Start: now.Add(-time.Hour), End: now},
	}
	simulate.FollowLineup(s, base, sets, now)
	for i, z := range s.Zones {
		want := base[i]
		if i == 0 {
			want *= simulate.StageBoost
		}
		if z.Weight != want {
			t.Errorf("zone %d weight = %v, want %v", i, z.Weight, want)
		}
	}
}
