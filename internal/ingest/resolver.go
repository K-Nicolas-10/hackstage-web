package ingest

import (
	"bytes"
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
)

type Match struct {
	BraceletID  int64
	Counter     uint32
	BatteryMask byte
}

type braceletWindow struct {
	key []byte
	// Tags exist for counters from first to last, inclusive.
	first, last uint32
}

// Resolver maps advertised tags to bracelets.
// It holds the tags from one counter before the last seen counter to beacon.Lookahead counters after it.
// Tags below that window are rejected, which stops replays of older tags.
type Resolver struct {
	load func(context.Context) ([]database.BraceletKeysRow, error)
	wake chan struct{}
	// minGap limits refreshes that unknown tags trigger. Foreign or replayed tags then cannot load the database.
	minGap time.Duration

	mu        sync.Mutex
	bracelets map[int64]*braceletWindow
	tags      map[beacon.Tag]Match
}

func NewResolver(q *database.Queries) *Resolver {
	return newResolver(q.BraceletKeys)
}

func newResolver(load func(context.Context) ([]database.BraceletKeysRow, error)) *Resolver {
	return &Resolver{
		load:      load,
		wake:      make(chan struct{}, 1),
		minGap:    5 * time.Second,
		bracelets: map[int64]*braceletWindow{},
		tags:      map[beacon.Tag]Match{},
	}
}

// Wake asks Run for an early refresh, so bracelets registered after the last refresh resolve quickly.
func (r *Resolver) Wake() {
	select {
	case r.wake <- struct{}{}:
	default:
	}
}

func (r *Resolver) Resolve(tag beacon.Tag) (Match, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	m, ok := r.tags[tag]
	return m, ok
}

// Seen moves the window of a bracelet forward after the server stores a sighting at counter.
func (r *Resolver) Seen(id int64, counter uint32) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if w := r.bracelets[id]; w != nil {
		r.slide(id, w, counter)
	}
}

// Refresh loads new, rekeyed, and deleted bracelets from the database.
func (r *Resolver) Refresh(ctx context.Context) error {
	rows, err := r.load(ctx)
	if err != nil {
		return err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	present := make(map[int64]bool, len(rows))
	for _, row := range rows {
		present[row.ID] = true
		counter := uint32(row.Counter)
		w := r.bracelets[row.ID]
		if w != nil && bytes.Equal(w.key, row.Key) {
			r.slide(row.ID, w, counter)
			continue
		}
		if w != nil {
			r.remove(row.ID, w)
		}
		w = &braceletWindow{key: row.Key, first: windowStart(counter), last: windowStart(counter)}
		r.add(row.ID, w, w.first, windowEnd(counter))
		r.bracelets[row.ID] = w
	}
	for id, w := range r.bracelets {
		if !present[id] {
			r.remove(id, w)
			delete(r.bracelets, id)
		}
	}
	return nil
}

// Run refreshes the resolver every interval, and after Wake, until ctx ends.
func (r *Resolver) Run(ctx context.Context, interval time.Duration) {
	tick := time.NewTicker(interval)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-r.wake:
		}
		if err := r.Refresh(ctx); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "refresh bracelet tags", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(r.minGap):
		}
	}
}

func (r *Resolver) slide(id int64, w *braceletWindow, counter uint32) {
	first, last := windowStart(counter), windowEnd(counter)
	if first <= w.first {
		return
	}
	for c := w.first; c < first; c++ {
		r.forget(id, w.key, c)
	}
	w.first = first
	r.add(id, w, max(w.last+1, first), last)
}

func (r *Resolver) add(id int64, w *braceletWindow, from, to uint32) {
	for c := from; c <= to && c >= from; c++ {
		tag, mask := beacon.Compute(w.key, c)
		r.tags[tag] = Match{BraceletID: id, Counter: c, BatteryMask: mask}
		w.last = c
	}
}

func (r *Resolver) remove(id int64, w *braceletWindow) {
	for c := w.first; c <= w.last && c >= w.first; c++ {
		r.forget(id, w.key, c)
	}
}

// forget deletes a tag only if it still belongs to the bracelet, so a tag collision never drops another bracelet.
func (r *Resolver) forget(id int64, key []byte, counter uint32) {
	tag, _ := beacon.Compute(key, counter)
	if r.tags[tag].BraceletID == id {
		delete(r.tags, tag)
	}
}

func windowStart(counter uint32) uint32 { return max(counter, 1) - 1 }

func windowEnd(counter uint32) uint32 {
	if counter > 1<<32-1-beacon.Lookahead {
		return 1<<32 - 1
	}
	return counter + beacon.Lookahead
}
