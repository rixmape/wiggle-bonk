# Wiggle Bonk design system: "Sticker Arcade"

Chunky sticker shapes, thick ink outlines, hard drop shadows and googly-eyed characters on warm paper. Every surface looks like a vinyl sticker you could peel off.

## Input scheme

| Control | Where | Why |
|---|---|---|
| Steer | Hold anywhere on the left or right half of the field. Turning ramps from 0 to full over 0.13s, so taps nudge and holds turn. Both halves flash with a dashed seam and paper "◀ Hold" / "Hold ▶" stickers in the bog band (never over your blips) for the first 1.5s of each of your shots (static under reduced motion). | A thumb rests on either side of a held phone, so each thumb owns one direction. Halves are huge targets and need no aiming. Corner pads were dropped: they duplicated the halves and crowded the bar, and the start-of-turn flash teaches the halves directly. |
| Bonk | The BONK! button, centred in the bottom bar between the pads | Bonking is a separate, dedicated control, so steering can never trigger it and a bonk never needs a steering finger to lift. Either thumb reaches the centre, and multi-touch lets one thumb hold a side while the other bonks. |
| Keyboard | ← → steer, Space bonks | |
| Tilt | Optional setting, off by default | Tilt needs HTTPS, permission and calibration, and fails silently on many devices. Touch halves work everywhere. |

A hold-versus-tap split on one surface was rejected: a short steering nudge (the most common correction) would read as a tap and end the turn, and tap detection on release adds latency inside the 0.15s grace window. The dedicated button costs one control but makes every press unambiguous and fair. The button stays dim and reads "Hold a side to steer" until the line is armed, so the launch tap and early presses are harmless. It turns sun yellow with "BONK!", pulses "BONK NOW!" while a blip glows (tap guide on), and briefly shows feedback such as "Too slow!" or "Shield up!" in lilac. The held half glows with a soft sun gradient.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--ink` | `#22114d` | Outlines, text, shadows |
| `--paper` | `#fff6e3` | Cards, light buttons, shore, unarmed BONK |
| `--grape` | `#6c3cf0` | Menu and overlay screens, gobbler rims |
| `--grape-deep` | `#4b1fc9` | Menu gradient edge, sheet kicker text |
| `--mint` | `#1fd6a8` | Player 1 team, Play with Friend button |
| `--melon` | `#ff5d7d` | Player 2 and Bots team |
| `--sun` | `#ffd23f` | Primary action, BONK, tracer tip, hit glow, "TAP!", won pips, stars, shield badge |
| `--lilac` | `#dcd0ff` | Neutral fills, miss toast, Puzzles and Wardrobe buttons, locked tiles, reason notes, split badge |
| `--sky` | `#8fd8ff` | Daily Board button and lock note, freeze badge |
| `--night` | `#1a0d3d` | Backdrop outside the desktop portrait frame |
| `--mint-soft` / `--melon-soft` | `#cdf6e8` / `#ffdde4` | Meadow fills, chosen power-up chips |
| `--line` | `3px` | Every outline and segment divider |
| `--pop` | `5px` | Hard button shadow depth (7px on cards) |
| `--radius` | `22px` cards, `999px` buttons, pills and segmented controls | Shape |
| Display type | Baloo 2 800 (Google Fonts) | Logo, headings, buttons, canvas labels |
| Body type | Nunito 700 to 900 (Google Fonts) | Body copy, numbers |
| Type scale | 16 / 17 / 18 / 19 / 20 / 23 / 26 / 34 / 38 / 44 px, logo 46 to 64 px | 16px minimum for any text |
| Touch target | 48px minimum, 56 to 68px for main buttons, 60px BONK, half the field for steering | All controls |
| Contrast | WCAG AA: 4.5:1 for text, 3:1 only for bold text 20px and up (sun on grape). Ink outlines reach 4.5:1 on every terrain colour of every theme, 7:1 on every bog. Enforced by `tests/contrast.test.js`. | All text and outlines |

## Playfield

Terrain colours live in `THEME_TERRAIN` in `src/terrain.js`. Static layers are painted once per resize and theme into an offscreen canvas.

