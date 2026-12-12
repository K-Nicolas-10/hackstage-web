package simulate

import (
	"bytes"
	"math"
	"math/rand/v2"
	"time"

	"github.com/bmardale/hackstage-web/internal/beacon"

	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

const (
	advertIntervalMs = 250
	windowMs         = 1000
	packetLoss       = 0.1
	rssiNoiseSigma   = 4
	// sensitivityDBm drops packets that a BLE receiver would not decode.
	sensitivityDBm = -100
	// heightOffsetM is the vertical gap between a gateway mounted at about 2.7 m and a wrist at about 1.2 m.
	heightOffsetM  = 1.5
	walkSpeedMinMS = 0.8
	walkSpeedMaxMS = 1.6
	// shuffleEveryS is the mean time between short walks inside the current zone.
	shuffleEveryS = 30
	arrivedM      = 0.5
)

// ExpectedRSSI applies the log-distance path-loss model that the positioning engine inverts.
func ExpectedRSSI(rssi1m, pathLossN, distanceM float64) float64 {
	return rssi1m - 10*pathLossN*math.Log10(distanceM)
}

// BraceletKey is the state a bracelet keeps in flash.
type BraceletKey struct {
	ID      int64
	Key     []byte
	Counter uint32
}

type bracelet struct {
	BraceletKey
	tag              beacon.Tag
	batteryMask      byte
	rotateInS        float64
	x, y             float64
	targetX, targetY float64
	moving           bool
	zone             int
	dwellLeftS       float64
	speedMS          float64
	battery          float64
	advertPhaseMs    float64
}

// World is not safe for concurrent use.
type World struct {
	scenario  *Scenario
	rng       *rand.Rand
	rotateS   float64
	bracelets []*bracelet
}

// NewWorld places one bracelet per key. Each bracelet rotates its tag every rotate, at its own phase.
func NewWorld(s *Scenario, rng *rand.Rand, keys []BraceletKey, rotate time.Duration) *World {
	w := &World{scenario: s, rng: rng, rotateS: rotate.Seconds()}
	for _, key := range keys {
		zone := w.pickZone(-1)
		x, y := w.pointIn(zone)
		b := &bracelet{
			BraceletKey:   key,
			rotateInS:     rng.Float64() * w.rotateS,
			x:             x,
			y:             y,
			zone:          zone,
			dwellLeftS:    rng.ExpFloat64() * s.MeanDwellS,
			speedMS:       walkSpeedMinMS + rng.Float64()*(walkSpeedMaxMS-walkSpeedMinMS),
			battery:       60 + rng.Float64()*40,
			advertPhaseMs: rng.Float64() * advertIntervalMs,
		}
		b.tag, b.batteryMask = beacon.Compute(b.Key, b.Counter)
		w.bracelets = append(w.bracelets, b)
	}
	return w
}

// Keys returns the current counter of every bracelet.
func (w *World) Keys() []BraceletKey {
	keys := make([]BraceletKey, len(w.bracelets))
	for i, b := range w.bracelets {
		keys[i] = b.BraceletKey
	}
	return keys
}

// Step advances every bracelet by dt seconds.
func (w *World) Step(dt float64) {
	for _, b := range w.bracelets {
		b.battery = max(0, b.battery-dt/600)
		for b.rotateInS -= dt; b.rotateInS <= 0; b.rotateInS += w.rotateS {
			b.Counter++
			b.tag, b.batteryMask = beacon.Compute(b.Key, b.Counter)
		}
		if b.moving {
			dx, dy := b.targetX-b.x, b.targetY-b.y
			dist := math.Hypot(dx, dy)
			stride := b.speedMS * dt
			if dist <= max(stride, arrivedM) {
				b.x, b.y, b.moving = b.targetX, b.targetY, false
			} else {
				b.x += dx / dist * stride
				b.y += dy / dist * stride
			}
			continue
		}
		b.dwellLeftS -= dt
		switch {
		case b.dwellLeftS <= 0:
			b.zone = w.pickZone(b.zone)
			b.dwellLeftS = w.rng.ExpFloat64() * w.scenario.MeanDwellS
			b.targetX, b.targetY = w.pointIn(b.zone)
			b.moving = true
		case w.rng.Float64() < dt/shuffleEveryS:
			b.targetX, b.targetY = w.pointIn(b.zone)
			b.moving = true
		}
	}
}

// Sightings returns what gateway g aggregates over one 1 s window that ends when it sends the batch.
func (w *World) Sightings(g Gateway) []*v1.Sighting {
	var out []*v1.Sighting
	for _, b := range w.bracelets {
		distance := math.Sqrt(math.Pow(b.x-g.X, 2) + math.Pow(b.y-g.Y, 2) + heightOffsetM*heightOffsetM)
		expected := ExpectedRSSI(g.RSSI1m, g.PathLossN, distance)
		var count int
		var sum, strongest, lastMs float64
		strongest = math.Inf(-1)
		for t := b.advertPhaseMs; t < windowMs; t += advertIntervalMs {
			if w.rng.Float64() < packetLoss {
				continue
			}
			rssi := math.Min(0, math.Round(expected+w.rng.NormFloat64()*rssiNoiseSigma))
			if rssi < sensitivityDBm {
				continue
			}
			count++
			sum += rssi
			strongest = max(strongest, rssi)
			lastMs = t
		}
		if count == 0 {
			continue
		}
		out = append(out, &v1.Sighting{
			Tag:           bytes.Clone(b.tag[:]),
			RssiMean:      int32(math.Round(sum / float64(count))),
			RssiMax:       int32(strongest),
			Count:         uint32(count),
			AgeMs:         uint32(windowMs - lastMs),
			SealedBattery: uint32(byte(math.Ceil(b.battery)) ^ b.batteryMask),
		})
	}
	return out
}

func (w *World) pickZone(current int) int {
	var total float64
	for i, z := range w.scenario.Zones {
		if i != current {
			total += z.Weight
		}
	}
	if total == 0 {
		return max(current, 0)
	}
	r := w.rng.Float64() * total
	for i, z := range w.scenario.Zones {
		if i == current {
			continue
		}
		if r -= z.Weight; r < 0 {
			return i
		}
	}
	return len(w.scenario.Zones) - 1
}

func (w *World) pointIn(zone int) (x, y float64) {
	poly := w.scenario.Zones[zone].Polygon
	minX, minY, maxX, maxY := poly[0][0], poly[0][1], poly[0][0], poly[0][1]
	for _, p := range poly {
		minX, maxX = min(minX, p[0]), max(maxX, p[0])
		minY, maxY = min(minY, p[1]), max(maxY, p[1])
	}
	for range 1000 {
		x, y = minX+w.rng.Float64()*(maxX-minX), minY+w.rng.Float64()*(maxY-minY)
		if insidePolygon(poly, x, y) {
			return x, y
		}
	}
	return (minX + maxX) / 2, (minY + maxY) / 2
}
