package ingest

import (
	"encoding/base64"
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
	"github.com/bmardale/hackstage-web/internal/beacon"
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
	key := beacon.NewKey()
	bracelet, err := q.CreateBracelet(ctx, key)
	if err != nil {
		t.Fatal(err)
	}
	resolver := NewResolver(q)
	if err := resolver.Refresh(ctx); err != nil {
		t.Fatal(err)
	}
	receivedAt := time.Date(2026, 7, 4, 20, 0, 0, 0, time.UTC)
	ingest := NewService(tx, resolver)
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

	type advert struct {
		key                      []byte
		counter                  uint32
		rssiMean, rssiMax, count int
		ageMs, battery           int
	}
	batch := func(adverts ...advert) string {
		var sightings []string
		for _, a := range adverts {
			tag, mask := beacon.Compute(a.key, a.counter)
			sightings = append(sightings, fmt.Sprintf(`{"tag":%q,"rssiMean":%d,"rssiMax":%d,"count":%d,"ageMs":%d,"sealedBattery":%d}`,
				base64.StdEncoding.EncodeToString(tag[:]), a.rssiMean, a.rssiMax, a.count, a.ageMs, a.battery^int(mask)))
		}
		return `{"firmwareVersion":"0.1.0","uptimeMs":123456,"sightings":[` + strings.Join(sightings, ",") + `]}`
	}
	first := batch(advert{key: key, counter: 5, rssiMean: -71, rssiMax: -66, count: 4, ageMs: 180, battery: 87})
	bearer := "Bearer " + token

	report("", first, http.StatusUnauthorized)
	report("Bearer hsg_wrong", first, http.StatusUnauthorized)
	report("Basic "+token, first, http.StatusUnauthorized)
	call(rpc.PingServicePingProcedure, bearer, `{"message":"hi"}`, http.StatusUnauthorized)
	report(bearer, strings.Replace(first, "-71", "5", 1), http.StatusBadRequest)
	if n := countSightings(); n != 0 {
		t.Fatalf("rejected batches stored %d sightings", n)
	}

	type sightingRow struct {
		rssiMean, rssiMax, count int
		seenAt                   time.Time
	}
	lastSighting := func() sightingRow {
		t.Helper()
		var r sightingRow
		err := tx.QueryRow(ctx, `SELECT rssi_mean, rssi_max, count, seen_at FROM sightings
			WHERE gateway_id = $1 AND bracelet_id = $2 ORDER BY seen_at DESC LIMIT 1`, gatewayID, bracelet).
			Scan(&r.rssiMean, &r.rssiMax, &r.count, &r.seenAt)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	braceletState := func() (battery int, counter int64, lastSeen time.Time) {
		t.Helper()
		err := tx.QueryRow(ctx, "SELECT battery, counter, last_seen_at FROM bracelets WHERE id = $1", bracelet).
			Scan(&battery, &counter, &lastSeen)
		if err != nil {
			t.Fatal(err)
		}
		return battery, counter, lastSeen
	}

	report(bearer, first, http.StatusOK)
	wantSeenAt := receivedAt.Add(-180 * time.Millisecond)
	if got := lastSighting(); got != (sightingRow{-71, -66, 4, got.seenAt}) || !got.seenAt.Equal(wantSeenAt) {
		t.Fatalf("got %+v", got)
	}
	if battery, counter, lastSeen := braceletState(); battery != 87 || counter != 5 || !lastSeen.Equal(wantSeenAt) {
		t.Fatalf("bracelet: got battery %d, counter %d, last seen %s", battery, counter, lastSeen)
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

	receivedAt = receivedAt.Add(time.Second)
	report(bearer, batch(
		advert{key: key, counter: 6, rssiMean: -80, rssiMax: -75, count: 1, ageMs: 700, battery: 86},
		advert{key: key, counter: 7, rssiMean: -70, rssiMax: -68, count: 3, ageMs: 100, battery: 85},
		advert{key: beacon.NewKey(), counter: 0, rssiMean: -60, rssiMax: -60, count: 1, battery: 50},
	), http.StatusOK)
	wantSeenAt = receivedAt.Add(-100 * time.Millisecond)
	if got := lastSighting(); got != (sightingRow{-73, -68, 4, got.seenAt}) || !got.seenAt.Equal(wantSeenAt) {
		t.Fatalf("rotation inside a window: got %+v", got)
	}
	if battery, counter, _ := braceletState(); battery != 85 || counter != 7 {
		t.Fatalf("bracelet after rotation: got battery %d, counter %d", battery, counter)
	}
	if n := countSightings(); n != 2 {
		t.Fatalf("got %d sightings, want 2", n)
	}

	receivedAt = receivedAt.Add(time.Second)
	report(bearer, batch(advert{key: key, counter: 5, rssiMean: -50, rssiMax: -50, count: 4, battery: 10}), http.StatusOK)
	if n := countSightings(); n != 2 {
		t.Fatalf("replayed tag stored: got %d sightings, want 2", n)
	}

	report(bearer, `{"firmwareVersion":"0.1.1","uptimeMs":124456}`, http.StatusOK)
	if err := tx.QueryRow(ctx, "SELECT firmware_version FROM gateways WHERE id = $1", gatewayID).Scan(&firmware); err != nil {
		t.Fatal(err)
	}
	if firmware != "0.1.1" {
		t.Fatalf("heartbeat did not update firmware: %s", firmware)
	}
}
