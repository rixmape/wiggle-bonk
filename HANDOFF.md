# Handoff

| Item | State |
|---|---|
| Live | https://rixmape.github.io/tracer/ (GitHub Pages, `main` branch root). This build is not deployed. |
| Repo | https://github.com/rixmape/tracer |
| Build | Tap-to-hit rule, manual placement, settings, calibration, tutorial, bots at three levels, pass-and-play, WebAudio and vibration, "Sticker Arcade" design (`DESIGN.md`) |
| Checks | `./check.sh`: 29 unit tests and 13 headless Chrome checks pass, 3 of 3 consecutive runs (2026-11-28, demiurge, seeds 1,2,3) |
| AI rates per turn | hit / hole: easy 0.30 / 0.28, medium 0.49 / 0.15, hard 0.61 / 0.15 (400 seeded turns each, defaults, `tests/logic.test.js`) |
| Straight-launch touch rate | 0.158 over 1200 unsteered launches from random player placements, 300 seeds, defaults (`tests/logic.test.js`) |
| Screenshots | `docs/screenshots/`, 390×844, from `tests/screenshots.mjs` |
| Service worker | `CACHE = 'tracer-v3'` in `sw.js`. Bump it on each release. Offline install not yet verified on a device. |
| Untested | Real-device tilt and calibration on Android and iOS (the gravity sign self-corrects against orientation angles, defaulting to inverted on iOS), haptics, audio on iOS silent mode |
| Next | Playtest tilt sensitivity, tracer speed (`TRACER` in `src/logic.js`) and AI levels (`AI_LEVELS`) on phones |
