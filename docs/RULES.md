# Wiggle Bonk rules reference

The full rules, modes, setup, settings, storage and Back behaviour. The player guide is `README.md`. The look and feel is `DESIGN.md`.

## Rules

| Element | Rule |
|---|---|
| Field | Portrait, three bands. The opponent's meadow is at the top, the gobbler bog in the middle quarter and your meadow at the bottom. Gobblers appear once both teams have planted. They guard the straight lanes of both teams, alternating from a seeded side while the gobbler budget lasts. Each guard sits where a straight shot crosses the bog after wind drift, at the spot a swaying gobbler reaches when the shot arrives (`placeGobblers`, `straightCrossing` in `src/logic.js`). On ice and moving boards only 75% of lanes get a guard (`GUARD_SHARE`), and moving gobblers pick a fresh seeded sway phase after every turn (`swayOffset`). |
| Teams | Player 1 blips are round, mint and wear a leaf sprout. Player 2 and bot blips are rounded squares, melon and wear an antenna. Shape and topper tell the teams apart without colour. Outfits and the colour-blind look never change either. |
| Placement | Bot blips are placed at random. You plant yours by hand in your meadow, or tap Shuffle. The bog stays empty while you plant. In Play with Friend each player plants without seeing the other's blips. |
| Launch | On your turn tap one of your surviving blips. A tiny comet flies from it toward the other side. It leaves no line behind. |
| Steer | Tilt the phone to curve the comet (on by default, see Settings). Without tilt readings (no sensor, no HTTPS or permission refused) or with tilt off, hold the left or right half of the field instead. A touch turn builds from nothing to full over 0.13 s of hold (`rampSteer`), so a quick tap only nudges. Both halves held, or none, flies straight. Turning, slowing inside a blip and touch detection run in 2.5-unit sub-steps, so they behave the same at any frame rate. The left and right arrow keys turn fully at once. While tilt readings arrive, the field halves do not steer. |
| Bonk | With tilt steering, a tap anywhere outside a button bonks. With touch steering, the BONK! button in the bottom bar is the only way to bonk. Space bonks on a keyboard. The button stays dim and reads "Tilt to steer" (tilt) or "Hold a side to steer" (touch) until the comet is armed, which means it has travelled 40 units and left its own half (`tapArmed`). Presses before that are ignored. |
| Hit | BONK while a comet touches an enemy blip. Every comet touching a blip bonks it, so a split shot can bonk two at once. The blip glows while it is hittable. With the tap guide on it also shows a "TAP!" sticker and a spinning ring, and the button reads "BONK NOW!". The comet slows to half speed inside a blip and stays hittable for 0.15 s after leaving. Leaving without a bonk flashes "Too slow!". |
| Miss | The turn ends on a BONK with no blip under a comet, on a gobbler eating the comet, or when the comet's centre crosses the edge of the field (`tip.x < 0`, `tip.x > W`, `tip.y < 0` or `tip.y > H` in `advanceBranch`). A gobbler eats the comet once its 5-unit radius meets the drawn rim (`HOLE_REACH = GOBBLER_RIM + COMET_R`). Pressing the field never ends a turn. |
| Near-gobbler cue | The first time your comet comes within 16 units of a gobbler's bite range in a shot, a soft low tone plays and the phone gives an 8 ms buzz. Each gobbler cues at most once per shot (`nearGobblers` in `src/logic.js`, `warnNearGobblers` in `src/main.js`). A gobbler a shield is passing through does not cue. Bot shots never cue. |
| Round | Turns alternate. The first side with no blips left loses the round. A seeded coin picks who opens the match, then the loser of each round opens the next (`openerFor`). Every round is a fresh board. |
| Match | Best of 3, 5 or 7. The first side to win a majority of rounds wins. |

## Power-ups

Hexagon badges drop in the bog when power-ups are on, two per round, topped up when the board runs dry. The comet grabs one by flying through it.

| Power-up | Badge | Effect | Indicator while active |
|---|---|---|---|
| Shield | Sun hexagon, shield icon | The comet survives one gobbler, then the shield pops | Paper bubble with a sun ring around the tip |
| Split | Lilac hexagon, fork icon | The comet forks in two and both steer the same way. Either can bonk. A gobbled comet vanishes while the other flies on. | Two comets |
| Freeze | Sky hexagon, snowflake icon | Wandering gobblers stop where they are | Dashed frost rings and cracks on every gobbler |
| Dodge | Pale pink hexagon, hop-arrow icon | After the shot, the collector picks one of their own blips (tap, click or arrow keys), presses Left or Right and then Confirm to hide a one-time sidestep there. Left and Right are as seen on screen, so a flipped Player 2 turn maps them to the world the other way round. Nothing arms until Confirm. The first enemy comet that comes within 30 units of that blip's edge (`DODGE.reach`) fires it: the blip hops up to 2.4 radii that way (the other way if blocked), a "Nope!" pops and the trigger is spent. | A pink hop arrow over the armed blip's head, pointing the way it will jump on screen and upright for the viewer, drawn only for its owner. The same arrow previews the choice before Confirm. In Play with Friend it shows only while the owner holds the phone. Bots never see it. |

