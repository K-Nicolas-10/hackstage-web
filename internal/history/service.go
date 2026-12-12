package history

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

type Service struct{ q *database.Queries }

func New(q *database.Queries) *Service { return &Service{q: q} }

func (s *Service) GetRange(ctx context.Context, _ *v1.GetRangeRequest) (*v1.GetRangeResponse, error) {
	r, err := s.q.HistoryRange(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return &v1.GetRangeResponse{}, nil
	}
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load recording range")
	}
	return &v1.GetRangeResponse{First: timestamppb.New(r.FirstAt), Last: timestamppb.New(r.LastAt)}, nil
}

func (s *Service) GetFrames(ctx context.Context, r *v1.GetFramesRequest) (*v1.GetFramesResponse, error) {
	step := r.StepSeconds
	if step == 0 {
		step = 10
	}
	duration := r.To.AsTime().Sub(r.From.AsTime())
	if !r.From.IsValid() || !r.To.IsValid() || duration <= 0 || duration > time.Hour || step < 2 || step > 60 || duration > 150*time.Duration(step)*time.Second {
		return nil, connect.NewError(connect.CodeInvalidArgument, "Request 1–150 frames within an hour at 2–60 second intervals")
	}
	rows, err := s.q.ReplayPositions(ctx, database.ReplayPositionsParams{StartAt: r.From.AsTime(), EndAt: r.To.AsTime(), StepSeconds: float64(step)})
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot read recording")
	}
	if len(rows) > 40000 {
		return nil, connect.NewError(connect.CodeResourceExhausted, "Select a shorter interval")
	}
	return &v1.GetFramesResponse{Frames: frames(rows)}, nil
}

func frames(rows []database.Position) []*v1.ReplayFrame {
	var out []*v1.ReplayFrame
	var current *v1.ReplayFrame
	var at time.Time
	var counts map[int64]*v1.ZoneOccupancy
	for _, p := range rows {
		if current == nil || !at.Equal(p.At) {
			at = p.At
			current = &v1.ReplayFrame{At: timestamppb.New(at)}
			out = append(out, current)
			counts = make(map[int64]*v1.ZoneOccupancy)
		}
		dot := &v1.BraceletDot{BraceletId: p.BraceletID, XM: p.XM, YM: p.YM, RadiusM: p.RadiusM}
		if p.ZoneID != nil {
			id := *p.ZoneID
			dot.ZoneId = id
			if counts[id] == nil {
				counts[id] = &v1.ZoneOccupancy{ZoneId: id}
				current.Zones = append(current.Zones, counts[id])
			}
			counts[id].Count++
		}
		current.Bracelets = append(current.Bracelets, dot)
	}
	return out
}

func (s *Service) GetActivity(ctx context.Context, r *v1.GetActivityRequest) (*v1.GetActivityResponse, error) {
	duration := r.To.AsTime().Sub(r.From.AsTime())
	if !r.From.IsValid() || !r.To.IsValid() || duration <= 0 || duration > 8*time.Hour+time.Second || r.StepSeconds < 1 || r.StepSeconds > 3600 || duration > 600*time.Duration(r.StepSeconds)*time.Second {
		return nil, connect.NewError(connect.CodeInvalidArgument, "Request up to 600 samples over eight hours")
	}
	rows, err := s.q.ReplayActivity(ctx, database.ReplayActivityParams{StartAt: r.From.AsTime(), EndAt: r.To.AsTime(), StepSeconds: float64(r.StepSeconds)})
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load attendance")
	}
	out := &v1.GetActivityResponse{}
	for _, row := range rows {
		out.Samples = append(out.Samples, &v1.ActivitySample{At: timestamppb.New(row.Bucket), Peak: uint32(row.Peak)})
	}
	return out, nil
}
