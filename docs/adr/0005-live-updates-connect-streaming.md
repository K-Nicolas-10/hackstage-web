# 0005: Live updates via Connect server streaming

Status: accepted, 2026-12-12

## Context

The live map needs zone counts, bracelet dots, gateway health, and alerts about once per second. The demo has at most 100 bracelets and a handful of viewers.

## Decision

`LiveService.Watch` is a server-streaming RPC. It sends a full snapshot every second. The engine publishes each tick to an in-process fan-out, and each stream reads the latest snapshot.

## Alternatives

- **Polling:** simpler, but wastes requests and adds latency.
- **WebSocket or SSE outside Connect:** a second protocol and a second auth path.
- **Deltas instead of snapshots:** smaller payloads, but they need resync logic. A snapshot is about 10 KB at demo scale.

## Consequences

- Connect-ES streams over `fetch` in browsers. Proxies must not buffer responses.
- The HTTP server must not set a `WriteTimeout` that would cut long streams.
- Past roughly 5,000 bracelets, we switch to deltas or a viewport filter.
