package site

import (
	"bytes"
	"encoding/xml"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/bmardale/hackstage-web/internal/auth"
	"github.com/bmardale/hackstage-web/internal/database"
)

func Image(data []byte) (database.SetImageParams, error) {
	var out database.SetImageParams
	if len(data) > 20<<20 {
		return out, invalid("Map exceeds 20 MB")
	}
	cfg, kind, err := image.DecodeConfig(bytes.NewReader(data))
	if err == nil && (kind == "png" || kind == "jpeg") {
		if cfg.Width > 32768 || cfg.Height > 32768 || cfg.Width*cfg.Height > 100_000_000 {
			return out, invalid("Map dimensions too large")
		}
		if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
			return out, invalid("Invalid map image")
		}
		return database.SetImageParams{MapImage: data, MapMime: "image/" + kind, Width: int32(cfg.Width), Height: int32(cfg.Height)}, nil
	}
	var svg struct {
		XMLName xml.Name `xml:"svg"`
		Width   string   `xml:"width,attr"`
		Height  string   `xml:"height,attr"`
		ViewBox string   `xml:"viewBox,attr"`
	}
	if xml.Unmarshal(data, &svg) != nil {
		return out, invalid("Upload a PNG, JPEG or SVG map")
	}
	dimension := func(v string) float64 { n, _ := strconv.ParseFloat(strings.TrimSuffix(v, "px"), 64); return n }
	w, h := dimension(svg.Width), dimension(svg.Height)
	if parts := strings.Fields(strings.ReplaceAll(svg.ViewBox, ",", " ")); (w == 0 || h == 0) && len(parts) == 4 {
		w, h = dimension(parts[2]), dimension(parts[3])
	}
	if !(w >= 1 && h >= 1 && w <= 32768 && h <= 32768) {
		return out, invalid("SVG needs valid dimensions or a viewBox")
	}
	return database.SetImageParams{MapImage: data, MapMime: "image/svg+xml", Width: int32(math.Round(w)), Height: int32(math.Round(h))}, nil
}

func (s *Service) MapHandler(a *auth.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
		ctx := r.Context()
		user, err := a.Session(ctx, r)
		if err != nil {
			http.Error(w, "Login required", 401)
			return
		}
		switch r.Method {
		case "GET", "HEAD":
			row, err := s.q.GetImage(ctx)
			if err != nil {
				http.Error(w, "Cannot read map", 500)
				return
			}
			if len(row.MapImage) == 0 {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", row.MapMime)
			w.Write(row.MapImage)
		case "PUT":
			if !user.Admin() {
				http.Error(w, "Admin required", 403)
				return
			}
			data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 20<<20))
			if err != nil {
				http.Error(w, "Cannot read map. Limit 20 MB.", 413)
				return
			}
			img, err := Image(data)
			if err != nil {
				http.Error(w, err.Error(), 400)
				return
			}
			if err := s.q.SetImage(ctx, img); err != nil {
				http.Error(w, "Cannot save map", 500)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		default:
			w.Header().Set("Allow", "GET, HEAD, PUT")
			w.WriteHeader(405)
		}
	}
}
