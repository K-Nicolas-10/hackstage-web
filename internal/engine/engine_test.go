package engine

import (
	"encoding/json"
	"fmt"
	"math"
	"math/rand/v2"
	"os"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	"github.com/bmardale/hackstage-web/internal/geo"
)

type capture struct{ last *v1.WatchResponse }

func (c *capture) Publish(s *v1.WatchResponse) { c.last = s }

func TestEngine(t *testing.T) {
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

	// The site sits far from any zones already in the database, so polygon lookups only hit test zones.
	const offset = 100_000
	suffix := rand.Uint32()
	zone := func(name string, x0, x1 float64) int64 {
		t.Helper()
		polygon, _ := json.Marshal(geo.Polygon{{X: offset + x0, Y: 0}, {X: offset + x1, Y: 0}, {X: offset + x1, Y: 20}, {X: offset + x0, Y: 20}})
		id, err := q.UpsertZone(ctx, database.UpsertZoneParams{Name: fmt.Sprintf("%s-%d", name, suffix), Kind: "stage", Color: "#000000", Polygon: polygon})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	zoneA, zoneB := zone("a", 0, 20), zone("b", 20, 40)
	gateways := []geo.Point{{X: offset, Y: 0}, {X: offset + 20, Y: 0}, {X: offset, Y: 20}}
	var gatewayIDs []string
	for i, p := range gateways {
		id := fmt.Sprintf("test-%d-%d", suffix, i)
		_, hash := auth.NewGatewayToken()
		x, y := p.X, p.Y
		if err := q.CreateGateway(ctx, database.CreateGatewayParams{ID: id, TokenHash: hash, XM: &x, YM: &y}); err != nil {
			t.Fatal(err)
		}
		zoneID := zoneA
		if i == 1 {
			zoneID = zoneB
		}
		if err := q.SetGatewayZone(ctx, database.SetGatewayZoneParams{ID: id, ZoneID: &zoneID}); err != nil {
			t.Fatal(err)
		}
		gatewayIDs = append(gatewayIDs, id)
	}
	bracelet, err := q.CreateBracelet(ctx, beacon.NewKey())
	if err != nil {
		t.Fatal(err)
	}

	truth := geo.Point{X: offset + 8, Y: 8}
	start := time.Date(2031, 7, 4, 18, 0, 0, 0, time.UTC)
	pub := &capture{}
	engine := New(tx, pub, DefaultConfig())
	var lastSeen time.Time
	for sec := 0; sec <= 12; sec++ {
		now := start.Add(time.Duration(sec) * time.Second)
		lastSeen = now.Add(-200 * time.Millisecond)
		var rows []database.InsertSightingsParams
		for i, g := range gateways {
			rssi := math.Round(-59 - 25*math.Log10(geo.Dist(truth, g)))
			rows = append(rows, database.InsertSightingsParams{GatewayID: gatewayIDs[i], BraceletID: bracelet, RssiMean: int16(rssi), RssiMax: int16(rssi), Count: 4, SeenAt: lastSeen})
		}
		if _, err := q.InsertSightings(ctx, rows); err != nil {
			t.Fatal(err)
		}
		if err := engine.Step(ctx, now); err != nil {
			t.Fatal(err)
		}
	}

	var visitZone int64
	var enteredAt time.Time
	err = tx.QueryRow(ctx, "SELECT zone_id, entered_at FROM zone_visits WHERE bracelet_id = $1 AND left_at IS NULL", bracelet).Scan(&visitZone, &enteredAt)
	if err != nil {
		t.Fatal(err)
	}
	if visitZone != zoneA || !enteredAt.Equal(start) {
		t.Fatalf("open visit: got zone %d at %s, want zone %d at %s", visitZone, enteredAt, zoneA, start)
	}
	var positions int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM positions WHERE bracelet_id = $1", bracelet).Scan(&positions); err != nil {
		t.Fatal(err)
	}
	if positions != 6 {
		t.Fatalf("got %d positions over 13 steps, want one per 2 s", positions)
	}

	var dot *v1.BraceletDot
	for _, d := range pub.last.GetBracelets() {
		if d.GetBraceletId() == bracelet {
			dot = d
		}
	}
	if dot == nil || dot.GetZoneId() != zoneA || geo.Dist(geo.Point{X: dot.GetXM(), Y: dot.GetYM()}, truth) > 3 {
		t.Fatalf("snapshot dot: got %v, want near %v in zone %d", dot, truth, zoneA)
	}
	for _, z := range pub.last.GetZones() {
		if z.GetZoneId() == zoneA && z.GetCount() != 1 {
			t.Fatalf("zone A occupancy: got %d", z.GetCount())
		}
	}

	if _, err := tx.Exec(ctx, "UPDATE bracelets SET last_seen_at = $2 WHERE id = $1", bracelet, lastSeen); err != nil {
		t.Fatal(err)
	}
	if err := New(tx, pub, DefaultConfig()).Restore(ctx, lastSeen.Add(61*time.Second)); err != nil {
		t.Fatal(err)
	}
	var leftAt *time.Time
	if err := tx.QueryRow(ctx, "SELECT left_at FROM zone_visits WHERE bracelet_id = $1", bracelet).Scan(&leftAt); err != nil {
		t.Fatal(err)
	}
	if leftAt == nil || !leftAt.Equal(lastSeen) {
		t.Fatalf("restore after loss: got left_at %v, want %s", leftAt, lastSeen)
	}
}
