# Handoff

| Item | State |
|---|---|
| Name | Wiggle Bonk, slug `wiggle-bonk` (see Rename) |
| Live | https://rixmape.github.io/wiggle-bonk/ |
| Repo | https://github.com/rixmape/wiggle-bonk |
| Build | Setup screen per mode with a central rules table (`src/rules.js`). Half-field steering with a dedicated BONK button, optional Tilt to steer. Back on every view, Escape and history back gesture. Best of 3, 5 or 7. Board themes Meadow, Ice, Windy. Moving gobblers. Power-ups shield, split, freeze. 12-puzzle solo trail with stars. Wardrobe of unlockable outfits. Play with Friend. Daily Board with a fixed daily setup. "Sticker Arcade" design (`DESIGN.md`). |
| Checks | See Verification |
| Layout | See Verification |
| Screenshots | `docs/screenshots/<W>x<H>/`, 31 screens per viewport, from `tests/screenshots.mjs` |
| Service worker | `CACHE = 'wiggle-bonk-v9'` in `sw.js`. Bump it whenever a precached file changes, then run `npm run hashes`. The unit tests enforce this. Offline boot is verified in headless Chrome. Install on a real device is not verified. |
| Untested | Real-device half-field multi-touch feel and steering ramp, two real browser tabs sharing a daily run (simulated with a foreign heartbeat in headless Chrome), tilt and calibration on Android and iOS, the Android back gesture inside an installed PWA (history back is verified in headless Chrome), haptics, audio on iOS silent mode, `screen.orientation.lock` on installed Android PWAs |
| Next | Playtest BONK button reach on large phones, ice grip (`ICE.grip`), wind speed (`WIND.speed`), moving gobbler speeds (`MOVES`), puzzle pars (`LEVELS`) and unlock thresholds (`OUTFITS`) |

## Verification

| Figure | Value | Source |
|---|---|---|
| Unit tests | 85 pass, 0 fail | `node --test tests/*.test.js` via `./check.sh`, 2026-11-29, demiurge |
| Browser checks | 53 pass, 0 fail | `tests/browser.mjs` via `./check.sh`, demo seeds 1,2,3, 2026-11-29, demiurge |
| Rules enumeration | 77,760 mode x setup combinations (5 modes x 15,552 drafts), 365 of them generated as boards, 219 of those played by the AI | `tests/rules.test.js`, 2026-11-29, demiurge |
| Layout | Zero layout issues on 31 screens at each of 360x640, 390x844, 430x932 and 1280x800. The browser check "no overlaps" audits 21 states at all four viewports plus aiming with moving gobblers and power-ups. | `tests/screenshots.mjs`, 2026-11-29, demiurge |
| AI rates per turn | hit / gobbled: easy 0.29 / 0.32, medium 0.47 / 0.18, hard 0.73 / 0.07 (400 seeded turns each, default board). Hard beats medium beats easy on every theme x {still, fast} (100 turns each). | `tests/logic.test.js`, `tests/mechanics.test.js` |
| Straight-launch touch rate | Pre-placement guards: 0.138 over 1200 unsteered launches (300 seeds, default board, `tests/logic.test.js`). Planted guards, every theme x gobbler speed x side: under 0.10 (test bound) (150 seeds each, `tests/mechanics.test.js`). | `tests/logic.test.js`, `tests/mechanics.test.js` |
| Pacing | Medium-bot median turns per round, 41 seeds per theme x gobbler speed: at most 25 (test bound). Seeds 1 to 61 gave medians from 15 to 24 (2026-11-29, demiurge). | `tests/mechanics.test.js` |
| Guard balance | Player share of guards 0.50 over 400 seeds at 3 gobblers, test bound 0.45 to 0.55 | `tests/mechanics.test.js` |

## Storage keys

| Key | Holds |
|---|---|
| `wiggle-bonk.settings.v1` | Device settings: tilt, tap guide, sound, buzz, sensitivity, neutral lean, outfit |
| `wiggle-bonk.setup.v1` | Last setup per mode (`ai`, `pvp`) |
| `wiggle-bonk.daily.v1` | Scored daily attempt per UTC date |
| `wiggle-bonk.dailyrun.v1` | The scored daily run in progress, its owner session and heartbeat, for resume |
| `wiggle-bonk.campaign.v1` | Best stars per puzzle |
| `wiggle-bonk.stats.v1` | Match wins against the bots |
| `tracer.settings.v2` | Legacy settings, read only when the new key is empty |

## Rename

| Item | Value |
|---|---|
| Old slug | `tracer` |
| New name | Wiggle Bonk |
| New slug | `wiggle-bonk` |
| Live URL | https://rixmape.github.io/wiggle-bonk/ |
| In code | Title, manifest, icon `<title>`, logo, canvas label, `package.json` name, `window.wiggleBonk` test hook, storage keys above, cache `wiggle-bonk-v9` |
| Base path | Every page, manifest, icon and service worker path is relative (`./`), checked by `tests/features.test.js`, so the site works under `/wiggle-bonk/` unchanged |
| Local directory | `~/code/wiggle-bonk` |

## Old /tracer/ installs

`tracer-stub/` holds the files that retire the old site. Both share the `rixmape.github.io` origin with `/wiggle-bonk/`, so they touch only old state. `index.html` unregisters only registrations whose scope ends in `/tracer/`, deletes only `tracer-*` caches, then redirects to `../wiggle-bonk/`. `sw.js` replaces the old `tracer-v3` worker on its next update check, deletes `tracer-*` caches, unregisters itself and sends open windows to `../wiggle-bonk/`. A browser check serves both paths from one origin and confirms `/wiggle-bonk/` still boots offline afterwards.

The stub is deployed from the separate repo https://github.com/rixmape/tracer to https://rixmape.github.io/tracer/.
