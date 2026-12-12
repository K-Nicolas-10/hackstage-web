package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
)

var _ rpc.AuthServiceHandler = (*Service)(nil)

const (
	cookieName = "__Host-hackstage"
	sessionTTL = 7 * 24 * time.Hour
)

type Service struct {
	queries *database.Queries
	// dummyHash keeps login time equal for unknown and known emails.
	dummyHash string
}

func NewService(q *database.Queries) *Service {
	dummy, _ := HashPassword([]byte(rand.Text()))
	return &Service{queries: q, dummyHash: dummy}
}

func tokenHash(token string) []byte {
	hash := sha256.Sum256([]byte(token))
	return hash[:]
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
	if len(req.Password) > MaxPasswordLen || !verifyPassword(account.PasswordHash, []byte(req.Password)) || err != nil {
		return nil, connect.NewError(connect.CodeUnauthenticated, "invalid email or password")
	}
	token := rand.Text()
	err = s.queries.CreateSession(ctx, database.CreateSessionParams{
		TokenHash: tokenHash(token), Email: account.Email, Revision: account.Revision, ExpiresAt: time.Now().Add(sessionTTL),
	})
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "session creation failed")
	}
	setCookie(ctx, token, int(sessionTTL.Seconds()))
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
