package engine

import (
	"math"

	"github.com/bmardale/hackstage-web/internal/geo"
)

const (
	minDistanceM = 0.5
	minRadiusM   = 1
	// relativeRangeError is the typical error of one distance estimate after the 5 s median.
	// About 2 dB of RSSI noise at n = 2.2 gives 20%.
	relativeRangeError = 0.2
	// weakRSSIDBm drops readings near receiver sensitivity (about -100 dBm).
	// There a gateway decodes only the loud packets, so the reading understates the distance.
	weakRSSIDBm = -95
)

// DistanceM inverts the log-distance path-loss model.
func DistanceM(rssi, rssi1m, pathLossN float64) float64 {
	return max(minDistanceM, math.Pow(10, (rssi1m-rssi)/(10*pathLossN)))
}

type rangeReading struct {
	at        geo.Point
	distanceM float64
	rssi      float64
}

// locate estimates a position and an uncertainty radius from distances to known points.
// See ADR 0002: 3 or more readings use weighted least squares, 2 interpolate, 1 returns the gateway.
// previous, if not nil, is the last position of the bracelet.
func locate(readings []rangeReading, lo, hi geo.Point, previous *geo.Point) (geo.Point, float64, bool) {
	clamp := func(p geo.Point) geo.Point {
		return geo.Point{X: max(lo.X, min(hi.X, p.X)), Y: max(lo.Y, min(hi.Y, p.Y))}
	}
	switch len(readings) {
	case 0:
		return geo.Point{}, 0, false
	case 1:
		r := readings[0]
		return clamp(r.at), max(minRadiusM, r.distanceM*(1+relativeRangeError)), true
	case 2:
		a, b := readings[0], readings[1]
		t := a.distanceM / (a.distanceM + b.distanceM)
		p := geo.Point{X: a.at.X + t*(b.at.X-a.at.X), Y: a.at.Y + t*(b.at.Y-a.at.Y)}
		// The circles around both gateways meet at two points, one on each side of the line.
		// The estimate stays on the line, so the radius is the distance to those points.
		baseline := geo.Dist(a.at, b.at)
		along := (a.distanceM*a.distanceM - b.distanceM*b.distanceM + baseline*baseline) / (2 * baseline)
		offset := math.Sqrt(max(0, a.distanceM*a.distanceM-along*along))
		gap := math.Abs(a.distanceM + b.distanceM - baseline)
		radius := math.Hypot(math.Hypot(offset, gap/2), relativeRangeError*min(a.distanceM, b.distanceM))
		return clamp(p), max(minRadiusM, radius), true
	}

	weights := make([]float64, len(readings))
	var centroid geo.Point
	var total, nearest float64 = 0, math.Inf(1)
	for i, r := range readings {
		weights[i] = 1 / (r.distanceM * r.distanceM)
		total += weights[i]
		centroid.X += weights[i] * r.at.X
		centroid.Y += weights[i] * r.at.Y
		nearest = min(nearest, r.distanceM)
	}
	centroid.X /= total
	centroid.Y /= total

	// Gateways in a near-straight line leave a mirror solution on the other side of the line.
	// Several starts, including the previous position, find the better fit.
	starts := []geo.Point{centroid, lo, hi, {X: lo.X, Y: hi.Y}, {X: hi.X, Y: lo.Y}}
	if previous != nil {
		starts = append(starts, *previous)
	}
	var p geo.Point
	best := math.Inf(1)
	for _, start := range starts {
		candidate := clamp(gaussNewton(readings, weights, start))
		if cost := weightedSquares(readings, weights, candidate); cost < best {
			p, best = candidate, cost
		}
	}

	rms := math.Sqrt(best / total)
	radius := math.Hypot(rms, relativeRangeError*nearest)
	return p, max(minRadiusM, radius), true
}

func gaussNewton(readings []rangeReading, weights []float64, p geo.Point) geo.Point {
	for range 20 {
		var a11, a12, a22, b1, b2 float64
		for i, r := range readings {
			dist := geo.Dist(p, r.at)
			if dist < 1e-6 {
				continue
			}
			jx, jy := (p.X-r.at.X)/dist, (p.Y-r.at.Y)/dist
			residual := dist - r.distanceM
			w := weights[i]
			a11 += w * jx * jx
			a12 += w * jx * jy
			a22 += w * jy * jy
			b1 -= w * jx * residual
			b2 -= w * jy * residual
		}
		det := a11*a22 - a12*a12
		if math.Abs(det) < 1e-12 {
			break
		}
		dx, dy := (b1*a22-b2*a12)/det, (a11*b2-a12*b1)/det
		p = geo.Point{X: p.X + dx, Y: p.Y + dy}
		if math.Hypot(dx, dy) < 0.01 {
			break
		}
	}
	return p
}

func weightedSquares(readings []rangeReading, weights []float64, p geo.Point) float64 {
	var sum float64
	for i, r := range readings {
		residual := geo.Dist(p, r.at) - r.distanceM
		sum += weights[i] * residual * residual
	}
	return sum
}
