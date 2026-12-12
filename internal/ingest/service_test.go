package ingest

import (
	"fmt"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect/v2"
	"connectrpc.com/connect/v2/connecthttp"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/ping"
)

func TestReportSightings(t *testing.T) {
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

	gatewayID := fmt.Sprintf("test-gw-%d", rand.Uint32())
	token, hash := auth.NewGatewayToken()
	if err := q.CreateGateway(ctx, database.CreateGatewayParams{ID: gatewayID, TokenHash: hash}); err != nil {
		t.Fatal(err)
	}
	receivedAt := time.Date(2026, 7, 4, 20, 0, 0, 0, time.UTC)
	ingest := NewService(tx)
	ingest.now = func() time.Time { return receivedAt }
	server := connect.NewServer(auth.NewService(q).Intercept)
	rpc.RegisterIngestServiceHandler(server, ingest)
	rpc.RegisterPingServiceHandler(server, ping.NewService(q))
	mux := http.NewServeMux()
	connecthttp.Mount(mux, server)

	call := func(path, authorization, body string, status int) {
		t.Helper()
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if authorization != "" {
			req.Header.Set("Authorization", authorization)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("got %d, want %d: %s", w.Code, status, w.Body)
		}
	}
	report := func(authorization, body string, status int) {
		t.Helper()
		call(rpc.IngestServiceReportSightingsProcedure, authorization, body, status)
	}
	countSightings := func() int {
		t.Helper()
		var n int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM sightings WHERE gateway_id = $1", gatewayID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	bracelet := int64(rand.Uint32())
	batch := func(ageMs, battery int) string {
		return fmt.Sprintf(`{"firmwareVersion":"0.1.0","uptimeMs":123456,"sightings":[
			{"braceletId":%d,"rssiMean":-71,"rssiMax":-66,"count":4,"ageMs":%d,"battery":%d}]}`, bracelet, ageMs, battery)
	}
	bearer := "Bearer " + token

	report("", batch(180, 87), http.StatusUnauthorized)
	report("Bearer hsg_wrong", batch(180, 87), http.StatusUnauthorized)
	report("Basic "+token, batch(180, 87), http.StatusUnauthorized)
	call(rpc.PingServicePingProcedure, bearer, `{"message":"hi"}`, http.StatusUnauthorized)
	report(bearer, strings.Replace(batch(180, 87), "-71", "5", 1), http.StatusBadRequest)
	if n := countSightings(); n != 0 {
		t.Fatalf("rejected batches stored %d sightings", n)
	}

	report(bearer, batch(180, 87), http.StatusOK)
	var (
		gotGateway string
		rssiMean   int
		rssiMax    int
		count      int
		seenAt     time.Time
	)
	err = tx.QueryRow(ctx, "SELECT gateway_id, rssi_mean, rssi_max, count, seen_at FROM sightings WHERE bracelet_id = $1", bracelet).
		Scan(&gotGateway, &rssiMean, &rssiMax, &count, &seenAt)
	if err != nil {
		t.Fatal(err)
	}
	wantSeenAt := receivedAt.Add(-180 * time.Millisecond)
	if gotGateway != gatewayID || rssiMean != -71 || rssiMax != -66 || count != 4 || !seenAt.Equal(wantSeenAt) {
		t.Fatalf("got %s %d %d %d %s", gotGateway, rssiMean, rssiMax, count, seenAt)
	}

	var firmware string
	var uptime int64
	var gatewaySeen time.Time
	err = tx.QueryRow(ctx, "SELECT firmware_version, last_uptime_ms, last_seen_at FROM gateways WHERE id = $1", gatewayID).
		Scan(&firmware, &uptime, &gatewaySeen)
	if err != nil {
		t.Fatal(err)
	}
	if firmware != "0.1.0" || uptime != 123456 || !gatewaySeen.Equal(receivedAt) {
		t.Fatalf("gateway heartbeat: got %s %d %s", firmware, uptime, gatewaySeen)
	}

	braceletState := func() (battery int, lastSeen time.Time, claimed bool) {
		t.Helper()
		var claim *string
		err := tx.QueryRow(ctx, "SELECT battery, last_seen_at, claim_code FROM bracelets WHERE id = $1", bracelet).
			Scan(&battery, &lastSeen, &claim)
		if err != nil {
			t.Fatal(err)
		}
		return battery, lastSeen, claim != nil
	}
	if battery, lastSeen, claimed := braceletState(); battery != 87 || !lastSeen.Equal(wantSeenAt) || claimed {
		t.Fatalf("bracelet: got battery %d, last seen %s, claimed %t", battery, lastSeen, claimed)
	}

	report(bearer, batch(5000, 50), http.StatusOK)
	if battery, lastSeen, _ := braceletState(); battery != 87 || !lastSeen.Equal(wantSeenAt) {
		t.Fatalf("older sighting overwrote bracelet: battery %d, last seen %s", battery, lastSeen)
	}

	report(bearer, `{"firmwareVersion":"0.1.1","uptimeMs":124456}`, http.StatusOK)
	if n := countSightings(); n != 2 {
		t.Fatalf("got %d sightings, want 2", n)
	}
	if err := tx.QueryRow(ctx, "SELECT firmware_version FROM gateways WHERE id = $1", gatewayID).Scan(&firmware); err != nil {
		t.Fatal(err)
	}
	if firmware != "0.1.1" {
		t.Fatalf("heartbeat did not update firmware: %s", firmware)
	}
}
