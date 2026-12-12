package main

import (
	"context"
	"crypto/rand"
	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/beachplease"
	"github.com/bmardale/hackstage-web/internal/database"
	"log"
	"os"
	"strings"
	"time"

	"github.com/bmardale/hackstage-web/internal/wrapped"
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
	pass := rand.Text()[:14]
	hash, err := auth.HashPassword([]byte(pass))
	check(err)
	for _, role := range []string{"admin", "viewer"} {
		check(q.CreateAccount(ctx, database.CreateAccountParams{Email: role + "@demo.local", Role: role, PasswordHash: hash}))
	}
	_, err = beachplease.SeedSite(ctx, q, time.Now())
	check(err)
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
