# Performance method

How frame times are measured. The numbers are in `RESULTS.md`.

## Target

A steady 60 fps on a mid-range Android phone. Headless desktop Chrome with software rasterisation (`--disable-gpu`) and CPU throttling stands in for one. It is slower at pixel work than a phone GPU, so it overstates raster cost and is a conservative proxy.

## Harness

`tests/perf.mjs` drives headless Chrome over the DevTools protocol (`tests/cdp.mjs`).

| Setting | Value |
|---|---|
| Viewport | 390 x 844 CSS px, mobile emulation |
| Device pixel ratio | 3 (`DPR` env). The game rasterises at most at 2 (`MAX_DPR` in `src/render.js`). `EXTRA='&dpr=3'` lifts the cap through the `?dpr=` query to measure DPR 3. |
| CPU throttling | `Emulation.setCPUThrottlingRate` at 6x by default (`THROTTLE` env), applied only while recording |
| Recording | 4 s per scenario (`SECONDS` env) unless noted. Play numbers are reported over three runs. |
| Frame times | A `requestAnimationFrame` loop in the page records the interval between frames. The first two intervals are dropped. |
| Main-thread busy | `TaskDuration` delta from `Performance.getMetrics` divided by wall time, with the recorder running |
| Quiet busy | The same delta over 1.5 s before the recorder starts, so an idle page is not kept awake by the measurement itself |

## Scenarios

| Scenario | State | Setup |
|---|---|---|
| `menu` | Main menu with its logo, mascot and confetti loops | `?seed=18` |
| `setup` | Play the Bots setup screen | |
| `select-bounce` | Choosing a launcher, blips bouncing | Meadow, still, no gobblers, no power-ups, Chill comet, `?seed=13` |
| `aim-early` | First 1.5 s of a human shot | Same board |
| `aim-long-line` | The next 3 s of that shot while alternating ← and → every 350 ms, so the comet path grows long and wiggly | Same board |
| `aim-moving-gobblers-powerups` | 3 s of a wiggling shot | Windy, 12 fast moving gobblers, power-ups on, Chill comet, `?seed=6` |
| `pause-over-board` | Pause sheet over a live board | Same busy board |

## Metrics

| Metric | Meaning |
|---|---|
| `fps` | Frames recorded divided by their total time |
| `p50ms`, `p95ms`, `maxms` | Frame interval percentiles. 16.7 ms is a full 60 fps frame. |
| `jankPct` | Share of intervals over 20 ms |
| `busyPct` | Main-thread busy share while recording |
| `quietBusyPct` | Main-thread busy share with no recorder (menu, setup, select, pause only) |

## Commands

The baseline `b1d22b4` is exported with `git archive` into a scratch folder, served from there and profiled with the same `tests/perf.mjs`.

```sh
python3 -m http.server 8091
env -u TMPDIR node tests/perf.mjs http://localhost:8091/ docs/perf 6x-run1
THROTTLE=4 env -u TMPDIR node tests/perf.mjs http://localhost:8091/ docs/perf 4x
EXTRA='&dpr=3' env -u TMPDIR node tests/perf.mjs http://localhost:8091/ docs/perf dpr3-6x-run1
```

Each run writes `<label>-raw.json` (every frame interval plus metrics) and `<label>-summary.json` (the table). Start each run only when the 1-minute load average (`/proc/loadavg`) is under 2, or, when non-CPU work holds the load average up, when `vmstat` reports at least 95% CPU idle. Other work on the machine lowers fps and raises busy share.

## Budget check

`THROTTLE=4 BUDGET='{"p95ms":20,"busyPct":95}' env -u TMPDIR node tests/perf.mjs http://localhost:8091/` exits non-zero when any scenario exceeds the budget. It is timing-dependent, so `./check.sh` does not run it. `./check.sh` instead runs a deterministic browser check (`performance: DPR capped at 2, the frame loop rests behind menus and pause, the terrain is painted once per shot` in `tests/browser.mjs`).
