package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	"github.com/bmardale/hackstage-web/internal/geo"
)

const (
	// positionEvery thins stored positions to one per 2 s per bracelet, enough for replay.
	positionEvery = 2
	gatewayOnline = 15 * time.Second
)

// DB is satisfied by *pgxpool.Pool and pgx.Tx.
type DB interface {
	database.DBTX
	Begin(context.Context) (pgx.Tx, error)
}

type Publisher interface {
	Publish(*v1.WatchResponse)
}

// Engine owns the tracking state. Run one engine per database.
type Engine struct {
	event   *eventState
	db      DB
	pub     Publisher
	cfg     Config
	tracker *Tracker
	ticks   int
	samples []sample
}

func New(db DB, pub Publisher, cfg Config) *Engine {
	return &Engine{db: db, pub: pub, cfg: cfg, tracker: NewTracker(cfg)}
}

// Restore loads open visits after a restart. It closes visits of bracelets that are already lost.
func (e *Engine) Restore(ctx context.Context, now time.Time) error {
	q := database.New(e.db)
	if e.event != nil {
		return nil
	}
	visits, err := q.OpenZoneVisits(ctx)
	if err != nil {
		return err
	}
	for _, v := range visits {
		if v.LastSeenAt == nil || now.Sub(*v.LastSeenAt) >= e.cfg.LostAfter {
			leftAt := v.EnteredAt
			if v.LastSeenAt != nil {
				leftAt = *v.LastSeenAt
			}
			if err := q.CloseZoneVisit(ctx, database.CloseZoneVisitParams{BraceletID: v.BraceletID, LeftAt: leftAt}); err != nil {
				return err
			}
			continue
		}
		e.tracker.Restore(v.BraceletID, v.ZoneID, *v.LastSeenAt)
	}
	return nil
}

// Step advances the tracker to now. Run calls it every second.
func (e *Engine) Step(ctx context.Context, now time.Time) error {
	q := database.New(e.db)
	gatewayRows, err := q.EngineGateways(ctx)
	if err != nil {
		return err
	}
	zoneRows, err := q.ListZones(ctx)
	if err != nil {
		return err
	}
	site, err := siteFrom(gatewayRows, zoneRows)
	if err != nil {
		return err
	}
	if e.event != nil {
		return e.eventStep(ctx, now, site, gatewayRows, zoneRows)
	}
	rows, err := q.RecentSightings(ctx, now.Add(-e.cfg.Window))
	if err != nil {
		return err
	}
	sightings := make([]Sighting, len(rows))
	for i, r := range rows {
		sightings[i] = Sighting{GatewayID: r.GatewayID, BraceletID: r.BraceletID, RSSI: float64(r.RssiMean), SeenAt: r.SeenAt}
	}

	open, err := q.OpenAlerts(ctx)
	if err != nil {
		return err
	}
	res := e.tracker.Update(now, sightings, site)
	e.ticks++
	frame := snapshot(now, res, gatewayRows, zoneRows)
	changes := e.evaluate(now, zoneRows, res.Occupancy, open, frame)
	if err := e.persist(ctx, now, res, e.ticks%positionEvery == 0, changes); err != nil {
		return err
	}
	e.pub.Publish(frame)
	return nil
}

func (e *Engine) persist(ctx context.Context, now time.Time, res Result, withPositions bool, changes []database.Alert) error {
	if len(changes) == 0 && len(res.Left) == 0 && len(res.Entered) == 0 && (!withPositions || len(res.Estimates) == 0) {
		return nil
	}
	tx, err := e.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)
	for _, a := range changes {
		if err := q.RecordAlert(ctx, database.RecordAlertParams(a)); err != nil {
			return err
		}
	}
	for _, v := range res.Left {
		if err := q.CloseZoneVisit(ctx, database.CloseZoneVisitParams{BraceletID: v.BraceletID, LeftAt: v.At}); err != nil {
			return err
		}
	}
	for _, v := range res.Entered {
		if err := q.OpenZoneVisit(ctx, database.OpenZoneVisitParams{BraceletID: v.BraceletID, ZoneID: v.ZoneID, EnteredAt: v.At}); err != nil {
			return err
		}
	}
	if withPositions && len(res.Estimates) > 0 {
		positions := make([]database.InsertPositionsParams, len(res.Estimates))
		for i, est := range res.Estimates {
			var zone *int64
			if est.ZoneID != 0 {
				zone = &est.ZoneID
			}
			positions[i] = database.InsertPositionsParams{
				BraceletID: est.BraceletID, At: now, XM: est.Position.X, YM: est.Position.Y, RadiusM: est.RadiusM, ZoneID: zone,
			}
		}
		if _, err := q.InsertPositions(ctx, positions); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// Run restores state, then steps every second until ctx ends. It logs errors and keeps going.
func (e *Engine) Run(ctx context.Context) {
	for {
		err := e.Restore(ctx, time.Now())
		if err == nil {
			break
		}
		slog.ErrorContext(ctx, "restore engine state", "error", err)
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-tick.C:
			if err := e.Step(ctx, now); err != nil && ctx.Err() == nil {
				slog.ErrorContext(ctx, "engine step", "error", err)
			}
		}
	}
}

func siteFrom(gatewayRows []database.EngineGatewaysRow, zoneRows []database.Zone) (*Site, error) {
	gateways := make([]Gateway, len(gatewayRows))
	for i, g := range gatewayRows {
		gateways[i] = Gateway{ID: g.ID, RSSI1m: g.Rssi1m, PathLossN: g.PathLossN}
		if g.XM != nil && g.YM != nil {
			gateways[i].Position = &geo.Point{X: *g.XM, Y: *g.YM}
		}
		if g.ZoneID != nil {
			gateways[i].ZoneID = *g.ZoneID
		}
	}
	zones := make([]Zone, len(zoneRows))
	for i, z := range zoneRows {
		zones[i].ID = z.ID
		if err := json.Unmarshal(z.Polygon, &zones[i].Polygon); err != nil {
			return nil, fmt.Errorf("zone %d polygon: %w", z.ID, err)
		}
	}
	return NewSite(gateways, zones), nil
}

func snapshot(now time.Time, res Result, gatewayRows []database.EngineGatewaysRow, zoneRows []database.Zone) *v1.WatchResponse {
	out := &v1.WatchResponse{At: timestamppb.New(now)}
	for _, est := range res.Estimates {
		out.Bracelets = append(out.Bracelets, &v1.BraceletDot{
			BraceletId: est.BraceletID, XM: est.Position.X, YM: est.Position.Y, RadiusM: est.RadiusM, ZoneId: est.ZoneID,
		})
	}
	for _, z := range zoneRows {
		out.Zones = append(out.Zones, &v1.ZoneOccupancy{ZoneId: z.ID, Count: res.Occupancy[z.ID]})
	}
	for _, g := range gatewayRows {
		health := &v1.GatewayHealth{GatewayId: g.ID}
		if g.LastSeenAt != nil {
			health.LastSeenAt = timestamppb.New(*g.LastSeenAt)
			health.Online = now.Sub(*g.LastSeenAt) < gatewayOnline
		}
		if g.FirmwareVersion != nil {
			health.FirmwareVersion = *g.FirmwareVersion
		}
		if g.LastUptimeMs != nil {
			health.UptimeMs = uint64(*g.LastUptimeMs)
		}
		out.Gateways = append(out.Gateways, health)
	}
	return out
}
