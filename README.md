# Wiggle Bonk

A steer-and-bonk duel for phones, playable in the browser and installable as a PWA. Steer a wiggly tracer line past toothy gobblers and hit BONK to knock out the other team's googly blips. Play the bots, a friend on the same phone, the Daily Board or a trail of hand-made puzzles.

## Rules

| Element | Rule |
|---|---|
| Field | Portrait, three bands: the opponent's meadow (top), the gobbler bog (middle quarter), your meadow (bottom). Gobblers appear once both teams have planted. They guard the straight lanes of both teams, alternating from a seeded side while the gobbler budget lasts. Each guard sits where a straight shot crosses the bog after wind drift, at the spot a swaying gobbler will reach when the shot arrives (`placeGobblers`, `straightCrossing` in `src/logic.js`). On ice and moving boards only 75% of lanes get a guard (`GUARD_SHARE`), and moving gobblers pick a fresh seeded sway phase after every turn (`swayOffset`), so rounds keep a brisk pace. Unsteered first shots land under 10% on every theme and gobbler speed, and medium bots finish a round in a median of 25 turns or fewer on each (tests). |
| Teams | Player 1 blips are round, mint and wear a leaf sprout. Player 2 and bot blips are rounded squares, melon and wear an antenna. Shape and topper tell the teams apart without colour. Outfits never change either. |
| Placement | Bot blips are placed at random. You plant yours by hand in your meadow, or tap "Shuffle". The bog stays empty while you plant. In Play with Friend each player plants without seeing the other's blips. |
| Launch | On your turn tap one of your surviving blips. A tracer line grows from it toward the other side. |
| Steer | Hold the left or right half of the field to bend the line that way. Turning, slowing inside a blip and touch detection are integrated in 2.5-unit sub-steps, so they behave the same at 30, 60 or 120 fps. Turning builds from nothing to full over 0.13s of hold (`rampSteer`), so a quick tap only nudges. Both halves held, or none, flies straight. For the first 1.5s of each of your shots both halves flash with a dashed seam and paper "◀ Hold" / "Hold ▶" stickers in the bog band. Keyboard: ← and → (full turn at once). Tilt to steer is an optional setting (see Settings). |
| Bonk | The BONK! button in the middle of the bottom bar is the only way to bonk (Space on a keyboard). It stays dim, reading "Hold a side to steer", until the line is armed: travelled 40 units and left its own half (`tapArmed` in `src/logic.js`). Presses before that are ignored. |
| Hit | BONK while a tracer tip touches an enemy blip. Every tip touching a blip bonks it, so a split shot can bonk two at once. Bonked blips are destroyed, the screen gives a light shake and the phone buzzes. The blip glows while it is hittable. With the tap guide on it also shows a "TAP!" sticker, a spinning ring and the button reads "BONK NOW!". The tracer slows to half speed inside a blip and stays hittable for 0.15s after leaving. Leaving without a bonk flashes "Too slow!" on the button. |
| Miss | A BONK at any other moment, or the line touching a gobbler or the tip leaving the field, ends the turn. A gobbler eats the line once its 5-unit-wide edge meets the drawn rim (`HOLE_REACH = GOBBLER_RIM + LINE_HALF`). Pressing the field never ends a turn. Passing over a blip without bonking scores nothing. |
| Round | Turns alternate. The first side with no blips left loses the round. A seeded coin picks who opens the match, then the loser of each round opens the next (`openerFor`). Every round is a fresh board. |
| Match | Best of 3, 5 or 7 (setup). The first side to win a majority of rounds wins. The win screen rains confetti and offers a one-tap "Rematch!". |

## Power-ups

Hexagon badges (20 units, paper halo) drop in the bog when power-ups are on: two per round, topped up when the board runs dry. The tracer grabs one by flying through it. Each lasts for the rest of that turn.

