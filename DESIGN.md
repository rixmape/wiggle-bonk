# Wiggle Bonk design system: "Sticker Arcade"

Chunky sticker shapes, thick ink outlines, hard drop shadows and googly-eyed characters on warm paper. Every surface looks like a vinyl sticker you could peel off.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--ink` | `#22114d` | Outlines, text, shadows |
| `--paper` | `#fff6e3` | Cards, light buttons, shore |
| `--grape` | `#6c3cf0` | Menu and overlay screens, gobbler rims |
| `--grape-deep` | `#4b1fc9` | Menu gradient edge, sheet kicker text |
| `--mint` | `#1fd6a8` | Player 1 team |
| `--melon` | `#ff5d7d` | Player 2 and Bots team |
| `--sun` | `#ffd23f` | Primary action, tracer tip, hit glow, "TAP!", won-round pips |
| `--lilac` | `#dcd0ff` | Neutral fills, miss toast |
| `--sky` | `#8fd8ff` | Daily Board button |
| `--night` | `#1a0d3d` | Backdrop outside the desktop portrait frame |
| `--mint-soft` / `--melon-soft` | `#cdf6e8` / `#ffdde4` | Meadow fills |
| `--line` | `3px` | Every outline |
| `--pop` | `5px` | Hard button shadow depth (7px on cards) |
| `--radius` | `22px` cards, `999px` buttons and pills | Shape |
| Display type | Baloo 2 800 (Google Fonts) | Logo, headings, buttons, canvas labels |
| Body type | Nunito 700 to 900 (Google Fonts) | Body copy, numbers |
| Type scale | 16 / 18 / 20 / 23 / 26 / 34 / 38 / 44 px, logo 46 to 64 px | 16px minimum for any text |
| Touch target | 48px minimum, 56 to 68px for main buttons, 68×60px steer pads | All controls |
| Contrast | WCAG AA: 4.5:1 for text, 3:1 only for bold text 20px and up (sun on grape). Ink outlines reach 4.5:1 on every terrain colour, 7:1 on the bog. Enforced by `tests/contrast.test.js`. | All text and outlines |

## Playfield

Terrain colours live in `TERRAIN` in `src/terrain.js`. Static layers are painted once per resize into an offscreen canvas.

| Layer | Look |
|---|---|
| Shore | Warm sand gradient (`#f7e7c4` to paper) with seeded grain and pebbles in the top and bottom margins |
| Meadows | Opponent meadow `#ffdde4` on top, yours `#cdf6e8` below. Raised plateaus: soft ink drop shadow, a darker bank face (`#f2a3b6`, `#86d9bd`), a white rim highlight, scalloped edges, a dotted texture, grass tufts and paper flowers |
| Bog | Lilac `#dcd0ff` deepening to `#c9b8ff` mid-channel, recessed with inner shadows under both banks, wavy current lines and lily pads |
| Ambient motion | Faint ink ripples expand in the bog every 4.5s and three cloud shadows drift across at 3.5% ink. All of it freezes under reduced motion. |
| Edges | Terrain continues past the field edges under a 16% ink dim. A 5-unit ink rail with sun ticks marks each hazard edge. The static layer overscans 14px so the shake never shows a seam. |

## Cast

| Element | Look |
|---|---|
| Player 1 blip | Round mint body, leaf sprout, three white belly freckles |
| Player 2 and Bots blip | Rounded-square melon body, antenna with a sun bulb, two ink cheek stripes |
| Every blip | Two googly eyes that follow the tracer tip, a smile, gentle bob |
| Blip under the tip | Sun glow, 10% swell and a shocked "O" mouth, drawn above the tracer tip so the face stays visible. With the tap guide on: spinning dashed ring, a "TAP!" sticker and a pulsing "TAP NOW!" prompt. The sticker takes the side of the blip facing away from the tip's approach, clear of gobblers and inside the field (`tapLabelSpot` in `src/render.js`). |
| Destroyed blip | Squashed team-shaped body (round or rounded square), dust tinted 45% with the team colour, ink outline, X eyes and a leftover leaf or antenna |
| Gobbler (hole) | Ink pit with a grape rim, paper teeth and blinking sun eyes, sunk into the bog with a soft shadow ring. Breathes slowly. Appears only after both teams have planted. |
| Tracer line | Ink outline, team colour core, marching white dots, sun star at the tip, dotted look-ahead |
| Ghost | The side's previous path as faint ink dots, the replayed part in a translucent team colour and a hollow paper tip |

