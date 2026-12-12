package ingest

import (
	"cmp"
	"context"
	"log/slog"
	"slices"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

var _ rpc.IngestServiceHandler = (*Service)(nil)

// TxBeginner is satisfied by *pgxpool.Pool and pgx.Tx.
type TxBeginner interface {
	Begin(context.Context) (pgx.Tx, error)
}

type Service struct {
	db  TxBeginner
	now func() time.Time
}

func NewService(db TxBeginner) *Service {
	return &Service{db: db, now: time.Now}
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

func (s *Service) store(ctx context.Context, gatewayID string, receivedAt time.Time, req *v1.ReportSightingsRequest) error {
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

	// Concurrent batches from several gateways lock the same bracelet rows.
	// Sorting by ID makes every transaction lock them in one order, which prevents deadlocks.
	sightings := slices.SortedFunc(slices.Values(req.GetSightings()), func(a, b *v1.Sighting) int {
		return cmp.Compare(a.GetBraceletId(), b.GetBraceletId())
	})
	if len(sightings) > 0 {
		bracelets := database.UpsertBraceletsParams{}
		rows := make([]database.InsertSightingsParams, 0, len(sightings))
		for _, sighting := range sightings {
			id := int64(sighting.GetBraceletId())
			seenAt := receivedAt.Add(-time.Duration(sighting.GetAgeMs()) * time.Millisecond)
			bracelets.Ids = append(bracelets.Ids, id)
			bracelets.Batteries = append(bracelets.Batteries, int16(sighting.GetBattery()))
			bracelets.SeenAt = append(bracelets.SeenAt, seenAt)
			rows = append(rows, database.InsertSightingsParams{
				GatewayID:  gatewayID,
				BraceletID: id,
				RssiMean:   int16(sighting.GetRssiMean()),
				RssiMax:    int16(sighting.GetRssiMax()),
				Count:      int32(sighting.GetCount()),
				SeenAt:     seenAt,
			})
		}
		if err := q.UpsertBracelets(ctx, bracelets); err != nil {
			return err
		}
		if _, err := q.InsertSightings(ctx, rows); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
