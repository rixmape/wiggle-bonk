# Wiggle Bonk

A tilt-and-tap duel for phones, playable in the browser and installable as a PWA. Steer a wiggly tracer line past toothy gobblers and tap to bonk the other team's googly blips. Best of five rounds wins.

## Rules

| Element | Rule |
|---|---|
| Field | Portrait, three bands: the opponent's meadow (top), the gobbler bog (middle quarter), your meadow (bottom). Gobblers appear once both teams have planted. They guard the straight lanes of both teams, alternating between teams while the hole budget lasts, so unsteered shots rarely land. |
| Teams | Player 1 blips are round, mint and wear a leaf sprout. Player 2 and bot blips are rounded squares, melon and wear an antenna. Shape and topper tell the teams apart without colour. |
| Setup | Bot blips are placed at random. You plant yours by hand in your meadow, or tap "Shuffle". The bog stays empty while you plant. In Pass & Play each player plants without seeing the other's blips. |
| Launch | On your turn tap one of your surviving blips. A tracer line grows from it toward the other side. |
| Ghost | Your previous shot this round shows as a faint dotted ghost. While you aim, a ghost tip replays it at the same distance as your live tracer. |
| Steer | Tilt the phone left or right. Lean is read from gravity (`devicemotion`), with beta-corrected orientation angles as fallback, relative to the screen orientation. Without tilt (HTTP, permission denied, no sensor) touch devices get hold-to-steer arrow pads beside the prompt, explained on the pick-a-blip prompt before launch. Keyboard: ← and →. |
| Arming | Taps are ignored until the tracer has travelled 40 units and its tip has left its own half (`tapArmed` in `src/logic.js`), so a launch tap never ends the turn. While a steer pad is held, a finger on the field still taps. Only a second finger that lands on the field while another field finger is down is ignored. |
| Hit | Tap the field (or press Space) while the tracer tip is touching an enemy blip. That blip is destroyed, the screen gives a light shake and the phone buzzes. The blip glows while it is hittable. With the tap guide on it also shows a "TAP!" sticker, a spinning ring and a "TAP NOW!" prompt. The tracer slows to half speed inside it and stays tappable for 0.15s after leaving. Leaving without a tap flashes "Too slow!" in the prompt pill. |
| Miss | A tap at any other moment, or the tip touching a gobbler or a screen edge, ends the turn. Passing over a blip without tapping scores nothing. |
| Round | Turns alternate. The first side with no blips left loses the round. Player 1 launches first in rounds 1, 3 and 5, the opponent in rounds 2 and 4. Every round is a fresh board. |
| Match | Best of five: the first side to win 3 rounds wins the match. The win screen rains confetti and offers a one-tap "Rematch!". |

## Modes

| Mode | How it works |
|---|---|
| Play the Bots | You against the AI at Easy, Medium or Hard |
| Pass & Play | Two players on one phone. A handoff screen appears between placements and turns. Player 2's turns render the board rotated 180°, so each player places, steers and taps with their own blips at the bottom and the phone held the same way. |
| Daily Board | You against Medium bots on a board seeded from the UTC date (`dailySeed` in `src/logic.js`, FNV-1a of `daily:YYYY-MM-DD`), so the board changes at 00:00 UTC worldwide. Board settings are fixed to the defaults, so everyone gets the same bot blips and the same gobbler draw. Gobbler positions also guard your lanes, so they follow where you plant. Each round derives its own seed from the daily seed. The date shows as a tag in the prompt pill. Your first run each day is scored from the moment it starts and saved locally under `wiggle-bonk.daily.v1` (result, score, rounds, bonks). Quitting, reloading or closing the tab mid-run records a loss at the score so far. The daily board has no Start over. The menu chip shows the scored run (for example "Won 3-1" or "Lost 0-0"), and the win screen offers "Copy my result". Later runs that day are practice. |
| Demo | `?demo&speed=N&seed=N` plays a full best-of-five match AI against AI, fast-forwarded N times |

## Settings

Stored in `localStorage` under `wiggle-bonk.settings.v1`. Settings saved under the earlier key `tracer.settings.v2` are read when the new key is empty. Unreadable or out-of-range values fall back to defaults or clamp.

