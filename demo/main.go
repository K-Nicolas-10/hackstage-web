package main

import (
	"context"
	"crypto/rand"
	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/site"
	"log"
	"os"
)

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
	log.Printf("Open http://%s/live • admin@demo.local or viewer@demo.local • password %s", os.Getenv("HTTP_ADDR"), pass)
}
