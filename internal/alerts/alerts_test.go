package alerts

import (
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/database"
)

func TestAlertLifecycle(t *testing.T) {
	cap := int32(10)
	zone := database.Zone{ID: 5, Capacity: &cap}
	start := time.Unix(1000, 0)
	var a database.Alert
	step := func(sec int, count uint32) { a = Update(a, zone, count, start.Add(time.Duration(sec)*time.Second)) }
	step(0, 7)
	if a.ZoneID != 0 {
		t.Fatal("opened below 80%")
	}
	step(1, 8)
	if a.ZoneID != 5 || a.CriticalAt != nil || a.PeakCount != 8 {
		t.Fatalf("warning: %v", a)
	}
	step(2, 10)
	step(3, 12)
	step(4, 6)
	step(63, 6)
	if a.ClosedAt != nil || a.PeakCount != 12 || a.CriticalAt == nil || !a.CriticalAt.Equal(start.Add(2*time.Second)) {
		t.Fatalf("critical: %v", a)
	}
	step(64, 7)
	step(65, 6)
	step(124, 0)
	if a.ClosedAt != nil {
		t.Fatal("recovery timer did not reset at 70%")
	}
	step(125, 0)
	if a.ClosedAt == nil {
		t.Fatal("still open after 60s below 70%")
	}
}

func TestUnsetCapacityClosesAlert(t *testing.T) {
	a := Update(database.Alert{ZoneID: 1}, database.Zone{ID: 1}, 10, time.Now())
	if a.ClosedAt == nil {
		t.Fatal("alert survived capacity removal")
	}
}
