package privacy

import (
	"context"
	"slices"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	"github.com/bmardale/hackstage-web/internal/wrapped"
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
		out.Devices = append(out.Devices, &v1.Device{Id: r.ID, Participation: r.Participation, Detected: r.Detected, Retired: r.Retired, ClaimCode: r.ClaimCode})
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
	code := wrapped.NewClaimCode()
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
		if r.Participation == "wrapped" {
			if err := q.AssignClaimCode(ctx, database.AssignClaimCodeParams{ID: r.Id, ClaimCode: &code}); err != nil {
				return err
			}
		}
		if err := q.ClearRecapSets(ctx, r.Id); err != nil {
			return err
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
