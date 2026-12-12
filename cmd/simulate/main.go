package main

import (
	"bytes"
	"cmp"
	"context"
	_ "embed"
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
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
	rpc "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/simulate"
)

//go:embed demo.json
var demoScenario []byte

const firmwareVersion = "sim-0.1.0"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	usage := errors.New("usage: simulate (provision|live) [flags]; run simulate COMMAND -h for flags")
	if len(args) == 0 {
		return usage
	}
	fs := flag.NewFlagSet(args[0], flag.ContinueOnError)
	scenarioPath := fs.String("scenario", "", "scenario JSON file (default: built-in demo)")
	tokensPath := fs.String("tokens", ".simulate-tokens.json", "gateway token file")
	switch args[0] {
	case "provision":
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		scenario, err := loadScenario(*scenarioPath)
		if err != nil {
			return err
		}
		return provision(ctx, scenario, *tokensPath)
	case "live":
		baseURL := fs.String("url", "http://"+cmp.Or(os.Getenv("HTTP_ADDR"), "localhost:8080"), "server base URL")
		bracelets := fs.Int("bracelets", 0, "override the scenario bracelet count")
		seed := fs.Uint64("seed", 0, "random seed (default: random)")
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
		tokens, err := readTokens(*tokensPath, scenario)
		if err != nil {
			return err
		}
		if *seed == 0 {
			*seed = rand.Uint64()
		}
		return live(ctx, scenario, tokens, strings.TrimSuffix(*baseURL, "/"), *seed)
	default:
		return usage
	}
}

func loadScenario(path string) (*simulate.Scenario, error) {
	if path == "" {
		return simulate.LoadScenario(bytes.NewReader(demoScenario))
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return simulate.LoadScenario(f)
}

// provision creates or updates the scenario gateways. It replaces their tokens, so a real gateway with the same ID stops working.
func provision(ctx context.Context, scenario *simulate.Scenario, tokensPath string) error {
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
	tokens := map[string]string{}
	for _, g := range scenario.Gateways {
		token, hash := auth.NewGatewayToken()
		err := q.ProvisionGateway(ctx, database.ProvisionGatewayParams{
			ID: g.ID, TokenHash: hash, XM: &g.X, YM: &g.Y, Rssi1m: g.RSSI1m, PathLossN: g.PathLossN,
		})
		if err != nil {
			return fmt.Errorf("provision %s: %w", g.ID, err)
		}
		tokens[g.ID] = token
	}
	data, err := json.MarshalIndent(tokens, "", "  ")
	if err != nil {
		return err
	}
	// Write tokens before the commit. A failed write then leaves the old tokens valid.
	if err := os.WriteFile(tokensPath, append(data, '\n'), 0o600); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "Provisioned %d gateways. Tokens are in %s.\n", len(tokens), tokensPath)
	return nil
}

func readTokens(path string, scenario *simulate.Scenario) (map[string]string, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("%s not found: run simulate provision first", path)
	}
	if err != nil {
		return nil, err
	}
	var tokens map[string]string
	if err := json.Unmarshal(data, &tokens); err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	for _, g := range scenario.Gateways {
		if tokens[g.ID] == "" {
			return nil, fmt.Errorf("no token for %s in %s: run simulate provision", g.ID, path)
		}
	}
	return tokens, nil
}

type stats struct {
	sent, dropped, sightings atomic.Int64
	lastErr                  atomic.Pointer[string]
}

func live(ctx context.Context, scenario *simulate.Scenario, tokens map[string]string, baseURL string, seed uint64) error {
	world := simulate.NewWorld(scenario, rand.New(rand.NewPCG(seed, seed)))
	client := &http.Client{Timeout: 900 * time.Millisecond}
	endpoint := baseURL + rpc.IngestServiceReportSightingsProcedure
	start := time.Now()
	var st stats
	slog.Info("simulating", "url", endpoint, "gateways", len(scenario.Gateways), "bracelets", scenario.Bracelets, "seed", seed)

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
		case <-tick.C:
			world.Step(1)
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
