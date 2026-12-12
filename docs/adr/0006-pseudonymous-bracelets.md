# 0006: Pseudonymous bracelets, no personal data

Status: accepted, 2026-12-12

## Context

Location tracking of people is personal data under GDPR, even under a pseudonym, because the bracelet singles out one person. We have no GDPR review yet. Wrapped needs a way for an attendee to reach their own data.

## Decision

- A bracelet holds a numeric ID and a random claim code, printed with a QR code. We store no names, emails, or ticket links.
- Whoever holds the claim code can open Wrapped and delete the bracelet's data.
- Retention: sightings 7 days, positions 30 days, zone visits and Wrapped 90 days. A daily job enforces this.
- Wearing a bracelet is opt-in, with a notice at handout.
- Attendee self-location and friend finding wait for a GDPR review.

## Alternatives

- **Email on claim:** easier delivery of Wrapped, but it adds direct identifiers, consent records, and a deletion process.
- **Ticket link:** full identity scope. Out of scope for a demo.
- **Rotating advertised IDs:** stops third parties from tracking a bracelet over the air, but needs a shared key scheme in the firmware. Deferred.

## Consequences

- A lost claim code means a lost Wrapped. We have no recovery path.
- Static bracelet IDs can be sniffed by anyone with a BLE scanner. That is acceptable for the demo but not for production.
- Claim codes have about 50 bits of entropy. Rate limiting on `WrappedService` blocks enumeration.
