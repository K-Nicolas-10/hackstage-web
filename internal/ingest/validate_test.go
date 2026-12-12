package ingest

import (
	"fmt"
	"strings"
	"testing"

	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

func TestValidate(t *testing.T) {
	valid := func() *v1.Sighting {
		return &v1.Sighting{Tag: []byte("12345678"), RssiMean: -70, RssiMax: -65, Count: 4, AgeMs: 200, SealedBattery: 90}
	}
	tests := []struct {
		name   string
		modify func(*v1.ReportSightingsRequest)
		want   string
	}{
		{"valid", func(*v1.ReportSightingsRequest) {}, ""},
		{"heartbeat", func(r *v1.ReportSightingsRequest) { r.Sightings = nil }, ""},
		{"limits", func(r *v1.ReportSightingsRequest) {
			r.Sightings[0] = &v1.Sighting{Tag: make([]byte, 8), RssiMean: -127, RssiMax: 0, Count: 1, AgeMs: maxAgeMs, SealedBattery: 255}
		}, ""},
		{"long firmware", func(r *v1.ReportSightingsRequest) { r.FirmwareVersion = strings.Repeat("x", 65) }, "firmware_version"},
		{"too many", func(r *v1.ReportSightingsRequest) {
			r.Sightings = nil
			for i := range maxSightings + 1 {
				s := valid()
				s.Tag = fmt.Appendf(nil, "%08d", i)
				r.Sightings = append(r.Sightings, s)
			}
		}, "more than 256"},
		{"duplicate", func(r *v1.ReportSightingsRequest) { r.Sightings = append(r.Sightings, valid()) }, "duplicate"},
		{"rssi too low", func(r *v1.ReportSightingsRequest) { r.Sightings[0].RssiMean = -128 }, "rssi_mean"},
		{"rssi positive", func(r *v1.ReportSightingsRequest) { r.Sightings[0].RssiMean = 1 }, "rssi_mean"},
		{"max below mean", func(r *v1.ReportSightingsRequest) { r.Sightings[0].RssiMax = -71 }, "rssi_max"},
		{"max positive", func(r *v1.ReportSightingsRequest) { r.Sightings[0].RssiMax = 1 }, "rssi_max"},
		{"zero count", func(r *v1.ReportSightingsRequest) { r.Sightings[0].Count = 0 }, "count"},
		{"old", func(r *v1.ReportSightingsRequest) { r.Sightings[0].AgeMs = maxAgeMs + 1 }, "age_ms"},
		{"short tag", func(r *v1.ReportSightingsRequest) { r.Sightings[0].Tag = []byte("1234567") }, "tag"},
		{"no tag", func(r *v1.ReportSightingsRequest) { r.Sightings[0].Tag = nil }, "tag"},
		{"sealed battery", func(r *v1.ReportSightingsRequest) { r.Sightings[0].SealedBattery = 256 }, "sealed_battery"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := &v1.ReportSightingsRequest{FirmwareVersion: "0.1.0", Sightings: []*v1.Sighting{valid()}}
			tt.modify(req)
			err := validate(req)
			if tt.want == "" && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if tt.want != "" && (err == nil || !strings.Contains(err.Error(), tt.want)) {
				t.Fatalf("got %v, want error containing %q", err, tt.want)
			}
		})
	}
}
