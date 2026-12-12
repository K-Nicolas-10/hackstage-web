package alerts

import (
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func Update(a database.Alert, zone database.Zone, count uint32, now time.Time) database.Alert {
	if zone.Capacity == nil {
		if a.ZoneID != 0 {
			a.ClosedAt = &now
		}
		return a
	}
	capacity := int64(*zone.Capacity)
	value := int64(count) * 100
	if a.ZoneID == 0 {
		if value < 80*capacity {
			return a
		}
		a = database.Alert{ZoneID: zone.ID, OpenedAt: now, Capacity: *zone.Capacity}
	}
	a.PeakCount = max(a.PeakCount, int32(count))
	if value >= 100*capacity && a.CriticalAt == nil {
		a.CriticalAt = &now
	}
	if value >= 70*capacity {
		a.BelowSince = nil
	} else if a.BelowSince == nil {
		a.BelowSince = &now
	} else if now.Sub(*a.BelowSince) >= time.Minute {
		a.ClosedAt = &now
	}
	return a
}

func Message(a database.Alert) *v1.CapacityAlert {
	out := &v1.CapacityAlert{ZoneId: a.ZoneID, OpenedAt: timestamppb.New(a.OpenedAt), PeakCount: uint32(a.PeakCount), Capacity: uint32(a.Capacity)}
	if a.CriticalAt != nil {
		out.CriticalAt = timestamppb.New(*a.CriticalAt)
	}
	if a.ClosedAt != nil {
		out.ClosedAt = timestamppb.New(*a.ClosedAt)
	}
	return out
}
