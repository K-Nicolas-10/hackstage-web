package wrapped

import (
	"testing"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func TestPeakWindow(t *testing.T) {
	start := time.Date(2026, 7, 4, 21, 0, 0, 0, time.UTC)
	at := func(m int) time.Time { return start.Add(time.Duration(m) * time.Minute) }
	// 21:00 to 22:00 at Main Stage, steady at 70. One wild minute at 95 at the bar at 22:30.
	var slots []slot
	for m := 0; m < 60; m += 5 {
		slots = append(slots, slot{at: at(m), stage: "Main Stage", energy: 5 * 70, minutes: 5})
	}
	slots = append(slots, slot{at: at(90), stage: "Bar", energy: 95, minutes: 1})
	night := []*v1.SetSeen{
		{Artist: "Opener", Stage: "Main Stage", StartsAt: timestamppb.New(at(-30)), EndsAt: timestamppb.New(at(10))},
		{Artist: "Headliner", Stage: "Main Stage", StartsAt: timestamppb.New(at(10)), EndsAt: timestamppb.New(at(70))},
	}

	// The first window that holds six full slots wins the tie. Most of it overlaps the headliner.
	w := peakWindow(slots, night)
	if w == nil || !w.StartsAt.AsTime().Equal(at(0)) || !w.EndsAt.AsTime().Equal(at(30)) ||
		w.Energy != 70 || w.Stage != "Main Stage" || w.Artist != "Headliner" {
		t.Fatalf("window: got %v", w)
	}
	if peakWindow(nil, night) != nil || peakWindow([]slot{{at: at(0), stage: "Bar", minutes: 3}}, night) != nil {
		t.Fatal("peak without energy")
	}

	got, from := levels(slots)
	// 12 Main Stage slots, 5 silent slots from 22:00 to 22:25, then the bar.
	if !from.Equal(at(0)) || len(got) != 19 || got[0] != 70 || got[12] != 0 || got[18] != 95 {
		t.Fatalf("levels: got %v from %v", got, from)
	}
}

func TestSimulateEnergy(t *testing.T) {
	start := time.Date(2026, 7, 4, 21, 0, 0, 0, time.UTC)
	at := func(m int) time.Time { return start.Add(time.Duration(m) * time.Minute) }
	sets := []database.RecapSetsRow{
		{Artist: "A", Stage: "Main Stage", StartsAt: at(0), EndsAt: at(60), Minutes: 10},
		{Artist: "B", Stage: "Club", StartsAt: at(0), EndsAt: at(60), Minutes: 5},
	}
	zones := []database.RecapZonesRow{{Name: "Main Stage", Kind: "stage"}, {Name: "Club", Kind: "stage"}, {Name: "Bar", Kind: "bar"}}
	// Main Stage 21:00 to 21:12, then the club until 21:17, then the bar from 21:20.
	visits := []database.VisitEnergySlotsRow{
		{SlotAt: at(0), Stage: "Main Stage", Minutes: 5},
		{SlotAt: at(5), Stage: "Main Stage", Minutes: 5},
		{SlotAt: at(10), Stage: "Main Stage", Minutes: 2},
		{SlotAt: at(10), Stage: "Club", Minutes: 3},
		{SlotAt: at(15), Stage: "Club", Minutes: 2},
		{SlotAt: at(20), Stage: "Bar", Minutes: 5},
	}
	slots := simulateEnergy(7, zones, sets, visits)

	if len(slots) != 5 || slots[2].minutes != 5 || !slots[4].at.Equal(at(20)) {
		t.Fatalf("slots: got %+v", slots)
	}
	for _, s := range sets {
		if s.Energy < 35 || s.Energy > 94 {
			t.Fatalf("set energy %d out of range", s.Energy)
		}
	}
	if d := zones[0].Energy - sets[0].Energy; d < -15 || d > 15 {
		t.Fatalf("stage energy %d strays from its set's %d", zones[0].Energy, sets[0].Energy)
	}
	if zones[0].EnergeticMinutes > 12 {
		t.Fatalf("stage energetic minutes %d exceed its 12 minutes", zones[0].EnergeticMinutes)
	}
	if zones[2].Energy < 5 || zones[2].Energy > 19 || zones[2].EnergeticMinutes != 0 {
		t.Fatalf("bar energy %d out of range", zones[2].Energy)
	}
	again := []database.RecapSetsRow{sets[0], sets[1]}
	simulateEnergy(7, nil, again, nil)
	if again[0].Energy != sets[0].Energy {
		t.Fatal("simulated energy is not repeatable")
	}
}
