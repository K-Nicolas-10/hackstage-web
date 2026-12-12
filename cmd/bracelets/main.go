package main

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"text/tabwriter"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/bmardale/hackstage-web/internal/beacon"
	"github.com/bmardale/hackstage-web/internal/config"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/privacy"
)

const maxCreate = 10_000

func main() {
	if err := run(context.Background(), os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	usage := errors.New("usage: bracelets list | import | create COUNT | rekey ID | advert ID [COUNTER [BATTERY]]")
	if len(args) == 0 {
		return usage
	}
	var n int64
	switch {
	case (args[0] == "list" || args[0] == "import") && len(args) == 1:
	case (args[0] == "create" || args[0] == "rekey") && len(args) == 2:
		var err error
		n, err = strconv.ParseInt(args[1], 10, 64)
		if err != nil || n < 1 || (args[0] == "create" && n > maxCreate) {
			return usage
		}
	case args[0] == "advert" && len(args) >= 2 && len(args) <= 4:
		var err error
		if n, err = strconv.ParseInt(args[1], 10, 64); err != nil {
			return usage
		}
	default:
		return usage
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
	switch args[0] {
	case "list":
		return list(ctx, database.New(pool))
	case "advert":
		return advert(ctx, database.New(pool), n, args[2:])
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := database.New(tx)
	if err := privacy.Bind(ctx, q, privacy.EventMode); err != nil {
		return err
	}
	policy, err := q.LockPolicy(ctx)
	if err != nil {
		return err
	}
	if policy.Retired || policy.EndsAt != nil && !policy.EndsAt.After(time.Now()) {
		return errors.New("event ended")
	}
	switch args[0] {
	case "import":
		ids, err := stage(ctx, q, os.Stdin)
		if err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		fmt.Println("line,id")
		for i, id := range ids {
			fmt.Printf("%d,%d\n", i+1, id)
		}
		return nil
	case "create":
		lines := []string{"id,key"}
		for range n {
			key := beacon.NewKey()
			id, err := q.CreateBracelet(ctx, key)
			if err != nil {
				return err
			}
			lines = append(lines, fmt.Sprintf("%d,%x", id, key))
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		printKeys(lines)
		return nil
	default:
		key := beacon.NewKey()
		rows, err := q.RekeyBracelet(ctx, database.RekeyBraceletParams{ID: n, Key: key})
		if err != nil {
			return err
		}
		if rows == 0 {
			return errors.New("bracelet not found")
		}
		if err := q.ClearRecap(ctx, n); err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		printKeys([]string{"id,key", fmt.Sprintf("%d,%x", n, key)})
		return nil
	}
}

func printKeys(lines []string) {
	fmt.Fprintln(os.Stderr, "Flash each key into its bracelet with the counter at 0. Keys are secret and shown only once.")
	for _, line := range lines {
		fmt.Println(line)
	}
}

func list(ctx context.Context, q *database.Queries) error {
	rows, err := q.ListBracelets(ctx)
	if err != nil {
		return err
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(w, "ID\tCOUNTER\tBATTERY\tLAST SEEN\tCLAIMED")
	for _, b := range rows {
		battery, lastSeen := "-", "-"
		if b.Battery != nil {
			battery = fmt.Sprintf("%d%%", *b.Battery)
		}
		if b.LastSeenAt != nil {
			lastSeen = b.LastSeenAt.Local().Format(time.DateTime)
		}
		fmt.Fprintf(w, "%d\t%d\t%s\t%s\t%t\n", b.ID, b.Counter, battery, lastSeen, b.Claimed)
	}
	return w.Flush()
}

// advert prints the advertisement of a bracelet, so a phone or a test board can stand in for it.
func advert(ctx context.Context, q *database.Queries, id int64, args []string) error {
	row, err := q.GetBraceletKey(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return errors.New("bracelet not found")
	}
	if err != nil {
		return err
	}
	counter, battery := uint64(row.Counter), uint64(100)
	if len(args) > 0 {
		if counter, err = strconv.ParseUint(args[0], 10, 32); err != nil {
			return errors.New("invalid counter")
		}
	}
	if len(args) > 1 {
		if battery, err = strconv.ParseUint(args[1], 10, 8); err != nil || battery > 100 {
			return errors.New("invalid battery: want 0 to 100")
		}
	}
	tag, mask := beacon.Compute(row.Key, uint32(counter))
	sealed := byte(battery) ^ mask
	data := beacon.ManufacturerData(tag, sealed)
	fmt.Printf("bracelet %d, counter %d, battery %d%%\n", id, counter, battery)
	fmt.Printf("tag (base64):        %s\n", base64.StdEncoding.EncodeToString(tag[:]))
	fmt.Printf("advertising data:    %X\n", beacon.AdvertisingData(tag, sealed))
	fmt.Printf("manufacturer data:   %X\n", data)
	fmt.Printf("nRF Connect:         company ID 0x%04X, data %X\n", beacon.CompanyID, data[2:])
	return nil
}

func stage(ctx context.Context, q *database.Queries, input io.Reader) ([]int64, error) {
	var ids []int64
	scan := bufio.NewScanner(input)
	for scan.Scan() {
		if len(ids) >= maxCreate {
			return nil, fmt.Errorf("maximum %d keys per import", maxCreate)
		}
		key, err := hex.DecodeString(scan.Text())
		if err != nil || len(key) != 16 {
			return nil, fmt.Errorf("line %d requires a 32-digit hex key", len(ids)+1)
		}
		id, err := q.StageBracelet(ctx, key)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("duplicate key at line %d", len(ids)+1)
		}
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	if err := scan.Err(); err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return nil, errors.New("no keys on stdin")
	}
	return ids, nil
}
