// Package demo holds the admin settings for benches and pitches: individual view, Beach, Please! seed and simulation.
package demo

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"sync"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/beachplease"
	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/geo"
	"github.com/bmardale/hackstage-web/internal/ingest"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

var _ rpc.DemoServiceHandler = (*Service)(nil)

const (
	defaultBracelets = 60
	// rotate matches the firmware tag rotation of 15 minutes.
	rotate          = 15 * time.Minute
	firmwareVersion = "sim-inprocess"
)

type Service struct {
	pool     *pgxpool.Pool
	ingest   *ingest.Service
	resolver *ingest.Resolver
	event    bool

	// mu orders toggles. Run holds the root context for runners that outlive the request.
	mu     sync.Mutex
	root   context.Context
	cancel context.CancelFunc
	done   chan struct{}
}

func New(pool *pgxpool.Pool, ingestService *ingest.Service, resolver *ingest.Resolver, event bool) *Service {
	return &Service{pool: pool, ingest: ingestService, resolver: resolver, event: event}
}

// Run resumes a simulation that was on before a restart, then waits for ctx.
func (s *Service) Run(ctx context.Context) {
	s.mu.Lock()
	s.root = ctx
	settings, err := database.New(s.pool).GetDemoSettings(ctx)
	if err == nil && settings.Simulation {
		err = s.start(ctx)
	}
	s.mu.Unlock()
	if err != nil {
		slog.ErrorContext(ctx, "resume simulation", "error", err)
	}
	<-ctx.Done()
	s.mu.Lock()
	s.stop()
	s.mu.Unlock()
}

func (s *Service) GetDemoSettings(ctx context.Context, _ *v1.GetDemoSettingsRequest) (*v1.GetDemoSettingsResponse, error) {
	settings, err := s.settings(ctx)
	if err != nil {
		return nil, err
	}
	return &v1.GetDemoSettingsResponse{Settings: settings}, nil
}

func (s *Service) SetIndividuals(ctx context.Context, r *v1.SetIndividualsRequest) (*v1.SetIndividualsResponse, error) {
	if err := database.New(s.pool).SetDemoIndividuals(ctx, r.Enabled); err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot save the setting")
	}
	settings, err := s.settings(ctx)
	if err != nil {
		return nil, err
	}
	return &v1.SetIndividualsResponse{Settings: settings}, nil
}

func (s *Service) SetSimulation(ctx context.Context, r *v1.SetSimulationRequest) (*v1.SetSimulationResponse, error) {
	n := int(r.Bracelets)
	if n == 0 {
		n = defaultBracelets
	}
	if n < 1 || n > simulate.MaxBracelets {
		return nil, connect.NewError(connect.CodeInvalidArgument, fmt.Sprintf("Use 1 to %d bracelets", simulate.MaxBracelets))
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.root == nil {
		return nil, connect.NewError(connect.CodeUnavailable, "Server is starting")
	}
	s.stop()
	var err error
	if r.Enabled {
		err = s.enable(ctx, n)
	} else {
		err = s.disable(ctx)
	}
	if err != nil {
		var ce *connect.Error
		if errors.As(err, &ce) {
			return nil, ce
		}
		slog.ErrorContext(ctx, "toggle simulation", "error", err)
		return nil, connect.NewError(connect.CodeInternal, "Cannot change the simulation")
	}
	settings, err := s.settings(ctx)
	if err != nil {
		return nil, err
	}
	return &v1.SetSimulationResponse{Settings: settings}, nil
}

func (s *Service) SeedBeachPlease(ctx context.Context, _ *v1.SeedBeachPleaseRequest) (*v1.SeedBeachPleaseResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	running := s.cancel != nil
	s.stop()
	var res beachplease.Result
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := database.New(tx)
		if err := clearSimulation(ctx, q); err != nil {
			return err
		}
		var err error
		res, err = beachplease.Seed(ctx, q, time.Now())
		return err
	})
	if err != nil {
		slog.ErrorContext(ctx, "seed beach please", "error", err)
		return nil, connect.NewError(connect.CodeInternal, "Cannot seed Beach, Please!")
	}
	if running {
		if err := s.enable(ctx, defaultBracelets); err != nil {
			slog.ErrorContext(ctx, "restart simulation", "error", err)
		}
	} else if err := s.resolver.Refresh(ctx); err != nil {
		slog.ErrorContext(ctx, "refresh keys", "error", err)
	}
	return &v1.SeedBeachPleaseResponse{Zones: int32(res.Zones), Performances: int32(res.Performances), GatewayId: res.GatewayID, GatewayToken: res.GatewayToken}, nil
}

func (s *Service) settings(ctx context.Context) (*v1.DemoSettings, error) {
	q := database.New(s.pool)
	row, err := q.GetDemoSettings(ctx)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load demo settings")
	}
	bracelets, err := q.SimulatedBracelets(ctx)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load demo settings")
	}
	return &v1.DemoSettings{Individuals: row.Individuals, Simulation: row.Simulation, SimulatedBracelets: int32(len(bracelets))}, nil
}

