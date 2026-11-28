# Handoff

| Item | State |
|---|---|
| Live | https://rixmape.github.io/tracer/ (GitHub Pages, `main` branch root) |
| Repo | https://github.com/rixmape/tracer |
| Checks | `npm run check` passes: 11 unit tests, 3 headless demo games, player-controls run |
| AI difficulty | `AI_AIM_SD = 0.18` in `src/logic.js`, about 57% enemy hit rate over 300 seeded turns |
| Untested | Real-device tilt on Android and iOS |
| Next | Tune tilt sensitivity and tracer speed from phone playtests. Bump `CACHE` in `sw.js` on each release. |
