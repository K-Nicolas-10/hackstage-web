package privacy

import (
	"context"
	"errors"
	"slices"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func (e *Event) Inventory(ctx context.Context, _ *v1.InventoryRequest) (*v1.InventoryResponse, error) {
	q := database.New(e.pool)
	policy, err := q.GetPolicy(ctx)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load event policy")
	}
	rows, err := q.Inventory(ctx)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load inventory")
	}
	out := &v1.InventoryResponse{Retired: policy.Retired}
	if policy.EndsAt != nil {
		out.EndsAt = timestamppb.New(*policy.EndsAt)
	}
	for _, r := range rows {
		out.Devices = append(out.Devices, &v1.Device{Id: r.ID, Participation: r.Participation, Detected: r.Detected, Retired: r.Retired})
	}
	return out, nil
}

func (e *Event) SetEventEnd(ctx context.Context, r *v1.SetEventEndRequest) (*v1.SetEventEndResponse, error) {
	end := r.EndsAt.AsTime()
	if !r.Confirmed || !r.EndsAt.IsValid() || !end.After(time.Now()) {
		return nil, connect.NewError(connect.CodeInvalidArgument, "Confirm a future retirement time")
	}
	n, err := database.New(e.pool).SetEventEnd(ctx, &end)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot schedule retirement")
	}
	if n == 0 {
		return nil, connect.NewError(connect.CodeFailedPrecondition, "Retirement already scheduled")
	}
	return &v1.SetEventEndResponse{}, nil
}

func (e *Event) SetParticipation(ctx context.Context, r *v1.SetParticipationRequest) (*v1.SetParticipationResponse, error) {
	if r.Participation != "off" && (!r.Confirmed || (r.Participation != "crowd" && r.Participation != "wrapped")) {
		return nil, connect.NewError(connect.CodeInvalidArgument, "Confirm the attendee's explicit choice")
	}
	e.Lock()
	defer e.Unlock()
	err := pgx.BeginFunc(ctx, e.pool, func(tx pgx.Tx) error {
		q := database.New(tx)
		n, err := q.SetParticipation(ctx, database.SetParticipationParams{ID: r.Id, Participation: r.Participation})
		if err != nil {
			return err
		}
		if n == 0 {
			return pgx.ErrNoRows
		}
		return q.ClearRecap(ctx, r.Id)
	})
	if err == pgx.ErrNoRows {
		return nil, connect.NewError(connect.CodeFailedPrecondition, "Check the device, current choice and event end")
	}
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot update participation")
	}
	e.readings = slices.DeleteFunc(e.readings, func(x Reading) bool { return x.ID == r.Id })
	return &v1.SetParticipationResponse{}, nil
}

// PeakWindow matches the 30-minute window in the PeakEnergy query.
const PeakWindow = 30 * time.Minute

func (e *Event) PeakEnergy(ctx context.Context, r *v1.PeakEnergyRequest) (*v1.PeakEnergyResponse, error) {
	peak, err := database.New(e.pool).PeakEnergy(ctx, r.Id)
	if errors.Is(err, pgx.ErrNoRows) {
		return &v1.PeakEnergyResponse{}, nil
	}
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load peak energy")
	}
	return &v1.PeakEnergyResponse{
		StartsAt: timestamppb.New(peak.StartsAt),
		EndsAt:   timestamppb.New(peak.StartsAt.Add(PeakWindow)),
		Energy:   int32(peak.Energy / max(peak.Minutes, 1)),
		Zone:     peak.ZoneName,
		Minutes:  int32(peak.Minutes),
	}, nil
}
