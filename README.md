# Duggy Run 🐕🏍️

A 3D arcade chase game for the web (built for [CrazyGames](https://www.crazygames.com)).

Duggy, a cheeky street dog, barks at a biker — and the biker decides to chase him, just for fun!
Ride through procedurally generated Indian streets with curves, junctions where Duggy randomly
turns, traffic, cows, potholes, ramps and coins. Stay close to Duggy long enough to catch him
before he escapes. Earn coins, buy and upgrade bikes, and unlock harder levels.

## How a chase works

- Duggy has an **energy bar** (under his icon in the HUD). It drains while you keep the
  pressure on — the closer you ride behind (or beside) him, the faster it drains. He can't be
  caught while he still has energy, however fast your bike is.
- When his energy runs out he gets **tired** — that's your catch window. Stay within a few
  meters until the catch meter fills. If you miss, he recovers part of his energy and runs on.
- At junctions he picks a random turn (watch the hint arrow, the minimap and the paw marker
  above him). Wrong turns lead into dead ends. If the gap grows too large, he escapes.
- Crashing into solid obstacles or traffic costs time; ramps, near misses and coins earn rewards.
- Levels 1–3 Sunny Colony, 4–6 Bazaar Streets, 7–9 Open Highway, 10–12 Midnight City, then the
  cycle repeats with a faster, smarter Duggy.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Accelerate | `W` / `↑` | GAS |
| Brake / reverse | `S` / `↓` | BRAKE |
| Steer | `A` `D` / `←` `→` | ◀ ▶ |
| Drift (handbrake) | `Space` | – |
| Nitro | `Shift` | NITRO |
| Horn | `H` | horn |
| Camera view | `C` | – |
| Pause | `Esc` / `P` | pause button |

## Tech

- [three.js](https://threejs.org) + TypeScript + Vite. All models, textures and audio are
  procedural (no asset files), so the build is tiny and loads fast.
- Two portal builds share the same game code; a build-time alias (`@platform-impl` in
  `vite.config.ts`) picks the SDK wrapper:
  - **CrazyGames** (default): HTML5 SDK v3 loaded at runtime (gameplay events, ads, cloud saves).
    Outside CrazyGames it falls back to `localStorage` and skips ads.
  - **Poki** (`--mode poki`): Poki SDK v2 in `<head>`; no other external requests. The wrapper
    enforces Poki's event rules (`gameplayStart` only after the first input, no duplicate or
    in-ad events, `commercialBreak` on next level / retry / play / unpause, no ad timers).

```
src/
  core/        shared contracts, event bus, math, seeded RNG
  game/        Game state machine (menu → intro → chase → result), level difficulty curve
  sim/         gameplay logic: track generation, player physics, dog AI, obstacles, progression
  render/      three.js views: world/scenery, bike/dog/vehicle models, chase camera
  input/       keyboard + touch controls
  ui/          DOM menus, HUD, minimap, garage
  audio/       WebAudio synthesised engine, SFX and music
  platform/    portal SDK wrappers (platform.ts = CrazyGames, poki.ts = Poki, types.ts = shared API)
test/          Vitest unit tests for the sim modules
```

## Scripts

```bash
npm install
npm run dev        # http://localhost:5173  (add ?debug for FPS/draw calls, ?level=5, ?play)
npm test           # unit tests
npm run build      # type-check + production build into dist/
npm run package    # build + zip dist/ into duggy-run.zip for upload

npm run dev:poki      # dev server with the Poki SDK
npm run build:poki    # Poki build into dist-poki/
npm run package:poki  # build + zip dist-poki/ into duggy-run-poki.zip
```

Never upload the same build to both portals: each build only contains its own portal's SDK.

## Media

`media/` (not in git) holds marketing videos recorded from the game: `duggy-run-gameplay.mp4`
(70 s, 1080p, full level-4 chase) and `duggy-run-preview-20s.mp4` (20 s, 1080p, for portal
hover previews such as CrazyGames' 15–20 s video).

## Publishing on CrazyGames

1. `npm run build`, then in the [developer portal](https://developer.crazygames.com/) drag the
   two files inside `dist/` (`index.html` and `index-<hash>.js`) into the upload zone — the
   uploader does not accept archives. (`npm run package` also makes `duggy-run.zip` for portals
   that do.) Use the preview/QA tool first.
2. Basic Launch needs no SDK work; the SDK is already wired (gameplayStart/Stop, happytime,
   midgame ads between runs, rewarded "x2 coins", mute setting, data module saves).
3. Provide covers (16:9, 2:3, 1:1) and a 15–20 s gameplay video — capture them from the game.
4. Mark the game as mobile-compatible (landscape). Phones held in portrait get a
   "rotate your device" screen and the game freezes until rotated.

## Publishing on Poki

Poki asks for **web exclusivity** (no CrazyGames or other web portals for the game) in return for
its revenue share, so pick one of the two portals.

1. `npm run build:poki`, then drag the `dist-poki/` folder into the
   [Poki Inspector](https://inspector.poki.dev/) and check the event log and mobile behaviour
   (including where the Poki pill sits over the HUD).
2. In [Poki for Developers](https://developers.poki.com/), upload `dist-poki/` (or
   `duggy-run-poki.zip`), run playtests and player fit tests, then the web fit test.
3. Poki needs a static **and** an animated thumbnail before release.

### Testing on a phone / with a friend

`npm run dev` prints a `Network:` URL (e.g. `http://192.168.1.20:5173`). Open it on a phone on
the same Wi-Fi to test touch controls, or send a friend the URL. CrazyGames asks that someone
other than the developer plays the game start to finish before submitting.
