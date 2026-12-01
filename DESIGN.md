# Wiggle Bonk design system, "Sticker Arcade"

Chunky sticker shapes, thick ink outlines, hard drop shadows and googly-eyed characters on warm paper. Every surface looks like a vinyl sticker you could peel off.

## Input scheme

| Control | Where | Why |
|---|---|---|
| Steer | Tilt the phone (default). Without a motion sensor or permission, hold anywhere on the left or right half of the field. Turning ramps from 0 to full over 0.13 s, so taps nudge and holds turn. Steering paints no overlay. In the guided warm-up only, both halves flash with a dashed seam and paper "Hold" stickers with arrow icons in the bog band for up to 4 s or until you steer. | A thumb rests on either side of a held phone, so each thumb owns one direction. Halves are huge targets and need no aiming. The warm-up teaches them once, and normal play stays clean. |
| Bonk | With tilt steering, a tap anywhere outside a button. With touch steering, the BONK! button, centred in the bottom bar. | Tilt frees the whole screen, so the biggest possible target bonks. Touch steering owns the field, so bonking moves to a separate button. |
| Keyboard | Left and right arrow keys steer, Space bonks, Enter or Space continues a round or handoff scene | |
| Tilt | On by default. Touch halves take over whenever no tilt reading arrives (no sensor, no HTTPS or permission refused). | Tilt keeps thumbs off the field and lets a tap anywhere bonk. |

With touch steering, a hold-versus-tap split on one surface is rejected. A short steering nudge would read as a tap and end the turn, and tap detection on release adds latency inside the 0.15 s grace window. The BONK button stays dim and reads "Tilt to steer" with tilt or "Hold a side to steer" ("Steer" with arrow-key icons on a keyboard) until the comet is armed. It turns sun yellow with "BONK!" ("Tap anywhere!" with tilt), pulses "BONK NOW!" while a blip glows (tap guide on), and briefly shows feedback such as "Too slow!" or "Shield up!" in lilac.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--ink` | `#22114d` | Outlines, text, shadows |
| `--paper` | `#fff6e3` | Cards, light buttons, shore, unarmed BONK |
| `--grape` | `#6c3cf0` | Menu and overlay screens, gobbler rims |
| `--grape-deep` | `#4b1fc9` | Menu gradient edge, kicker and group titles |
| `--mint` | `#1fd6a8` | Player 1 team, Play with Friend button |
| `--melon` | `#ff5d7d` | Player 2 and Bots team |
| `--sun` | `#ffd23f` | Primary action, BONK, comet head, hit glow, "TAP!", won pips, stars, shield badge, tap-anywhere pill |
| `--lilac` | `#dcd0ff` | Neutral fills, miss toast, Puzzles and Wardrobe buttons, locked tiles, reason notes, split badge |
| `--sky` | `#8fd8ff` | Daily Board button and lock note, freeze badge |
| `--night` | `#1a0d3d` | Backdrop outside the desktop portrait frame |
| `--mint-soft` / `--melon-soft` | `#cdf6e8` / `#ffdde4` | Meadow fills, chosen power-up chips |
| `--team-you` / `--team-foe` / `--gobbler-rim` | Mint, melon, grape. Colour-blind look `#56b4e9`, `#e69f00`, `#7a3fb0`, with sky and peach home meadows (`SAFE_MEADOWS` in `src/terrain.js`). | Blip bodies in SVG art, HUD team dots, gobbler rims |
| `--line` | `3px` | Every outline and segment divider |
| `--pop` | `5px` | Hard button shadow depth (7px on cards) |
| `--sheet-btn` | `60px` | Height of every button on Pause and result cards |
| `--radius` | `22px` cards, `999px` buttons, pills and segmented controls | Shape |
| Display type | Baloo 2 800 (Google Fonts) | Logo, headings, buttons, canvas labels |
| Body type | Nunito 700 to 900 (Google Fonts) | Body copy, numbers |
| Type scale | 16 / 17 / 18 / 19 / 20 / 23 / 24 / 26 / 34 / 38 / 44 / 48 px, logo 46 to 64 px | 16px minimum for any text |
| Touch target | 48px minimum, 56 to 68px for main buttons, 60px BONK and card buttons, half the field for steering | All controls |
| Contrast | WCAG AA. 4.5:1 for text, 3:1 only for bold text 20px and up (sun on grape). Ink outlines reach 4.5:1 on every terrain colour of every theme, 7:1 on every bog. The colour-blind look keeps the teams at least 60 ΔE apart and the gobbler rim at least 25 ΔE from both teams under simulated protan, deutan and tritan vision. Enforced by `tests/contrast.test.js`. | All text, outlines and team colours |