| Power-up | Badge | Effect |
|---|---|---|
| Shield | Sun hexagon, shield icon | The line survives one gobbler, then the shield pops |
| Split | Lilac hexagon, heavy fork icon | The line forks in two. Both tips steer the same way, before and after one is gobbled. Either tip can bonk, and a BONK while both touch blips bonks both. If one tip is gobbled the other flies on. |
| Freeze | Sky hexagon, snowflake icon | Wandering gobblers stop where they are and get a dashed frost ring with cracks; pit, teeth and eyes stay visible |

## Board themes

| Theme | Hazard behaviour |
|---|---|
| Meadow | Classic. The line turns exactly while you steer. |
| Ice | Steering has inertia: the line keeps turning a moment after you let go and takes a moment to start turning (`ICE.grip` = 3). |
| Windy | A constant crosswind of 20 units/s pushes the line sideways. Its direction is seeded per round and shown by moving wind streaks and a round-start note. |

Moving gobblers (setup: off, slow, fast) sway sideways from where they were planted once a line launches, and stand still between turns. Their centres stay over the bog, so a moving wall can reach the screen edges. Puzzles may fix each gobbler's sway phase.

## Modes

| Mode | How it works |
|---|---|
| Play the Bots | Setup, then you against the AI at Easy, Medium or Hard. Bots plan with the same physics (ice momentum, wind, where moving gobblers will be). Hard bots also try several aim lines, and hit most often on every theme and gobbler speed. |
| Play with Friend | Setup, then two players on one phone. A handoff screen appears between placements and turns. Player 2's turns render the board rotated 180°, so each player places, steers and bonks with their own blips at the bottom and the phone held the same way. |
| Daily Board | You against Medium bots on a board seeded from the UTC date (`dailySeed` in `src/logic.js`, FNV-1a of `daily:YYYY-MM-DD`). The setup is fixed per date (`dailySetup` in `src/rules.js`: theme and gobbler movement vary by day) and shown read-only. The date is taken when the daily setup opens and checked again at Let's go: if UTC midnight passed in between, today's board starts with a "new Daily Board" note. Your first run each day is scored from your first Ready and saved under `wiggle-bonk.daily.v1`. Its progress (match, board, turn) is saved under `wiggle-bonk.dailyrun.v1` and resumes after a reload, a crash or a killed app. Your shot in flight at that moment counts as a miss. A finished shot is saved at once, and a bot turn replays exactly from the saved board and its turn seed (`turnSeed`, fixed 1/60s bot steps). One page owns the run (an id per page load, heartbeat every 1.5s, released on page hide). Every write checks ownership first. Another tab leaves a live run alone and plays practice; a run whose heartbeat is older than 5s is resumed by the next page. A page that finds its run taken over (on a write, a storage event or a return from the back-forward cache) shows "Continued in another tab" and steps back to the menu without forfeiting (`dailyRunAction`). Only an explicit quit (Back to menu, or Back out of a match) records a loss. Runs from earlier dates expire as losses. Backing out of the first placement records nothing. The daily board has no Start over. The menu chip shows the scored run, the win screen offers "Copy my result". Later runs that day are practice. |
| Puzzles | Twelve hand-made solo boards (`LEVELS` in `src/campaign.js`) with fixed blips, gobblers, themes and power-ups. Power-ups and the gobbler sway come back unchanged for every shot. Shield Up and Deep Freeze cannot be solved without their power-up by any steering sequence the exhaustive search (`searchReach`) finds; Fork It has par 1 for two blips, so it needs one split shot. Bonk every square blip within par + 3 shots. Stars: 3 at par, 2 at par + 1, otherwise 1. Puzzles unlock in order. Best stars are saved under `wiggle-bonk.campaign.v1`. |
| Demo | `?demo&speed=N&seed=N` plays a full best-of-five match AI against AI, fast-forwarded N times |

## Setup

Every mode except Puzzles opens a setup screen before placement. Choices are remembered per mode under `wiggle-bonk.setup.v1`. "Surprise me" rolls a random mix that only ever contains available options. Unavailable options are disabled with a friendly reason, or hidden when they cannot apply.