| Theme | Look |
|---|---|
| Meadow | Sand shore, pink and mint grass plateaus with tufts and paper flowers, lilac bog with lily pads and ripples |
| Ice | Snow shore, frosted pink and mint plateaus with crack marks and snowflakes, pale blue frozen lake with ice floes and twinkling sparkles |
| Windy | Sky shore, peach and green cloud islands with puff clouds, lavender cloud deck with drifting cloud pads and moving ink wind streaks pointing downwind |

Every theme keeps the opponent's band warm (pink or peach) and yours cool (mint or green), plus the shared layer rules:

| Layer | Look |
|---|---|
| Meadows | Raised plateaus: soft ink drop shadow, a darker bank face, a white rim highlight, scalloped edges and a dotted texture |
| Bog | Deepening mid-channel, recessed with inner shadows under both banks and wavy current lines |
| Ambient motion | Faint ripples (sparkles on ice) every 4.5s, three cloud shadows at 3.5% ink, wind streaks at 22% ink on windy boards. All of it freezes under reduced motion. |
| Edges | Terrain continues past the field edges under a 16% ink dim. A 5-unit ink rail with sun ticks marks each hazard edge. The static layer overscans 14px so the shake never shows a seam. |

## Cast

| Element | Look |
|---|---|
| Player 1 blip | Round mint body, leaf sprout, three white belly freckles |
| Player 2 and Bots blip | Rounded-square melon body, antenna with a sun bulb, two ink cheek stripes |
| Every blip | Two googly eyes that follow the tracer tip, a smile, gentle bob |
| Outfits | Face and chest accessories only (bow tie, shades, moustache, star specs, monocle), drawn over the face of your team. They never touch the body outline or topper, so shape coding stays intact. |
| Blip under a tip | Sun glow, 10% swell and a shocked "O" mouth, drawn above the tracer tip. With the tap guide on: spinning dashed ring and a "TAP!" sticker beside the line (perpendicular to its heading), clear of the 70-unit look-ahead cone, other live blips, gobblers and the field edges (`tapLabelSpot` in `src/render.js`, audited by the layout check). |
| Destroyed blip | Squashed team-shaped body, dust tinted 45% with the team colour, ink outline, X eyes and a leftover leaf or antenna |
| Gobbler | Round ink pit with a grape rim drawn at the collision radius minus the line half-width, so the line's edge touching the rim is exactly when it gets eaten, paper teeth and blinking sun eyes, sunk into the bog with a soft shadow ring. Breathes slowly. Frozen: the same pit and teeth, still eyes, a dashed white frost ring and crack marks around the rim, no breathing. |
| Power-up | 20-unit hexagon badge on a paper halo with a 3.5px ink outline and heavy icons: sun shield, lilac fork, sky snowflake. The hexagon never reads as a round gobbler, and icon shape alone tells the kinds apart. Bobs and sways gently. |
| Tracer line | Ink outline, team colour core, marching white dots, sun star at the tip, dotted look-ahead. A shield adds a paper bubble with a sun ring around the tip. A split draws two live branches. A gobbled branch stays as a faded stub. |

## Screens

