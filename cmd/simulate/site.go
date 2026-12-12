package main

import (
	"context"
	"encoding/json"

	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

func loadSite(ctx context.Context, sec *secrets) (*simulate.Scenario, error) {
	cfg, err := config.Load()
	if err != nil {
		return nil, err
	}
	pool, err := database.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	defer pool.Close()
	q := database.New(pool)
	site, err := q.GetSite(ctx)
	if err != nil {
		return nil, err
	}
	zones, err := q.ListZones(ctx)
	if err != nil {
		return nil, err
	}
	gateways, err := q.EngineGateways(ctx)
	if err != nil {
		return nil, err
	}
	s := &simulate.Scenario{WidthM: float64(site.Width) * site.MetresPerPx, HeightM: float64(site.Height) * site.MetresPerPx, Bracelets: len(sec.Bracelets), MeanDwellS: 50}
	for _, z := range zones {
		zone := simulate.Zone{Name: z.Name, Kind: z.Kind, Weight: 10}
		if z.Capacity != nil {
			zone.Weight = float64(*z.Capacity)
		}
		if err := json.Unmarshal(z.Polygon, &zone.Polygon); err != nil {
			return nil, err
		}
		s.Zones = append(s.Zones, zone)
	}
	for _, g := range gateways {
		if sec.Gateways[g.ID] == "" || g.XM == nil || g.YM == nil {
			continue
		}
		s.Gateways = append(s.Gateways, simulate.Gateway{ID: g.ID, X: *g.XM, Y: *g.YM, RSSI1m: g.Rssi1m, PathLossN: g.PathLossN})
	}
	return s, s.Validate()
}
