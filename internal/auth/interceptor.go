package auth

import (
	"context"
	"errors"
	"net/http"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"

	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

type sessionKey struct{}
type session struct {
	user *v1.User
	hash []byte
}

func (s *Service) Intercept(next connect.ServerFunc) connect.ServerFunc {
	return func(ctx context.Context, spec connect.Spec, stream connect.ServerStream) error {
		info, _ := connect.CallInfoForServerContext(ctx)
		info.ResponseHeader().Set("Cache-Control", "no-store")
		switch spec.Procedure {
		case rpc.AuthServiceLoginProcedure:
			return next(ctx, spec, stream)
		case rpc.IngestServiceReportSightingsProcedure:
			ctx, err := s.authenticateGateway(ctx, info.RequestHeader())
			if err != nil {
				return err
			}
			return next(ctx, spec, stream)
		}
		req := http.Request{Header: http.Header{"Cookie": info.RequestHeader().Values("Cookie")}}
		cookie, err := req.Cookie(cookieName)
		if err != nil {
			return connect.NewError(connect.CodeUnauthenticated, "login required")
		}
		hash := tokenHash(cookie.Value)
		user, err := s.queries.SessionUser(ctx, hash)
		if errors.Is(err, pgx.ErrNoRows) {
			return connect.NewError(connect.CodeUnauthenticated, "login required")
		}
		if err != nil {
			return connect.NewError(connect.CodeInternal, "session lookup failed")
		}
		switch spec.Procedure {
		case rpc.AuthServiceCurrentUserProcedure, rpc.AuthServiceLogoutProcedure, rpc.PingServicePingProcedure,
			rpc.LiveServiceWatchProcedure:
		default:
			if user.Role != "admin" {
				return connect.NewError(connect.CodePermissionDenied, "admin required")
			}
		}
		current := session{user: &v1.User{Email: user.Email, Role: user.Role}, hash: hash}
		return next(context.WithValue(ctx, sessionKey{}, current), spec, stream)
	}
}
