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
