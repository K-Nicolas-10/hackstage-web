// Package live fans engine snapshots out to LiveService streams.
package live

import (
	"sync"

	v1 "github.com/bmardale/hackstage-web/internal/gen/hackstage/v1"
)

// Hub keeps the latest snapshot. Streams wait for the next one instead of queueing, so a slow client skips snapshots.
type Hub struct {
	mu      sync.Mutex
	latest  *v1.WatchResponse
	changed chan struct{}
	closed  chan struct{}
}

func NewHub() *Hub {
	return &Hub{changed: make(chan struct{}), closed: make(chan struct{})}
}

// Publish takes ownership of snapshot. Callers must not change it afterwards, because streams send it concurrently.
func (h *Hub) Publish(snapshot *v1.WatchResponse) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.latest = snapshot
	close(h.changed)
	h.changed = make(chan struct{})
}

func (h *Hub) Latest() (*v1.WatchResponse, <-chan struct{}) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.latest, h.changed
}

// Close ends all streams. The server calls it before shutdown, because http.Server.Shutdown waits for open streams.
func (h *Hub) Close() { close(h.closed) }