| Option | Choices | Default | Needs |
|---|---|---|---|
| Bot brains | Easy, Medium, Hard | Medium | Bots in the match (hidden in Play with Friend) |
| Board theme | Meadow, Ice, Windy | Meadow | |
| Rounds: best of | 3, 5, 7 | 5 | |
| Line speed | Chill (0.8×), Normal, Zoom (1.25×) | Normal | |
| Gobblers | 0 to 14 | 7 | |
| Gobbler size | 8 to 26 | 14 | At least one gobbler |
| Moving gobblers | Off, Slow, Fast | Off | At least one gobbler |
| Blips per team | 1 to 8 | 4 | |
| Blip size | 16 to 34 | 24 | |
| Power-ups | On, Off | On | |
| Shield | On, Off | On | Power-ups on and at least one gobbler |
| Split | On, Off | On | Power-ups on |
| Freeze | On, Off | On | Power-ups on and moving gobblers |

Daily Board, Puzzles and Demo lock the whole setup. The Daily Board shows its setup as a read-only summary card, without Surprise me. Every dependency lives in one table, `SETUP_RULES` in `src/rules.js`, together with `SETTING_RULES` (tilt), unlock rules and the Back rules. The game, the setup screen, Surprise me and the AI all read the effective setup from `effectiveSetup` and `boardFor`, so nothing unavailable can take effect.

## Settings

Stored in `localStorage` under `wiggle-bonk.settings.v1`. Settings saved under the earlier key `tracer.settings.v2` are read when the new key is empty, and their old board values seed the bot setup. Unreadable or out-of-range values fall back to defaults or clamp.

| Setting | Range | Default | Needs |
|---|---|---|---|
| Tilt to steer | on or off | off | |
| Show tap guide | on or off | on | |
| Sound, Buzz (vibration) | on or off | on | |
| Tilt sensitivity | 0.5× to 2.5× | 1.0× | Tilt to steer |
| Calibrate (button) | | | Tilt to steer (hidden otherwise) |

With Tilt to steer on, lean is read from gravity (`devicemotion`) with beta-corrected orientation angles as fallback, relative to the screen orientation. Holding a half or a key overrides tilt. Calibration records your natural lean as neutral. It is offered after the first-run tutorial only when tilt is on. Turning tilt on asks for motion permission on iOS.

## Back

Every full screen has a Back button (top left, or the ◀ beside the placement hint). The handoff's corner button reads "◀ Pause". Pause, round, match and puzzle sheets have no corner Back: their own buttons (Keep playing, Next round, Rematch, Menu, All puzzles) are the exits. Escape and the browser or Android back gesture follow the same rules (`backTarget` in `src/rules.js`). The game pushes one history entry when you leave the menu. A hardware Back on any screen performs that screen's Back. A hardware Back on the menu always leaves the app on the first press: if an entry is left over from an in-app return to the menu, the game steps past it for you.

| From | Back goes to |
|---|---|
| Tutorial ("◀ Menu" or "◀ Settings"), Settings, Setup, Puzzles, Wardrobe | Where you came from |
| Calibrate | Settings or the menu, wherever it was opened from |
| First placement of a match | Setup (Puzzles have no placement) |
| Any other placement, play, handoff or round sheet | Pause |
| Pause | Keep playing |
| Match sheet | Menu, like its Menu button |
| Puzzle result | Puzzles |
| Menu | Leaves the app |

## Wardrobe

Cosmetic face accessories for your blips, saved as `outfit` in settings. Locked cards show a short goal and a progress pill (for example "1 / 3 ★") at a fixed card height. Wins against the bots are counted under `wiggle-bonk.stats.v1`.

| Outfit | Unlock |
|---|---|
| Just me | Free |
| Bow tie | Win 1 match against the bots |
| Cool shades | 3 puzzle stars |
| Moustache | 9 puzzle stars |
| Star specs | Win 3 matches against the bots |
| Monocle | 24 puzzle stars |

Short toasts sit in the top margin over the HUD and last 0.9s. Notes (theme, fit, puzzle hints) sit just below the HUD, unrotated and at most 300px wide, for 2.2s. Hiding the page pauses the game and suspends audio. Layouts that cannot fit auto-adjust (fewer gobblers, smaller blips) and the setup screen says so. `prefers-reduced-motion` turns off the screen shake, CSS animation, ambient terrain motion and idle bobbing. Haptics stay on.