| Screen | Layout |
|---|---|
| Frame | Phones fill the viewport. At aspect 3:4 or wider the app sits in a centered frame whose inside is exactly 360:760, with a 4px ink border, 34px radius and hard shadow. |
| Back | Full screens have "◀ Back" as a 48px paper pill, top left, in a three-column header (Back, title, spacer). Titles drop to 26px below 380px width; the layout audit keeps at least 12px between pill and title. The handoff's corner pill names its destination, "◀ Pause". Sheets (Pause, round, match, puzzle result) rely on their own labelled buttons. Placement shows a 48px round ◀ beside the hint. Play uses the round pause button. |
| Menu | Logo, tagline, three big mode buttons, a lilac row (Puzzles, Wardrobe), a paper row (How to play, Settings). Mascots hide below 700px height. |
| Daily setup | The sky lock note and a read-only summary card (label left, value right). No form and no Surprise me. |
| Setup | Scrolling card of segmented controls, sliders, a Power-ups toggle and three power-up chips (badge, name, one-line effect, check box). A disabled option dims to 50% and gets a lilac reason note right below. Locked setups show a sky note at the top. "Surprise me" and "Let's go!" share the sticky bottom bar. |
| Toggle | 62×36 track with a 3px border, 24px knob centred vertically and 3px from the track edge in both states (border-box knob). The label is vertically centred on the track. |
| Segmented | One pill container with a single 3px outline and `overflow: hidden`. Segments are joined edge to edge. Every segment after the first has one 3px left divider, so no divider is doubled or missing. |
| HUD | Two score pills (shape dot, name, count, one pip per round needed) and a pause button. Puzzles swap the team dots for neutral counters: an ink target for blips left and an ink star for shots left. Hidden under sheets and Pause. |
| Prompt | Bottom bar. While choosing a launcher: one ink pill. While aiming: the centred BONK button. Tilt adds a small meter above. Planting moves the hint to the top margin and keeps Shuffle, Clear and Ready at the bottom. |
| Sheets | 86% night scrim, 16px side padding. Tallies put a 40px-tall team icon and the name inline beside each digit. The winner's blip sits in a round paper badge overlapping the sheet top by 54px. Puzzle results show three ink-outlined stars instead. |
| Puzzles | 3-column grid of 88px tiles: number and ★ stars, or "Locked" on lilac. A locked tile explains itself in a toast. |
| Wardrobe | One-line subtitle ("9 ★, 1 win") and a 2-column grid of 186px cards, so two rows (with a locked one) sit above the fold at 360x640: 96px face-crop canvas preview, name, status ("Wearing it!", "Tap to wear" or a short goal such as "Earn 3 stars") and, when locked, an ink progress pill such as "1 / 3 ★". The worn card is sun yellow, locked cards lilac with a faded preview. |
| Daily tag | Sky pill with the date at the start of the hint and prompt pills, short copy so it stays on one line at 360px |
| Tutorial | Header: "◀ Menu" (or "◀ Settings"), step count, no separate Skip. Previous is hidden on the first card. Six cards: plant, pick a launcher, hold a side to steer, BONK when it glows, power-ups, dodge gobblers. Art keeps a 3:2 shape at up to 48% of the card. |

## Voice and tone

| Rule | Example |
|---|---|
| Talk like a cheerful game-show host, short and direct | "Your turn! Tap a blip to launch" |
| Use the cast names: blips, gobblers, bots | "A gobbler ate the line" |
| Celebrate with sound words | "BONK!", "Whiff!", "Gobbled!", "OUCH!" |
| Name the missed chance | "Too slow! Bonk while the blip glows" |
| Explain unavailable options kindly, saying what unlocks them | "Freeze needs moving gobblers." |
| On touch devices never mention keys | "Hold a side to steer" |
| Name teams by shape as well as colour | "an enemy blip (the square ones)" |
| Never blame, never use jargon or small print | "Only 10 of 14 gobblers fit. We adjusted it for you." |

## Motion

| Rule | Value |
|---|---|
| Easing | Overshoot `cubic-bezier(.34, 1.56, .64, 1)` for anything that appears or is pressed |
| Screen enter | 350ms scale 0.96 to 1 with fade |
| Button press | Drops into its shadow in 120ms |
| Idle life | Blips bob at about 0.5Hz, gobblers breathe, power-ups sway, logo letters wobble |
| Feedback | Hit: confetti, a light 0.4s canvas shake (at most 5px by 4px, deterministic), a `[40, 30, 90]` ms buzz and a toast. Miss: grey puff and toast. Power-up: rising chime, short buzz, button flash. |
| Readability | Only the target glow moves under the tracer tip at full strength. Ambient motion stays at or below 22% ink. |
| Toasts | Short opaque stickers in the top margin over the HUD, never over the field where the cause of a miss is. Notes are unrotated paper cards at most 300px wide just below the HUD; the audit fails if a note covers the scores or pause. A JS timer hides them after 0.9s (notes 2.2s), independent of animation. |
| Reduced motion | `prefers-reduced-motion` turns off CSS animation, the shake, ambient terrain motion and idle bobbing. Toasts fade in and out in 0.3s with no transform. Win confetti shows as a still scatter. |
