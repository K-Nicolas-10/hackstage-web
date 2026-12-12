package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"time"

	"github.com/bmardale/hackstage-web/internal/alerts"
	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/privacy"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

func seedHistory(ctx context.Context, scenario *simulate.Scenario, sec *secrets, hours int, seed uint64) error {
	if hours < 1 || hours > 24 {
		return errors.New("hours must be 1–24")
	}
	keys, err := sec.keys()
	if err != nil {
		return err
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	pool, err := database.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)
	if cfg.Mode != privacy.Demo {
		return errors.New("simulator writes require APP_MODE=DEMO and a dedicated database")
	}
	if err := privacy.Bind(ctx, q, cfg.Mode); err != nil {
		return err
	}
	ids := make([]int64, len(keys))
	for i, k := range keys {
		stored, err := q.GetBraceletKey(ctx, k.ID)
		if err != nil || !bytes.Equal(stored.Key, k.Key) {
			return fmt.Errorf("bracelet %d does not match the provisioned site", k.ID)
		}
		ids[i] = k.ID
	}
	zones, err := q.ListZones(ctx)
	if err != nil {
		return err
	}
	byName := map[string]int64{}
	for _, z := range zones {
		byName[z.Name] = z.ID
	}
	zoneIDs := make([]int64, len(scenario.Zones))
	for i, z := range scenario.Zones {
		zoneIDs[i] = byName[z.Name]
		if zoneIDs[i] == 0 {
			return fmt.Errorf("zone %q is not provisioned", z.Name)
		}
	}
	end := time.Now().UTC().Truncate(10 * time.Second)
	start := end.Add(-time.Duration(hours) * time.Hour)
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(8329241)"); err != nil {
		return err
	}
	overlap, err := q.HistoryOverlaps(ctx, database.HistoryOverlapsParams{Ids: ids, StartAt: start})
	if err != nil {
		return err
	}
	if overlap {
		return errors.New("simulated bracelets already have data in this interval")
	}
	slog.Info("seeding replay", "hours", hours, "seed", seed)
	active := map[int64]database.Alert{}
	err = generateHistory(scenario, keys, zoneIDs, start, end, seed, func(positions []database.InsertPositionsParams, visits []database.InsertVisitsParams) error {
		for rows := positions; len(rows) > 0; {
			at := rows[0].At
			counts := map[int64]uint32{}
			for len(rows) > 0 && rows[0].At.Equal(at) {
				if id := rows[0].ZoneID; id != nil {
					counts[*id]++
				}
				rows = rows[1:]
			}
			for _, zone := range zones {
				a := alerts.Update(active[zone.ID], zone, counts[zone.ID], at)
				if a.ClosedAt != nil {
					if err := q.RecordAlert(ctx, database.RecordAlertParams(a)); err != nil {
						return err
					}
					delete(active, zone.ID)
				} else if a.ZoneID != 0 {
					active[zone.ID] = a
				}
			}
		}
		if _, err := q.InsertPositions(ctx, positions); err != nil {
			return err
		}
		_, err := q.InsertVisits(ctx, visits)
		return err
	})
	if err != nil {
		return err
	}
	for _, a := range active {
		a.ClosedAt = &end
		if err := q.RecordAlert(ctx, database.RecordAlertParams(a)); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

type historyWriter func([]database.InsertPositionsParams, []database.InsertVisitsParams) error

func generateHistory(s *simulate.Scenario, keys []simulate.BraceletKey, zoneIDs []int64, start, end time.Time, seed uint64, write historyWriter) error {
	scenario := *s
	scenario.Zones = append([]simulate.Zone(nil), s.Zones...)
	var stages []int
	for i, z := range s.Zones {
		if z.Kind == "stage" {
			stages = append(stages, i)
		}
	}
	scenario.MeanDwellS = 180
	world := simulate.NewWorld(&scenario, rand.New(rand.NewPCG(seed, seed)), keys, beacon.RotationInterval)
	open := make([]database.InsertVisitsParams, len(keys))
	var positions []database.InsertPositionsParams
	var visits []database.InsertVisitsParams
	closeVisit := func(i int, at time.Time) {
		if open[i].ZoneID == 0 {
			return
		}
		open[i].LeftAt = &at
		visits = append(visits, open[i])
		open[i] = database.InsertVisitsParams{}
	}
	for at := start; at.Before(end); at = at.Add(10 * time.Second) {
		elapsed := at.Sub(start)
		if len(stages) > 0 && elapsed%(30*time.Minute) == 0 {
			favorite := stages[int(elapsed/(30*time.Minute))%len(stages)]
			for i, z := range s.Zones {
				scenario.Zones[i].Weight = z.Weight
				if i == favorite {
					scenario.Zones[i].Weight *= 12
				}
			}
		}
		fraction := float64(min(elapsed, end.Sub(at))) / float64(end.Sub(start))
		active := max(1, int(float64(len(keys))*min(1.0, 0.2+fraction*4)))
		for i, b := range world.Truth() {
			if i >= active {
				closeVisit(i, at)
				continue
			}
			p := database.InsertPositionsParams{BraceletID: b.ID, At: at, XM: b.X, YM: b.Y}
			var zone int64
			if b.Zone >= 0 {
				p.ZoneID = &zoneIDs[b.Zone]
				zone = *p.ZoneID
			}
			if open[i].ZoneID != zone {
				closeVisit(i, at)
				if zone != 0 {
					open[i] = database.InsertVisitsParams{BraceletID: b.ID, ZoneID: zone, EnteredAt: at}
				}
			}
			positions = append(positions, p)
		}
		if len(positions) >= 10000 {
			if err := write(positions, visits); err != nil {
				return err
			}
			positions = positions[:0]
			visits = visits[:0]
		}
		for range 5 {
			world.Step(2)
		}
	}
	for i := range open {
		closeVisit(i, end)
	}
	return write(positions, visits)
}