## Portrait

The manifest locks orientation to portrait and the game requests a portrait lock when play starts. Phones in landscape see a "turn your phone upright" card. On wide screens (aspect ratio 3:4 or wider) the game sits in a centered portrait frame on a dotted night backdrop. The frame's inside matches the 360:760 field exactly, so there is no letterbox. On phones wider than 360:760 (such as 360x640) the meadows and bog run on past the field edges, dimmed, with a thin ink and sun hazard rail marking each edge.

## Run

| Task | Command |
|---|---|
| Serve locally | `npm run serve`, then open `http://localhost:8080` |
| All checks | `./check.sh` (unit tests, then headless Chrome over CDP) |
| Screenshots | `npm run serve` in one shell, `npm run shots` in another. Rewrites `docs/screenshots/<W>x<H>/` for 360x640, 390x844, 430x932 and 1280x800, and exits non-zero on any layout issue. |

Phone tilt requires HTTPS. Every path is relative, so the site works from any base path such as `/wiggle-bonk/`.

## Layout

| Path | Role |
|---|---|
| `src/logic.js` | Pure, seeded rules: settings and board clamping, world generation, placement, tracer physics (ice, wind, moving gobblers), power-ups, tap rule, AI, best-of-N match, daily seed |
| `src/rules.js` | Central dependency table: setup options and their needs, effective setups per mode, daily setup, Surprise me, tilt settings, puzzle and outfit unlocks, Back rules |
| `src/campaign.js` | Puzzle boards, puzzle worlds, stars and saved progress |
| `src/wardrobe.js` | Outfits and win stats |
| `src/terrain.js` | Pure, seeded scenery: theme colours, band bounds, tufts, flowers, pebbles, pads, ripples, clouds, wind streaks |
| `src/main.js` | Browser shell: screens, Back and history, input, storage, setup, match and puzzle flow, wardrobe, loop |
| `src/tilt.js` | Pure tilt maths: lean from gravity or angles, orientation remap, steering |
| `src/render.js` | Canvas drawing: cached themed terrain, ambient motion, blips and outfits, gobblers, power-ups, tracer branches, labels, shake |
| `src/audio.js` | WebAudio sound effects and vibration patterns |
| `src/styles.css` | Design tokens and screen styles, described in `DESIGN.md` |
| `tests/*.test.js` | Unit tests: rules and the exhaustive mode x setup enumeration, mechanics, puzzles and wardrobe, match, daily seed, scenery, team shapes, naming and relative paths, tilt maths, WCAG contrast per theme, precache list |
| `tests/browser.mjs` | Headless Chrome flows: demo matches, tutorial, settings and tilt rules, setup per mode and its rule enumeration, Back on every view and through history, half-field steering, BONK arming, hit and miss, Play with Friend, themes, moving gobblers, power-ups, puzzles, wardrobe, daily board, toggle and segmented geometry, offline boot, layout audit at four viewports |
| `tests/cdp.mjs`, `tests/flows.mjs` | CDP driver, shared page flows and the layout auditor (overlaps, overflow, clipped text, UI covering blip spots, gobblers, power-ups or the tracer tip) |
| `tests/screenshots.mjs` | Key-screen captures at four viewports |
| `sw.js` | Service worker, cache `wiggle-bonk-v9`, registered on https and localhost. On activate it deletes only older `wiggle-bonk-*` caches, never another app's cache on the shared origin. Precaches every page file with `cache: 'reload'` plus the web fonts. Serves the precached set and navigations cache-first from the current version, so a page never mixes versions. Everything else is network first with a 3s timeout falling back to the cache. Caches only ok http(s) responses. `tests/asset-hashes.json` records a SHA-256 per precached file. The unit tests fail if any changes while `CACHE` stays the same: bump `CACHE`, then run `npm run hashes`. `tests/precache.test.js` fails if a referenced file is missing from `ASSETS`. |
| `tracer-stub/` | Redirect page and self-retiring service worker for the old `/tracer/` site (see `HANDOFF.md`) |
