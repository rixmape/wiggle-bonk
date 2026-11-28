# Handoff

| Item | State |
|---|---|
| Name | Wiggle Bonk, slug `wiggle-bonk` (see Rename) |
| Live | https://rixmape.github.io/tracer/ serves an older build. This build is not deployed. |
| Repo | https://github.com/rixmape/tracer, to be renamed |
| Build | Best-of-five matches with round and win sheets, confetti and one-tap rematch. Daily Board mode. Ghost replay. Show tap guide setting. Gobblers hidden while planting. Shape-coded teams. Light shake and haptic on hit. Layered terrain playfield with ambient motion. Portrait frame on desktop. "Sticker Arcade" design (`DESIGN.md`). |
| Checks | `./check.sh`: 49 unit tests and 42 headless Chrome checks pass (2026-11-28, demiurge, demo seeds 1,2,3) |
| Layout | `tests/screenshots.mjs` reports zero layout issues on 20 screens at 360x640, 390x844, 430x932 and 1280x800 (2026-11-28, demiurge). The browser check "no overlaps" audits 15 states at all four viewports, plus aiming with default gobblers checked against overlays covering gobblers or the tracer tip. |
| AI rates per turn | hit / hole: easy 0.30 / 0.28, medium 0.49 / 0.15, hard 0.61 / 0.15 (400 seeded turns each, defaults, `tests/logic.test.js`) |
| Straight-launch touch rate | 0.158 over 1200 unsteered launches from random player placements, 300 seeds, defaults (`tests/logic.test.js`) |
| Screenshots | `docs/screenshots/<W>x<H>/`, 20 screens per viewport, from `tests/screenshots.mjs` |
| Service worker | `CACHE = 'wiggle-bonk-v6'` in `sw.js`. Bump it whenever a precached file changes, then run `npm run hashes`. The unit tests enforce this. Offline boot is verified in headless Chrome (browser check). Install on a real device is not verified. |
| Untested | Real-device tilt and calibration on Android and iOS (the gravity sign self-corrects against orientation angles, defaulting to inverted on iOS), haptics, audio on iOS silent mode, `screen.orientation.lock` on installed Android PWAs |
| Next | Playtest tilt sensitivity, tracer speed (`TRACER` in `src/logic.js`), AI levels (`AI_LEVELS`) and best-of-five pacing on phones |

## Rename

| Item | Value |
|---|---|
| Old name and slug | Tracer, `tracer` |
| New name | Wiggle Bonk |
| New slug | `wiggle-bonk` |
| New live URL | https://rixmape.github.io/wiggle-bonk/ after the repo rename |
| In code | Title, manifest, icon `<title>`, logo, canvas label, `package.json` name, `window.wiggleBonk` test hook, storage key `wiggle-bonk.settings.v1` (reads `tracer.settings.v2` as a fallback), cache `wiggle-bonk-v6`, daily record key `wiggle-bonk.daily.v1` |
| Base path | Every page, manifest, icon and service worker path is relative (`./`), checked by `tests/features.test.js`, so the site works under `/wiggle-bonk/` unchanged |
| Left to the owner | Rename the local directory (`hitme`) and the GitHub repo (`rixmape/tracer` to `rixmape/wiggle-bonk`), then re-enable GitHub Pages on `main` if the rename resets it |

## Old /tracer/ installs

`tracer-stub/` holds the files that retire the old site. Both share the `rixmape.github.io` origin with `/wiggle-bonk/`, so they touch only old state. `index.html` unregisters only registrations whose scope ends in `/tracer/`, deletes only `tracer-*` caches, then redirects to `../wiggle-bonk/`. `sw.js` replaces the old `tracer-v3` worker on its next update check, deletes `tracer-*` caches, unregisters itself and sends open windows to `../wiggle-bonk/`. A browser check serves both paths from one origin and confirms `/wiggle-bonk/` still boots offline afterwards.

| Step | Action |
|---|---|
| 1 | Rename `rixmape/tracer` to `rixmape/wiggle-bonk` and confirm https://rixmape.github.io/wiggle-bonk/ serves this build |
| 2 | Create a new repo named `rixmape/tracer` |
| 3 | Copy `tracer-stub/index.html` and `tracer-stub/sw.js` to that repo's root, commit, push, enable GitHub Pages on `main` |
| 4 | Open https://rixmape.github.io/tracer/ once and confirm it lands on `/wiggle-bonk/` |
