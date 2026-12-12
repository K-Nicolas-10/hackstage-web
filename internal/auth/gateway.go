package auth

import (
	"context"
	"crypto/rand"
	"errors"
	"strings"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
)

type gatewayKey struct{}

// NewGatewayToken returns a new gateway token and the hash to store.
// The token is shown once. The prefix lets secret scanners and operators recognize leaked tokens.
func NewGatewayToken() (token string, hash []byte) {
	token = "hsg_" + rand.Text()
	return token, tokenHash(token)
}

// Gateway returns the ID of the gateway that sent an ingest RPC, or "" for other RPCs.
func Gateway(ctx context.Context) string {
	id, _ := ctx.Value(gatewayKey{}).(string)
	return id
}

func (s *Service) authenticateGateway(ctx context.Context, header *connect.Header) (context.Context, error) {
	scheme, token, _ := strings.Cut(header.Get("Authorization"), " ")
	if !strings.EqualFold(scheme, "Bearer") || token == "" {
		return nil, connect.NewError(connect.CodeUnauthenticated, "gateway token required")
	}
	id, err := s.queries.GatewayByTokenHash(ctx, tokenHash(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, connect.NewError(connect.CodeUnauthenticated, "invalid gateway token")
	}
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "gateway lookup failed")
	}
	return context.WithValue(ctx, gatewayKey{}, id), nil
}
