# 0001: Gateway ingest over HTTP POST batches

Status: accepted, 2026-12-12

## Context

We have 5 ESP-WROOM-32 gateways and write their firmware, so we choose the transport. The demo runs one server. The ESP32 shares one 2.4 GHz radio between Wi-Fi and BLE. Each Wi-Fi transmission takes scan time away from BLE.

## Decision

Each gateway POSTs one JSON batch per second to the Connect unary RPC `IngestService.ReportSightings`. Every gateway has its own bearer token. The server stores only the token's hash. Each sighting carries `age_ms`, and the server computes `seen_at = received_at - age_ms`.

## Alternatives

- **MQTT (Mosquitto):** standard for IoT fleets and better on lossy links. It adds a broker to run and secure, and 5 gateways do not need one.
- **WebSocket per gateway:** lower latency, but the firmware must handle reconnects and keepalives, and 1 s latency is enough.
- **Gateway timestamps:** need SNTP on every gateway and break when sync fails. `age_ms` avoids clock sync, and Wi-Fi latency adds less than 100 ms of error on a LAN.

## Consequences

- The firmware needs only an HTTP client and a JSON encoder.
- Connect accepts JSON unary calls as plain POSTs, so the proto stays the single contract.
- With more than about 50 gateways, or links that drop often, we revisit MQTT.