| Setting | Range | Default |
|---|---|---|
| Gobbler size | 8 to 26 | 14 |
| Gobbler count | 0 to 14 | 7 |
| Blip size | 16 to 34 | 24 |
| Blips per team | 1 to 8 | 4 |
| Tilt sensitivity | 0.5× to 2.5× | 1.0× |
| Bot brains | easy, medium, hard | medium |
| Show tap guide | on or off | on |
| Sound, Buzz (vibration) | on or off | on |

Toggles and Bot brains sit at the top of Settings. Calibrate, Reset and Done share one 48px row, with a 20px fade above it while more settings hide below.

Hiding the page pauses the game and suspends audio.

Layouts that cannot fit auto-adjust (fewer gobblers, smaller blips) and the game says so. Tilt calibration records your natural lean (same signal as steering) as neutral. It is offered after the first-run tutorial and from Settings.

`prefers-reduced-motion` turns off the screen shake, CSS animation, the ambient bog ripples, drifting cloud shadows and idle bobbing. Haptics stay on.

## Portrait

The manifest locks orientation to portrait and the game requests a portrait lock when play starts. Phones in landscape see a "turn your phone upright" card. On wide screens (aspect ratio 3:4 or wider) the game sits in a centered portrait frame on a dotted night backdrop. The frame's inside matches the 360:760 field exactly, so there is no letterbox. On phones wider than 360:760 (such as 360x640) the meadows and bog run on past the field edges, dimmed, with a thin ink and sun hazard rail marking each edge. There are no stripe bands.

## Run

| Task | Command |
|---|---|
| Serve locally | `npm run serve`, then open `http://localhost:8080` |
| All checks | `./check.sh` (unit tests, then headless Chrome over CDP) |
| Screenshots | `npm run serve` in one shell, `npm run shots` in another. Writes `docs/screenshots/<W>x<H>/` for 360x640, 390x844, 430x932 and 1280x800, and exits non-zero on any layout issue. |

Phone tilt requires HTTPS. iOS asks for motion permission when you press Play or calibrate. Every path is relative, so the site works from any base path such as `/wiggle-bonk/`.

## Layout

| Path | Role |
|---|---|
| `src/logic.js` | Pure, seeded rules: settings clamping, world generation, placement, tracer, tap rule, AI, best-of-five match, daily seed, ghost path slicing |
| `src/terrain.js` | Pure, seeded playfield scenery: band bounds, terrain colours, tufts, flowers, pebbles, lily pads, ripples, cloud shadows |
| `src/main.js` | Browser shell: screens, input, storage, match flow, loop |
| `src/tilt.js` | Pure tilt maths: lean from gravity or angles, orientation remap, steering |
| `src/render.js` | Canvas drawing: cached terrain layer, ambient motion, blips, gobblers, tracer, ghost, labels, shake |
| `src/audio.js` | WebAudio sound effects and vibration patterns |
| `src/styles.css` | Design tokens and screen styles, described in `DESIGN.md` |
| `tests/logic.test.js`, `tests/features.test.js`, `tests/tilt.test.js`, `tests/contrast.test.js`, `tests/precache.test.js` | Unit tests: rules, match, daily seed, ghost, scenery, team shapes, shake, naming and relative paths, tilt maths, WCAG contrast, precache list |
| `tests/browser.mjs` | Headless Chrome flows: demo matches, tutorial, settings, placement, hidden gobblers, tap hit and miss, tap guide, ghost, shake and haptic, rounds, rematch, daily board, legacy settings, pass-and-play, pause on hide, touch pads, portrait frame, layout audit at four viewports |
| `tests/cdp.mjs`, `tests/flows.mjs` | CDP driver, shared page flows and the layout auditor (overlaps, overflow, clipped text, UI covering blip spots) |
| `tests/screenshots.mjs` | Key-screen captures at four viewports |
| `sw.js` | Service worker, cache `wiggle-bonk-v6`, registered on https and localhost. Precaches every page file with `cache: 'reload'` plus the web fonts. Serves the precached set and navigations cache-first from the current version, so a page never mixes versions. Everything else is network first with a 3s timeout falling back to the cache. Caches only ok http(s) responses. `tests/asset-hashes.json` records a SHA-256 per precached file. The unit tests fail if any changes while `CACHE` stays the same: bump `CACHE`, then run `npm run hashes`. `tests/precache.test.js` fails if a referenced file is missing from `ASSETS`. |
| `tracer-stub/` | Redirect page and self-retiring service worker for the old `/tracer/` site (see `HANDOFF.md`) |
