# Hackstage festival tracking: spec

Status: draft, 2026-12-12. Target: hackathon demo.

[ADR 0009](adr/0009-event-privacy.md) supersedes the individual tracking, history, analytics and retention rules below for real events. Detailed position history is available only in the isolated simulator.

## Goal

Track BLE bracelets across festival zones. Show ops staff a live map, give organizers analytics, and give each attendee a "Festival Wrapped" with a Spotify playlist of the sets they saw.

## Scope

| In | Out (deferred) |
| --- | --- |
| Gateway ingest API, gateway tokens | Attendee self-location, friend finding |
| Positioning: zone presence plus best-effort x/y | Precise indoor positioning, fingerprinting |
| Live map: zone occupancy, bracelet dots, gateway health | Multi-festival / multi-tenant |
| Zone capacity alerts | Push/SMS notifications |
| Time-slider replay | Bracelet search and trail UI (API exists) |
| Zone flows (Sankey), dwell and footfall stats | Ticketing or identity integration |
| Lineup import, Wrapped page, Spotify playlist | Gateway and bracelet firmware (separate repo) |
| Simulator CLI | |

## Hardware and scale

- 5 ESP-WROOM-32 gateways (ESP32, BLE 4.2, Wi-Fi 4) running our firmware. Wi-Fi to a local network, BLE scanning.
- Bracelets: ESP32-C6 boards running our firmware. Each advertises a rotating tag, not its ID ([ADR 0008](adr/0008-rotating-bracelet-tags.md)).
- Demo scale: up to 100 bracelets, 5 gateways, one site, one server (laptop or VPS).

The ESP32 shares one 2.4 GHz radio between Wi-Fi and BLE. Gateways send one batch per second to keep Wi-Fi airtime low and the BLE scan duty high.

## Users and roles

| Role | Can |
| --- | --- |
| `viewer` (ops, organizers) | Live map, alerts, replay, analytics |
| `admin` | Everything above, plus site setup, gateways, zones, lineup, bracelets |
| Gateway (token) | `IngestService.ReportSightings` only |
| Public (claim code) | `WrappedService.GetWrapped` for one bracelet |

## System overview

```
bracelet ──BLE adv──▶ ESP32 gateway ────HTTP POST 1/s──▶ Go server ──▶ Postgres
                                                           │  positioning engine (in-process, 1 Hz)
                                                           │  zone visits, alerts
                                                           ▼
                                          React SPA (Connect-ES, server streaming)
```

One Go binary serves the ConnectRPC API, the ingest endpoint, map images, and the built SPA.

## Firmware contract

Give the firmware developer [the standalone bracelet and gateway handoff](FIRMWARE.md). It covers provisioning, BLE v2 packet bytes, boot and rotation vectors, JSON reporting, retries and bench checks. The [ingest schema](../proto/hackstage/v1/ingest.proto) defines the HTTP fields.

The first matching report makes factory stock visible as pending. The server handles participation separately. Firmware never receives attendee choices or claim secrets. See [ADR 0009](adr/0009-event-privacy.md).

## Positioning

Details and trade-offs: [ADR 0002](adr/0002-zone-first-positioning.md).

Per bracelet, every second (`internal/engine`):
1. Take sightings from the last 10 s per gateway. Use the median RSSI per gateway.
2. Drop gateways with a median below −95 dBm, but keep at least the strongest one. Near the −100 dBm receiver limit a gateway decodes only the loud packets, so it reads too close.
3. Convert RSSI to distance with the log-distance model: `d = 10^((rssi_1m − rssi) / (10·n))`. `rssi_1m` and `n` are per gateway. Defaults: `rssi_1m = −59`, `n = 2.5`.
4. Estimate the position and an uncertainty radius in metres:
   - 3 or more gateways: weighted least-squares trilateration (Gauss-Newton, weights `1/d²`), clamped to the site bounds. The solver starts from the weighted centroid, the site corners, and the previous position, and keeps the best fit. Radius: the RMS residual combined with 20% of the nearest distance.
   - 2 gateways: a point on the line between them, weighted by distance. Radius: the distance to where the two range circles meet.
   - 1 gateway: the gateway position. Radius: the distance plus 20%.
5. Smooth the position and the radius with an exponential moving average (α = 0.3).
6. Resolve the zone. If the uncertainty radius is at most 8 m, use the zone polygon that contains the point. Otherwise, use the fallback zone of the strongest gateway.
7. Apply hysteresis. A bracelet enters a zone after 10 s of steady readings. It leaves after 30 s without them. It is "lost" after 60 s with no sightings.

On the demo scenario, the simulator test (`internal/engine/accuracy_test.go`) measures 94–96% correct zones for bracelets settled in a zone, a 13 m median position error, and two thirds of true positions inside the radius.

