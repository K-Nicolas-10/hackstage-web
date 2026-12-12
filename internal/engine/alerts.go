package engine

import (
	"time"

	"github.com/bmardale/hackstage-web/internal/alerts"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

type sample struct {
	at     time.Time
	counts map[int64]uint32
}

func (e *Engine) evaluate(now time.Time, zones []database.Zone, counts map[int64]uint32, open []database.Alert, frame *v1.WatchResponse) []database.Alert {
	previous := make(map[int64]database.Alert, len(open))
	for _, a := range open {
		previous[a.ZoneID] = a
	}
	if len(e.samples) > 0 && now.Sub(e.samples[len(e.samples)-1].at) > 3*time.Second {
		e.samples = nil
	}
	for len(e.samples) > 1 && now.Sub(e.samples[1].at) >= time.Minute {
		e.samples = e.samples[1:]
	}
	var changes []database.Alert
	for _, zone := range zones {
		count := counts[zone.ID]
		old := previous[zone.ID]
		current := old
		if len(e.samples) == 0 {
			current.BelowSince = nil
		}
		current = alerts.Update(current, zone, count, now)
		if current != old {
			changes = append(changes, current)
		}
		if current.ZoneID != 0 && current.ClosedAt == nil {
			frame.Alerts = append(frame.Alerts, alerts.Message(current))
		}
		if len(e.samples) == 0 || now.Sub(e.samples[0].at) < time.Minute || zone.Capacity == nil {
			continue
		}
		increase := int64(count) - int64(e.samples[0].counts[zone.ID])
		if increase >= 5 && increase*5 >= int64(*zone.Capacity) {
			frame.Influxes = append(frame.Influxes, &v1.Influx{ZoneId: zone.ID, Increase: uint32(increase)})
		}
	}
	e.samples = append(e.samples, sample{now, counts})
	return changes
}
