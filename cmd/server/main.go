package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"connectrpc.com/connect/v2"
	"connectrpc.com/connect/v2/connecthttp"

	"github.com/bmardale/hackstage-web/internal/analytics"
	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/demo"
	"github.com/bmardale/hackstage-web/internal/engine"
	"github.com/bmardale/hackstage-web/internal/gen/hackstage/v1/hackstagev1connect"
	"github.com/bmardale/hackstage-web/internal/history"
	"github.com/bmardale/hackstage-web/internal/ingest"
	"github.com/bmardale/hackstage-web/internal/live"
	"github.com/bmardale/hackstage-web/internal/ping"
	"github.com/bmardale/hackstage-web/internal/privacy"
	"github.com/bmardale/hackstage-web/internal/site"
	"github.com/bmardale/hackstage-web/internal/wrapped"
	"github.com/bmardale/hackstage-web/web"
)

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.LogLevel}))
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	queries := database.New(pool)

	if err := privacy.Bind(ctx, queries, cfg.Mode); err != nil {
		return err
	}
	authentication := auth.NewService(queries)
	rpc := connect.NewServer(authentication.Intercept)
	hackstagev1connect.RegisterAuthServiceHandler(rpc, authentication)
	hackstagev1connect.RegisterPingServiceHandler(rpc, ping.NewService(queries))
	var event *privacy.Event
	if cfg.Mode == privacy.EventMode {
		event = privacy.New(pool)
		if err := event.Cleanup(ctx); err != nil {
			return err
		}
		go event.Run(ctx)
		hackstagev1connect.RegisterPrivacyServiceHandler(rpc, event)
	}
	resolver := ingest.NewResolver(queries)
	if err := resolver.Refresh(ctx); err != nil {
		return fmt.Errorf("load bracelet keys: %w", err)
	}
	go resolver.Run(ctx, 30*time.Second)
	hub := live.NewHub()
	var ingestion *ingest.Service
	if event != nil {
		ingestion = ingest.NewEventService(pool, resolver, event)
		go engine.NewEvent(pool, hub, event).Run(ctx)
	} else {
		ingestion = ingest.NewService(pool, resolver)
		go engine.New(pool, hub, engine.DefaultConfig()).Run(ctx)
	}
	hackstagev1connect.RegisterIngestServiceHandler(rpc, ingestion)
	demoSettings := demo.New(pool, ingestion, resolver, event != nil)
	go demoSettings.Run(ctx)
	hackstagev1connect.RegisterDemoServiceHandler(rpc, demoSettings)
	hackstagev1connect.RegisterLiveServiceHandler(rpc, live.NewService(hub))

	hackstagev1connect.RegisterAnalyticsServiceHandler(rpc, analytics.New(pool, event != nil))
	hackstagev1connect.RegisterHistoryServiceHandler(rpc, history.New(queries, event != nil))
	recaps := wrapped.New(pool, event != nil)
	hackstagev1connect.RegisterLineupServiceHandler(rpc, recaps)
	hackstagev1connect.RegisterWrappedServiceHandler(rpc, recaps)
	venue := site.New(pool)
	hackstagev1connect.RegisterSiteServiceHandler(rpc, venue)
	mux := http.NewServeMux()
	mux.HandleFunc("/map/image", venue.MapHandler(authentication))
	mux.HandleFunc("GET /qr/{code}", wrapped.QRHandler)
	mux.Handle("/", web.Handler())
	connecthttp.Mount(mux, rpc)

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           http.NewCrossOriginProtection().Handler(mux),
		ReadHeaderTimeout: cfg.ReadHeaderTimeout,
		IdleTimeout:       cfg.IdleTimeout,
		ErrorLog:          slog.NewLogLogger(logger.Handler(), slog.LevelError),
	}

	serveErr := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", cfg.HTTPAddr)
		serveErr <- srv.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		return fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}

	logger.Info("shutting down")
	hub.Close()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("serve: %w", err)
	}
	return nil
}
