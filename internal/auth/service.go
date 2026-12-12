package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"net/http"
	"strings"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

const cookieName = "__Host-hackstage"

type Service struct {
	queries   *database.Queries
	dummyHash []byte
}

func NewService(q *database.Queries) *Service {
	dummy, _ := bcrypt.GenerateFromPassword([]byte(rand.Text()), bcrypt.DefaultCost)
	return &Service{queries: q, dummyHash: dummy}
}

type sessionKey struct{}
type session struct {
	user *v1.User
	hash []byte
}

func tokenHash(token string) []byte {
	hash := sha256.Sum256([]byte(token))
	return hash[:]
}

func (s *Service) Intercept(next connect.ServerFunc) connect.ServerFunc {
	return func(ctx context.Context, spec connect.Spec, stream connect.ServerStream) error {
		info, _ := connect.CallInfoForServerContext(ctx)
		info.ResponseHeader().Set("Cache-Control", "no-store")
		if spec.Procedure == rpc.AuthServiceLoginProcedure {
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
		case rpc.AuthServiceCurrentUserProcedure, rpc.AuthServiceLogoutProcedure, rpc.PingServicePingProcedure:
		default:
			if user.Role != "admin" {
				return connect.NewError(connect.CodePermissionDenied, "admin required")
			}
		}
		current := session{user: &v1.User{Email: user.Email, Role: user.Role}, hash: hash}
		return next(context.WithValue(ctx, sessionKey{}, current), spec, stream)
	}
}

func setCookie(ctx context.Context, token string, age int) {
	cookie := http.Cookie{Name: cookieName, Value: token, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: age}
	info, _ := connect.CallInfoForServerContext(ctx)
	info.ResponseHeader().Set("Set-Cookie", cookie.String())
}

func NormalizeEmail(email string) string { return strings.ToLower(strings.TrimSpace(email)) }

func (s *Service) Login(ctx context.Context, req *v1.LoginRequest) (*v1.LoginResponse, error) {
	account, err := s.queries.GetAccount(ctx, NormalizeEmail(req.Email))
	if errors.Is(err, pgx.ErrNoRows) {
		account.PasswordHash = s.dummyHash
	} else if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "account lookup failed")
	}
	if len(req.Password) > 72 || bcrypt.CompareHashAndPassword(account.PasswordHash, []byte(req.Password)) != nil || err != nil {
		return nil, connect.NewError(connect.CodeUnauthenticated, "invalid email or password")
	}
	token := rand.Text()
	err = s.queries.CreateSession(ctx, database.CreateSessionParams{TokenHash: tokenHash(token), Email: account.Email, Revision: account.Revision})
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "session creation failed")
	}
	setCookie(ctx, token, 7*24*3600)
	return &v1.LoginResponse{User: &v1.User{Email: account.Email, Role: account.Role}}, nil
}

func (s *Service) CurrentUser(ctx context.Context, _ *v1.CurrentUserRequest) (*v1.CurrentUserResponse, error) {
	return &v1.CurrentUserResponse{User: ctx.Value(sessionKey{}).(session).user}, nil
}

func (s *Service) Logout(ctx context.Context, _ *v1.LogoutRequest) (*v1.LogoutResponse, error) {
	if err := s.queries.DeleteSession(ctx, ctx.Value(sessionKey{}).(session).hash); err != nil {
		return nil, connect.NewError(connect.CodeInternal, "logout failed")
	}
	setCookie(ctx, "", -1)
	return &v1.LogoutResponse{}, nil
}
