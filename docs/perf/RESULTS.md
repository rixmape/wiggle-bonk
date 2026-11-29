# Performance results

Method in `METHOD.md`. Machine demiurge (Intel Core Ultra 9 275HX, 24 threads, Fedora 44, Google Chrome 158.0.8127.88 headless with `--disable-gpu`). Viewport 390 x 844 at device DPR 3. The game caps the raster DPR at 2 (`MAX_DPR`).

## Current tree, 6x CPU throttling, three runs

Runs on 2026-11-29 of the comet tree (uncommitted, on top of `368213d`), each started with a 1-minute load average under 2. Ranges are minimum to maximum over runs. Sources `6x-run{1,2,3}-summary.json`, raw frame intervals in `6x-run{1,2,3}-raw.json`.

| Scenario | fps | p95 ms | Frames over 20 ms | Main thread busy |
|---|---|---|---|---|
| Menu | 60 | 16.7 to 16.8 | 0% | 3.6 to 4.0% |
| Setup | 60 | 16.7 to 16.8 | 0% | 0.4 to 0.5% |
| Choosing a launcher (bounce) | 60 | 16.7 | 0% | 41.9 to 42.8% |
| Aim, first 1.5 s | 60 | 16.7 | 0% | 39.4 to 42.3% |
| Aim, long wiggly comet path | 60 | 16.7 | 0% | 38.4 to 44.8% |
| Aim, 12 moving gobblers and power-ups | 59.7 to 60 | 16.7 | 0 to 0.6% | 47.8 to 49.8% |
| Pause over a live board | 60 | 16.7 to 16.8 | 0% | 6.8 to 6.9% |

Every scenario holds 60 fps at 6x. In play at least 50% of the main thread stays idle. With no frame recorder running, the menu, setup and pause use at most 0.4% of the main thread (`quietBusyPct`).

## Line renderer at `368213d`, 4x CPU throttling, one run

Run on 2026-11-29. Source `4x-summary.json`.

| Scenario | fps | p95 ms | Main thread busy |
|---|---|---|---|
| Menu | 60 | 16.8 | 4.4% |
| Setup | 60 | 16.7 | 0.7% |
| Choosing a launcher | 60 | 16.7 | 32.2% |
| Aim, first 1.5 s | 60 | 16.8 | 32.2% |
| Aim, long wiggly line | 60 | 16.7 | 32.0% |
| Aim, 12 moving gobblers and power-ups | 60 | 16.7 | 40.9% |
| Pause over a live board | 60 | 16.7 | 10.6% |

## Raster DPR 3 against 2, 6x throttling

Runs on 2026-11-29 of the tree committed as `4e30c9e`. Sources `dpr3-6x-run{1,2}-summary.json` (`EXTRA='&dpr=3'`).

| Scenario | fps at DPR 3 | p95 ms at DPR 3 | Busy at DPR 3 |
|---|---|---|---|
| Choosing a launcher | 54.2 to 56.2 | 33.3 | 97.4 to 97.6% |
| Aim, first 1.5 s | 49.8 to 53.1 | 33.3 | 96.9 to 98.2% |
| Aim, long wiggly line | 56.0 to 56.6 | 33.3 | 97.3 to 97.4% |
| Aim, 12 moving gobblers and power-ups | 43.6 to 45.0 | 33.4 | 98.4% |

DPR 3 misses 60 fps in every play scenario at 6x, so the cap stays at 2. On a DPR 3 screen the canvas holds 44% of the native pixels, so field outlines and text are slightly softer than the HTML around them.

## Baseline b1d22b4

Runs on 2026-11-29 of commit `b1d22b4`, which redraws everything at DPR 3 every frame, also behind menus. Sources `before-6x-run{1,2,3}-summary.json` and `before-4x-summary.json`.

| Scenario | fps at 6x | Busy at 6x | fps at 4x |
|---|---|---|---|
| Menu | 19.8 to 22.3 | 98.5 to 99.0% | 34.7 |
| Setup | 22.4 to 25.3 | 98.1 to 98.9% | |
| Choosing a launcher | 19.3 to 20.5 | 98.9 to 99.3% | 32.9 |
| Aim, first 1.5 s | 17.3 to 20.0 | 98.1 to 99.3% | |
| Aim, long wiggly line | 17.7 to 20.5 | 99.1 to 99.7% | 26.4 |
| Aim, 12 moving gobblers and power-ups | 16.6 to 18.4 | 99.3 to 99.6% | 19.2 |
| Pause over a live board | 17.9 to 19.0 | 99.1 to 99.3% | 28.5 |

Some aim recordings end in `resolve` or `ai` when the wiggling line reaches an edge or a gobbler inside the window. Board, seed and input are identical in every run.