## Playfield

Terrain colours live in `THEME_TERRAIN` in `src/terrain.js`.

| Theme | Look |
|---|---|
| Meadow | Sand shore, pink and mint grass plateaus with tufts and paper flowers, lilac bog with lily pads and ripples |
| Ice | Snow shore, frosted pink and mint plateaus with crack marks and snowflakes, pale blue frozen lake with ice floes and twinkling sparkles |
| Windy | Sky shore, peach and green cloud islands with puff clouds, lavender cloud deck with drifting cloud pads and moving ink wind streaks pointing downwind |

Every theme keeps the opponent's band warm (pink or peach) and yours cool (mint or green), plus the shared layer rules.

| Layer | Look |
|---|---|
| Meadows | Raised plateaus with a soft ink drop shadow, a darker bank face, a white rim highlight, scalloped edges and a dotted texture |
| Bog | Deepening mid-channel, recessed with inner shadows under both banks and wavy current lines |
| Ambient motion | Faint ripples (sparkles on ice) every 4.5 s and wind streaks at 22% ink on windy boards. Three cloud shadows at 3.5% ink sit still in the terrain. Motion freezes under reduced motion. |
| Edges | Terrain continues past the field edges, undimmed and unmarked. Nothing draws the bounds. |

### Canvas layers

| Layer | Holds | Redrawn |
|---|---|---|
| Back layer (offscreen) | Themed terrain with static cloud shadows. It overscans 14px on every side so the shake never shows a seam. | Only on resize, theme, flip or palette change. |
| `#game` (on screen, opaque) | A copy of the back layer, then ambient motion, power-ups, gobblers, blips, the comet, particles and labels | Each frame copies back only the boxes sprites covered last frame, then draws the sprites. The whole view is copied on resize, a back repaint and during the shake. Never drawn behind menus. Drawn once under Pause and result cards, or under reduced motion with nothing moving. |

The device pixel ratio is capped at 2 (`MAX_DPR`). On a DPR 3 phone that means 44% of the pixels, slightly softer edges, and the frame-time gain in `docs/perf/RESULTS.md`. Blip bodies, knocked-out blips and gobblers are cached as bitmaps per size, look, mood and facing, and blitted at whole device pixels. Eyes, pupils, glows and rings stay live. Radial gradients are built once per context at unit size. The frame loop stops while nothing moves and restarts on input or a state change. Idle animation follows the real clock, and game time steps at most 0.1 s per frame.

## Cast

| Element | Look |
|---|---|
| Player 1 blip | Round mint body (sky blue in the colour-blind look), leaf sprout, three white belly freckles |
| Player 2 and Bots blip | Rounded-square melon body (orange in the colour-blind look), antenna with a sun bulb, two ink cheek stripes |
| Every blip | Two googly eyes that follow the comet, a smile, gentle bob |
| Outfits | Face and chest accessories only (bow tie, shades, moustache, star specs, monocle), drawn over the face of your team. They never touch the body outline or topper, so shape coding stays intact. |
| Blip under the comet | Sun glow, 10% swell and a shocked "O" mouth, drawn above the comet. With the tap guide on it adds a spinning dashed ring and a "TAP!" sticker beside the comet, clear of the 70-unit look-ahead cone, other live blips, gobblers and the field edges (`tapLabelSpot`). |
| Idle hint | After 4 s without input while choosing, a paper and ink ring grows from 6 to 28 units beyond one of your blips and fades every 1.6 s. No text. Off under reduced motion. |
| Knocked-out blip | The live blip's pose, body, outline and leaf or antenna, greyed (55% dust), with cross eyes and a flat mouth. No scale or rotation. It holds for 0.44 s, then fades out over 0.66 s (`KO_FADE` 1.1 s in `src/main.js`) and is gone. Cached as one sprite per team, size and palette. |
| Gobbler | Round ink pit with a grape rim drawn at the collision radius minus the comet radius, so the comet's edge touching the rim is exactly when it gets eaten. Paper teeth and blinking sun eyes, sunk into the bog with a soft shadow ring. Frozen gobblers keep pit and teeth, still their eyes, and gain a dashed white frost ring with crack marks. |
| Armed dodge | A smooth curved hop arrow (`HOP_ARROW` in `src/render.js`): a quadratic shaft and a rounded triangular head, filled `--melon-soft` inside one 3px ink outline, round caps and joins. It floats over the armed blip's head, leaning toward and pointing the way it will jump on screen, upright on a flipped board, and sways gently (still under reduced motion). The power-up badge draws the same arrow in paper. Drawn only for its owner. When it fires, a puff marks the old spot and a mint "Nope!" toast pops. |
| Power-up | 20-unit hexagon badge on a paper halo with a 3.5px ink outline and heavy icons (sun shield, lilac fork, sky snowflake, pale pink hop arrow). The fork is scaled to 74% with a 6px stroke so it clears the hexagon edge at full sway (`FORK`, checked by a unit test). Icon shape alone tells the kinds apart. Bobs and sways gently. |
| Comet | A 5-unit sun head with an ink outline (the collision radius), a short tail of fading team-colour and sun dots with three sparkles over the last 40 units of the path, and a dotted look-ahead. No line stays behind it. A shield adds a paper bubble with a sun ring. A split flies two comets. A gobbled comet vanishes. |

