package live

import (
	"context"

	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

var _ rpc.LiveServiceHandler = (*Service)(nil)

type Service struct {
	hub *Hub
}

func NewService(hub *Hub) *Service { return &Service{hub: hub} }

func (s *Service) Watch(ctx context.Context, _ *v1.WatchRequest, stream rpc.LiveServiceWatchServerStream) error {
	if err := stream.SendHeaders(); err != nil {
		return err
	}
	var sent *v1.WatchResponse
	for {
		snapshot, changed := s.hub.Latest()
		if snapshot != nil && snapshot != sent {
			if err := stream.Send(snapshot); err != nil {
				return err
			}
			sent = snapshot
		}
		select {
		case <-ctx.Done():
			return nil
		case <-s.hub.closed:
			return nil
		case <-changed:
		}
	}
}
