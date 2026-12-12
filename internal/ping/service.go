package ping

import (
	"context"
	"fmt"

	"connectrpc.com/connect/v2"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	hackstagev1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	"github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

var _ hackstagev1connect.PingServiceHandler = (*Service)(nil)

type Service struct {
	queries *database.Queries
}

func NewService(queries *database.Queries) *Service {
	return &Service{queries: queries}
}

func (s *Service) Ping(ctx context.Context, req *hackstagev1.PingRequest) (*hackstagev1.PingResponse, error) {
	if req.GetMessage() == "" {
		return nil, connect.NewError(connect.CodeInvalidArgument, "message is required")
	}
	ping, err := s.queries.CreatePing(ctx, req.GetMessage())
	if err != nil {
		return nil, fmt.Errorf("create ping: %w", err)
	}
	return &hackstagev1.PingResponse{
		Id:        ping.ID,
		Message:   ping.Message,
		CreatedAt: timestamppb.New(ping.CreatedAt),
	}, nil
}
