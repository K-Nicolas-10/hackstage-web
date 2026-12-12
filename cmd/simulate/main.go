package main

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"google.golang.org/protobuf/encoding/protojson"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/privacy"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

const firmwareVersion = "sim-0.1.0"

var zoneColors = map[string]string{
	"stage": "#d1495b", "bar": "#edae49", "food": "#66a182",
	"camping": "#00798c", "entrance": "#30638e", "other": "#8d99ae",
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	usage := errors.New("usage: simulate (provision|live|seed) [flags]; run simulate COMMAND -h for flags")
	if len(args) == 0 {
		return usage
	}
	fs := flag.NewFlagSet(args[0], flag.ContinueOnError)
	scenarioPath := fs.String("scenario", "", "scenario JSON file (default: built-in demo)")
	secretsPath := fs.String("secrets", ".simulate-secrets.json", "file with gateway tokens and bracelet keys")
	switch args[0] {
	case "provision":
		bracelets := fs.Int("bracelets", 0, "override the scenario bracelet count")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		scenario, err := loadScenario(*scenarioPath)
		if err != nil {
			return err
		}
		if *bracelets != 0 {
			scenario.Bracelets = *bracelets
			if err := scenario.Validate(); err != nil {
				return err
			}
		}
		return provision(ctx, scenario, *secretsPath)
	case "live", "seed":
		hours := 8
		if args[0] == "seed" {
			fs.IntVar(&hours, "hours", 8, "hours of history to generate (1–24)")
		}
		useSite := fs.Bool("site", false, "load the map, zones and provisioned gateways from PostgreSQL")
		baseURL := fs.String("url", "http://"+cmp.Or(os.Getenv("HTTP_ADDR"), "localhost:8080"), "server base URL")
		rotate := fs.Duration("rotate", beacon.RotationInterval, "tag rotation interval")
		seed := fs.Uint64("seed", 0, "random seed (default: random)")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *rotate < time.Second {
			return errors.New("-rotate must be at least 1s")
		}
		scenario, err := loadScenario(*scenarioPath)
		if err != nil {
			return err
		}
		sec, err := readSecrets(*secretsPath)
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%s not found: run simulate provision first", *secretsPath)
		}
		if err != nil {
			return err
		}
		var sets []set
		if *useSite {
			scenario, sets, err = loadSite(ctx, sec)
			if err != nil {
				return err
			}
		}
		if err := sec.check(scenario, *secretsPath); err != nil {
			return err
		}
		if *seed == 0 {
			*seed = rand.Uint64()
		}
		if args[0] == "seed" {
			return seedHistory(ctx, scenario, sec, hours, *seed)
		}
		return live(ctx, scenario, sets, sec, *secretsPath, strings.TrimSuffix(*baseURL, "/"), *rotate, *seed)
	default:
		return usage
	}
}

