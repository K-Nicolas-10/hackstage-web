package main

import (
	"context"

	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

func loadSite(ctx context.Context, sec *secrets) (*simulate.Scenario, []simulate.Set, error) {
	cfg, err := config.Load()
	if err != nil {
		return nil, nil, err
	}
	pool, err := database.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, nil, err
	}
	defer pool.Close()
	q := database.New(pool)
	s, sets, _, err := simulate.LoadSite(ctx, q, len(sec.Bracelets))
	if err != nil {
		return nil, nil, err
	}
	gateways, err := q.EngineGateways(ctx)
	if err != nil {
		return nil, nil, err
	}
	for _, g := range gateways {
		if sec.Gateways[g.ID] == "" || g.XM == nil || g.YM == nil {
			continue
		}
		s.Gateways = append(s.Gateways, simulate.Gateway{ID: g.ID, X: *g.XM, Y: *g.YM, RSSI1m: g.Rssi1m, PathLossN: g.PathLossN})
	}
	return s, sets, s.Validate()
}
