package geo

import (
	"encoding/json"
	"testing"
)

func TestPolygon(t *testing.T) {
	var triangle Polygon
	if err := json.Unmarshal([]byte(`[[0, 0], [10, 0], [0, 10]]`), &triangle); err != nil {
		t.Fatal(err)
	}
	if !triangle.Contains(Point{2, 2}) || triangle.Contains(Point{8, 8}) || triangle.Contains(Point{-1, 1}) {
		t.Fatal("wrong containment")
	}
	if got := triangle.Area(); got != 50 {
		t.Fatalf("area: got %v", got)
	}
	if got := triangle.Distance(Point{-3, 5}); got != 3 {
		t.Fatalf("distance: got %v", got)
	}
	if got := triangle.Distance(Point{1, 1}); got != 0 {
		t.Fatalf("distance inside: got %v", got)
	}
	data, _ := json.Marshal(triangle)
	if string(data) != `[[0,0],[10,0],[0,10]]` {
		t.Fatalf("json: got %s", data)
	}
}