## Screens

| Screen | Layout |
|---|---|
| Frame | Phones fill the viewport. At aspect 3:4 or wider the app sits in a centered frame whose inside is exactly 360:760, with a 4px ink border, 34px radius and hard shadow. |
| HUD | Two score pills (shape dot, name, blips left, three round pips) and a pause button, inside the top margin above every blip spot |
| Prompt | One pill in the bottom margin. Mid-trace feedback ("Too slow!") flashes there in lilac for 1.1s. Centre toasts are kept for turn ends. Planting moves the hint to the top margin and keeps Shuffle, Clear and Ready at the bottom. |
| Sheets | 86% night scrim. The winner's blip sits in a round paper badge overlapping the sheet top by 54px. |
| Round sheet | Kicker "Round N of 5", headline, tally with names under each blip, "Next round" |
| Match sheet | Kicker "Best of five" or "Daily Board YYYY-MM-DD", headline, named final tally, "Rematch!", "Copy my result" on the daily board, confetti rain for the winner |
| Daily tag | Sky pill with the date (for example "Nov 28") at the start of the hint and prompt pills. The daily copy is short ("Plant 4 more blips", "Your turn! Tap a blip") so the pill stays on one line at 360px. |
| Settings | Toggles and Bot brains first, sliders below. Calibrate, Reset and Done share one 48px row. A 20px night fade sits above it until scrolled to the end. |
| Tutorial | Art keeps a 3:2 shape at up to 48% of the card, with the text centered below it |

## Voice and tone

| Rule | Example |
|---|---|
| Talk like a cheerful game-show host, short and direct | "Your turn! Tap a blip to launch" |
| Use the cast names: blips, gobblers, bots | "A gobbler ate the line" |
| Celebrate with sound words | "BONK!", "Whiff!", "Gobbled!", "OUCH!" |
| Name the missed chance | "Too slow! Tap while the blip glows" |
| Explain failures kindly and concretely | "Tapped too soon. No blip under the tip" |
| On touch devices never mention keys | "Tap when it glows!" |
| Name teams by shape as well as colour | "an enemy blip (the square ones)" |
| Never blame, never use jargon or small print | "Only 10 of 14 gobblers fit. We adjusted it for you." |

## Motion

| Rule | Value |
|---|---|
| Easing | Overshoot `cubic-bezier(.34, 1.56, .64, 1)` for anything that appears or is pressed |
| Screen enter | 350ms scale 0.96 to 1 with fade |
| Button press | Drops into its shadow in 120ms |
| Idle life | Blips bob at about 0.5Hz, gobblers breathe, logo letters wobble |
| Feedback | Hit: confetti, a light 0.4s canvas shake (at most 5px by 4px, deterministic), a `[40, 30, 90]` ms buzz and a toast. Miss: grey puff and toast. |
| Readability | Only the target glow moves under the tracer tip at full strength. Ambient ripples and cloud shadows stay at 16% and 3.5% ink. |
| Toast lifetime | A JS timer hides toasts after 1.25s (notes 2.6s), independent of animation |
| Reduced motion | `prefers-reduced-motion` turns off CSS animation, the shake, ambient terrain motion and idle bobbing. Toasts fade in and out in 0.3s with no transform. Win confetti shows as a still scatter. |
