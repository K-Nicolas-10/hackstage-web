// Package wrapped serves the festival lineup and each attendee's recap.
package wrapped

import (
	"context"
	"crypto/rand"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"connectrpc.com/connect/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/types/known/timestamppb"
	"rsc.io/qr"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

const maxCSV = 256 << 10

// minCrowd matches privacy.Minimum. Importing privacy here would create an import cycle.
const minCrowd = 5

var (
	validCode    = regexp.MustCompile(`^[A-Z0-9]{10}$`)
	validSpotify = regexp.MustCompile(`^([0-9A-Za-z]{22})?$`)
)

type Service struct {
	pool  *pgxpool.Pool
	event bool
}

func New(pool *pgxpool.Pool, event bool) *Service { return &Service{pool: pool, event: event} }

// NewClaimCode returns 10 base32 characters, about 50 bits. Guessing a valid code is impractical.
func NewClaimCode() string { return rand.Text()[:10] }

func (s *Service) ListPerformances(ctx context.Context, _ *v1.ListPerformancesRequest) (*v1.ListPerformancesResponse, error) {
	rows, err := database.New(s.pool).ListPerformances(ctx)
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, "Cannot load the lineup")
	}
	out := &v1.ListPerformancesResponse{}
	for _, r := range rows {
		out.Performances = append(out.Performances, &v1.Performance{
			Id: r.ID, ZoneId: r.ZoneID, Stage: r.Stage, Artist: r.Artist,
			StartsAt: timestamppb.New(r.StartsAt), EndsAt: timestamppb.New(r.EndsAt), SpotifyArtistId: r.SpotifyArtistID,
		})
	}
	return out, nil
}

func (s *Service) ImportPerformances(ctx context.Context, r *v1.ImportPerformancesRequest) (*v1.ImportPerformancesResponse, error) {
	if len(r.Csv) > maxCSV {
		return nil, connect.NewError(connect.CodeInvalidArgument, "The CSV is larger than 256 KB")
	}
	var n uint32
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := database.New(tx)
		site, err := q.GetSite(ctx)
		if err != nil {
			return err
		}
		loc, err := time.LoadLocation(site.Timezone)
		if err != nil {
			loc = time.UTC
		}
		zones, err := q.ListZones(ctx)
		if err != nil {
			return err
		}
		stages := map[string]int64{}
		for _, z := range zones {
			stages[strings.ToLower(z.Name)] = z.ID
		}
		rows, err := parseLineup(r.Csv, stages, loc)
		if err != nil {
			return connect.NewError(connect.CodeInvalidArgument, err.Error())
		}
		if err := q.ClearPerformances(ctx); err != nil {
			return err
		}
		for _, p := range rows {
			if err := q.InsertPerformance(ctx, p); err != nil {
				return err
			}
		}
		n = uint32(len(rows))
		return nil
	})
	if ce := new(connect.Error); errors.As(err, &ce) {
		return nil, ce
	}
	if err != nil {
		slog.ErrorContext(ctx, "lineup import", "error", err)
		return nil, connect.NewError(connect.CodeInternal, "Cannot save the lineup")
	}
	return &v1.ImportPerformancesResponse{Imported: n}, nil
}

// parseLineup reads stage,artist,starts_at,ends_at[,spotify_artist_id] rows.
func parseLineup(text string, stages map[string]int64, loc *time.Location) ([]database.InsertPerformanceParams, error) {
	reader := csv.NewReader(strings.NewReader(text))
	reader.FieldsPerRecord = -1
	reader.TrimLeadingSpace = true
	var out []database.InsertPerformanceParams
	for line := 1; ; line++ {
		rec, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("Line %d: %v", line, err)
		}
		if line == 1 && strings.EqualFold(strings.TrimSpace(rec[0]), "stage") {
			continue
		}
		if len(rec) < 4 {
			return nil, fmt.Errorf("Line %d: expected stage,artist,starts_at,ends_at", line)
		}
		zone, ok := stages[strings.ToLower(strings.TrimSpace(rec[0]))]
		if !ok {
			return nil, fmt.Errorf("Line %d: no zone is named %q", line, rec[0])
		}
		artist := strings.TrimSpace(rec[1])
		start, err1 := parseTime(rec[2], loc)
		end, err2 := parseTime(rec[3], loc)
		switch {
		case artist == "":
			return nil, fmt.Errorf("Line %d: artist is empty", line)
		case err1 != nil || err2 != nil:
			return nil, fmt.Errorf("Line %d: use times like 2026-07-09T21:30 or 2026-07-09T21:30:00+03:00", line)
		case !end.After(start):
			return nil, fmt.Errorf("Line %d: the set must end after it starts", line)
		}
		spotify := ""
		if len(rec) > 4 {
			spotify = strings.TrimSpace(rec[4])
		}
		if !validSpotify.MatchString(spotify) {
			return nil, fmt.Errorf("Line %d: spotify_artist_id must be the 22-character ID from the artist link", line)
		}
		out = append(out, database.InsertPerformanceParams{ZoneID: zone, Artist: artist, StartsAt: start, EndsAt: end, SpotifyArtistID: spotify})
	}
	if len(out) == 0 {
		return nil, errors.New("The CSV has no sets")
	}
	return out, nil
}

func parseTime(v string, loc *time.Location) (time.Time, error) {
	v = strings.TrimSpace(v)
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return t, nil
	}
	for _, layout := range []string{"2006-01-02T15:04", "2006-01-02 15:04"} {
		if t, err := time.ParseInLocation(layout, v, loc); err == nil {
			return t, nil
		}
	}
	return time.Time{}, errors.New("bad time")
}