Dodge drops more often for the side about to shoot the more blips it trails by: its spawn weight is `1 + 1.5 × deficit` against 1 for every other kind (`dodgeWeight` in `src/logic.js`). A side that loses 2 or more blips to one enemy shot is granted a Dodge to arm at the start of its next turn, when Dodge is on and it has none armed. Bots arm theirs on their most exposed blip, toward the roomier side, and steer for a Dodge badge when they have none.

Shield, Split and Freeze last for the rest of the shot that grabbed them, not for a time. A Dodge waits armed until it fires or the round ends. A duration ring would have nothing to count down, so the game has none. The per-shot indicators above show what is active.

## Board themes

| Theme | Behaviour |
|---|---|
| Meadow | The comet turns exactly while you steer |
| Ice | Steering has inertia. The comet keeps turning a moment after you let go (`ICE.grip` = 3). |
| Windy | A 20 units/s crosswind pushes the comet sideways. Its direction is seeded per round and shown by wind streaks and a note. |

Moving gobblers (off, slow, fast) sway sideways from where they were planted once a comet launches and stand still between turns.

## Modes

| Mode | How it works |
|---|---|
| Guided warm-up | Three tiny boards (`GUIDED` in `src/campaign.js`). Step 1 is a straight bonk, step 2 a gobbler in the lane to steer round, step 3 a far blip with the edge rule. First launch opens the menu. The first tap on Play the Bots, Play with Friend or Daily Board plays the warm-up first, then lands on that mode's setup. The menu help button opens How to play, which offers Read cards (the card tutorial) and Play warm-up (replays it and returns to the menu). Out of shots means another go at the same step. Goals and hints use tilt wording, or touch wording when touch steering is active (`guidedCopy`). Only the warm-up shows the "◀ Hold" and "Hold ▶" steering stickers, with touch steering only, for up to 4 s or until you steer. Clearing step 3 saves `guided: true`. Saved settings with the retired `tutorialSeen: true` flag and no `guided` value count as done, and the old flag is dropped (`migrateSettings` in `src/logic.js`). A goal card under the HUD shows "Step N of 3" and one verb prompt (`guidedPrompt`): launch, then steer until you steer or the blip glows on steps 2 and 3, then BONK. Step 1 offers "Calibrate tilt" while choosing a launcher when tilt steering has a reading. Calibration returns to step 1. The HUD counts shots left and blips left. |
| Card tutorial | Seven swipeable cards from How to play: plant, pick a launcher, steer, BONK, power-ups, Dodge, gobblers and edges. The steer and BONK cards follow the control mode (`copyMode` and `TUTORIAL_COPY` in `src/rules.js`): tilt with a touch fallback note until the first tilt reading, tilt only once a reading arrives, touch when Tilt to steer is off. They repaint on the first reading. Done returns to How to play. Reading the cards saves nothing. |
| Play the Bots | Setup, then you against the AI. Bots plan with the same physics (ice momentum, wind, where moving gobblers will be). Hard bots also try several aim lines. |
| Play with Friend | Setup, then two players on one phone. A handoff scene appears between placements and turns. Player 2's turns render the board rotated 180°. Blips, knocked-out blips, gobblers, power-up badges, the dodge arrow, the comet shine and the TAP! label stay upright for whoever holds the phone, and HUD text, prompts and toasts are screen overlays that never rotate. |
| Daily Board | You against Medium bots on a board seeded from the UTC date (`dailySeed`, FNV-1a of `daily:YYYY-MM-DD`). The setup is fixed per date (`dailySetup`) and shown read-only. Your first run each day is scored from your first Ready. Later runs that day are practice and are not resumed. An explicit quit records a loss, a run from a past date expires as a loss, and backing out of the first placement records nothing. The match card offers "Share my grid" (see Sharing). |
| Puzzles | Thirteen hand-made solo boards (`LEVELS`). The last, Nope Hop, shows its enemy blip's armed Dodge as a lesson. Bonk every square blip within par + 3 shots. Stars are 3 at par, 2 at par + 1, otherwise 1. Puzzles unlock in order. |
| Demo | `?demo&speed=N&seed=N` plays a best-of-five match AI against AI, fast-forwarded N times |

