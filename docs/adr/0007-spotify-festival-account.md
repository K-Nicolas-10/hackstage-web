# 0007: Wrapped playlists in the festival Spotify account

Status: accepted, 2026-12-12

## Context

Wrapped should give each attendee a playlist of the artists they saw. Spotify apps in development mode allow only a short allowlist of users to authorize. Attendee OAuth would also bring Spotify identities into our data.

## Decision

- The server holds a refresh token for one festival Spotify account. It is configured by an environment variable, never stored in the repo.
- For each Wrapped, the server creates a public playlist in that account with the top 3 tracks per artist seen, and caches the URL.
- The attendee opens the link and can follow or copy the playlist.

## Alternatives

- **Attendee OAuth:** the playlist lands in their own library, but dev-mode limits and extra personal data rule it out for the demo.
- **No Spotify, artist list only:** safe fallback if API access fails.

## Consequences

- The festival account accumulates one playlist per attendee. A cleanup job can delete them after the retention period.
- Spotify rate limits apply to one account. Generation runs in a queue, one playlist at a time.
- Spotify has restricted Web API endpoints for new apps before. Before milestone 5, check that playlist creation, search, and artist top tracks still work for our app. If not, fall back to the artist list.
