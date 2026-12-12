package engine

import (
	"testing"
	"time"

	"github.com/bmardale/hackstage-web/internal/database"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func TestInfluxRequiresFullMinute(t *testing.T) {
	e := &Engine{}
	cap := int32(30)
	zones := []database.Zone{{ID: 1, Capacity: &cap}}
	for sec := 0; sec <= 61; sec++ {
		frame := &v1.WatchResponse{}
		count := uint32(0)
		if sec >= 59 {
			count = 6
		}
		e.evaluate(time.Unix(int64(sec), 0), zones, map[int64]uint32{1: count}, nil, frame)
		if (len(frame.Influxes) > 0) != (sec >= 60) {
			t.Fatalf("at %d: %v", sec, frame.Influxes)
		}
	}
	frame := &v1.WatchResponse{}
	e.evaluate(time.Unix(90, 0), zones, map[int64]uint32{1: 15}, nil, frame)
	if len(frame.Influxes) > 0 {
		t.Fatal("reported influx across gap")
	}
}
