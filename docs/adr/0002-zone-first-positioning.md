# 0002: Zone-first positioning, best-effort trilateration

Status: accepted, 2026-12-12

## Context

We want both a dot on the map (x/y) and reliable "time spent at stage X" for Wrapped and analytics. We have 5 gateways outdoors. BLE RSSI varies by 5–10 dB from body shadowing, crowd density, and orientation. With few gateways, RSSI trilateration typically errs by 5–10 m or more.

## Decision

- Estimate x/y with weighted least-squares trilateration on median-filtered RSSI, using a per-gateway log-distance model. Smooth it with an EMA. Report an uncertainty radius.
- Resolve the zone from the polygon that contains the point, but only when the uncertainty is at most 8 m. Otherwise use the fallback zone of the strongest gateway.
- Apply hysteresis to zone changes: enter after 10 s, leave after 30 s.
- Analytics, alerts, flows, and Wrapped read zone visits only, never raw x/y.

## Alternatives

- **One gateway = one zone:** most robust, but it cannot draw dots or zones without a gateway.
- **RSSI fingerprinting (kNN):** more accurate, but it needs a survey walk over the whole site, and the crowd at showtime differs from the survey.
- **AoA (BLE 5.1 direction finding):** needs antenna arrays. The ESP32 (BLE 4.2) does not support it.

## Consequences

- Dots look plausible but are approximate. The UI shows the uncertainty circle.
- Calibration per gateway (`rssi_1m`, `n`) matters. Setup includes a calibration step.
- Gateway placement drives accuracy. Place gateways at 2–3 m height, with clear line of sight. Avoid metal stage structures.
- Gateways must surround the zones, not stand in a line. Points on either side of a line of gateways give the same distances, so the solver can place a bracelet on the wrong side. In the first demo layout, all gateways stood in one band, and zone accuracy fell to 81%. A five-point layout (four corners and the centre) reached 94%.
- Readings near receiver sensitivity overstate signal strength, because only the loud packets get through. The engine drops readings below −95 dBm.
- The engine sits behind an interface. We can swap in fingerprinting later without changing consumers.
