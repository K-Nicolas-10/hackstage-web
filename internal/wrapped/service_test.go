package wrapped

import (
	"strings"
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/database"
)

func TestParseLineup(t *testing.T) {
	stages := map[string]int64{"main stage": 1, "horizon": 2}
	bucharest, _ := time.LoadLocation("Europe/Bucharest")
	rows, err := parseLineup("stage,artist,starts_at,ends_at,spotify_artist_id\nMain Stage,Azteca,2026-07-09T21:30,2026-07-09T23:00,4Gso3d4CscCijv0lmajZWs\nhorizon, Nane ,2026-07-09T20:00:00Z,2026-07-09T21:00:00Z\n", stages, bucharest)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || rows[0].ZoneID != 1 || rows[1].Artist != "Nane" || rows[0].SpotifyArtistID != "4Gso3d4CscCijv0lmajZWs" {
		t.Fatalf("rows = %+v", rows)
	}
	if got := rows[0].StartsAt.UTC().Format(time.RFC3339); got != "2026-07-09T18:30:00Z" {
		t.Errorf("local time = %s, want festival time zone", got)
	}
}

func TestParseLineupRejects(t *testing.T) {
	for name, text := range map[string]string{
		"unknown stage": "Moon,Azteca,2026-07-09T21:30,2026-07-09T23:00",
		"ends first":    "Horizon,Azteca,2026-07-09T23:30,2026-07-09T23:00",
		"bad time":      "Horizon,Azteca,9pm,10pm",
		"empty":         "stage,artist,starts_at,ends_at\n",
		"bad spotify":   "Horizon,Azteca,2026-07-09T21:30,2026-07-09T23:00,https://open.spotify.com",
	} {
		if _, err := parseLineup(text, map[string]int64{"horizon": 2}, time.UTC); err == nil {
			t.Errorf("%s: accepted", name)
		} else if !strings.HasPrefix(err.Error(), "Line") && name != "empty" {
			t.Errorf("%s: error %q has no line number", name, err)
		}
	}
}

func TestSaw(t *testing.T) {
	start := time.Date(2026, 7, 9, 21, 0, 0, 0, time.UTC)
	set := func(length time.Duration, minutes int32) database.RecapSetsRow {
		return database.RecapSetsRow{StartsAt: start, EndsAt: start.Add(length), Minutes: minutes}
	}
	cases := []struct {
		row  database.RecapSetsRow
		want bool
	}{
		{set(90*time.Minute, 15), true},
		{set(90*time.Minute, 14), false},
		{set(20*time.Minute, 10), true},
		{set(20*time.Minute, 9), false},
	}
	for _, c := range cases {
		if got := saw(c.row); got != c.want {
			t.Errorf("saw(%v of %v) = %v", c.row.Minutes, c.row.EndsAt.Sub(c.row.StartsAt), got)
		}
	}
}
