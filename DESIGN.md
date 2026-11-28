# Tracer design system: "Sticker Arcade"

Chunky sticker shapes, thick ink outlines, hard drop shadows and googly-eyed characters on warm paper. Every surface looks like a vinyl sticker you could peel off.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--ink` | `#22114d` | Outlines, text, shadows |
| `--paper` | `#fff6e3` | Playfield, cards, light buttons |
| `--grape` | `#6c3cf0` | Menu and overlay screens, gobbler rims |
| `--mint` | `#1fd6a8` | Player 1 team (Blips with leaf sprouts) |
| `--melon` | `#ff5d7d` | Player 2 and Bots team (Blips with antennas) |
| `--sun` | `#ffd23f` | Primary action, tracer tip, hit glow, "TAP!" |
| `--lilac` | `#dcd0ff` | Gobbler zone, neutral fills |
| `--mint-soft` / `--melon-soft` | `#cdf6e8` / `#ffdde4` | Base zone bands |
| `--line` | `3px` | Every outline |
| `--pop` | `5px` | Hard button shadow depth (7px on cards) |
| `--radius` | `22px` cards, `999px` buttons and pills | Shape |
| Display type | Baloo 2 800 (Google Fonts) | Logo, headings, buttons, canvas labels |
| Body type | Nunito 700 to 900 (Google Fonts) | Body copy, numbers |
| Type scale | 16 / 18 / 20 / 26 / 34 / 46 / 76 px | 16px minimum for any text |
| Touch target | 48px minimum, 56 to 68px for main buttons, 76×64px steer pads | All controls |
| Contrast | WCAG AA: 4.5:1 for text, 3:1 only for bold text 20px and up (sun on grape). Enforced by `tests/contrast.test.js`. | All text |

## Cast

| Element | Look |
|---|---|
| Blip (base) | Round body, two googly eyes that follow the tracer tip, a smile, gentle bob. Mint Blips grow a leaf sprout, melon Blips wear an antenna. |
| Blip under the tip | Sun glow, spinning dashed ring, 10% swell, shocked "O" mouth and a "TAP!" sticker. The prompt turns into a pulsing "TAP NOW!". |
| Destroyed Blip | Flat dusty puddle with X eyes. |
| Gobbler (hole) | Ink disk with a grape rim, paper teeth and blinking sun eyes. Breathes slowly. |
| Tracer | Ink outline, team colour core, marching white dots, sun star at the tip, dotted look-ahead. |
| Screen edges | Ink and sun hazard stripes wherever the playfield is narrower than the screen. |

## Voice and tone

| Rule | Example |
|---|---|
| Talk like a cheerful game-show host, short and direct | "Your turn! Tap a blip to launch" |
| Use the cast names: blips, gobblers, bots | "A gobbler ate the line" |
| Celebrate with sound words | "BONK!", "Whiff!", "Gobbled!", "OUCH!" |
| Name the missed chance | "Too slow! Tap while the blip glows" |
| Explain failures kindly and concretely | "Tapped too soon. No blip under the tip" |
| On touch devices never mention keys | "Hold the arrows to steer" |
| Never blame, never use jargon or small print | "Only 10 of 14 gobblers fit. We adjusted it for you." |

## Motion

| Rule | Value |
|---|---|
| Easing | Overshoot `cubic-bezier(.34, 1.56, .64, 1)` for anything that appears or is pressed |
| Screen enter | 350ms scale 0.96 to 1 with fade |
| Button press | Drops into its shadow in 120ms |
| Idle life | Blips bob at about 0.5Hz, gobblers breathe, logo letters wobble |
| Feedback | Hit: confetti, 0.4s screen shake, toast pop. Miss: grey puff and toast. |
| Readability | Nothing moves under the tracer tip except the target glow. Shake only follows a hit. |
| Toast lifetime | A JS timer hides toasts after 1.25s (notes 2.6s), independent of animation |
| Reduced motion | `prefers-reduced-motion` turns off CSS animation. Toasts appear and fade out in 0.3s with no transform. |
