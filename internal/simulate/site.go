package simulate

import (
	"context"
	"encoding/json"
	"time"

	"github.com/bmardale/hackstage-web/internal/database"
)

// StageBoost multiplies the weight of a stage while a set plays. Crowds gather for sets and leave at changeovers.
const StageBoost = 3

// Set is a performance on the stage with zone index Zone.
type Set struct {
	Zone       int
	Start, End time.Time
}

// FollowLineup sets each zone weight to its base, boosted for stages with a set playing at now.
func FollowLineup(s *Scenario, base []float64, sets []Set, now time.Time) {
	for i := range s.Zones {
		s.Zones[i].Weight = base[i]
	}
	for _, p := range sets {
		if !now.Before(p.Start) && now.Before(p.End) {
			s.Zones[p.Zone].Weight = base[p.Zone] * StageBoost
		}
	}
}

// LoadSite builds a scenario from the configured map, zones and lineup. It adds no gateways.
// ZoneIDs maps each scenario zone index to its database ID.
func LoadSite(ctx context.Context, q *database.Queries, bracelets int) (s *Scenario, sets []Set, zoneIDs []int64, err error) {
	site, err := q.GetSite(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	zones, err := q.ListZones(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	performances, err := q.ListPerformances(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	s = &Scenario{WidthM: float64(site.Width) * site.MetresPerPx, HeightM: float64(site.Height) * site.MetresPerPx, Bracelets: bracelets, MeanDwellS: 50}
	index := map[int64]int{}
	for i, z := range zones {
		index[z.ID] = i
		zoneIDs = append(zoneIDs, z.ID)
		zone := Zone{Name: z.Name, Kind: z.Kind, Weight: 10}
		if z.Capacity != nil {
			zone.Weight = float64(*z.Capacity)
		}
		if err := json.Unmarshal(z.Polygon, &zone.Polygon); err != nil {
			return nil, nil, nil, err
		}
		s.Zones = append(s.Zones, zone)
	}
	for _, p := range performances {
		sets = append(sets, Set{Zone: index[p.ZoneID], Start: p.StartsAt, End: p.EndsAt})
	}
	return s, sets, zoneIDs, nil
}
