package privacy

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/bmardale/hackstage-web/internal/database"
)

const (
	Demo      = "DEMO"
	EventMode = "EVENT"
	Minimum   = 5
)

func Bind(ctx context.Context, q *database.Queries, mode string) error {
	if mode != Demo && mode != EventMode {
		return errors.New("APP_MODE must be EVENT or DEMO")
	}
	if mode == EventMode {
		history, err := q.HasTrackingHistory(ctx)
		if err != nil {
			return err
		}
		if history {
			return errors.New("EVENT requires a database without legacy tracking history. Use a fresh database")
		}
	}
	if err := q.BindMode(ctx, mode); err != nil {
		return err
	}
	policy, err := q.GetPolicy(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return errors.New("DEMO needs a fresh simulator database")
	}
	if err != nil {
		return err
	}
	if policy.Mode != mode {
		return fmt.Errorf("database belongs to %s mode, requested %s", policy.Mode, mode)
	}
	return nil
}

type Reading struct {
	ID      int64
	Gateway string
	RSSI    float64
	// Energy is the unsealed advert byte, 0 to 100, or -1 when the bracelet sent none.
	Energy int16
	At     time.Time
}

type Event struct {
	// Hold the lock across ingest, permission changes and engine ticks to order withdrawal before the next snapshot.
	sync.Mutex
	pool     *pgxpool.Pool
	readings []Reading
}

func New(pool *pgxpool.Pool) *Event { return &Event{pool: pool} }

func (e *Event) Add(rows []Reading) {
	e.readings = append(e.readings, rows...)
}

func (e *Event) Recent(since time.Time) []Reading {
	kept := e.readings[:0]
	for _, r := range e.readings {
		if r.At.After(since) {
			kept = append(kept, r)
		}
	}
	clear(e.readings[len(kept):])
	e.readings = kept
	return kept
}

func (e *Event) Cleanup(ctx context.Context) error {
	e.Lock()
	defer e.Unlock()
	e.Recent(time.Now().Add(-5 * time.Second))
	return pgx.BeginFunc(ctx, e.pool, func(tx pgx.Tx) error {
		q := database.New(tx)
		n, err := q.RetireEvent(ctx)
		if err != nil {
			return err
		}
		if n > 0 {
			clear(e.readings)
			e.readings = nil
			if err := q.RetireDevices(ctx); err != nil {
				return err
			}
		}
		if err := q.ExpireRecaps(ctx); err != nil {
			return err
		}
		if err := q.ExpireFrames(ctx); err != nil {
			return err
		}
		return q.ExpireReports(ctx)
	})
}

func (e *Event) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := e.Cleanup(ctx); err != nil && ctx.Err() == nil {
				slog.ErrorContext(ctx, "event retention", "error", err)
			}
		}
	}
}