## Resume

Any Play the Bots, Play with Friend or scored Daily Board match resumes after a reload, a crash or a closed app.

| Rule | Detail |
|---|---|
| Saved | After each placement, each launch and each finished shot, under `wiggle-bonk.run.v1` (match, board, turn, setup, bonk log) |
| Shot in flight | Counts as a miss on resume. A bot turn replays exactly from the saved board and its turn seed (`turnSeed`, fixed 1/60 s bot steps). |
| Play with Friend | Resumes at a handoff scene, so the right player holds the phone |
| One slot | One match is saved at a time, tagged with a run id and its owner page (an id per page load, heartbeat every 1.5 s, released on page hide). A page loading while another live page owns the slot leaves it alone. A match whose heartbeat is older than 5 s resumes in the next page (`runAction`, `dailyRunAction` in `src/logic.js`). |
| New match in a second tab | Starting a match claims the slot. The tab whose match was displaced keeps playing it unsaved, and it cannot be resumed. |
| Takeover of the same run | When another page resumes the same run id, this page says "Continued in another tab" and steps back to the menu without forfeiting |
| Leaving | Quitting to the menu drops the saved match. For a scored daily run it records a loss. |
| Validation | A saved match missing its tally, setup, match seed or round (seed, turn side, turn count) is removed at boot (`validRun`) |
| On screen only | Only a page showing a resumable match (placing, playing, paused, between rounds or at a handoff) can lose it to another tab |

## Sharing

The Daily Board match card copies a text result. When the match logged its rounds it ends in an emoji grid (`dailyShare`, `shareGrid` in `src/logic.js`).

```
Wiggle Bonk Daily 2026-11-29
Beat the bots 3-1 in 4 rounds
🟩💥💥💥💥
🟥💥⬜⬜⬜
🟩💥💥💥💥
🟩💥💥💥💥
```

Each row is one round. 🟩 is a round you won and 🟥 one you lost. Each 💥 is an enemy blip you bonked that round and each ⬜ one left standing. The button uses the system share sheet when the browser offers one, else copies to the clipboard, and always shows the text on the card.

## Setup

Every match mode opens a setup screen before placement. The top offers four choices in one row (Easy, Medium, Hard, Custom) and the board theme. A Custom section, closed by default, groups every other option under Match, Blips, Gobblers and Power-ups. Changing anything in Custom switches to Custom, starting from the values on screen. The theme never changes the preset. "Surprise me" rolls a random Custom mix that contains only available options.

| Preset | Bot brains | Rounds | Comet speed | Gobblers | Moving | Blip size | Power-ups |
|---|---|---|---|---|---|---|---|
| Easy | Easy | 3 | Chill | 4, size 12 | Off | 28 | On |
| Medium | Medium | 5 | Normal | 7, size 14 | Off | 24 | On |
| Hard | Hard | 5 | Zoom | 10, size 16 | Slow | 20 | On |

Every preset uses 4 blips per team and all three power-up kinds, subject to the needs below.

| Option | Choices | Needs |
|---|---|---|
| Bot brains | Easy, Medium, Hard | Bots in the match (hidden in Play with Friend) |
| Board theme | Meadow, Ice, Windy | |
| Rounds, best of | 3, 5, 7 | |
| Comet speed | Chill (0.8×), Normal, Zoom (1.25×) | |
| Gobblers | 0 to 14 | |
| Gobbler size | 8 to 26 | At least one gobbler |
| Moving gobblers | Off, Slow, Fast | At least one gobbler |
| Blips per team | 1 to 8 | |
| Blip size | 16 to 34 | |
| Power-ups | On, Off | |
| Shield | On, Off | Power-ups on and at least one gobbler |
| Split | On, Off | Power-ups on |
| Freeze | On, Off | Power-ups on and moving gobblers |
| Dodge | On, Off | Power-ups on |

Daily Board, Puzzles, the warm-up and Demo lock the whole setup. Every dependency lives in `src/rules.js` (`SETUP_RULES`, `PRESETS`, `presetOf`, `migrateSetups`, `SETTING_RULES`, unlocks and `backTarget`). The game, the setup screen, Surprise me and the AI read the effective setup from `effectiveSetup` and `boardFor`, so nothing unavailable can take effect.

Saved setups are described under Storage.

## Settings

Stored as described under Storage. Unreadable or out-of-range values fall back to defaults or clamp.