Wrapped, analytics, alerts, and flows use zone visits only. Live map dots use the x/y estimate and show the uncertainty radius.

Calibration: in setup, an admin holds a bracelet 1 m from a gateway and presses "Calibrate". The server records the median RSSI over 10 s as `rssi_1m`.

## Map

Details: [ADR 0003](adr/0003-map-in-metres.md).

- An admin uploads one image (PNG, JPEG, or SVG, at most 20 MB). The demo uses the previous festival map.
- Scale: the admin clicks two points and enters the real distance. The server stores metres per pixel.
- All coordinates (gateways, zone polygons, positions) are metres from the image top-left corner, with y pointing down.
- Zones are polygons drawn in the setup editor. Each zone has a name, a kind (`stage`, `bar`, `food`, `camping`, `entrance`, `other`), a colour, and an optional capacity.
- Each gateway has a position and a fallback zone.

## Data model

New migrations. Names are indicative.

| Table | Columns | Notes |
| --- | --- | --- |
| `site` | `id`, `name`, `timezone`, `map_image bytea`, `map_mime`, `map_width_px`, `map_height_px`, `metres_per_px` | One row |
| `gateways` | `id text` (name, e.g. `gw-main-1`), `token_hash`, `x_m`, `y_m`, `zone_id`, `rssi_1m`, `path_loss_n`, `firmware_version`, `last_seen_at`, `last_uptime_ms` | Token shown once at creation |
| `zones` | `id`, `name`, `kind`, `color`, `polygon jsonb` (`[[x,y],…]` in m), `capacity int null` | |
| `bracelets` | `id bigint` (generated), `key bytea` (16 bytes), `counter` (last seen), `claim_code text unique`, `battery`, `last_seen_at` | No personal data. Key is secret |
| `sightings` | `gateway_id`, `bracelet_id`, `rssi_mean`, `rssi_max`, `count`, `seen_at` | Raw data. Index on `seen_at`. Keep 7 days |
| `positions` | `bracelet_id`, `at`, `x_m`, `y_m`, `radius_m`, `zone_id` | Every 2 s per active bracelet. Used by replay. Keep 30 days |
| `zone_visits` | `bracelet_id`, `zone_id`, `entered_at`, `left_at null` | Open while present. Used by stats, flows, and Wrapped |
| `alerts` | `id`, `zone_id`, `level` (`warn`, `critical`), `opened_at`, `closed_at`, `peak_count` | |
| `performances` | `id`, `zone_id` (stage), `artist`, `spotify_artist_id null`, `starts_at`, `ends_at` | Lineup |
| `wrapped` | `bracelet_id`, `generated_at`, `stats jsonb`, `playlist_url` | Cached result |

The engine keeps live state (smoothing, hysteresis, current zone) in memory. On restart it rebuilds that state from the last 60 s of sightings and the open `zone_visits`.

## API (ConnectRPC)

Sketch only. Final shapes live in `proto/hackstage/v1/`.

| Service | RPC | Auth |
| --- | --- | --- |
| `IngestService` | `ReportSightings` | Gateway token |
| `SiteService` | `GetSite`, `UpdateSite`, `SetScale` | viewer read, admin write |
| `GatewayService` | `ListGateways`, `CreateGateway` (returns token once), `UpdateGateway`, `RotateToken`, `DeleteGateway`, `Calibrate` | viewer read, admin write |
| `ZoneService` | `ListZones`, `CreateZone`, `UpdateZone`, `DeleteZone` | viewer read, admin write |
| `LiveService` | `Watch` (server stream, 1 snapshot/s: zone counts, bracelet dots, gateway health, capacity alerts and rapid arrivals) | viewer |
| `HistoryService` | `GetRange`, `GetFrames(from, to, step)`, `GetActivity` for replay | viewer |
| `AnalyticsService` | `GetReport(from, to)` (footfall, unique visitors, dwell, zone transitions and capacity incidents) | viewer |
| `PrivacyService` | `Inventory`, `SetEventEnd`, `SetParticipation` | admin, event only |
| `LineupService` | `ListPerformances`, `ImportPerformances` (CSV), `UpdatePerformance` | viewer read, admin write |
| `WrappedService` | `GetWrapped(claim_code)`, `DeleteMyData(claim_code)` | Public, rate limited |

Plain HTTP (not Connect): `GET /map/image` and `PUT /map/image` (admin). These keep large bodies out of protobuf.

The auth interceptor gains two exceptions. Ingest RPCs check gateway tokens. Wrapped RPCs are public. Viewer access becomes an explicit allowlist of read RPCs. Everything else stays admin only.

## Alerts

