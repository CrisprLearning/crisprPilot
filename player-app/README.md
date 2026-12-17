# Crispr Signage Player

The TV side of Digital Signage (v2). A screen is paired once with the two
codes shown in the admin console; after that it plays whatever loops the
server says are due, shows alerts, and keeps playing when the network drops.

## Routes

| URL | What it does |
| --- | --- |
| `/` | Standalone start URL. Plays the stored pairing, or shows the pairing form. |
| `/player` | Same as `/` (the path used inside the monorepo). |
| `/player/<CODE>` | Same, with the screen code pre-filled. If a *different* screen is already paired on this device, the pairing form for `<CODE>` is shown. |

Query options: `?rotate=270` (flip the direction a portrait screen is rotated;
remembered), `?fullscreen=0` (do not ask for fullscreen on first interaction),
`?sw=1` / `?sw=0` (force the service worker on in dev / off in a build).

## Pairing

The form asks for the **screen code** (6–8 letters/digits) and the **pairing
code** (4–8). Both are upper-cased before use. It works with a keyboard, a
pointer, or a TV remote: arrow keys move, OK/Enter types or submits, and the
on-screen keypad covers remotes that cannot type.

On success `{ screen_code, token }` is stored in `localStorage`
(`kiosk:pairing`) and survives restarts. A `401`/`403` from the API (unpaired
in the admin console, code reset, another TV paired) clears the token and
returns to the form with the screen code filled in.

## Playback

- `GET /screens/<CODE>` is polled every `refresh_seconds` with `If-None-Match`.
- `loops` are played in order, every slide of each, then again from the top.
  The server decides which loops are due; the player only plays them.
- The position is tracked by slide id: after a playlist change the current
  slide carries on if it still exists, otherwise playback restarts at slide 1.
- Unknown content types, live blocks with `data.error`, slides that throw and
  slides whose media will not load are skipped silently.
- Empty `loops` → idle screen (screen name, branch, clock).
- An active alert takes over the whole screen when the loop being played has
  `override_by_alerts: true` (or nothing is playing). Otherwise the loop
  finishes and the check is repeated when the next loop starts. "Active" is
  judged against the server clock (`server_time` offset). `audio_enabled`
  plays a siren synthesised with Web Audio.
- A changed `restart_token` reloads the page once.
- Heartbeat: once on start (so right after pairing), then every 60 s, with the
  version from `package.json`.
- Clocks and dates use `screen.timezone`. A `portrait` screen in a landscape
  viewport is rotated 90°.

## Offline

- The last payload is kept in `localStorage` (`kiosk:payload:<CODE>`) and played
  when requests fail; a small "Offline" badge shows in the corner.
- `public/sw.js` caches the app shell and the media of the current playlist
  (cache-first, `Range` requests answered from the cached file, media no
  longer in the playlist evicted). Offline **video** needs the media host to
  send CORS headers (`Access-Control-Allow-Origin`); without them the copy is
  opaque and cannot be sliced.
- Standalone build: the worker is `/sw.js` and controls the whole site.
- Monorepo: the player shares an origin with the admin console, so it
  registers `/player-sw.js` with scope `/player`. That file is **not** in the
  repo yet: copy or symlink `player-app/public/sw.js` to the root
  `public/player-sw.js` to enable it. Until then registration fails quietly
  and only the `localStorage` fallback applies.

## Environment

| Variable | Meaning |
| --- | --- |
| `VITE_API_BASE` | Backend **origin** (no `/api`, no trailing slash). Optional. |

Without it the player resolves the API like the admin console does: every
host, localhost included, calls the stage backend `https://stage.crisprtech.app`
(local is `http://127.0.0.1:3004`, production `https://crisprtech.app`). All calls go to `<origin>/api/system/signage/player`.

## Run and build

Inside the monorepo: run the root dev server and open
`http://localhost:5173/player` (root `player.html` loads `src/main.jsx`).

Standalone:

```bash
npm install
npm run dev        # http://localhost:5174/player
npm run build      # → docs/ (GitHub Pages, custom domain in public/CNAME)
```

`vite.config.js` defines `__PLAYER_STANDALONE__` (whole-site service worker)
and copies `index.html` to `404.html` so deep links work on a static host.
The API must allow the player's origin (CORS) and the origin must be HTTPS
(or localhost) for the service worker, wake lock and fullscreen to work.

## Layout

```
public/sw.js            service worker (shell + media cache)
src/
  main.jsx, App.jsx     mount; URL → pairing form or player
  config.js             API base, version, constants, query options
  lib/                  api, storage, time (server clock + time zone),
                        playlist (flatten, active alert, media list),
                        siren, offline (worker registration), transitions
  hooks/                useScreenFeed (poll, cache, restart), useHeartbeat,
                        usePlaylist, useKiosk (cursor, wake lock, fullscreen),
                        useNow, usePaged, useViewport
  screens/              PairingScreen, Player, IdleScreen, AlertTakeover
  slides/               one file per content type + index.jsx (registry)
  ui/                   Stage (rotation), SlideFrame (chrome), Clock, Avatar
  branding/             branding engine (shared design with the admin preview)
  styles/               tokens.css (all design tokens), base, slides,
                        alerts, pairing
```

## Adding a content type

1. Add `src/slides/MyType.jsx` (wrap data slides in `SlideFrame`; sizes in
   `vmin`, portrait rules under `.is-portrait`).
2. Register it in `src/slides/index.jsx` and add the type to `KNOWN_TYPES` in
   `src/lib/playlist.js`.
