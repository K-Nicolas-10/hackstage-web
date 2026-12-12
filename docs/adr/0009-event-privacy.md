# 0009. Separate hardware discovery from attendee participation

Accepted. Updates ADRs 0006 and 0008.

## Decision

Bind each database to one mode. EVENT is the default. DEMO supports precise synthetic dots, visits and replay on a dedicated database. EVENT rejects legacy raw sightings, positions, zone visits and previously seen or claimed devices. Migration leaves existing history intact. Operators must manage old databases, backups and key files separately.

A factory import stages a secret and reserves a label ID. A matching rotating tag on an authenticated gateway report makes the device visible to admins. Pending devices retain a detection flag and the initial counter. They have no stored contact time, gateway or location. Radio contact alone cannot establish ownership or permission. Ignore unmatched tags. A newly imported key may need another advertisement after the resolver refreshes.

Staff record an explicit attendee choice at handout. Crowd and Wrapped require a confirmed event end. The server checks the current key, counter and choice before admitting a reading. The report age must place the reading after the decision. Off disables matching after resolver refresh and blocks processing immediately. Withdrawal clears the recap and buffered readings. The next engine tick discards the device's tracking state and unpublished contributions. Published aggregates remain.

## Data lifetime

- One server owns the five-second signal window, tracking state and hourly counts. A lost device ages out of tracking after one minute. The engine keeps the previous departure for about five minutes to count transitions. Hourly counters use bracelet IDs in memory to enforce a minimum of five contributors per group.
- Live and ten-second replay frames contain grouped totals, zone counts and 20 m density cells. Floor counts to multiples of five. Live notices use these counts and reset on restart. Store replay for 30 days.
- Publish fixed UTC hours of zone entries and transitions. Store reports for 90 days. A restart loses unfinished counts, active visits and partial recap minutes. A final partial hour closes at event end and becomes queryable at the next hour boundary.
- Only Wrapped stores per-bracelet minutes by zone. The dashboard has no recap endpoint. A change of choice or key clears these minutes. Delete remaining recaps 24 hours after the event.
- Stop accepting event readings at the scheduled end. Cleanup runs on startup and once a minute while the server runs. It retires all device keys and clears participation metadata. The resolver refreshes every 30 seconds. An offline server performs overdue cleanup when it starts.

## Limits

Grouping reduces detail. Repeated observations, known attendance and changes near rounding boundaries can still reveal information. Treat keys, participation decisions and recap totals as sensitive. Keep secrets out of logs and restrict database access. A staff confirmation currently records the choice. Self-service claiming and access to a private recap require a separate proof of possession.
