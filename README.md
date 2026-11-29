# VOJAĜO — Explore & Track

A self-hosted GPS tracker and travel companion for a camper van. It turns the
position data of the **router already on board** (Teltonika **RUTX50** with
GPS) into a logbook of drives, stops, overnight stays and trips — no
subscription SIM, no third-party tracking service.

## What it does

- **Map** with route colouring by trip day, speed, elevation or km from start;
  a colourful or subtle map style, light/dark theme, optional terrain shading
  and layer toggles (overnight stays, places, km markers). Tapping the route
  shows day, time, speed and elevation of every pass. Stretches driven more
  than once (out and back on the same road) are drawn nested, widest for the
  earliest drive, so every day's colour stays visible. Optionally (off by
  default) gaps in the recorded data are marked with dashed stripes.
- **Automatic logbook**: drives, short stops and overnight stays are detected
  on the server from the raw positions — even when the app is closed. Places
  get a name (reverse geocoding) and the weather at the time of the visit.
- **Travel diary**: one entry per day, written during or after the trip (made
  for typing on a phone): text with photos placed between the paragraphs.
  Photos are chosen and uploaded first, wait in a tray, and are then tapped or
  dragged to the right spot; a single leading photo becomes the cover, several
  become a collage. The route (with a small map), weather, stops and places
  are a collapsible aid while a day is still empty and move below the text
  once it is written.
- **Trips**: named time spans over the logbook that bundle drives, stays,
  places, notes and photos, with statistics, a kilometres-per-day chart,
  elevation and speed profiles, and previous/next navigation through days and
  drives. Any time span can be shown with a built-in calendar range picker
  (whole days by default).
- **Your places**: categories, photos, notes, ratings, show-on-map.
- **Guard** (anti-theft): arm the vehicle at its last reported position, get an
  alarm and a web push notification when it leaves the monitored radius.
- **Sharing**: read-only link without login, scope selectable (map, or map plus
  logbook), one trip or all, with expiry and revocation.
- **Backup** as one download (database and photos) for admins, kept wherever
  you like.
- **Installable PWA**, works offline, demo mode without an account. Routes are
  kept on the device, so map and statistics appear right at start.

## Screenshots

Demo mode with fictional data (the app UI is currently German). The demo
routes follow real roads; the route geometry is © OpenStreetMap contributors
(ODbL), computed with OSRM by `scripts/gen-demo-roads.mjs`.

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/map.jpg" width="250" alt="Map with a trip route coloured by day"><br><sub>Map: route coloured by trip day</sub></td>
    <td align="center"><img src="docs/screenshots/logbook.jpg" width="250" alt="Logbook with days, places and notes"><br><sub>Logbook: days, places, notes</sub></td>
    <td align="center"><img src="docs/screenshots/guard.jpg" width="250" alt="Guard view with status, anchor, radius and last GPS report"><br><sub>Guard: status, anchor, radius</sub></td>
  </tr>
</table>

## Core concept: logbook → drives → trips

- **Logbook** (always on): gapless record of every movement, received by the
  own `ingest` service.
- **Drive**: one continuous movement, segmented on the server from the raw
  positions (`segmentDrives` in `api/lib.js`).
- **Stop / overnight stay**: a stand of at least 20 minutes becomes a *stop*;
  a stand of at least 5 hours with at least 2 hours inside the night window
  (22:00–06:00) becomes an *overnight stay*. Stays are evaluated even while the
  vehicle is still standing and the router has gone quiet, are clipped at the
  end of a trip, and outside a trip (everyday life) no overnight stays are
  created. Long reporting gaps with the vehicle at the same spot count as
  standing.
- **Trip**: a named time span over the logbook, automatic suggestion or manual,
  non-overlapping.
- **Everyday drives**: drives outside any trip (shopping, workshop) stay in
  the logbook but not in the trip list.

Details are in [`docs/concept.md`](docs/concept.md). UX and working
guidelines for future changes are in
[`docs/working-principles.md`](docs/working-principles.md).

## Guard

- Arming stores the vehicle's last reported position as the single anchor
  point; the radius is configurable (default 50 m; below about 25 m GPS noise
  can cause false alarms).
- A change inside/outside counts only after two consecutive positions in the
  new state; after a few minutes of silence the state of the last position is
  confirmed (so a return home is reported even if the router stops reporting).
- Alarm log, push notification (Web Push), an info card with status, distance,
  radius and age of the last GPS report, and the monitored circle on the map.
