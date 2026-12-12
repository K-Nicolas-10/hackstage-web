package ingest

import (
	"os"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/privacy"
)

func TestEventFirstContact(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to a migrated database")
	}
	ctx := t.Context()
	pool, err := database.NewPool(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)
	if _, err := tx.Exec(ctx, "DELETE FROM privacy_policy"); err != nil {
		t.Fatal(err)
	}
	if err := privacy.Bind(ctx, q, privacy.EventMode); err != nil {
		t.Fatal(err)
	}
	if err := privacy.Bind(ctx, q, privacy.Demo); err == nil {
		t.Fatal("demo accepted event database")
	}
	key := beacon.NewKey()
	id, err := q.StageBracelet(ctx, key)
	if err != nil {
		t.Fatal(err)
	}
	check := func(want bool) {
		t.Helper()
		devices, err := q.Inventory(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range devices {
			if d.ID == id {
				if !want || !d.Detected || d.Participation != "pending" {
					t.Fatalf("unexpected device %v", d)
				}
				return
			}
		}
		if want {
			t.Fatal("missing device")
		}
	}
	energy := int16(72)
	b := &braceletSighting{id: id, count: 1, rssiTotal: -56, battery: &energy}
	read := func(at time.Time, want int) []privacy.Reading {
		t.Helper()
		got, err := eventReadings(ctx, q, "gate", at, []*braceletSighting{b})
		if err != nil || len(got) != want {
			t.Fatalf("readings %d, want %d, error %v", len(got), want, err)
		}
		return got
	}
	choose := func(choice string, want int64) {
		t.Helper()
		n, err := q.SetParticipation(ctx, database.SetParticipationParams{ID: id, Participation: choice})
		if err != nil || n != want {
			t.Fatalf("choice %s changed %d, want %d, error %v", choice, n, want, err)
		}
	}
	read(time.Now(), 0)
	check(false)
	b.tag, _ = beacon.Compute(key, 0)
	read(time.Now(), 0)
	read(time.Now(), 0)
	check(true)
	choose("crowd", 0)
	end := time.Now().Add(time.Hour)
	if _, err := q.SetEventEnd(ctx, &end); err != nil {
		t.Fatal(err)
	}
	choose("wrapped", 1)
	read(time.Now().Add(-time.Minute), 0)
	if got := read(time.Now().Add(time.Second), 1); got[0].Energy != 72 {
		t.Fatalf("energy: got %d, want 72", got[0].Energy)
	}
	devices, err := q.EventDevices(ctx, []int64{id})
	if err != nil || len(devices) != 1 {
		t.Fatal(err)
	}
	choose("off", 1)
	read(time.Now().Add(time.Second), 0)
	if err := q.AddRecapMinutes(ctx, database.AddRecapMinutesParams{BraceletID: id, ZoneID: -1, Decision: devices[0].DecidedAt, Energetic: 1}); err != nil {
		t.Fatal(err)
	}

	if _, err := tx.Exec(ctx, "UPDATE bracelets SET last_seen_at=now() WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	if err := privacy.Bind(ctx, q, privacy.EventMode); err == nil {
		t.Fatal("event accepted legacy device history")
	}
}

func TestRecapEnergyPeak(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to a migrated database")
	}
	ctx := t.Context()
	pool, err := database.NewPool(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)

	id, err := q.StageBracelet(ctx, beacon.NewKey())
	if err != nil {
		t.Fatal(err)
	}
	var decided time.Time
	if err := tx.QueryRow(ctx, "UPDATE bracelets SET participation='wrapped', decided_at=now() WHERE id=$1 RETURNING decided_at", id).Scan(&decided); err != nil {
		t.Fatal(err)
	}
	zone := func(name string) int64 {
		var z int64
		if err := tx.QueryRow(ctx, `INSERT INTO zones (name, kind, color, polygon) VALUES ($1, 'stage', '#ff0000', '[[0,0],[1,0],[0,1]]') RETURNING id`, name).Scan(&z); err != nil {
			t.Fatal(err)
		}
		return z
	}
	bar, stage := zone("peak-test-bar"), zone("peak-test-stage")

	// One minute per call. 20:00 to 21:55 is calm at the bar, with a dance at the stage from 20:30 to 21:00.
	start := time.Date(2026, 7, 4, 20, 0, 0, 0, time.UTC)
	for m := range 120 {
		at := start.Add(time.Duration(m) * time.Minute)
		z, energy := bar, int32(10)
		if m >= 30 && m < 60 {
			z, energy = stage, 90
		}
		if err := q.AddRecapMinutes(ctx, database.AddRecapMinutesParams{
			BraceletID: id, ZoneID: z, Decision: &decided, Energetic: 0,
			SlotAt: at.Truncate(5 * time.Minute), Energy: energy,
		}); err != nil {
			t.Fatal(err)
		}
	}
	var slots int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM recap_energy WHERE bracelet_id=$1", id).Scan(&slots); err != nil || slots != 24 {
		t.Fatalf("slots: got %d, want 24, error %v", slots, err)
	}
	peak, err := q.PeakEnergy(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if !peak.StartsAt.Equal(start.Add(30*time.Minute)) || peak.Energy != 30*90 || peak.Minutes != 30 || peak.ZoneID != stage {
		t.Fatalf("peak: got %v", peak)
	}
	zones, err := q.RecapZones(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	means := map[int32]bool{}
	for _, z := range zones {
		means[z.Energy] = true
	}
	if len(zones) != 2 || !means[90] || !means[10] {
		t.Fatalf("zone energy means: got %v", zones)
	}

	if err := q.ClearRecap(ctx, id); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM recap_energy WHERE bracelet_id=$1", id).Scan(&slots); err != nil || slots != 0 {
		t.Fatalf("slots after clear: got %d, want 0, error %v", slots, err)
	}
}