func loadScenario(path string) (*simulate.Scenario, error) {
	if path == "" {
		return simulate.Demo(), nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return simulate.LoadScenario(f)
}

// provision creates or updates the scenario gateways and bracelets.
// It replaces gateway tokens, so a real gateway with the same ID stops working.
// It rekeys the bracelets of an earlier provision instead of creating new ones.
func provision(ctx context.Context, scenario *simulate.Scenario, secretsPath string) error {
	previous, err := readSecrets(secretsPath)
	if errors.Is(err, os.ErrNotExist) {
		previous = &secrets{}
	} else if err != nil {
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

	zoneIDs := make([]int64, len(scenario.Zones))
	for i, z := range scenario.Zones {
		polygon, err := json.Marshal(z.Polygon)
		if err != nil {
			return err
		}
		var capacity *int32
		if z.Capacity > 0 {
			c := int32(z.Capacity)
			capacity = &c
		}
		zoneIDs[i], err = q.UpsertZone(ctx, database.UpsertZoneParams{
			Name: z.Name, Kind: z.Kind, Color: zoneColors[z.Kind], Polygon: polygon, Capacity: capacity,
		})
		if err != nil {
			return fmt.Errorf("zone %s: %w", z.Name, err)
		}
	}

	sec := &secrets{Gateways: map[string]string{}}
	for i, g := range scenario.Gateways {
		token, hash := auth.NewGatewayToken()
		err := q.ProvisionGateway(ctx, database.ProvisionGatewayParams{
			ID: g.ID, TokenHash: hash, XM: &g.X, YM: &g.Y, Rssi1m: g.RSSI1m, PathLossN: g.PathLossN,
		})
		if err != nil {
			return fmt.Errorf("provision %s: %w", g.ID, err)
		}
		if err := q.SetGatewayZone(ctx, database.SetGatewayZoneParams{ID: g.ID, ZoneID: &zoneIDs[scenario.GatewayZone(i)]}); err != nil {
			return err
		}
		sec.Gateways[g.ID] = token
	}
	keys := make([]simulate.BraceletKey, scenario.Bracelets)
	for i := range keys {
		key := beacon.NewKey()
		var id int64
		if i < len(previous.Bracelets) {
			id = previous.Bracelets[i].ID
			if n, err := q.RekeyBracelet(ctx, database.RekeyBraceletParams{ID: id, Key: key}); err != nil {
				return err
			} else if n == 0 {
				id = 0
			}
		}
		if id == 0 {
			if id, err = q.CreateBracelet(ctx, key); err != nil {
				return err
			}
		}
		keys[i] = simulate.BraceletKey{ID: id, Key: key}
	}
	sec.setKeys(keys)
	// Write secrets before the commit. A failed write then leaves the old tokens and keys valid.
	if err := sec.write(secretsPath); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "Provisioned %d zones, %d gateways, and %d bracelets. Secrets are in %s.\n",
		len(zoneIDs), len(sec.Gateways), len(keys), secretsPath)
	return nil
}

type stats struct {
	sent, dropped, sightings atomic.Int64
	lastErr                  atomic.Pointer[string]
}

func live(ctx context.Context, scenario *simulate.Scenario, sets []set, sec *secrets, secretsPath, baseURL string, rotate time.Duration, seed uint64) error {
	keys, err := sec.keys()
	if err != nil {
		return err
	}
	// Follow the firmware rule: jump the counter at boot and save it, then save every beacon.BootJump rotations.
	for i := range keys {
		keys[i].Counter += beacon.BootJump
	}
	saved := keys
	sec.setKeys(saved)
	if err := sec.write(secretsPath); err != nil {
		return err
	}
	tokens := sec.Gateways
	base := make([]float64, len(scenario.Zones))
	for i, z := range scenario.Zones {
		base[i] = z.Weight
	}
	world := simulate.NewWorld(scenario, rand.New(rand.NewPCG(seed, seed)), keys, rotate)
	client := &http.Client{Timeout: 900 * time.Millisecond}
	endpoint := baseURL + rpc.IngestServiceReportSightingsProcedure
	start := time.Now()
	var st stats
	slog.Info("simulating", "url", endpoint, "gateways", len(scenario.Gateways), "bracelets", len(keys), "rotate", rotate, "seed", seed)

	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	report := time.NewTicker(10 * time.Second)
	defer report.Stop()
	var wg sync.WaitGroup
	defer wg.Wait()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-report.C:
			attrs := []any{"sent", st.sent.Swap(0), "dropped", st.dropped.Swap(0), "sightings", st.sightings.Swap(0)}
			if err := st.lastErr.Swap(nil); err != nil {
				attrs = append(attrs, "last_error", *err)
			}
			slog.Info("last 10s", attrs...)
		case now := <-tick.C:
			followLineup(scenario, base, sets, now)
			world.Step(1)
			if current := world.Keys(); dueForSave(saved, current) {
				saved = current
				sec.setKeys(saved)
				if err := sec.write(secretsPath); err != nil {
					return err
				}
			}
			uptime := uint64(time.Since(start).Milliseconds())
			for _, g := range scenario.Gateways {
				req := &v1.ReportSightingsRequest{FirmwareVersion: firmwareVersion, UptimeMs: uptime, Sightings: world.Sightings(g)}
				wg.Go(func() {
					err := send(ctx, client, endpoint, tokens[g.ID], req)
					if err != nil {
						err = send(ctx, client, endpoint, tokens[g.ID], req)
					}
					if err != nil {
						st.dropped.Add(1)
						msg := fmt.Sprintf("%s: %v", g.ID, err)
						st.lastErr.Store(&msg)
						return
					}
					st.sent.Add(1)
					st.sightings.Add(int64(len(req.Sightings)))
				})
			}
		}
	}
}

func dueForSave(saved, current []simulate.BraceletKey) bool {
	for i := range current {
		if current[i].Counter-saved[i].Counter >= beacon.BootJump {
			return true
		}
	}
	return false
}

func send(ctx context.Context, client *http.Client, endpoint, token string, req *v1.ReportSightingsRequest) error {
	body, err := protojson.Marshal(req)
	if err != nil {
		return err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+token)
	resp, err := client.Do(httpReq)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("%s: %s", resp.Status, bytes.TrimSpace(msg))
	}
	return nil
}
