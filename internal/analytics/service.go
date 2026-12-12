package analytics

import (
	"context"
	"log/slog"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/alerts"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

type Service struct {
	pool  *pgxpool.Pool
	event bool
}

func New(pool *pgxpool.Pool, event bool) *Service { return &Service{pool: pool, event: event} }

func (s *Service) GetReport(ctx context.Context, r *v1.GetReportRequest) (*v1.GetReportResponse, error) {
	start, end := r.From.AsTime(), r.To.AsTime()
	if !r.From.IsValid() || !r.To.IsValid() || !end.After(start) || end.Sub(start) > 7*24*time.Hour {
		return nil, connect.NewError(connect.CodeInvalidArgument, "Select a range of up to seven days")
	}
	out := &v1.GetReportResponse{}
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		if s.event {
			return crowdReport(ctx, database.New(tx), start, end, out)
		}
		return report(ctx, database.New(tx), start, end, out)
	})
	if err != nil {
		slog.ErrorContext(ctx, "analytics report", "error", err)
		return nil, connect.NewError(connect.CodeInternal, "Could not load analytics")
	}
	return out, nil
}

func report(ctx context.Context, q *database.Queries, start, end time.Time, out *v1.GetReportResponse) error {
	site, err := q.GetSite(ctx)
	if err != nil {
		return err
	}
	stats, err := q.ZoneStats(ctx, database.ZoneStatsParams{StartAt: start, EndAt: end})
	if err != nil {
		return err
	}
	for _, r := range stats {
		z := &v1.ZoneStats{ZoneId: r.Zone, Entries: uint32(r.Entries), Visitors: uint32(r.Visitors), Completed: uint32(r.Completed), MedianSeconds: r.Median, P90Seconds: r.P90}
		if r.Zone == 0 {
			out.Total = z
		} else {
			out.Zones = append(out.Zones, z)
		}
	}
	for period, target := range map[string]*[]*v1.VisitBucket{"hour": &out.Hourly, "day": &out.Daily} {
		buckets, err := q.VisitBuckets(ctx, database.VisitBucketsParams{Period: period, Tz: site.Timezone, StartAt: start, EndAt: end})
		if err != nil {
			return err
		}
		for _, b := range buckets {
			*target = append(*target, &v1.VisitBucket{ZoneId: b.ZoneID, At: timestamppb.New(b.Bucket), Entries: uint32(b.Entries), Visitors: uint32(b.Visitors)})
		}
	}
	flows, err := q.ZoneFlows(ctx, database.ZoneFlowsParams{StartAt: start, EndAt: end})
	if err != nil {
		return err
	}
	for _, f := range flows {
		out.Flows = append(out.Flows, &v1.ZoneFlow{SourceZone: f.SourceZone, TargetZone: f.TargetZone, Moves: uint32(f.Moves)})
	}
	incidents, err := q.AlertHistory(ctx, database.AlertHistoryParams{StartAt: &start, EndAt: end})
	if err != nil {
		return err
	}
	out.MoreAlerts = len(incidents) > 500
	for _, a := range incidents[:min(len(incidents), 500)] {
		out.Alerts = append(out.Alerts, alerts.Message(a))
	}
	return nil
}
