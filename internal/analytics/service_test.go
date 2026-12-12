package analytics

import (
	"fmt"
	"math/rand/v2"
	"os"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func TestReport(t *testing.T) {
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
	zone := func() int64 {
		id, err := q.UpsertZone(ctx, database.UpsertZoneParams{Name: fmt.Sprintf("analytics-%d", rand.Uint64()), Kind: "stage", Color: "#000000", Polygon: []byte("[[0,0],[1,0],[0,1]]")})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	a, b := zone(), zone()
	bracelet, err := q.CreateBracelet(ctx, beacon.NewKey())
	if err != nil {
		t.Fatal(err)
	}
	start := time.Date(2034, 2, 1, 21, 50, 0, 0, time.UTC)
	if _, err := tx.Exec(ctx, "UPDATE site SET timezone='Europe/Bucharest'"); err != nil {
		t.Fatal(err)
	}
	visit := func(z int64, entered, left int) {
		at := start.Add(time.Duration(entered) * time.Second)
		var end *time.Time
		if left != 0 {
			v := start.Add(time.Duration(left) * time.Second)
			end = &v
		}
		_, err := q.InsertVisits(ctx, []database.InsertVisitsParams{{BraceletID: bracelet, ZoneID: z, EnteredAt: at, LeftAt: end}})
		if err != nil {
			t.Fatal(err)
		}
	}
	visit(a, -500, -300)
	visit(b, 0, 60)
	visit(a, 361, 421)
	visit(a, 430, 490)
	visit(b, 600, 780)
	visit(a, 800, 0)
	out := &v1.GetReportResponse{}
	if err := report(ctx, q, start, start.Add(time.Hour), out); err != nil {
		t.Fatal(err)
	}
	if out.Total.Entries != 5 || out.Total.Visitors != 1 || out.Total.Completed != 4 || out.Total.MedianSeconds != 60 {
		t.Fatalf("stats: %v", out.Total)
	}
	if len(out.Flows) != 2 || out.Flows[0].SourceZone != a || out.Flows[0].Moves != 2 || out.Flows[1].Moves != 1 {
		t.Fatalf("flows: %v", out.Flows)
	}
	if len(out.Daily) != 4 || len(out.Hourly) != 4 {
		t.Fatalf("local buckets: %v, %v", out.Daily, out.Hourly)
	}
}