// enable replaces virtual bracelets and gateways, then starts the runner. Callers hold mu.
func (s *Service) enable(ctx context.Context, n int) error {
	if s.event {
		policy, err := database.New(s.pool).GetPolicy(ctx)
		if err != nil {
			return err
		}
		if policy.Retired || policy.EndsAt == nil || !policy.EndsAt.After(time.Now()) {
			return connect.NewError(connect.CodeFailedPrecondition, "Schedule the event end under Bracelet handout first")
		}
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := database.New(tx)
		if err := clearSimulation(ctx, q); err != nil {
			return err
		}
		scenario, _, zoneIDs, err := simulate.LoadSite(ctx, q, n)
		if err != nil {
			return err
		}
		if len(zoneIDs) == 0 || scenario.WidthM <= 0 {
			return connect.NewError(connect.CodeFailedPrecondition, "Upload a map and draw zones first, or seed Beach, Please!")
		}
		for i, z := range scenario.Zones {
			c := centre(z.Polygon)
			_, hash := auth.NewGatewayToken()
			err := q.ProvisionSimulatedGateway(ctx, database.ProvisionSimulatedGatewayParams{
				ID: fmt.Sprintf("sim-%d", i+1), TokenHash: hash, XM: &c.X, YM: &c.Y, ZoneID: &zoneIDs[i],
			})
			if err != nil {
				return err
			}
		}
		for range n {
			if _, err := q.CreateSimulatedBracelet(ctx, database.CreateSimulatedBraceletParams{Key: beacon.NewKey(), Participation: "crowd"}); err != nil {
				return err
			}
		}
		return q.SetDemoSimulation(ctx, true)
	})
	if err != nil {
		return err
	}
	return s.start(ctx)
}

func (s *Service) disable(ctx context.Context) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := database.New(tx)
		if err := clearSimulation(ctx, q); err != nil {
			return err
		}
		return q.SetDemoSimulation(ctx, false)
	})
	if err != nil {
		return err
	}
	return s.resolver.Refresh(ctx)
}

func clearSimulation(ctx context.Context, q *database.Queries) error {
	if err := q.DeleteSimulatedBracelets(ctx); err != nil {
		return err
	}
	return q.DeleteSimulatedGateways(ctx)
}

// start loads virtual devices from the database and runs them until stop. Callers hold mu.
func (s *Service) start(ctx context.Context) error {
	q := database.New(s.pool)
	rows, err := q.SimulatedBracelets(ctx)
	if err != nil {
		return err
	}
	gateways, err := q.SimulatedGateways(ctx)
	if err != nil {
		return err
	}
	scenario, sets, _, err := simulate.LoadSite(ctx, q, max(len(rows), 1))
	if err != nil {
		return err
	}
	for _, g := range gateways {
		if g.XM != nil && g.YM != nil {
			scenario.Gateways = append(scenario.Gateways, simulate.Gateway{ID: g.ID, X: *g.XM, Y: *g.YM, RSSI1m: g.Rssi1m, PathLossN: g.PathLossN})
		}
	}
	if len(rows) == 0 || scenario.Validate() != nil {
		return connect.NewError(connect.CodeFailedPrecondition, "Simulation has no valid site. Toggle it off and on again")
	}
	// Follow the firmware rule: jump the counter at boot and save it before sending.
	keys := make([]simulate.BraceletKey, len(rows))
	for i, r := range rows {
		keys[i] = simulate.BraceletKey{ID: r.ID, Key: r.Key, Counter: uint32(r.Counter) + beacon.BootJump}
		if err := q.SaveSimulatedCounter(ctx, database.SaveSimulatedCounterParams{ID: r.ID, Counter: int64(keys[i].Counter)}); err != nil {
			return err
		}
	}
	if err := s.resolver.Refresh(ctx); err != nil {
		return err
	}
	runCtx, cancel := context.WithCancel(s.root)
	s.cancel, s.done = cancel, make(chan struct{})
	go s.run(runCtx, scenario, sets, keys, s.done)
	slog.InfoContext(ctx, "simulation started", "bracelets", len(keys), "gateways", len(scenario.Gateways))
	return nil
}

// stop waits for the runner to exit. Callers hold mu.
func (s *Service) stop() {
	if s.cancel == nil {
		return
	}
	s.cancel()
	<-s.done
	s.cancel, s.done = nil, nil
}

func (s *Service) run(ctx context.Context, scenario *simulate.Scenario, sets []simulate.Set, keys []simulate.BraceletKey, done chan struct{}) {
	defer close(done)
	base := make([]float64, len(scenario.Zones))
	for i, z := range scenario.Zones {
		base[i] = z.Weight
	}
	seed := rand.Uint64()
	world := simulate.NewWorld(scenario, rand.New(rand.NewPCG(seed, seed)), keys, rotate)
	start := time.Now()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	defer s.saveCounters(world)
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-tick.C:
			simulate.FollowLineup(scenario, base, sets, now)
			world.Step(1)
			uptime := uint64(time.Since(start).Milliseconds())
			for _, g := range scenario.Gateways {
				req := &v1.ReportSightingsRequest{FirmwareVersion: firmwareVersion, UptimeMs: uptime, Sightings: world.Sightings(g)}
				if err := s.ingest.Inject(ctx, g.ID, req); err != nil && ctx.Err() == nil {
					slog.WarnContext(ctx, "simulated report", "gateway", g.ID, "error", err)
				}
			}
		}
	}
}

func (s *Service) saveCounters(world *simulate.World) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	q := database.New(s.pool)
	for _, k := range world.Keys() {
		if err := q.SaveSimulatedCounter(ctx, database.SaveSimulatedCounterParams{ID: k.ID, Counter: int64(k.Counter)}); err != nil {
			slog.WarnContext(ctx, "save simulated counter", "error", err)
			return
		}
	}
}

// centre returns the vertex mean. It stays inside the convex zones the demo uses.
func centre(p geo.Polygon) geo.Point {
	var c geo.Point
	for _, v := range p {
		c.X += v.X
		c.Y += v.Y
	}
	c.X /= float64(len(p))
	c.Y /= float64(len(p))
	return c
}
