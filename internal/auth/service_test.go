package auth_test

import (
	"crypto/rand"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"connectrpc.com/connect/v2"
	"connectrpc.com/connect/v2/connecthttp"
	"golang.org/x/crypto/bcrypt"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/ping"
)

func TestSessions(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to a migrated database")
	}
	ctx := t.Context()
	pool, err := database.NewPool(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)
	password := rand.Text()
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	email := strings.ToLower(rand.Text()) + "@example.org"
	if err := q.CreateAccount(ctx, database.CreateAccountParams{Email: email, PasswordHash: hash, Role: "viewer"}); err != nil {
		t.Fatal(err)
	}
	service := auth.NewService(q)
	server := connect.NewServer(service.Intercept)
	rpc.RegisterAuthServiceHandler(server, service)
	rpc.RegisterPingServiceHandler(server, ping.NewService(q))
	mux := http.NewServeMux()
	connecthttp.Mount(mux, server)
	call := func(path, body string, cookie *http.Cookie, status int) *http.Response {
		t.Helper()
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s: got %d, want %d: %s", path, w.Code, status, w.Body)
		}
		return w.Result()
	}
	login := func() *http.Cookie {
		resp := call(rpc.AuthServiceLoginProcedure, fmt.Sprintf(`{"email":%q,"password":%q}`, strings.ToUpper(email), password), nil, 200)
		cookies := resp.Cookies()
		if len(cookies) != 1 {
			t.Fatal("expected session cookie")
		}
		c := cookies[0]
		if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.MaxAge != 604800 {
			t.Fatal("unexpected cookie policy")
		}
		return c
	}
	const message = `{"message":"hello"}`
	call(rpc.PingServicePingProcedure, message, nil, 401)
	first, second := login(), login()
	call(rpc.PingServicePingProcedure, message, first, 200)
	call(rpc.AuthServiceLogoutProcedure, "{}", first, 200)
	call(rpc.AuthServiceCurrentUserProcedure, "{}", first, 401)
	call(rpc.AuthServiceCurrentUserProcedure, "{}", second, 200)
	role := "admin"
	if _, err := q.UpdateAccount(ctx, database.UpdateAccountParams{Email: email, Role: &role}); err != nil {
		t.Fatal(err)
	}
	call(rpc.AuthServiceCurrentUserProcedure, "{}", second, 401)
	call(rpc.AuthServiceCurrentUserProcedure, "{}", login(), 200)
}
