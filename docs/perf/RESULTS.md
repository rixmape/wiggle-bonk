# Performance results

Method in `METHOD.md`. All runs on 2026-11-29 on demiurge (Intel Core Ultra 9 275HX, 24 threads, Fedora, Google Chrome 158.0.8127.88 headless with `--disable-gpu`), viewport 390 x 844 at device DPR 3, `tests/perf.mjs`. The baseline is commit `b1d22b4`, which rasterises at DPR 3. The working tree caps the raster DPR at 2 (`MAX_DPR`), and `?dpr=3` lifts the cap for comparison.

## 6x CPU throttling, three runs each

Ranges are minimum to maximum over runs. Sources `before-6x-run{1,2,3}-summary.json` (baseline) and `after-6x-run{1,2,3}-summary.json` (working tree, raster DPR 2). Raw frame intervals are in the matching `-raw.json` files.

| Scenario | fps b1d22b4 | fps working tree | p95 ms b1d22b4 | p95 ms working tree | Frames over 20 ms b1d22b4 | working tree | Main thread busy b1d22b4 | working tree |
|---|---|---|---|---|---|---|---|---|
| Menu | 19.8 to 22.3 | 60 | 50.1 to 66.7 | 16.7 to 16.8 | 100% | 0% | 98.5 to 99.0% | 3.7 to 4.4% |
| Setup | 22.4 to 25.3 | 60 | 50.0 to 50.1 | 16.7 | 100% | 0% | 98.1 to 98.9% | 0.6 to 0.8% |
| Choosing a launcher (bounce) | 19.3 to 20.5 | 60 | 66.6 to 66.7 | 16.7 | 100% | 0% | 98.9 to 99.3% | 52.4 to 59.2% |
| Aim, first 1.5 s | 17.3 to 20.0 | 60 | 66.6 to 66.7 | 16.7 to 16.8 | 100% | 0% | 98.1 to 99.3% | 49.7 to 58.7% |
| Aim, long wiggly line | 17.7 to 20.5 | 60 | 50.1 to 66.7 | 16.7 | 100% | 0% | 99.1 to 99.7% | 51.7 to 63.6% |
| Aim, 12 moving gobblers and power-ups | 16.6 to 18.4 | 59.7 to 60 | 66.7 | 16.7 to 16.8 | 100% | 0 to 0.6% | 99.3 to 99.6% | 60.8 to 64.6% |
| Pause over a live board | 17.9 to 19.0 | 60 | 66.7 | 16.7 | 100% | 0% | 99.1 to 99.3% | 10.2 to 14.5% |

With no frame recorder running, the menu, setup and pause use 0 to 0.1% of the main thread in the working tree, against about 98% at `b1d22b4` (`quietBusyPct`).

## Raster DPR 3 against 2, 6x throttling, working tree

Sources `dpr3-6x-run{1,2}-summary.json` (`EXTRA='&dpr=3'`) and the three DPR 2 runs above.

| Scenario | fps at DPR 3 | fps at DPR 2 | p95 ms at DPR 3 | p95 ms at DPR 2 | Busy at DPR 3 | Busy at DPR 2 |
|---|---|---|---|---|---|---|
| Choosing a launcher | 54.2 to 56.2 | 60 | 33.3 | 16.7 | 97.4 to 97.6% | 52.4 to 59.2% |
| Aim, first 1.5 s | 49.8 to 53.1 | 60 | 33.3 | 16.7 to 16.8 | 96.9 to 98.2% | 49.7 to 58.7% |
| Aim, long wiggly line | 56.0 to 56.6 | 60 | 33.3 | 16.7 | 97.3 to 97.4% | 51.7 to 63.6% |
| Aim, 12 moving gobblers and power-ups | 43.6 to 45.0 | 59.7 to 60 | 33.4 | 16.7 to 16.8 | 98.4% | 60.8 to 64.6% |

The cap stays at 2. DPR 3 misses 60 fps in every play scenario at 6x. The cost of the cap is sharpness: on a DPR 3 screen the canvas holds 44% of the native pixels, so outlines and text on the field are slightly softer than the HTML around them.

## 4x CPU throttling, one run each

Sources `before-4x-summary.json` and `after-4x-summary.json`.

| Scenario | fps b1d22b4 | fps working tree | p95 ms b1d22b4 | p95 ms working tree | Busy b1d22b4 | Busy working tree |
|---|---|---|---|---|---|---|
| Menu | 34.7 | 60 | 33.4 | 16.7 | 98.7% | 2.7% |
| Choosing a launcher | 32.9 | 60 | 33.4 | 16.7 | 98.6% | 50.8% |
| Aim, long wiggly line | 26.4 | 59.7 | 50.0 | 16.8 | 99.5% | 44.1% |
| Aim, 12 moving gobblers and power-ups | 19.2 | 60 | 66.8 | 16.7 | 99.7% | 43.6% |
| Pause over a live board | 28.5 | 60 | 50.0 | 16.7 | 99.3% | 9.7% |

## Comparison with b1d22b4

| Area | b1d22b4 | Working tree |
|---|---|---|
| Canvas work per frame | Full DPR 3 redraw of terrain, lines and sprites, also behind menus and Pause | Copies back only last frame's sprite boxes and new line boxes, then draws sprites. Nothing behind menus. One draw under Pause. |
| Layers composited | One full-screen canvas | One full-screen opaque canvas |
| Static screens | Main thread about 98% busy | Frame loop stops, 0 to 0.1% busy |
| Play at 6x | 16.6 to 20.5 fps, every frame over 20 ms | 59.7 to 60 fps over three runs, at most one frame in 177 over 20 ms, 36% to 50% of the main thread idle |
| Profile of the remaining cost | Native raster work (game JS about 1% of samples in a 2.5 s unthrottled profile) | Native raster and compositing of the sprites still dominate. Headless software raster overstates this against a phone GPU. |

Some aim recordings end in `resolve` or `ai` when the wiggling line reaches an edge or a gobbler inside the window. Board, seed and input are identical in every run.
