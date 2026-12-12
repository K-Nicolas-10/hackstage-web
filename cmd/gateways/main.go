package main

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"regexp"
	"strconv"
	"text/tabwriter"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
)

const uniqueViolation = "23505"

var validID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,31}$`)

func main() {
	if err := run(context.Background(), os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	usage := errors.New("usage: gateways list | create ID [X Y] | place ID X Y | (rotate|delete) ID")
	if len(args) == 0 {
		return usage
	}
	action := args[0]
	var x, y *float64
	switch {
	case action == "list" && len(args) == 1:
	case (action == "rotate" || action == "delete") && len(args) == 2:
	case action == "create" && len(args) == 2:
	case (action == "create" || action == "place") && len(args) == 4:
		var err error
		if x, err = parseMetres(args[2]); err != nil {
			return err
		}
		if y, err = parseMetres(args[3]); err != nil {
			return err
		}
	default:
		return usage
	}
	if action != "list" && !validID.MatchString(args[1]) {
		return errors.New("invalid gateway ID: use 1–32 lowercase letters, digits, or dashes")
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
	q := database.New(pool)

	var n int64
	switch action {
	case "list":
		return list(ctx, q)
	case "create":
		token, hash := auth.NewGatewayToken()
		err := q.CreateGateway(ctx, database.CreateGatewayParams{ID: args[1], TokenHash: hash, XM: x, YM: y})
		if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok && pgErr.Code == uniqueViolation {
			return errors.New("gateway already exists")
		}
		if err != nil {
			return err
		}
		printToken(args[1], token)
		return nil
	case "rotate":
		token, hash := auth.NewGatewayToken()
		if n, err = q.SetGatewayToken(ctx, database.SetGatewayTokenParams{ID: args[1], TokenHash: hash}); err == nil && n == 1 {
			printToken(args[1], token)
		}
	case "place":
		n, err = q.PlaceGateway(ctx, database.PlaceGatewayParams{ID: args[1], XM: x, YM: y})
	case "delete":
		n, err = q.DeleteGateway(ctx, args[1])
	}
	if err != nil {
		return err
	}
	if n == 0 {
		return errors.New("gateway not found")
	}
	return nil
}

func parseMetres(s string) (*float64, error) {
	v, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsInf(v, 0) || math.IsNaN(v) || v < 0 {
		return nil, fmt.Errorf("invalid coordinate %q: want metres, 0 or more", s)
	}
	return &v, nil
}

func printToken(id, token string) {
	fmt.Fprintf(os.Stderr, "Token for %s. It is shown only once:\n", id)
	fmt.Println(token)
}

func list(ctx context.Context, q *database.Queries) error {
	rows, err := q.ListGateways(ctx)
	if err != nil {
		return err
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(w, "ID\tX_M\tY_M\tFIRMWARE\tLAST SEEN\tUPTIME")
	for _, g := range rows {
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\t%s\n", g.ID, orDash(g.XM, formatMetres), orDash(g.YM, formatMetres),
			orDash(g.FirmwareVersion, func(s string) string { return s }),
			orDash(g.LastSeenAt, func(t time.Time) string { return t.Local().Format(time.DateTime) }),
			orDash(g.LastUptimeMs, func(ms int64) string { return (time.Duration(ms) * time.Millisecond).Round(time.Second).String() }))
	}
	return w.Flush()
}

func formatMetres(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }

func orDash[T any](v *T, format func(T) string) string {
	if v == nil {
		return "-"
	}
	return format(*v)
}
