package ingest

import (
	"context"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/privacy"
)

func NewEventService(db TxBeginner, resolver *Resolver, event *privacy.Event) *Service {
	return &Service{db: db, resolver: resolver, now: time.Now, event: event}
}

func eventReadings(ctx context.Context, q *database.Queries, gateway string, received time.Time, batch []*braceletSighting) ([]privacy.Reading, error) {
	policy, err := q.GetPolicy(ctx)
	if err != nil {
		return nil, err
	}
	if policy.Retired || policy.EndsAt != nil && !policy.EndsAt.After(time.Now()) {
		return nil, nil
	}
	ids := make([]int64, len(batch))
	byID := make(map[int64]*braceletSighting, len(batch))
	for i, b := range batch {
		ids[i] = b.id
		byID[b.id] = b
	}
	devices, err := q.EventDevices(ctx, ids)
	if err != nil {
		return nil, err
	}
	var rows []privacy.Reading
	for _, d := range devices {
		b := byID[d.ID]
		tag, _ := beacon.Compute(d.Key, b.counter)
		if tag != b.tag || int64(b.counter)+1 < d.Counter {
			continue
		}
		if !d.Detected || d.Participation != "pending" && int64(b.counter) > d.Counter {
			if err := q.DetectDevice(ctx, database.DetectDeviceParams{ID: d.ID, Counter: int64(b.counter)}); err != nil {
				return nil, err
			}
		}
		if policy.EndsAt == nil || d.DecidedAt == nil || d.Participation != "crowd" && d.Participation != "wrapped" {
			continue
		}
		at := received.Add(-time.Duration(b.ageMs) * time.Millisecond)
		if at.Before(*d.DecidedAt) {
			continue
		}
		energy := int16(-1)
		if b.battery != nil {
			energy = *b.battery
		}
		rows = append(rows, privacy.Reading{ID: d.ID, Gateway: gateway, RSSI: float64(b.rssiTotal) / float64(b.count), Energy: energy, At: at})
	}
	return rows, nil
}
