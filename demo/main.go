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

// lineup takes real Beach, Please! names (2026 headliners, 2022 Romanian acts) on invented stages and times.
var lineup = []struct {
	stage   string
	minutes int
	artists []string
}{
	{"Main Stage", 90, []string{"Homixide Gang", "Nemzzz", "Ski Mask the Slump God", "Quavo", "Don Toliver", "Future", "Playboi Carti"}},
	{"Horizon", 90, []string{"Rava", "MGL", "Che", "Sheck Wes", "Petre Ștefan", "Tyla", "Yeat"}},
	{"Club East", 200, []string{"Marko Glass & BVCOVIA", "Satra B.E.N.Z.", "Killa Fonic"}},
	{"North Stage", 200, []string{"Oscar", "Ian", "Puya"}},
	{"Sunrise", 200, []string{"YNY Sebi", "Deliric", "B.U.G. Mafia"}},
}

// spotify holds artist IDs checked against Spotify oEmbed. Artists without one get a search link.
var spotify = map[string]string{
	"Playboi Carti":          "699OTQXzgjhIYAHMy9RyPD",
	"Future":                 "1RyvyyTE3xzB2ZywiAwp0i",
	"Don Toliver":            "4Gso3d4CscCijv0lmajZWs",
	"Tyla":                   "3SozjO3Lat463tQICI9LcE",
	"Yeat":                   "3qiHUAX7zY4Qnjx8TNUzVx",
	"Quavo":                  "0VRj0yCOv2FXJNP47XQnx5",
	"Ski Mask the Slump God": "2rhFzFmezpnW82MNqEKVry",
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
	check(q.UpdateSite(ctx, database.UpdateSiteParams{Name: "Beach, Please!", Timezone: "Europe/Bucharest", MetresPerPx: 0.15}))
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
	const changeover = 15 * time.Minute
	// The fifth 90-minute set ends 12 minutes after start, so the first set-end wave appears during the demo.
	first := time.Now().Add(12*time.Minute - 4*(90*time.Minute+changeover) - 90*time.Minute).Truncate(time.Minute)
	for _, s := range lineup {
		at := first
		for _, artist := range s.artists {
			end := at.Add(time.Duration(s.minutes) * time.Minute)
			check(q.InsertPerformance(ctx, database.InsertPerformanceParams{ZoneID: stages[s.stage], Artist: artist, StartsAt: at, EndsAt: end, SpotifyArtistID: spotify[artist]}))
			at = end.Add(changeover)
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
