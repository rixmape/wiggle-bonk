# Handoff

| Item | State |
|---|---|
| Name and slug | Wiggle Bonk, `wiggle-bonk` |
| Live | https://rixmape.github.io/wiggle-bonk/ |
| Repo | https://github.com/rixmape/wiggle-bonk |
| Build | Static PWA, vanilla JS and canvas, no build step and no dependencies. Every path is relative (`./`), so the site works under `/wiggle-bonk/`. |
| Docs | Player guide `README.md`, rules and storage `docs/RULES.md`, look and controls `DESIGN.md`, performance `docs/perf/METHOD.md` and `docs/perf/RESULTS.md` |
| Service worker | `CACHE = 'wiggle-bonk-v21'` in `sw.js`. Bump it whenever a precached file changes, then run `node tests/hash-assets.mjs`. The unit tests fail otherwise. |
| Canvas sizing | `scheduleResize` in `src/main.js` resizes the canvas once per frame from window, visualViewport, orientationchange, pageshow and a ResizeObserver on `#app`, for iOS WebViews that skip `resize`. |
| Screenshots | `docs/screenshots/<W>x<H>/`, 29 screens per viewport, from `tests/screenshots.mjs`. They predate the How to play chooser, the restored cards, the Dodge choice bar, upright flipped icons and cap-trimmed text. `01-warm-up-calibrate-offer` is not captured yet. Regenerate with `npm run shots`. |
| Power-ups | Shield, Split and Freeze are per-shot, not timed, so there is no duration ring. Dodge is armed on a blip and hidden from the opponent until it fires. Each has an on-board indicator (`docs/RULES.md`). |
| Dodge to playtest | `DODGE` in `src/logic.js` (reach, hop, catch-up weight, grant threshold). Screenshots and frame-rate figures predate Dodge and the `arm` state. Arming is explicit: blip, then Left or Right, then Confirm (`beginArm`, `confirmArm` in `src/main.js`). |
| Tilt on a phone | Emulated in headless Chrome with mobile metrics, touch input and synthetic `deviceorientation` events, including a stubbed iOS `requestPermission` (`mobile tilt` check in `tests/browser.mjs`). It covers tilt as default, tap-anywhere bonk with Pause still working, calibrated sensitivity at four lean ranges and steering proportional to lean. Hands-on feel on a physical phone remains a manual check for the user. |
| Untested on real devices | Frame rate on a real mid-range Android phone (headless proxy only), half-field multi-touch feel, the Android back gesture in an installed PWA, haptics including the near-gobbler buzz, audio on iOS silent mode, the `navigator.share` path of the daily grid, two real tabs sharing a match (simulated in headless Chrome) |
| Control-mode copy | Warm-up prompts and hints (`guidedCopy`, `guidedPrompt` in `src/campaign.js`) use tilt wording while tilt steering has a reading, and touch wording otherwise. Card copy and art follow `copyMode` and `TUTORIAL_COPY` in `src/rules.js`. Both repaint the moment the first tilt reading arrives. |
| Onboarding | First launch opens the menu. The first game start runs the warm-up. The menu help button opens How to play (Read cards, Play warm-up). |
| Tuning to playtest | `PRESETS` in `src/rules.js`, `GUIDED` in `src/campaign.js`, `NEAR_GOBBLER` and `IDLE_HINT` in `src/main.js` |

## Verification

| Figure | Value | Source |
|---|---|---|
| Unit tests | 108 pass, 0 fail | `node --test tests/*.test.js` via `./check.sh`, 2026-12-01, demiurge |
| Browser checks | 72 pass, 0 fail | `tests/browser.mjs` via `./check.sh`, demo seeds 1,2,3, 2026-12-01, demiurge |
| Layout | Zero layout issues on 36 screens at each of 360x640, 390x844, 430x932 and 1280x800 | `env -u TMPDIR node tests/screenshots.mjs http://localhost:8093/ docs/screenshots`, 2026-12-01, demiurge |
| Frame rate | 60 fps in every scenario at 6x and 4x CPU throttling, details in `docs/perf/RESULTS.md` | `tests/perf.mjs` on commit `e5f9fcf`, 2026-12-01, demiurge |
| Rules enumeration | 93,312 mode x setup combinations (6 modes x 15,552 drafts) | `tests/rules.test.js` |
| AI hit and gobble rates per turn | Easy 0.29 and 0.32, Medium 0.47 and 0.18, Hard 0.73 and 0.07 (400 seeded turns each, default board) | `tests/logic.test.js`, `tests/mechanics.test.js` |
| Colour-blind look | Teams at least 60 ΔE apart, gobbler rim at least 25 ΔE from both teams, home meadows at least 20 ΔE apart, under protan, deutan and tritan simulation (Machado 2009) | `tests/contrast.test.js` |

Run chosen browser checks with `ONLY='part of a name|another' env -u TMPDIR node tests/browser.mjs http://localhost:8080/`.

## Storage keys

Every key, what it holds and how it migrates is listed once, in `docs/RULES.md` under Storage.

## Source layout

| Path | Role |
|---|---|
| `src/logic.js` | Pure, seeded rules. Clamping, world generation, placement, comet physics, power-ups, tap rule, AI, matches, daily seed, saved-match validation and resume decisions, near-gobbler test, share grid. |
| `src/rules.js` | Dependency table. Setup options and needs, presets and setup migration, effective setups, daily setup, Surprise me, tilt settings, card copy per control mode, unlocks, Back rules. |
| `src/campaign.js` | Puzzles, the guided warm-up, stars and progress |
| `src/wardrobe.js` | Outfits and win stats |
| `src/terrain.js` | Pure, seeded scenery and terrain colours, including the colour-blind meadow tints |
| `src/main.js` | Browser shell. Screens, Back and history, input, storage, setup, match, warm-up and puzzle flow, resume, frame loop. `?dpr=N` overrides the pixel-ratio cap for profiling. |
| `src/render.js` | Single-canvas renderer with an offscreen terrain layer, dirty-box restores and cached sprites. The one drawing of blips, knocked-out blips, power-up badges and the comet. Menus, results and the setup chips paint their blip avatars and power-up badges with `drawBlipPreview` and `drawPowerPreview`. |
| `src/audio.js` | WebAudio effects and vibration |
| `src/tilt.js` | Pure tilt maths, including calibrated sensitivity from lean range |
| `src/styles.css` | Tokens and screen styles |
| `tests/*.test.js` | Unit tests |
| `tests/browser.mjs` | Headless Chrome flows, including a deterministic performance check |
| `tests/perf.mjs` | Frame-time profiler with an optional budget |
| `tests/cdp.mjs`, `tests/flows.mjs` | CDP driver, shared flows, layout auditor (overlaps, off-centre pop-ups, icon proportions, orphan words, needless wraps) |
| `tests/screenshots.mjs` | Key-screen captures at four viewports |
| `sw.js` | Service worker. Precaches page files and web fonts, serves them cache-first from the current version, deletes only other `wiggle-bonk-*` caches. `tests/asset-hashes.json` holds a SHA-256 per precached file. |
| `tracer-stub/` | Files served at https://rixmape.github.io/tracer/ from https://github.com/rixmape/tracer. Its page unregisters only `/tracer/` service workers, deletes only `tracer-*` caches and redirects to `../wiggle-bonk/`. Its worker does the same for installed copies and unregisters itself. |
