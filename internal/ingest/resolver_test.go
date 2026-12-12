package ingest

import (
	"context"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
)

func TestResolver(t *testing.T) {
	keyA, keyB := beacon.NewKey(), beacon.NewKey()
	rows := []database.BraceletKeysRow{{ID: 1, Key: keyA, Counter: 10}, {ID: 2, Key: keyB}}
	r := newResolver(func(context.Context) ([]database.BraceletKeysRow, error) { return rows, nil })
	if err := r.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	accepts := func(key []byte, counter uint32, wantID int64) {
		t.Helper()
		tag, mask := beacon.Compute(key, counter)
		m, ok := r.Resolve(tag)
		if wantID == 0 {
			if ok {
				t.Fatalf("counter %d: accepted, want rejected", counter)
			}
			return
		}
		if !ok || m != (Match{BraceletID: wantID, Counter: counter, BatteryMask: mask}) {
			t.Fatalf("counter %d: got %+v %t, want bracelet %d", counter, m, ok, wantID)
		}
	}
	accepts(keyA, 8, 0)
	accepts(keyA, 9, 1)
	accepts(keyA, 10+beacon.Lookahead, 1)
	accepts(keyA, 11+beacon.Lookahead, 0)
	accepts(keyB, 0, 2)
	if got := len(r.tags); got != 1026+1025 {
		t.Fatalf("got %d tags", got)
	}

	r.Seen(1, 100)
	accepts(keyA, 98, 0)
	accepts(keyA, 99, 1)
	accepts(keyA, 100+beacon.Lookahead, 1)
	r.Seen(1, 50)
	accepts(keyA, 99, 1)

	newKey := beacon.NewKey()
	rows = []database.BraceletKeysRow{{ID: 1, Key: newKey}, {ID: 3, Key: keyB, Counter: 5}}
	if err := r.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	accepts(keyA, 100, 0)
	accepts(newKey, 0, 1)
	accepts(keyB, 0, 0)
	accepts(keyB, 4, 3)
	if got := len(r.tags); got != 1025+1026 {
		t.Fatalf("got %d tags after refresh", got)
	}
}

func TestResolverWake(t *testing.T) {
	loads := make(chan struct{}, 10)
	r := newResolver(func(context.Context) ([]database.BraceletKeysRow, error) {
		loads <- struct{}{}
		return nil, nil
	})
	r.minGap = time.Millisecond
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go r.Run(ctx, time.Hour)
	for range 2 {
		r.Wake()
		select {
		case <-loads:
		case <-time.After(time.Second):
			t.Fatal("Wake did not refresh")
		}
	}
}
