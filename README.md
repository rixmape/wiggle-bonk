# Tracer

A tilt-and-tap duel for phones, playable in the browser and installable as a PWA.

## Rules

| Element | Rule |
|---|---|
| Field | Portrait, three zones: enemy blips (top), gobbler holes (middle quarter), your blips (bottom). One gobbler guards the straight lane below each enemy blip while the hole budget lasts, so unsteered shots rarely land. |
| Setup | Enemy blips are placed at random. You plant yours by hand in your zone, or tap "Shuffle for me". |
| Launch | On your turn tap one of your surviving blips. A tracer line grows from it toward the other side. |
| Steer | Tilt the phone left or right. Lean is read from gravity (`devicemotion`), with beta-corrected orientation angles as fallback, relative to the screen orientation. Without tilt (HTTP, permission denied, no sensor) touch devices get hold-to-steer arrow pads beside the prompt, explained on the pick-a-blip prompt before launch. Keyboard: ← and →. |
| Hit | Tap the field (or press Space) while the tracer tip is touching an enemy blip. That blip is destroyed. The blip glows and shows "TAP!" while it is hittable. The tracer slows to half speed inside it and stays tappable for 0.15s after leaving. Leaving without a tap shows "Too slow!". |
| Miss | A tap at any other moment, or the tip touching a gobbler or a screen edge, ends the turn. Passing over a blip without tapping scores nothing. |
| Win | Turns alternate. The first side with no blips left loses. |

## Modes

| Mode | How it works |
|---|---|
| Play the Bots | You against the AI at Easy, Medium or Hard |
| Pass & Play | Two players on one phone. A handoff screen appears between placements and turns. Player 2's turns render the board rotated 180°, so each player places, steers and taps with their own blips at the bottom and the phone held the same way. |
| Demo | `?demo&speed=N&seed=N` plays AI against AI, fast-forwarded N times |

## Settings

Stored in `localStorage` under `tracer.settings.v2`. Unreadable or out-of-range values fall back to defaults or clamp.

| Setting | Range | Default |
|---|---|---|
| Gobbler size | 8 to 26 | 14 |
| Gobbler count | 0 to 14 | 7 |
| Blip size | 16 to 34 | 24 |
| Blips per team | 1 to 8 | 4 |
| Bot brains | easy, medium, hard | medium |
| Tilt sensitivity | 0.5× to 2.5× | 1.0× |
| Sound, vibration | on or off | on |

Hiding the page pauses the game and suspends audio.

Layouts that cannot fit auto-adjust (fewer gobblers, smaller blips) and the game says so. Tilt calibration records your natural lean (same signal as steering) as neutral. It is offered after the first-run tutorial and from Settings.

## Run

| Task | Command |
|---|---|
| Serve locally | `npm run serve`, then open `http://localhost:8080` |
| All checks | `./check.sh` (unit tests, then headless Chrome over CDP) |
| Screenshots | `npm run serve` in one shell, `npm run shots` in another. Writes `docs/screenshots/`. |

Phone tilt requires HTTPS. iOS asks for motion permission when you press Play or calibrate.

## Layout

| Path | Role |
|---|---|
| `src/logic.js` | Pure, seeded rules: settings clamping, world generation, placement, tracer, tap rule, AI |
| `src/main.js` | Browser shell: screens, input, storage, loop |
| `src/tilt.js` | Pure tilt maths: lean from gravity or angles, orientation remap, steering |
| `src/render.js` | Canvas drawing of the field and characters |
| `src/audio.js` | WebAudio sound effects and vibration patterns |
| `src/styles.css` | Design tokens and screen styles, described in `DESIGN.md` |
| `tests/logic.test.js`, `tests/tilt.test.js`, `tests/contrast.test.js` | Unit tests: rules, tilt maths, WCAG contrast of palette pairs |
| `tests/browser.mjs` | Headless Chrome flows: demo games, tutorial, settings, placement, tap hit and miss, pass-and-play, pause on hide, touch pads |
| `tests/cdp.mjs`, `tests/flows.mjs` | CDP driver and shared page flows |
| `tests/screenshots.mjs` | Key-screen captures at 390×844 |
| `sw.js` | Service worker, cache `tracer-v3`. Precaches every page file and the web fonts. `tests/precache.test.js` fails if a referenced file is missing from `ASSETS`. |