func (s *Service) GetWrapped(ctx context.Context, r *v1.GetWrappedRequest) (*v1.GetWrappedResponse, error) {
	notFound := connect.NewError(connect.CodeNotFound, "No recap for this code. Check the code on your bracelet.")
	code := strings.ToUpper(strings.TrimSpace(r.ClaimCode))
	if !validCode.MatchString(code) {
		return nil, notFound
	}
	out := &v1.GetWrappedResponse{}
	err := pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		q := database.New(tx)
		b, err := q.ClaimedBracelet(ctx, &code)
		if err != nil {
			return err
		}
		if s.event && b.Participation != "wrapped" {
			return pgx.ErrNoRows
		}
		site, err := q.GetSite(ctx)
		if err != nil {
			return err
		}
		out.Festival = site.Name
		zones, sets, slots, err := s.recap(ctx, q, b.ID)
		if err != nil {
			return err
		}
		for _, z := range zones {
			if z.Minutes > 0 {
				out.TotalMinutes += uint32(z.Minutes)
				out.EnergeticMinutes += uint32(z.EnergeticMinutes)
				out.Zones = append(out.Zones, &v1.ZoneMinutes{Name: z.Name, Kind: z.Kind, Minutes: uint32(z.Minutes), Energy: uint32(z.Energy)})
			}
		}
		for _, p := range sets {
			if p.Minutes < 1 {
				continue
			}
			set := &v1.SetSeen{
				Artist: p.Artist, Stage: p.Stage, Minutes: uint32(p.Minutes), SpotifyArtistId: p.SpotifyArtistID,
				StartsAt: timestamppb.New(p.StartsAt), EndsAt: timestamppb.New(p.EndsAt), Energy: uint32(p.Energy),
			}
			out.Night = append(out.Night, set)
			if saw(p) {
				out.Sets = append(out.Sets, set)
			}
		}
		out.PeakWindow = peakWindow(slots, out.Night)
		if out.PeakWindow != nil {
			var from time.Time
			out.EnergyLevels, from = levels(slots)
			out.EnergyFrom = timestamppb.New(from)
		}
		out.Crowd, err = s.crowd(ctx, q, zones)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound
	}
	if err != nil {
		slog.ErrorContext(ctx, "wrapped", "error", err)
		return nil, connect.NewError(connect.CodeInternal, "Cannot load this recap")
	}
	return out, nil
}

// recap reads whole minutes in event mode. Demo mode derives the same totals from simulated zone visits.
func (s *Service) recap(ctx context.Context, q *database.Queries, id int64) ([]database.RecapZonesRow, []database.RecapSetsRow, []slot, error) {
	if s.event {
		zones, err := q.RecapZones(ctx, id)
		if err != nil {
			return nil, nil, nil, err
		}
		sets, err := q.RecapSets(ctx, id)
		if err != nil {
			return nil, nil, nil, err
		}
		rows, err := q.RecapEnergySlots(ctx, id)
		slots := make([]slot, len(rows))
		for i, r := range rows {
			slots[i] = slot{at: r.SlotAt, stage: r.Stage, energy: int64(r.Energy), minutes: int64(r.Minutes)}
		}
		return zones, sets, slots, err
	}
	visits, err := q.VisitZones(ctx, id)
	if err != nil {
		return nil, nil, nil, err
	}
	overlaps, err := q.VisitSets(ctx, id)
	if err != nil {
		return nil, nil, nil, err
	}
	zones := make([]database.RecapZonesRow, len(visits))
	for i, v := range visits {
		zones[i] = database.RecapZonesRow(v)
	}
	sets := make([]database.RecapSetsRow, len(overlaps))
	for i, v := range overlaps {
		sets[i] = database.RecapSetsRow(v)
	}
	slots, err := q.VisitEnergySlots(ctx, id)
	if err != nil {
		return nil, nil, nil, err
	}
	return zones, sets, simulateEnergy(id, zones, sets, slots), nil
}

// crowd ranks the attendee's top stage minutes among all participants, never including a group under minCrowd.
func (s *Service) crowd(ctx context.Context, q *database.Queries, zones []database.RecapZonesRow) (*v1.CrowdShare, error) {
	var top *database.RecapZonesRow
	for i := range zones {
		if zones[i].Kind == "stage" && zones[i].Minutes > 0 {
			top = &zones[i]
			break
		}
	}
	if top == nil {
		return nil, nil
	}
	var row database.RecapZoneShareRow
	var err error
	if s.event {
		row, err = q.RecapZoneShare(ctx, database.RecapZoneShareParams{Minutes: top.Minutes, Zone: top.Name})
	} else {
		var visits database.VisitZoneShareRow
		visits, err = q.VisitZoneShare(ctx, database.VisitZoneShareParams{Minutes: top.Minutes, Zone: top.Name})
		row = database.RecapZoneShareRow(visits)
	}
	if err != nil || row.Attendees < minCrowd {
		return nil, err
	}
	return &v1.CrowdShare{Zone: top.Name, PercentBehind: uint32(row.Behind * 100 / (row.Attendees - 1))}, nil
}

// saw applies the spec rule: at least 15 minutes, or at least half of the set.
func saw(p database.RecapSetsRow) bool {
	length := p.EndsAt.Sub(p.StartsAt)
	stayed := time.Duration(p.Minutes) * time.Minute
	return stayed >= 15*time.Minute || stayed*2 >= length
}

// QRHandler serves a PNG QR code that opens /wrapped/{code} on the host the request came to.
func QRHandler(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	if !validCode.MatchString(code) {
		http.NotFound(w, r)
		return
	}
	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	img, err := qr.Encode(scheme+"://"+r.Host+"/wrapped/"+code, qr.M)
	if err != nil {
		http.Error(w, "Cannot draw the QR code", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(img.PNG())
}