| Setting | Default | Needs |
|---|---|---|
| Tilt to steer | On. A saved value counts only once the player has switched it (saved as `tiltChosen: true`). Without tilt readings, touch halves steer. | |
| Show tap guide | On | |
| Sound, Buzz | On | |
| Reduce motion | The system `prefers-reduced-motion` value until you switch it (saved as `reduceMotion`, `null` follows the system) | |
| Colour-blind colours | Off. On swaps the team colours to sky blue `#56b4e9` and orange `#e69f00`, the home meadows to matching sky and peach tints and the gobbler rim to `#7a3fb0` (saved as `palette: 'safe'`) | |
| Tilt sensitivity | 1.0× (0.5× to 2.5×) | Tilt to steer |
| Calibrate (button) | Opens the calibration flow (see Calibration) | Tilt to steer (hidden otherwise) |

## Calibration

Four steps, each with a live level. Opened from Settings or from step 1 of the warm-up.

| Step | Player does | Records |
|---|---|---|
| 1 Comfy hold | Holds the phone as for play, taps Set | Neutral lean, the 0.6 s average |
| 2 Tilt right | Tilts right as far as feels easy, taps Set | Right reach. Under 5° asks for more. |
| 3 Tilt left | Same to the left | Left reach |
| 4 Try it | Tilts to see live steering with the new values, then Save or Redo | Sensitivity = 25° / (0.85 x mean reach), snapped to 0.1 and clamped to 0.5 to 2.5 (`sensitivityFromRange` in `src/tilt.js`) |

Skip, Back or Redo keep the saved values. Save stores `neutralTilt` and `tiltSensitivity`.

Reduce motion turns off the screen shake, every CSS animation, ambient terrain motion, idle bobbing and the idle hint. Haptics stay on.

## Idle hint

After 4 s without input while you choose a launcher, a soft paper and ink ring pulses outward from one of your blips every 1.6 s. It carries no text and never shows under reduced motion.

## Back

Every full screen has an icon-only Back button, top left, labelled for screen readers ("Back to menu", "Back to settings", "Back to pause"). Escape and the browser or Android back gesture follow the same rules (`backTarget`).

| From | Back goes to |
|---|---|
| How to play, Settings, Setup, Puzzles, Wardrobe | Where you came from |
| Cards | How to play |
| Calibrate | Settings, the menu or warm-up step 1, wherever it was opened from |
| First placement of a match | Setup (the warm-up goes to the menu) |
| Any other placement, play, handoff or round scene | Pause |
| Pause | Keep playing |
| Match card | Menu |
| Puzzle result | Puzzles (the warm-up goes to the menu) |
| Menu | Leaves the app |

## Wardrobe

Cosmetic face accessories for your blips, saved as `outfit` in settings. Wins against the bots are counted under `wiggle-bonk.stats.v1`.

| Outfit | Unlock |
|---|---|
| Just me | Free |
| Bow tie | Win 1 match against the bots |
| Cool shades | 3 puzzle stars |
| Moustache | 9 puzzle stars |
| Star specs | Win 3 matches against the bots |
| Monocle | 24 puzzle stars |

## Portrait

The manifest locks orientation to portrait and the game requests a portrait lock when play starts. Phones in landscape see a "turn your phone upright" card. On wide screens the game sits in a centred portrait frame whose inside matches the 360:760 field. On phones wider than 360:760 the meadows and bog run on past the field edges, with no dim and no edge marking.

## Storage

Every key lives in `localStorage` on the page's origin.

| Key | Holds | Handling |
|---|---|---|
| `wiggle-bonk.settings.v1` | Tilt, `tiltChosen`, tap guide, sound, buzz, sensitivity, neutral lean, outfit, `reduceMotion`, `palette`, `guided` | Read and written |
| `tracer.settings.v2` | Settings written by the `/tracer/` site on the same origin | Read only when `wiggle-bonk.settings.v1` is empty. Its board values seed the bot setup. |
| `wiggle-bonk.setup.v2` | `{ version: 2, ai: { preset, custom, theme }, pvp: { ... } }` | Read and written |
| `wiggle-bonk.setup.v1` | One setup draft per mode | Read once when `wiggle-bonk.setup.v2` is empty. A draft equal to a preset becomes that preset, any other becomes Custom with its exact values. Never written. Junk falls back to Medium. |
| `wiggle-bonk.run.v1` | The saved match (see Resume) | Read and written. A malformed entry is removed at boot. |
| `wiggle-bonk.dailyrun.v1` | A daily run without a `mode` field | Moved to `wiggle-bonk.run.v1` as a daily run at boot, then removed |
| `wiggle-bonk.daily.v1` | Scored daily attempt per UTC date, with its round log | Read and written |
| `wiggle-bonk.campaign.v1` | Best stars per puzzle | Read and written |
| `wiggle-bonk.stats.v1` | Match wins against the bots | Read and written |
