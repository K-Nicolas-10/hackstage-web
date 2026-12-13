// Package beachplease holds the Beach, Please! demo site: map, zones, gateway spots and lineup.
package beachplease

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"time"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
	"github.com/bmardale/hackstage-web/internal/simulate"
	"github.com/bmardale/hackstage-web/internal/site"
)

//go:embed map.jpg
var mapImage []byte

//go:embed scenario.json
var scenario []byte

const (
	Name        = "Beach, Please!"
	Timezone    = "Europe/Bucharest"
	MetresPerPx = 0.15
	// GatewayID names the gateway that Seed creates when the site has no real gateway.
	GatewayID = "gw-1"
	// gatewaySpot is the scenario gateway whose position the single real gateway takes.
	gatewaySpot = "main-east"
	changeover  = 15 * time.Minute
)

// Lineup takes real Beach, Please! names (2026 headliners, 2022 Romanian acts) on invented stages and times.
var Lineup = []struct {
	Stage   string
	Minutes int
	Artists []string
}{
	{"Main Stage", 90, []string{"Homixide Gang", "Nemzzz", "Ski Mask the Slump God", "Quavo", "Don Toliver", "Future", "Playboi Carti"}},
	{"Horizon", 90, []string{"Rava", "MGL", "Che", "Sheck Wes", "Petre Ștefan", "Tyla", "Yeat"}},
	{"Club East", 200, []string{"Marko Glass & BVCOVIA", "Satra B.E.N.Z.", "Killa Fonic"}},
	{"North Stage", 200, []string{"Oscar", "Ian", "Puya"}},
	{"Sunrise", 200, []string{"YNY Sebi", "Deliric", "B.U.G. Mafia"}},
}

// Spotify holds artist IDs checked against Spotify oEmbed. Artists without one get a search link.
var Spotify = map[string]string{
	"Playboi Carti":          "699OTQXzgjhIYAHMy9RyPD",
	"Future":                 "1RyvyyTE3xzB2ZywiAwp0i",
	"Don Toliver":            "4Gso3d4CscCijv0lmajZWs",
	"Tyla":                   "3SozjO3Lat463tQICI9LcE",
	"Yeat":                   "3qiHUAX7zY4Qnjx8TNUzVx",
	"Quavo":                  "0VRj0yCOv2FXJNP47XQnx5",
	"Ski Mask the Slump God": "2rhFzFmezpnW82MNqEKVry",
}

// Scenario returns the site zones and the gateway spots of the full demo.
func Scenario() *simulate.Scenario {
	s, err := simulate.LoadScenario(bytes.NewReader(scenario))
	if err != nil {
		panic(err)
	}
	return s
}

type Result struct {
	Zones, Performances int
	GatewayID           string
	// GatewayToken is set only when Seed creates the gateway.
	GatewayToken string
}

// Seed runs SeedSite and places one real gateway at the main stage.
// It keeps the oldest real gateway and its token, or creates GatewayID when none exists.
func Seed(ctx context.Context, q *database.Queries, now time.Time) (Result, error) {
	out, err := SeedSite(ctx, q, now)
	if err != nil {
		return Result{}, err
	}
	s := Scenario()
	spotIndex := 0
	for i, g := range s.Gateways {
		if g.ID == gatewaySpot {
			spotIndex = i
		}
	}
	spot := s.Gateways[spotIndex]
	zones, err := q.ListZones(ctx)
	if err != nil {
		return Result{}, err
	}
	var zone int64
	for _, z := range zones {
		if z.Name == s.Zones[s.GatewayZone(spotIndex)].Name {
			zone = z.ID
		}
	}
	real, err := q.RealGateways(ctx)
	if err != nil {
		return Result{}, err
	}
	if len(real) == 0 {
		token, hash := auth.NewGatewayToken()
		if err := q.CreateGateway(ctx, database.CreateGatewayParams{ID: GatewayID, TokenHash: hash, XM: &spot.X, YM: &spot.Y}); err != nil {
			return Result{}, err
		}
		out.GatewayID, out.GatewayToken = GatewayID, token
	} else {
		out.GatewayID = real[0]
		if _, err := q.PlaceGateway(ctx, database.PlaceGatewayParams{ID: out.GatewayID, XM: &spot.X, YM: &spot.Y}); err != nil {
			return Result{}, err
		}
	}
	if err := q.SetGatewayZone(ctx, database.SetGatewayZoneParams{ID: out.GatewayID, ZoneID: &zone}); err != nil {
		return Result{}, err
	}
	return out, nil
}

// SeedSite replaces the map, zones and lineup with Beach, Please!. It deletes other zones with their history.
// The fifth 90-minute set ends 12 minutes after now, so a set-end wave appears soon.
func SeedSite(ctx context.Context, q *database.Queries, now time.Time) (Result, error) {
	img, err := site.Image(mapImage)
	if err != nil {
		return Result{}, err
	}
	if err := q.SetImage(ctx, img); err != nil {
		return Result{}, err
	}
	if err := q.UpdateSite(ctx, database.UpdateSiteParams{Name: Name, Timezone: Timezone, MetresPerPx: MetresPerPx}); err != nil {
		return Result{}, err
	}
	s := Scenario()
	stages := map[string]int64{}
	keep := make([]int64, 0, len(s.Zones))
	for _, z := range s.Zones {
		polygon, err := json.Marshal(z.Polygon)
		if err != nil {
			return Result{}, err
		}
		var capacity *int32
		if z.Capacity > 0 {
			c := int32(z.Capacity)
			capacity = &c
		}
		id, err := q.UpsertZone(ctx, database.UpsertZoneParams{Name: z.Name, Kind: z.Kind, Color: simulate.ZoneColors[z.Kind], Polygon: polygon, Capacity: capacity})
		if err != nil {
			return Result{}, fmt.Errorf("zone %s: %w", z.Name, err)
		}
		stages[z.Name] = id
		keep = append(keep, id)
	}
	if err := q.DeleteZonesExcept(ctx, keep); err != nil {
		return Result{}, err
	}
	if err := q.ClearPerformances(ctx); err != nil {
		return Result{}, err
	}
	out := Result{Zones: len(keep)}
	first := now.Add(12*time.Minute - 4*(90*time.Minute+changeover) - 90*time.Minute).Truncate(time.Minute)
	for _, stage := range Lineup {
		at := first
		for _, artist := range stage.Artists {
			end := at.Add(time.Duration(stage.Minutes) * time.Minute)
			if err := q.InsertPerformance(ctx, database.InsertPerformanceParams{ZoneID: stages[stage.Stage], Artist: artist, StartsAt: at, EndsAt: end, SpotifyArtistID: Spotify[artist]}); err != nil {
				return Result{}, err
			}
			out.Performances++
			at = end.Add(changeover)
		}
	}
	return out, nil
}
