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
		case rpc.AuthServiceLoginProcedure, rpc.WrappedServiceGetWrappedProcedure:
			return next(ctx, spec, stream)
		case rpc.IngestServiceReportSightingsProcedure:
			ctx, err := s.authenticateGateway(ctx, info.RequestHeader())
			if err != nil {
				return err
			}
			return next(ctx, spec, stream)
		}
		req := http.Request{Header: http.Header{"Cookie": info.RequestHeader().Values("Cookie")}}
		current, err := s.Session(ctx, &req)
		if err != nil {
			return err
		}
		switch spec.Procedure {
		case rpc.AuthServiceCurrentUserProcedure, rpc.AuthServiceLogoutProcedure, rpc.PingServicePingProcedure,
			rpc.AnalyticsServiceGetReportProcedure, rpc.LiveServiceWatchProcedure, rpc.SiteServiceGetSiteProcedure,
			rpc.HistoryServiceGetRangeProcedure, rpc.HistoryServiceGetActivityProcedure, rpc.HistoryServiceGetFramesProcedure,
			rpc.LineupServiceListPerformancesProcedure:
		default:
			if current.user.Role != "admin" {
				return connect.NewError(connect.CodePermissionDenied, "admin required")
			}
		}
		return next(context.WithValue(ctx, sessionKey{}, current), spec, stream)
	}
}

func (s *Service) Session(ctx context.Context, req *http.Request) (session, error) {
	cookie, err := req.Cookie(cookieName)
	if err != nil {
		return session{}, connect.NewError(connect.CodeUnauthenticated, "login required")
	}
	hash := tokenHash(cookie.Value)
	user, err := s.queries.SessionUser(ctx, hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return session{}, connect.NewError(connect.CodeUnauthenticated, "login required")
	}
	if err != nil {
		return session{}, connect.NewError(connect.CodeInternal, "session lookup failed")
	}
	return session{user: &v1.User{Email: user.Email, Role: user.Role}, hash: hash}, nil
}

func (s session) Admin() bool { return s.user.Role == "admin" }
