package ingest

import (
	"cmp"
	"context"
	"log/slog"
	"maps"
	"math"
	"slices"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/privacy"
)

var _ rpc.IngestServiceHandler = (*Service)(nil)

// TxBeginner is satisfied by *pgxpool.Pool and pgx.Tx.
type TxBeginner interface {
	Begin(context.Context) (pgx.Tx, error)
}

type Service struct {
	event    *privacy.Event
	db       TxBeginner
	resolver *Resolver
	now      func() time.Time
}

func NewService(db TxBeginner, resolver *Resolver) *Service {
	return &Service{db: db, resolver: resolver, now: time.Now}
}

func (s *Service) ReportSightings(ctx context.Context, req *v1.ReportSightingsRequest) (*v1.ReportSightingsResponse, error) {
	receivedAt := s.now()
	if err := validate(req); err != nil {
		return nil, connect.NewError(connect.CodeInvalidArgument, err.Error())
	}
	gatewayID := auth.Gateway(ctx)
	if err := s.store(ctx, gatewayID, receivedAt, req); err != nil {
		slog.ErrorContext(ctx, "store sightings", "gateway", gatewayID, "error", err)
		return nil, connect.NewError(connect.CodeInternal, "store sightings failed")
	}
	return &v1.ReportSightingsResponse{}, nil
}

// Inject stores a batch as if gatewayID sent it. The demo simulation uses it without HTTP or a token.
func (s *Service) Inject(ctx context.Context, gatewayID string, req *v1.ReportSightingsRequest) error {
	if err := validate(req); err != nil {
		return err
	}
	return s.store(ctx, gatewayID, s.now(), req)
}

// braceletSighting merges the tags of one bracelet in one batch.
// A bracelet that rotates inside a window shows up under two tags.
type braceletSighting struct {
	tag       beacon.Tag
	id        int64
	counter   uint32
	battery   *int16
	rssiTotal int64
	rssiMax   int32
	count     uint32
	ageMs     uint32
}

func (s *Service) resolve(ctx context.Context, sightings []*v1.Sighting) []*braceletSighting {
	byBracelet := map[int64]*braceletSighting{}
	unknown := 0
	for _, sighting := range sightings {
		match, ok := s.resolver.Resolve(beacon.Tag(sighting.GetTag()))
		if !ok {
			unknown++
			continue
		}
		var battery *int16
		if b := int16(byte(sighting.GetSealedBattery()) ^ match.BatteryMask); b <= 100 {
			battery = &b
		}
		b := byBracelet[match.BraceletID]
		if b == nil {
			b = &braceletSighting{id: match.BraceletID, rssiMax: sighting.GetRssiMax(), ageMs: sighting.GetAgeMs()}
			byBracelet[match.BraceletID] = b
		}
		if match.Counter >= b.counter {
			b.tag = beacon.Tag(sighting.GetTag())
			b.counter, b.battery = match.Counter, cmp.Or(battery, b.battery)
		} else if b.battery == nil {
			b.battery = battery
		}
		b.rssiTotal += int64(sighting.GetRssiMean()) * int64(sighting.GetCount())
		b.rssiMax = max(b.rssiMax, sighting.GetRssiMax())
		b.count += sighting.GetCount()
		if s.event != nil {
			b.ageMs = max(b.ageMs, sighting.GetAgeMs())
		} else {
			b.ageMs = min(b.ageMs, sighting.GetAgeMs())
		}
	}
	if unknown > 0 {
		slog.DebugContext(ctx, "dropped unknown tags", "gateway", auth.Gateway(ctx), "count", unknown)
		s.resolver.Wake()
	}
	// Concurrent batches from several gateways lock the same bracelet rows.
	// Sorting by ID makes every transaction lock them in one order, which prevents deadlocks.
	return slices.SortedFunc(maps.Values(byBracelet), func(a, b *braceletSighting) int { return cmp.Compare(a.id, b.id) })
}

func (s *Service) store(ctx context.Context, gatewayID string, receivedAt time.Time, req *v1.ReportSightingsRequest) error {
	bracelets := s.resolve(ctx, req.GetSightings())
	if s.event != nil {
		s.event.Lock()
		defer s.event.Unlock()
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)

	firmware := req.GetFirmwareVersion()
	uptime := int64(req.GetUptimeMs())
	err = q.RecordGatewayHeartbeat(ctx, database.RecordGatewayHeartbeatParams{
		ID: gatewayID, FirmwareVersion: &firmware, LastUptimeMs: &uptime, LastSeenAt: &receivedAt,
	})
	if err != nil {
		return err
	}

	if s.event != nil {
		rows, err := eventReadings(ctx, q, gatewayID, receivedAt, bracelets)
		if err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		s.event.Add(rows)
		return nil
	}
	if len(bracelets) > 0 {
		updates := make([]database.RecordBraceletSightingParams, 0, len(bracelets))
		rows := make([]database.InsertSightingsParams, 0, len(bracelets))
		for _, b := range bracelets {
			seenAt := receivedAt.Add(-time.Duration(b.ageMs) * time.Millisecond)
			updates = append(updates, database.RecordBraceletSightingParams{
				ID: b.id, SeenAt: &seenAt, Battery: b.battery, Counter: int64(b.counter),
			})
			rows = append(rows, database.InsertSightingsParams{
				GatewayID:  gatewayID,
				BraceletID: b.id,
				RssiMean:   int16(math.Round(float64(b.rssiTotal) / float64(b.count))),
				RssiMax:    int16(b.rssiMax),
				Count:      int32(b.count),
				SeenAt:     seenAt,
			})
		}
		var updateErr error
		q.RecordBraceletSighting(ctx, updates).Exec(func(_ int, err error) { updateErr = cmp.Or(updateErr, err) })
		if updateErr != nil {
			return updateErr
		}
		if _, err := q.InsertSightings(ctx, rows); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	for _, b := range bracelets {
		s.resolver.Seen(b.id, b.counter)
	}
	return nil
}
