package web

import (
	"embed"
	"io/fs"
	"net/http"
	"strings"
)

//go:embed all:dist
var assets embed.FS

func Handler() http.Handler {
	root, _ := fs.Sub(assets, "dist")
	files := http.FileServerFS(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "no-cache")
			r.URL.Path = "/"
			if _, err := fs.Stat(root, "index.html"); err != nil {
				http.Error(w, "Run make web-build first", 503)
				return
			}
		}
		files.ServeHTTP(w, r)
	})
}