- Zones with a capacity get `warn` at 80% and `critical` at 100% of current occupancy.
- An alert closes when occupancy stays below 70% for 60 s or capacity is removed.
- Rapid arrivals appear when net occupancy grows by at least five and 20% of capacity in one minute.
- Gateway offline (no batch for 15 s) appears in the live view as a health warning, not an alert.

## Analytics

- Footfall per zone per hour: count of visits entered.
- Unique visitors per zone per day.
- Dwell: median and p90 visit length per zone.
- Flows: count of transitions from zone A to zone B, where the next visit starts within 5 min of leaving A. Shown as a Sankey per selected window.
- Replay: frames from `positions` at the chosen step (default 10 s). The slider plays them back at 1×, 10×, 30×, 60× or 100×. Both maps offer dots and a density heatmap.

## Festival Wrapped (future design)

These ideas require separate design review. Event mode currently saves only zone minutes for participants who choose Wrapped. Firmware has no claim or playlist responsibilities.

- Each bracelet has a printed claim code (10 chars, Crockford base32, about 50 bits) and a QR code linking to `/wrapped/<code>`.
- The page is mobile first and needs no login. It shows total time on site, time per zone, top stage, longest set attended, and the artists seen.
- "Saw an artist" means the visit overlapped the performance by at least 15 min, or by at least 50% of the set.
- The playlist takes the top 3 tracks per artist seen, ordered by when the set was played. The server creates it in the festival Spotify account and makes it public. The page links to it. See [ADR 0007](adr/0007-spotify-festival-account.md).
- Wrapped generation runs on demand once the attendee's last visit has closed, and is cached. An admin can trigger it for all bracelets.
- Lineup import: a CSV with columns `stage,artist,starts_at,ends_at,spotify_artist_id`. If an ID is empty, the server resolves it with Spotify search and an admin confirms it.

## Event privacy

[ADR 0009](adr/0009-event-privacy.md) defines participation, aggregation and deletion. The admin handout screen records an explicit choice. Pending and off devices contribute no readings. Only the simulator supports individual replay.

## Frontend

Details: [ADR 0004](adr/0004-react-spa-served-by-go.md) and [ADR 0005](adr/0005-live-updates-connect-streaming.md).

- `web/`: React, Vite+, TypeScript, Connect-ES with TanStack Query, TanStack Router, Tailwind, shadcn/ui and Hugeicons.
- Map: SVG layers (image, zones, gateways, dots) with d3-zoom for pan and zoom. Charts: d3-sankey for flows, Recharts for bars and lines.
- Routes:
  - `/login`
  - `/live`: map with zones coloured by occupancy and capacity, bracelet dots, gateway health, alerts panel
  - `/replay`: map with a time slider
  - `/analytics`: footfall, dwell, Sankey
  - `/setup` (admin): map upload, scale, gateway placement and calibration, zone polygon editor
  - `/lineup` (admin): CSV import and Spotify ID confirmation
  - `/participation` (admin) for handout and key retirement
  - `/wrapped/:code` (public)

## Simulator

`cmd/simulate` sends batches through the real ingest API with real gateway tokens.

- Reads gateways and zones from a scenario file (built-in demo by default). `simulate provision` registers the zones, gateways (with fallback zones), and bracelets, and writes the tokens and keys to a gitignored file. Simulated bracelets follow the firmware rules for tags and counters. `-rotate` shortens the rotation period for tests. With `simulate live -site`, the simulator reads zones and provisioned gateway positions from the database at startup.
- Spawns N bracelets that walk between zones. Stages attract more bracelets during their scheduled sets.
- RSSI uses the log-distance model, plus Gaussian noise (σ = 4 dB) and 10% packet loss.
- `cmd/simulate seed --hours 8` writes `zone_visits`, `positions` and `alerts` directly. This gives analytics, replay, and Wrapped some history to show.

## Milestones

1. **Ingest:** ingest proto, gateway CLI and tokens, sightings storage, simulator in live mode. Then hand the firmware contract to the firmware repo.
2. **Engine:** positioning, zone resolution, zone visits, `LiveService.Watch`.
3. **Web shell and live map:** Vite app, Go embedding, login, `/live`, `/setup`.
4. **Analytics:** alerts, replay, analytics, Sankey, simulator seed mode.
5. **Wrapped:** lineup import, Wrapped page, Spotify playlist, retention job, delete my data.

## Open questions

- Festival map image and the real distance for scale.
- Lineup data, and whether stages map one-to-one to zones.
- Network on site: does a local router serve gateways and the server? Is the server on site or on a VPS?
- Gateway mounting height and power. Both affect `rssi_1m` and `n`.
- Festival Spotify account and app registration. Check the current Spotify Web API access rules for playlist creation and artist top tracks.
