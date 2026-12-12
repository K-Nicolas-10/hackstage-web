package ingest

import (
	"errors"
	"fmt"
	"math"

	"github.com/bmardale/hackstage-web/internal/beacon"
	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

const (
	maxSightings          = 256
	maxAgeMs              = 15_000
	maxFirmwareVersionLen = 64
	minRSSI               = -127
)

func validate(req *v1.ReportSightingsRequest) error {
	if len(req.GetFirmwareVersion()) > maxFirmwareVersionLen {
		return fmt.Errorf("firmware_version: longer than %d bytes", maxFirmwareVersionLen)
	}
	if req.GetUptimeMs() > math.MaxInt64 {
		return errors.New("uptime_ms: out of range")
	}
	sightings := req.GetSightings()
	if len(sightings) > maxSightings {
		return fmt.Errorf("sightings: more than %d", maxSightings)
	}
	seen := make(map[string]bool, len(sightings))
	for i, s := range sightings {
		if err := validateSighting(s); err != nil {
			return fmt.Errorf("sightings[%d]: %w", i, err)
		}
		if seen[string(s.GetTag())] {
			return fmt.Errorf("sightings[%d]: duplicate tag %x", i, s.GetTag())
		}
		seen[string(s.GetTag())] = true
	}
	return nil
}

func validateSighting(s *v1.Sighting) error {
	switch {
	case len(s.GetTag()) != beacon.TagSize:
		return fmt.Errorf("tag: %d bytes, want %d", len(s.GetTag()), beacon.TagSize)
	case s.GetRssiMean() < minRSSI || s.GetRssiMean() > 0:
		return fmt.Errorf("rssi_mean: %d not in [%d, 0]", s.GetRssiMean(), minRSSI)
	case s.GetRssiMax() < s.GetRssiMean() || s.GetRssiMax() > 0:
		return fmt.Errorf("rssi_max: %d not in [rssi_mean, 0]", s.GetRssiMax())
	case s.GetCount() < 1 || s.GetCount() > math.MaxInt32:
		return fmt.Errorf("count: %d out of range", s.GetCount())
	case s.GetAgeMs() > maxAgeMs:
		return fmt.Errorf("age_ms: %d above %d", s.GetAgeMs(), maxAgeMs)
	case s.GetSealedBattery() > 255:
		return fmt.Errorf("sealed_battery: %d above 255", s.GetSealedBattery())
	}
	return nil
}
