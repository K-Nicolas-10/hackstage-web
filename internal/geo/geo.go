// Package geo holds site geometry in metres from the map top-left, with y pointing down.
package geo

import (
	"encoding/json"
	"fmt"
	"math"
)

type Point struct{ X, Y float64 }

// MarshalJSON writes a point as [x, y], the format of zone polygons in the database and scenarios.
func (p Point) MarshalJSON() ([]byte, error) { return json.Marshal([2]float64{p.X, p.Y}) }

func (p *Point) UnmarshalJSON(data []byte) error {
	var xy [2]float64
	if err := json.Unmarshal(data, &xy); err != nil {
		return fmt.Errorf("point: want [x, y]: %w", err)
	}
	p.X, p.Y = xy[0], xy[1]
	return nil
}

func Dist(a, b Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }

type Polygon []Point

func (poly Polygon) Contains(p Point) bool {
	inside := false
	for i, j := 0, len(poly)-1; i < len(poly); j, i = i, i+1 {
		a, b := poly[i], poly[j]
		if (a.Y > p.Y) != (b.Y > p.Y) && p.X < (b.X-a.X)*(p.Y-a.Y)/(b.Y-a.Y)+a.X {
			inside = !inside
		}
	}
	return inside
}

func (poly Polygon) Area() float64 {
	var sum float64
	for i, p := range poly {
		q := poly[(i+1)%len(poly)]
		sum += p.X*q.Y - q.X*p.Y
	}
	return math.Abs(sum) / 2
}

// Distance returns 0 for a point inside the polygon, else the distance to its nearest edge.
func (poly Polygon) Distance(p Point) float64 {
	if poly.Contains(p) {
		return 0
	}
	best := math.Inf(1)
	for i, a := range poly {
		b := poly[(i+1)%len(poly)]
		best = min(best, segmentDistance(p, a, b))
	}
	return best
}

func (poly Polygon) Bounds() (lo, hi Point) {
	lo, hi = poly[0], poly[0]
	for _, p := range poly {
		lo = Point{min(lo.X, p.X), min(lo.Y, p.Y)}
		hi = Point{max(hi.X, p.X), max(hi.Y, p.Y)}
	}
	return lo, hi
}

func segmentDistance(p, a, b Point) float64 {
	dx, dy := b.X-a.X, b.Y-a.Y
	lengthSq := dx*dx + dy*dy
	if lengthSq == 0 {
		return Dist(p, a)
	}
	t := max(0, min(1, ((p.X-a.X)*dx+(p.Y-a.Y)*dy)/lengthSq))
	return Dist(p, Point{a.X + t*dx, a.Y + t*dy})
}