- Currently only the geofence alarm is implemented. Vibration, on-board voltage
  and power-loss alarms need data the router does not report.

## Architecture

```
RUTX50 (GPS)  ──5027──▶  ingest container (tracker-backend/)
                              Teltonika (TCP) + OsmAnd (HTTP)
                              │
                              ▼
                   shared Docker volume
                   SQLite (WAL) — raw_packets, positions, …
                              ▲
                              │  reads/writes
                              │
                    app container (app-backend/)
                    web app + /api/* (api/router.js)
                              │
                              ▼
                  Cloudflare Tunnel (TLS termination only)
                              │
                              ▼
                   your-domain.example → browser / PWA
```

- **`ingest`** ([`tracker-backend/`](tracker-backend/)) is the data engine: it
  receives raw positions from the RUTX50 (Teltonika Codec 8/8E over TCP) and
  from secondary devices (OsmAnd protocol over HTTP, e.g. phone apps or the
  ESP32 logger), stores them permanently, evaluates the guard on every new
  position and detects stops and overnight stays (event-driven, plus timers
  for stands that are still running).
- **`app`** ([`app-backend/`](app-backend/)) is the web app plus its own API
  (`api/router.js` / `api/lib.js`, plain Fetch-API code without a framework).
  The route is sent thinned to what the map and charts need (no point that
  changes the line by more than 2 m, or speed and elevation noticeably, is
  dropped; the stored positions stay complete).
- **One shared Docker volume** with a single SQLite file connects both
  containers. Both use the same schema (`db/schema.sql`) and bring an existing
  database up to date with numbered migrations (`db/migrate.js`) on start — no internal RPC/HTTP between them. Two processes on purpose:
  separate blast radius, separate deploys, and the unauthenticated network
  inputs (Teltonika/OsmAnd) stay apart from sessions and photos.
- **Cloudflare Tunnel** only terminates TLS for the public domain (optional; any reverse proxy works). The
  app's own authentication (password hashing, HttpOnly+Secure+SameSite cookie,
  login rate limiting) is the protection layer.
- **PWA**: the front end (installable, offline-capable), served by the `app`
  container from `public/`.

The stack is defined in [`docker-compose.yml`](docker-compose.yml) at the
repository root; locally it runs with `docker compose up -d --build`. How
production is deployed is described in [Deploy](#deploy). Details in
[`app-backend/README.md`](app-backend/README.md) and
[`tracker-backend/README.md`](tracker-backend/README.md).
[`cloudflared/`](cloudflared/) holds an optional Cloudflare Tunnel setup for
reaching the app from outside without opening a port.

## Deploy

Production runs on the home server, built from `main`. Merging deploys nothing.
The only way to go live is:

```bash
npm run deploy
```

It checks that `main` is clean, pushed and green (including the CI run and the
published images), shows which commits go live,
asks you to type `deploy`, calls the project's deploy webhook (Arcane: Git sync,
pull the new images, redeploy) and waits until the app shows the new version
(More → Status → App). See [ADR-003](docs/decisions/ADR-003-deploy-via-arcane.md)
and [ADR-004](docs/decisions/ADR-004-ci-built-images.md), which follow the
cross-project ES-ADR-016 and ES-ADR-018.

One-time setup:

1. In Arcane: project with Git sync from `main`, automatic sync off, "pull
   images after sync" and "redeploy after sync" on, the same compose project
   name as before (`vojago-server-tracker`) so volume and network keep their
   names. The repository and the image packages are public, so no token is
   needed. Create a webhook (System → Webhooks, target `gitops`, action `sync`).
   Project variables: `CARTO_API_KEY`, `APP_URL`, `TRUSTED_PROXY_IPS`,
   `VAPID_*`, `TRACKER_ALLOWED_DEVICE_IDS`.
2. Copy `local.example/deploy.env.example` to `local/deploy.env` and fill it in.
   Use the server's **IP address** in `DEPLOY_WEBHOOK_URL`: plain `http://` is
   accepted only for home-network and Tailscale IP addresses, not for host
   names such as `docker.local`. For an `https://` webhook the first run prints
   the certificate fingerprint for you to check and paste.
3. Add the webhook token to `local/denylist.txt` so it can never be committed.

