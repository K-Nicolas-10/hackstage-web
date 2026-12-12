# 0008: Bracelets advertise rotating tags, not IDs

Status: accepted, 2026-12-12

## Context

A bracelet with a static advertised ID can be read by any phone over BLE, without pairing. Android scan results and iOS foreground scans both expose manufacturer data. Anyone can then follow one attendee across the site. Anyone can also copy the payload and inject fake sightings into that attendee's zone visits and Wrapped.

Bracelets have no synced clock. They can be off for days between setup and the festival.

## Decision

- Each bracelet holds a random 128-bit key and a 32-bit counter. The server generates the key or imports it from a factory batch. The firmware stores it in flash.
- Every 15 minutes of powered-on time, the bracelet increments the counter and computes `mac = HMAC-SHA256(key, "HSv2" ‖ counter as 4 big-endian bytes)`. It advertises `tag = mac[0:8]` and `sealed_battery = battery XOR mac[8]`. It changes to a new non-resolvable private address at the same moment.
- A counter never repeats. At boot the bracelet sets `counter = saved + 64` and saves it. It saves again every 64 rotations.
- Gateways forward the tag and the sealed battery unchanged. They aggregate per tag.
- The server keeps a map from tag to bracelet and counter. For each bracelet, the map holds the counters from one before the last seen counter to 1024 after it. The server reloads keys every 30 s, and at most 5 s after it sees an unknown tag. It drops tags that are not in the map.
- When a bracelet rotates inside a 1 s window, a gateway reports two tags. The server merges them into one sighting.

## Alternatives

- **Static IDs (ADR 0006 before this change):** simplest, but they allow tracking and spoofing by anyone.
- **Time-based slots (like Eddystone-EID):** need a clock on the bracelet, and the clock drifts while the bracelet is off.
- **Counter in clear text next to the tag:** easier server lookup, but the counter value links consecutive tags.
- **Battery in clear text, or in coarse steps:** the slow-changing value links consecutive tags.
- **AES-128 instead of HMAC-SHA256:** the ESP32-C6 has hardware for both, and HMAC is simpler to specify.

## Consequences

- An observer can follow a bracelet for at most one 15-minute period. Movement continuity across a rotation can still link tags in a sparse crowd.
- A recorded tag can be replayed while its counter remains in the resolver window. Rotation alone does not close that window.
- Stage factory keys with `bracelets import` or generate keys with `bracelets create`. First contact leaves participation pending. See the [firmware handoff](../FIRMWARE.md).
- The server stores keys in clear text, because it must compute tags. A database leak allows tracking. Protect backups like credentials.
- If a bracelet runs more than 1024 rotations (about 10 days powered on) or reboots more than 16 times from its last aligned checkpoint without a server counter update, the server cannot resolve it. Rekey it.
- The advertisement still shows that a device is a Hackstage bracelet, through the company ID and the `"HS"` magic.
- Start-up computes about 1026 tags per bracelet. That takes under a second for 1,000 bracelets.