## Screens

| Screen | Layout |
|---|---|
| Frame | Phones fill the viewport. At aspect 3:4 or wider the app sits in a centred frame whose inside is exactly 360:760, with a 4px ink border, 34px radius and hard shadow. |
| Icon buttons | Lucide icons (ISC), inlined as SVG symbols in `index.html` with one stroke style: 2.5px, round caps and joins, no fill. Lucide's default 2px was rejected after side-by-side renders on the menu: at 24 to 30px it draws 2.0 to 2.5px lines that look thin beside the 3px button outlines and heavy display type, while 2.5px draws 2.5 to 3.1px and matches them. Back (`chevron-left`), Pause (`pause`), Menu (`house`), Puzzles (`puzzle`), Wardrobe (`shirt`), How to play (`circle-help`), Settings (`settings`) and the steering arrows (`arrow-left`, `arrow-right`) are icon-only, with an `aria-label` and a matching `title`. Full screens put a 48px round Back top left in a three-column header (Back, title, spacer). Play uses the round 50px Pause in the HUD, placement a 48px Back beside the hint. |
| Menu | Logo, tagline, three big mode buttons, then one centred row of 60px round icon buttons: lilac Puzzles and Wardrobe, paper How to play (help icon) and Settings. Mascots hide below 700px height. |
| Setup | One row of four segments (Easy, Medium, Hard, Custom) with a one-line note, then the board theme. A closed "Custom" section below holds four bordered groups (Match, Blips, Gobblers, Power-ups) of segmented controls, sliders, a Power-ups toggle and four power-up chips. A pill on the Custom header reads "In use" or "Tweak". A disabled option dims to 50% with a lilac reason note below. "Surprise me" and "Let's go!" share the sticky bottom bar. |
| Daily setup | The sky lock note and a read-only summary card (label left, value right). No form and no Surprise me. |
| Toggle | 62×36 track with a 3px border, 24px knob centred vertically and 3px from the track edge in both states |
| Segmented | One pill container with a single 3px outline and `overflow: hidden`. Segments join edge to edge with one 3px left divider each. The four-segment preset row uses 16px labels. |
| HUD | Two score pills (shape dot, name, count, one pip per round needed) and the Pause button. Puzzles and the warm-up swap the team dots for an ink target beside "Blips left" and a sun dot beside "Shots left". Hidden under cards, scenes and Pause. |
| Goal card | Warm-up only. A paper card 66px below the safe top, clear of the HUD with a grape "STEP 1 OF 3" line and a one-line verb prompt for the moment: launch, then steer on boards that need it, then BONK. The prompt advances only when the player launches, steers or reaches the blip. Step 1 adds a paper "Calibrate tilt" button while choosing a launcher when tilt steering has a reading. It sits above the enemy band, which the warm-up boards keep clear. |
| How to play | A grape screen with the usual three-column header and two big buttons: sky Read cards (`copy` icon) and sun Play warm-up (`play` icon). |
| Cards | A swipeable carousel of seven paper cards, each with animated SVG art, a heading and one short paragraph, a sun "N / 7" counter, dots and Previous and Next (Done on the last card). Steering and BONK art and copy follow the control mode. |
| Dodge choice | While a player hides a Dodge, the placement bar's slot holds three 60px buttons: paper Left and Right with arrow icons, which turn mint when chosen, and a sun Confirm. The prompt pill names the next step: pick a blip, choose which way, press Confirm. Arrow keys move the blip cursor, Enter moves focus to the direction buttons, where arrow keys switch direction. |
| Text alignment | Pills, buttons, chips, toggles, counters and badges trim their line boxes to cap height and alphabetic baseline (`text-box: trim-both cap alphabetic`), so labels centre optically against icons, dots and outlines instead of riding high in Baloo 2's tall line box. Padding is set for the trimmed box. Browsers without `text-box` fall back to plain line boxes. |
| Prompt | Bottom bar. While choosing a launcher it shows one ink pill. While aiming it shows the centred BONK button, with a small tilt meter above when tilt is on. Planting moves the hint to the top margin and keeps Shuffle, Clear and Ready at the bottom. |
| Cards | Pause, match result and puzzle result. 86% night scrim, 16px side padding, every button 60px tall. The match card pairs a house-icon Menu with Rematch! in one row and adds "Share my grid" on the Daily Board. Pause pairs a house icon with Start over under Keep playing. Tallies put a team icon and the name beside each digit. |
| Round scene | Between rounds. No card and no bottom buttons. "Round 1 of 5" sits at the top, then the winner's blip badge, a 48px sun title, the tally, "First to 3 wins" and a sun "Tap for round 2" pill that breathes gently. A tap anywhere (or Enter) continues, ignoring taps in the first 0.35 s. A corner Pause icon stays available. |
| Handoff scene | Melon or mint full screen with the next player's blip, "Pass to Player 2", one short line of context and a paper "Tap to start" pill. Same tap rules and corner Pause icon as the round scene. |
| Puzzles | 3-column grid of 88px tiles with number and stars, or "Locked" on lilac |
| Wardrobe | One-line subtitle ("9 stars, 1 win") and a 2-column grid of 186px cards with a 96px preview, name, status and, when locked, an ink progress pill such as "1 / 3 wins" |
| Daily tag | Sky pill with the date at the start of the hint and prompt pills, short enough to stay on one line at 360px |