Production pulls the images the CI publishes for every commit on `main`
(`ghcr.io/multivitaminjuice/vojago-app` and `-ingest`, tags `<commit>` and
`main`; ES-ADR-018, [ADR-004](docs/decisions/ADR-004-ci-built-images.md)).
`npm run deploy` waits until the CI run for the commit is green and both
images with the commit's tag exist, and afterwards until the app shows exactly
this commit ("Build <number> · <commit>"). It needs the GitHub CLI (`gh`)
logged in. To roll back, set `IMAGE_TAG=<commit>` in the Arcane project and
sync; afterwards set it back to `main`. A local build uses
`docker compose -f docker-compose.yml -f docker-compose.build.yml`.

## Status

- [x] Installable web app (PWA): app shell, manifest, service worker, real map,
  live and demo mode
- [x] Own tracking back end ([`tracker-backend/`](tracker-backend/)): Teltonika
  Codec 8/8E (TCP) and OsmAnd (HTTP), both verified with real hardware
- [x] App back end ([`app-backend/`](app-backend/)): auth, trips, places,
  notes, photos, categories, vehicles (with cross-device sync)
- [x] Server-side detection of drives, stops and overnight stays from the own
  `positions` table
- [x] Guard with a single anchor point, debounced alarms, web push and info card
- [x] Travel diary with a photo tray, calendar range picker, nested drawing of
  routes driven twice, optional marking of data gaps
- [x] Two-container stack in production with real trips on a real vehicle
- [x] CI: tests, build, production audit and full toolchain audit on GitHub
  Actions
- [x] API integration tests for auth, trips, places, notes, settings,
  categories, vehicles, routes and backup
- [x] Backup download (database and photos) with a restore drill in CI
- [x] One schema for both containers, numbered migrations
- [ ] Further guard alarms (vibration, voltage, power loss) — need additional
  hardware or data

## Development

Requirement: **Node 22** (the project ships an `.nvmrc`).

```bash
npm ci
npm test
npm run build
npm run test:smoke
```

`npm test` covers pure logic tests and API integration tests. The test
database adapter loads `db/schema.sql` and the migrations into an in-memory
SQLite database and calls the real API router. The two containers have their
own tests (`npm --prefix app-backend test`, `npm --prefix tracker-backend test`).

`npm run test:smoke` builds the app and opens it in a browser with Playwright.
It clicks through the main areas (map, trips, logbook, more) and fails on
browser console errors.

## Versioning

The version comes from `package.json` (`1.0.0` is shown as "1.0"). Every build also
carries a build number — the number of commits — and the short commit hash, shown
with the build date in the app (More → Status → App), e.g. "Build 142 · a1b2c3d".
The production images are built by the CI, which passes `BUILD_NUMBER` and
`BUILD_COMMIT` as build arguments (ES-ADR-018); a build without them shows a
content hash instead. The source fingerprint ("Quellstand") is shown as well.

## Map tiles

The map uses CARTO basemap tiles, which need a free API key
([carto.com/basemaps/apikey](https://carto.com/basemaps/apikey/)). The key is
not stored in the repository; set it when building:

```bash
CARTO_API_KEY=your-key npm run build
```

Without a key the map shows "API KEY REQUIRED" watermarks. In production the
key is not part of the image: set `CARTO_API_KEY` as a variable of the Arcane
project, and the server writes it into the page at runtime
(`app-backend/src/static.js`). It is visible in the tile URLs anyway, so restrict
it to your domain at CARTO.

## Running locally

```bash
npm run build
npm run dev
```

This builds the plain PWA and serves it with a small static server on
http://127.0.0.1:4173 (preview without its own API — demo mode). Alternatively, serve the contents of
`public/` after the build with any static web server.

For the full local environment including the own API and database (equivalent
to the production self-hosting setup) see
[`app-backend/README.md`](app-backend/README.md) and
[`tracker-backend/README.md`](tracker-backend/README.md).

## Working locally with real data

The repository is public, but you can work with real data locally and keep it
out of git: see [`docs/local-setup.md`](docs/local-setup.md)
(`npm run setup-local` activates a git guard and creates the git-ignored
`local/` folder).

## Quality and security

The CI workflow runs on pushes to `main` and on pull requests:

- `npm ci`
- `npm run check` (Biome format and lint, `tsc --checkJs`)
- `npm test`
- `npm run build`
- `npm run test:smoke`
- `npm audit --omit=dev`
- `npm audit --audit-level=high`

This checks both the shipped dependencies and the dev/deploy toolchain.

## Backup

Admins can download a full backup under *More → Status → Backup*: one
`.tar.gz` with a consistent copy of the database and all photos. How to
restore it is described in [`docs/backup-restore.md`](docs/backup-restore.md).

## License

[MIT](LICENSE)
