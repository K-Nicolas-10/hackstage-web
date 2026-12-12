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
	sets := []set{
		{zone: 0, start: now.Add(-time.Minute), end: now.Add(time.Minute)},
		{zone: 1, start: now.Add(-time.Hour), end: now},
	}
	followLineup(s, base, sets, now)
	for i, z := range s.Zones {
		want := base[i]
		if i == 0 {
			want *= stageBoost
		}
		if z.Weight != want {
			t.Errorf("zone %d weight = %v, want %v", i, z.Weight, want)
		}
	}
}
