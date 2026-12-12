package main

import (
	"context"
	"encoding/json"
	"time"

	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

// stageBoost multiplies the weight of a stage while a set plays. Crowds gather for sets and leave at changeovers.
const stageBoost = 3

// set is a performance on the stage with zone index zone.
type set struct {
	zone       int
	start, end time.Time
}

// followLineup sets each zone weight to its base, boosted for stages with a set playing at now.
func followLineup(s *simulate.Scenario, base []float64, sets []set, now time.Time) {
	for i := range s.Zones {
		s.Zones[i].Weight = base[i]
	}
	for _, p := range sets {
		if !now.Before(p.start) && now.Before(p.end) {
			s.Zones[p.zone].Weight = base[p.zone] * stageBoost
		}
	}
}

func loadSite(ctx context.Context, sec *secrets) (*simulate.Scenario, []set, error) {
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
	site, err := q.GetSite(ctx)
	if err != nil {
		return nil, nil, err
	}
	zones, err := q.ListZones(ctx)
	if err != nil {
		return nil, nil, err
	}
	gateways, err := q.EngineGateways(ctx)
	if err != nil {
		return nil, nil, err
	}
	performances, err := q.ListPerformances(ctx)
	if err != nil {
		return nil, nil, err
	}
	s := &simulate.Scenario{WidthM: float64(site.Width) * site.MetresPerPx, HeightM: float64(site.Height) * site.MetresPerPx, Bracelets: len(sec.Bracelets), MeanDwellS: 50}
	index := map[int64]int{}
	for i, z := range zones {
		index[z.ID] = i
		zone := simulate.Zone{Name: z.Name, Kind: z.Kind, Weight: 10}
		if z.Capacity != nil {
			zone.Weight = float64(*z.Capacity)
		}
		if err := json.Unmarshal(z.Polygon, &zone.Polygon); err != nil {
			return nil, nil, err
		}
		s.Zones = append(s.Zones, zone)
	}
	for _, g := range gateways {
		if sec.Gateways[g.ID] == "" || g.XM == nil || g.YM == nil {
			continue
		}
		s.Gateways = append(s.Gateways, simulate.Gateway{ID: g.ID, X: *g.XM, Y: *g.YM, RSSI1m: g.Rssi1m, PathLossN: g.PathLossN})
	}
	var sets []set
	for _, p := range performances {
		sets = append(sets, set{zone: index[p.ZoneID], start: p.StartsAt, end: p.EndsAt})
	}
	return s, sets, s.Validate()
}
