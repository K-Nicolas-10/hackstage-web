package analytics

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func crowdReport(ctx context.Context, q *database.Queries, start, end time.Time, out *v1.GetReportResponse) error {
	out.AggregateOnly = true
	out.Total = &v1.ZoneStats{}
	start = start.UTC().Truncate(time.Hour)
	end = end.UTC().Truncate(time.Hour)
	rows, err := q.CrowdReports(ctx, database.CrowdReportsParams{StartAt: start, EndAt: end})
	if err != nil {
		return err
	}
	zones := map[int64]*v1.ZoneStats{}
	flows := map[[2]int64]*v1.ZoneFlow{}
	for _, data := range rows {
		hour := &v1.GetReportResponse{}
		if proto.Unmarshal(data, hour) != nil || !hour.AggregateOnly {
			return errors.New("invalid aggregate report")
		}
		for _, b := range hour.Hourly {
			if zones[b.ZoneId] == nil {
				zones[b.ZoneId] = &v1.ZoneStats{ZoneId: b.ZoneId}
				out.Zones = append(out.Zones, zones[b.ZoneId])
			}
			zones[b.ZoneId].Entries += b.Entries
			out.Total.Entries += b.Entries
			out.Hourly = append(out.Hourly, b)
		}
		for _, f := range hour.Flows {
			pair := [2]int64{f.SourceZone, f.TargetZone}
			if flows[pair] == nil {
				flows[pair] = f
				out.Flows = append(out.Flows, f)
			} else {
				flows[pair].Moves += f.Moves
			}
		}
	}
	slices.SortFunc(out.Flows, func(a, b *v1.ZoneFlow) int { return cmp.Compare(b.Moves, a.Moves) })
	return nil
}
