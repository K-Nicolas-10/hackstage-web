package site

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"strings"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	"github.com/bmardale/hackstage-web/internal/geo"
)

type Service struct {
	pool *pgxpool.Pool
	q    *database.Queries
}

func New(pool *pgxpool.Pool) *Service { return &Service{pool: pool, q: database.New(pool)} }

func invalid(msg string) error { return connect.NewError(connect.CodeInvalidArgument, msg) }
func result(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return connect.NewError(connect.CodeNotFound, "Record no longer exists")
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return connect.NewError(connect.CodeAlreadyExists, "Name or ID already in use")
		case "23514", "23503":
			return invalid("Check the ID, zone and field values")
		}
	}
	return connect.NewError(connect.CodeInternal, "Site database unavailable")
}
func changed(n int64, err error) error {
	if n == 0 && err == nil {
		err = pgx.ErrNoRows
	}
	return result(err)
}

func (s *Service) GetSite(ctx context.Context, _ *v1.GetSiteRequest) (*v1.GetSiteResponse, error) {
	site, err := s.q.GetSite(ctx)
	if err != nil {
		return nil, result(err)
	}
	zones, err := s.q.ListZones(ctx)
	if err != nil {
		return nil, result(err)
	}
	gateways, err := s.q.EngineGateways(ctx)
	if err != nil {
		return nil, result(err)
	}
	policy, err := s.q.GetPolicy(ctx)
	if err != nil {
		return nil, result(err)
	}
	demo, err := s.q.GetDemoSettings(ctx)
	if err != nil {
		return nil, result(err)
	}
	out := &v1.GetSiteResponse{EventMode: policy.Mode == "EVENT", Individuals: demo.Individuals, Name: site.Name, Timezone: site.Timezone, MetresPerPx: site.MetresPerPx, Width: site.Width, Height: site.Height, ImageVersion: site.ImageVersion}
	for _, z := range zones {
		var poly geo.Polygon
		if err := json.Unmarshal(z.Polygon, &poly); err != nil {
			return nil, result(err)
		}
		zone := &v1.Zone{Id: z.ID, Name: z.Name, Kind: z.Kind, Capacity: z.Capacity, Color: z.Color}
		for _, p := range poly {
			zone.Polygon = append(zone.Polygon, &v1.Point{X: p.X, Y: p.Y})
		}
		out.Zones = append(out.Zones, zone)
	}
	for _, g := range gateways {
		gateway := &v1.Gateway{Id: g.ID, ZoneId: g.ZoneID, Rssi_1M: g.Rssi1m, PathLossN: g.PathLossN}
		if g.XM != nil && g.YM != nil {
			gateway.Position = &v1.Point{X: *g.XM, Y: *g.YM}
		}
		out.Gateways = append(out.Gateways, gateway)
	}
	return out, nil
}

func (s *Service) UpdateSite(ctx context.Context, r *v1.UpdateSiteRequest) (*v1.UpdateSiteResponse, error) {
	name := strings.TrimSpace(r.Name)
	if name == "" || len(name) > 120 || !(r.MetresPerPx > 0 && r.MetresPerPx <= 10000) {
		return nil, invalid("Enter a site name and positive scale")
	}
	if _, err := time.LoadLocation(r.Timezone); err != nil || r.Timezone == "" {
		return nil, invalid("Use a valid time zone")
	}
	return &v1.UpdateSiteResponse{}, result(s.q.UpdateSite(ctx, database.UpdateSiteParams{Name: name, Timezone: r.Timezone, MetresPerPx: r.MetresPerPx}))
}

func validPoint(p *v1.Point) bool { return p != nil && p.X >= 0 && p.Y >= 0 && !math.IsInf(p.X+p.Y, 0) }
func (s *Service) SaveZone(ctx context.Context, r *v1.SaveZoneRequest) (*v1.SaveZoneResponse, error) {
	z := r.Zone
	if z == nil || strings.TrimSpace(z.Name) == "" || len(z.Name) > 80 || len(z.Polygon) < 3 || len(z.Polygon) > 1000 {
		return nil, invalid("Enter a zone name and 3–1000 points")
	}
	poly := make(geo.Polygon, len(z.Polygon))
	for i, p := range z.Polygon {
		if !validPoint(p) {
			return nil, invalid("Invalid zone coordinates")
		}
		poly[i] = geo.Point{X: p.X, Y: p.Y}
	}
	if !(poly.Area() > 0) {
		return nil, invalid("Draw a polygon with nonzero area")
	}
	data, err := json.Marshal(poly)
	if err != nil {
		return nil, invalid("Invalid polygon")
	}
	var id int64
	if z.Id == 0 {
		id, err = s.q.CreateZone(ctx, database.CreateZoneParams{Name: strings.TrimSpace(z.Name), Kind: z.Kind, Color: z.Color, Capacity: z.Capacity, Polygon: data})
	} else {
		id, err = s.q.UpdateZone(ctx, database.UpdateZoneParams{ID: z.Id, Name: strings.TrimSpace(z.Name), Kind: z.Kind, Color: z.Color, Capacity: z.Capacity, Polygon: data})
	}
	return &v1.SaveZoneResponse{Id: id}, result(err)
}

func (s *Service) DeleteZone(ctx context.Context, r *v1.DeleteZoneRequest) (*v1.DeleteZoneResponse, error) {
	return &v1.DeleteZoneResponse{}, changed(s.q.DeleteZone(ctx, r.Id))
}

func (s *Service) SaveGateway(ctx context.Context, r *v1.SaveGatewayRequest) (*v1.SaveGatewayResponse, error) {
	g := r.Gateway
	if g == nil || !validPoint(g.Position) || !(g.Rssi_1M < 0 && g.Rssi_1M >= -127 && g.PathLossN > 0 && g.PathLossN <= 10) {
		return nil, invalid("Check placement and calibration")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, result(err)
	}
	defer tx.Rollback(ctx)
	q := s.q.WithTx(tx)
	out := &v1.SaveGatewayResponse{}
	if r.Create {
		token, hash := auth.NewGatewayToken()
		if err := q.CreateGateway(ctx, database.CreateGatewayParams{ID: g.Id, TokenHash: hash}); err != nil {
			return nil, result(err)
		}
		out.Token = token
	}
	if err := changed(q.ConfigureGateway(ctx, database.ConfigureGatewayParams{ID: g.Id, XM: &g.Position.X, YM: &g.Position.Y, ZoneID: g.ZoneId, Rssi1m: g.Rssi_1M, PathLossN: g.PathLossN})); err != nil {
		return nil, err
	}
	return out, result(tx.Commit(ctx))
}

func (s *Service) RotateToken(ctx context.Context, r *v1.RotateTokenRequest) (*v1.RotateTokenResponse, error) {
	token, hash := auth.NewGatewayToken()
	return &v1.RotateTokenResponse{Token: token}, changed(s.q.SetGatewayToken(ctx, database.SetGatewayTokenParams{ID: r.Id, TokenHash: hash}))
}

func (s *Service) DeleteGateway(ctx context.Context, r *v1.DeleteGatewayRequest) (*v1.DeleteGatewayResponse, error) {
	return &v1.DeleteGatewayResponse{}, changed(s.q.DeleteGateway(ctx, r.Id))
}
