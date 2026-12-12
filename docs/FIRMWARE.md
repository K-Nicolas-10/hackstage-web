# Hackstage firmware handoff · BLE v2 / ingest v1

Build two independent programs. The bracelet broadcasts a rotating BLE tag. The gateway counts packets per tag and sends one JSON report per second. The server recognizes hardware, records attendee choices and calculates occupancy.

**First bench target** — With the test key below, the first boot should produce tag `e5dea79451bf89cb`. The gateway should report `5d6nlFG/ics=`. The admin should see one detected, pending bracelet. A blank crowd map is expected.

| Device | Provision once | Keep off the device |
| --- | --- | --- |
| Bracelet · ESP32-C6 | Unique random 16-byte key and durable uint32 checkpoint initialized to 0 | Attendee details, dashboard ID, gateway token |
| Gateway · ESP-WROOM-32 | Wi-Fi configuration, server origin, TLS trust configuration and its own bearer token | Bracelet keys, label IDs, attendee choices |

Keep credentials out of source, serial logs and crash reports. Use the public test key only on a disposable bench setup. Never clone it onto event stock.

## 1. Bracelet

Use legacy, non-connectable BLE advertising every 250 ms at 0 dBm. The gateways scan BLE 4.2 advertisements. Put the complete payload in the advertisement itself. Omit the device name, serial number, counter and scan response. Use a new non-resolvable private BLE address at boot and on every tag rotation. Stop advertising while updating both address and payload so the old address never carries the new tag.

### Counter and power loss

1. Read the stored checkpoint. Add 64 with overflow checking. Commit that value durably **before** transmitting. A new unit starts on air at 64.
2. Every 15 minutes of powered time, increment the in-memory counter by one. Before using a multiple of 64, commit it as the new checkpoint. Rotate the address and tag together.
3. On reboot, repeat step 1. For example, power loss at 65 leaves checkpoint 64 and the next boot uses 128. Use atomic storage. If persistence fails, the checkpoint is missing on a provisioned unit, or arithmetic would wrap, stop advertising and request service. Never reset a counter under the same key.

The server initially recognizes counters 0–1024 inclusive. Its lookup window spans one below the saved server counter through 1024 above it, bounded to uint32. Pending devices advance the saved counter only on first detection. Off devices do not advance it. Repeated reboots can exhaust the window. Rekey and reset the checkpoint together if that happens.

### Packet construction

Decode the key from hex to 16 raw bytes. Take the movement energy, an integer from 0 to 100 averaged over the last minute. Refresh byte 18 every minute without changing the tag or address. Sample the accelerometer in short bursts and let it sleep in between. Use zero-based byte indexes.

```text
message = 48 53 76 32 || uint32_big_endian(counter)
digest  = HMAC-SHA256(key, message)
tag     = digest[0:8]
sealed  = energy XOR digest[8]
```

The prefix is ASCII `HSv2` with no trailing zero. The message is exactly eight bytes. The HMAC prefix differs from the on-air header. Concatenate raw bytes in the order shown.

| Offset in 19-byte advertising data | Bytes | Meaning |
| --- | --- | --- |
| 0–2 | `02 01 06` | Flags AD structure |
| 3–4 | `0F FF` | Length 15 including AD type, then manufacturer type |
| 5–6 | `FF FF` | Little-endian test company ID 0xFFFF |
| 7–9 | `48 53 02` | ASCII HS and binary version 2 |
| 10–17 | 8 bytes | Tag in digest order |
| 18 | 1 byte | Sealed energy, 0 to 100 after unsealing |

If the SDK adds AD length and type, supply only the 14 bytes starting at offset 5. If it also takes the company ID separately, supply the 12 bytes starting at offset 7. The test ID is a prototype setting. Coordinate any replacement on both firmware targets.

### Known answers

Public test key `000102030405060708090a0b0c0d0e0f`, energy 87%. First boot HMAC input `48 53 76 32 00 00 00 40`.

| Counter | Tag hex | JSON tag | Mask decimal | Sealed decimal |
| ---: | --- | --- | ---: | ---: |
| 0 · algorithm check | `8f1e5ca5ef4f2311` | `jx5cpe9PIxE=` | 49 | 102 |
| 64 · first boot | `e5dea79451bf89cb` | `5d6nlFG/ics=` | 63 | 104 |
| 65 · first rotation | `b24dcaa3978f21cc` | `sk3Ko5ePIcw=` | 77 | 26 |
| 128 · reboot after 65 | `58962054e1ec4447` | `WJYgVOHsREc=` | 1 | 86 |

Full first-boot advertising data at 87% energy

```text
02 01 06 0F FF FF FF 48 53 02 E5 DE A7 94 51 BF 89 CB 68
```

## 2. Gateway

Scan continuously and allow duplicate packets. Keep scanning independent of HTTP requests. Walk the length-prefixed AD structures with bounds checks. Stop at a zero length and reject truncated structures. Flags can move or be absent. Match length 15, type FF and the five bytes `FF FF 48 53 02`. Read the next eight bytes as the tag and the last byte as the sealed energy. Ignore other versions, companies and unrelated devices.

