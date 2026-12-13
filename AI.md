# AI disclosure

The HACKSTAGE rules ask teams to say which parts of their project AI made. We built BPConnect on 12 and 13 December 2026.

## What we did ourselves

The ideas are ours: a festival "Wrapped" made from BLE bracelets and stage gateways, the live crowd dashboard, replay, forecast, the privacy model and the merch shop. AI drafted the screens, and we picked the drafts, set the direction and asked for changes. All four of us planned the hardware together: ESP32 gateways at the stage zones, bracelets that broadcast rotating tags, and a server that puts each bracelet in the zone whose gateway hears it loudest.

## What AI made

Treat every line of code, every piece of text and every image in this repository as AI-generated. That includes the Go server (ingest, positioning engine, zone visits, live stream, replay history, analytics, alerts, auth, the `cmd/` CLIs, the simulator and the demo seeder), the SQL migrations and queries, and the whole React app: dashboard pages, the Wrapped story and share card, the energy story, the shop, the splash and the logo animation. AI also wrote the README, `docs/SPEC.md`, the ADRs, the firmware handoff, the bench runbook, and our commit messages and pull requests.

The six tees in `web/src/shop/assets/` came from Google's Gemini image model ("Nano Banana", `gemini-3.1-flash-image-preview`), using the prompts in `web/src/shop/generate_merch.py`. The shop page marks them as AI-made.

The demo data is synthetic: the simulated bracelets, their movement, past incidents and the seeded history. Artist names in the demo lineup are placeholders, not a real festival's.

## Tools

Claude Code, running Claude Opus models inside T3 Code, wrote most of the code. Its commits are authored "T3 Code" or carry a `Co-Authored-By: Claude` trailer. Amp did part of the server work and signs its commits with `Co-authored-by: Amp`. We also used ChatGPT and Nexus Fireworks during the build, and the Gemini image model for the tees.

To see which tool made a commit, run `git log --format='%an %s%n%b'`.