## Voice and tone

| Rule | Example |
|---|---|
| Talk like a cheerful game-show host, short and direct | "Your turn! Tap a blip to launch" |
| Use the cast names (blips, gobblers, bots) | "A gobbler ate the comet" |
| Celebrate with sound words | "BONK!", "Whiff!", "Gobbled!", "OUCH!" |
| Name the missed chance | "Too slow! Bonk while the blip glows" |
| Explain unavailable options kindly, saying what unlocks them | "Freeze needs moving gobblers." |
| On touch devices never mention keys | "Tilt to steer" |
| Name touch steering only when it is active | "No tilt sensor? Hold a side of the screen instead." |
| Name teams by shape as well as colour | "an enemy blip (the square ones)" |
| Never blame, never use jargon or small print | "Only 10 of 14 gobblers fit. We adjusted it for you." |
| No em dashes, no semicolons, no colons inside sentences | "Heads up! Only 10 of 14 gobblers fit." (enforced by `tests/features.test.js`) |

## Motion

| Rule | Value |
|---|---|
| Easing | Overshoot `cubic-bezier(.34, 1.56, .64, 1)` for anything that appears or is pressed |
| Screen enter | 350 ms scale 0.96 to 1 with fade |
| Button press | Drops into its shadow in 120 ms |
| Idle life | Blips bob at about 0.5 Hz, gobblers blink, power-ups sway, logo letters wobble |
| Feedback | A hit gives confetti, a light 0.4 s canvas shake (at most 5px by 4px), a `[40, 30, 90]` ms buzz and a toast. A miss gives a grey puff and a toast. A power-up gives a rising chime, a short buzz and a button flash. A comet nearing a gobbler gives a soft low tone and an 8 ms buzz, once per gobbler per shot. |
| Readability | Only the target glow moves under the comet at full strength. Ambient motion stays at or below 22% ink. |
| Toasts | Short opaque stickers centred on the screen. Notes are unrotated paper cards at most 300px wide, also centred, and hide when a shot launches. The layout audit fails if a toast leaves the centre or covers the HUD or the goal card. A JS timer hides them after 0.9 s (notes 2.2 s). |
| Win confetti | Falls five times per piece, then stops |
| Reduced motion | The Reduce motion setting (default from `prefers-reduced-motion`) sets `data-motion="reduce"` on the body. That turns off CSS animation, the shake, ambient terrain motion, idle bobbing and the idle hint. Toasts fade in 0.3 s with no transform, and win confetti shows as a still scatter. A hidden page pauses every CSS animation. |