For each one-second window, group by the eight tag bytes. Keep an RSSI sum, strongest RSSI, count, latest sealed byte and monotonic time of the latest packet. Send one record per tag. Two tags across a rotation are two records. The server merges them. Never send or persist BLE addresses. Do not log tags or request bodies.

| JSON field | Wire value |
| --- | --- |
| `firmwareVersion` | String, at most 64 UTF-8 bytes |
| `uptimeMs` | Monotonic milliseconds since boot, 0 through 9223372036854775807. A decimal string works for protobuf JSON uint64 |
| `sightings` | Array of at most 256 records, unique by tag. Send an empty array when quiet |
| `tag` | Standard padded base64 of the eight raw bytes |
| `rssiMean` | Integer mean in dBm, −127 through 0. Round to nearest integer |
| `rssiMax` | Strongest sample in dBm, from rssiMean through 0 |
| `count` | Packet count, 1 through 2147483647 |
| `ageMs` | Send time minus last packet time in monotonic milliseconds, 0 through 15000 |
| `sealedBattery` | Latest sealed byte as an unsigned integer, 0 through 255. It carries the movement energy. Forward unchanged |

Use HTTPS with certificate validation outside local bench testing. Send a plain JSON POST every second to the path below. The bearer token identifies the gateway. No login, gateway ID, wall-clock timestamp or gRPC framing is needed. The server marks the gateway offline after 15 seconds of silence.

### Bench request

Set `ORIGIN` to the server origin without a trailing slash and `GW_TOKEN` to the gateway token. Local curl can use `http://localhost:8080`. A physical gateway needs a reachable host. Use the first-boot packet above with four RSSI samples of −74, −73, −71 and −66 dBm.

```sh
curl -i "$ORIGIN/hackstage.v1.IngestService/ReportSightings" \
  -H "Authorization: Bearer $GW_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"firmwareVersion":"bench-1","uptimeMs":"123456","sightings":[{"tag":"5d6nlFG/ics=","rssiMean":-71,"rssiMax":-66,"count":4,"ageMs":180,"sealedBattery":104}]}'
```

Empty heartbeat body

```json
{"firmwareVersion":"bench-1","uptimeMs":"124456","sightings":[]}
```

### Failure handling

- **200** with `{}` acknowledges the batch. Unknown tags are silently dropped. Acknowledgment says nothing about enrollment or participation.
- **400** rejects the entire invalid batch. Drop it and increment an error counter. Check tag length, duplicates, bounds and JSON types.
- **401** indicates missing or invalid credentials. Check the provisioned token before retrying.
- **Timeout or 5xx** — retry once, then discard. Buffer at most ten seconds of aggregated records in RAM. Rebuild JSON and recompute each age on every attempt. Drop stale records. Prefer fresh windows because positioning uses the last five seconds. A retry can duplicate a delivered request.
- **More than 256 tags** — split the window into bounded requests with disjoint tags. Keep the same per-tag sample times. Count any dropped records locally.

## 3. Integration checklist

The backend operator runs these commands once in the web repository against a fresh, migrated **EVENT** bench database. Use a separate database from the simulator. The gateway command prints its secret once. Share it privately.

```sh
make -s gateways ARGS="create bench-1 15 15"
printf '%s\n' 000102030405060708090a0b0c0d0e0f | make -s bracelets ARGS=import
```

1. **Heartbeat** — send the empty body once per second. Check gateway health. Stop for at least 15 seconds and check that it goes offline.
2. **Discovery** — send the bench request repeatedly. Allow up to 30 seconds for a key refresh. Under **Setup → Bracelet handout**, the imported ID should appear once as detected and pending. No tracking starts. An unknown tag must create no row.
3. **Hardware** — replace curl with the scanner and one bracelet. Compare the raw first-boot packet, rotate once, then power cycle. Check the three known answers above, a changed address each time and a single inventory row. Real energy readings change only the last payload byte for a given counter.
4. **Negative tests** — duplicate a tag inside one batch and expect 400. Omit authorization and expect 401. Disconnect Wi-Fi and check that the queue stays bounded and ages increase.
5. **Crowd test** — use at least five independently keyed bench units. Configure a zone and assign the gateway to it. An admin must schedule retirement and enable crowd participation for each test unit. Maintain stable reports for over ten seconds. Expect a grouped zone count of five. Turn one off through handout and check suppression. Never infer consent from reception.

For factory batches, deliver one unique 32-digit hex key per line, without a header, through a protected channel. Keep the physical order so the operator can match the returned `line,id` labels. The import is atomic and accepts up to 10,000 keys. Alternatively, the operator can generate an `id,key` CSV with `make -s bracelets ARGS="create 100"` for flashing. Use only one provisioning path per key.

The server cannot switch a transmitter off over this one-way link. Offer a way to leave the bracelet powered down or return it. Event retirement clears server keys. Reusing the hardware for another event requires fresh keys.
