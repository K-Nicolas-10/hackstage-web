package main

import (
	"context"
	"crypto/rand"
	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/site"
	"log"
	"os"
	"strings"
	"time"

	"github.com/bmardale/hackstage-web/internal/wrapped"
)

// lineup runs from the start of the seeded history into the live demo.
// Artist names need a check against the real Beach, Please! lineup before the pitch.
var lineup = []struct {
	stage   string
	minutes int
	artists []string
}{
	{"Main Stage", 90, []string{"Bvcovia", "Killa Fonic", "Bean", "Azteca", "Don Toliver", "Gunna", "Travis Scott"}},
	{"Horizon", 90, []string{"Nane", "Ian", "Oscar", "Satra B.E.N.Z.", "Spike", "Grasu XXL", "Deliric"}},
	{"Club East", 150, []string{"Alberto", "Super ED", "Amuly", "Mikah"}},
	{"North Stage", 150, []string{"Puya", "Connect-R", "Guess Who", "Smiley"}},
	{"Sunrise", 150, []string{"Lukas Graham", "Irina Rimes", "Carla's Dreams", "The Motans"}},
}

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	ctx := context.Background()
	pool, err := database.NewPool(ctx, os.Getenv("DEMO_DATABASE_URL"))
	check(err)
	defer pool.Close()
	q := database.New(pool)
	data, err := os.ReadFile("demo/map.jpg")
	check(err)
	img, err := site.Image(data)
	check(err)
	check(q.SetImage(ctx, img))
	check(q.UpdateSite(ctx, database.UpdateSiteParams{Name: "Black Sea Festival", Timezone: "Europe/Bucharest", MetresPerPx: 0.15}))
	pass := rand.Text()[:14]
	hash, err := auth.HashPassword([]byte(pass))
	check(err)
	for _, role := range []string{"admin", "viewer"} {
		check(q.CreateAccount(ctx, database.CreateAccountParams{Email: role + "@demo.local", Role: role, PasswordHash: hash}))
	}
	zones, err := q.ListZones(ctx)
	check(err)
	stages := map[string]int64{}
	for _, z := range zones {
		stages[z.Name] = z.ID
	}
	first := time.Now().Truncate(30 * time.Minute).Add(-8 * time.Hour)
	for _, s := range lineup {
		at := first
		for _, artist := range s.artists {
			end := at.Add(time.Duration(s.minutes) * time.Minute)
			check(q.InsertPerformance(ctx, database.InsertPerformanceParams{ZoneID: stages[s.stage], Artist: artist, StartsAt: at, EndsAt: end}))
			at = end
		}
	}
	bracelets, err := q.ListBracelets(ctx)
	check(err)
	var codes []string
	for _, b := range bracelets {
		code := wrapped.NewClaimCode()
		check(q.AssignClaimCode(ctx, database.AssignClaimCodeParams{ID: b.ID, ClaimCode: &code}))
		codes = append(codes, code)
	}
	if len(codes) > 3 {
		codes = codes[:3]
	}
	log.Printf("Wrapped: http://%s/wrapped/%s", os.Getenv("HTTP_ADDR"), strings.Join(codes, " • /wrapped/"))
	log.Printf("Open http://%s/live • admin@demo.local or viewer@demo.local • password %s", os.Getenv("HTTP_ADDR"), pass)
}
