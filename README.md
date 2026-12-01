# Wiggle Bonk

Steer a tiny comet past toothy gobblers and BONK the googly blips on the other side! Wiggle Bonk is a pocket-sized duel for your phone. Play the bots, pass the phone to a friend, chase today's Daily Board or crack a trail of puzzles. It runs in any modern browser, installs like an app and works offline.

**Play it now at https://rixmape.github.io/wiggle-bonk/**

## How to play

| Step | What you do |
|---|---|
| 1. Plant | Tap your meadow to drop your blips, or hit Shuffle |
| 2. Launch | On your turn, tap one of your round blips. A tiny comet shoots toward the other side. |
| 3. Wiggle | Tilt your phone to curve the comet. No tilt sensor? Hold the left or right half of the screen instead. |
| 4. BONK | When the comet touches an enemy blip (the square ones) it glows. Tap anywhere right then! (Steering by touch? Smash the big BONK! button.) |

Watch out! Gobblers in the middle bog eat comets, and a comet that leaves the field is lost. Bonk every enemy blip to win the round, and win most rounds to take the match.

New here? Your first game starts with a three-shot warm-up that teaches launching, steering and the edge rule, one prompt at a time. The help button on the menu opens How to play: **Read cards** flips through seven picture cards, **Play warm-up** replays the warm-up.

## Modes

| Mode | What it is |
|---|---|
| Play the Bots | You against Easy, Medium or Hard bots that use the same physics as you |
| Play with Friend | Two players on one phone. Pass it over between turns, no peeking! |
| Daily Board | Everyone gets the same board each day. Your first run counts. Share your result as an emoji grid. |
| Puzzles | Thirteen hand-made boards that unlock in order. Bonk every square blip before you run out of shots, and clear it within par for three stars. Run out of shots and the puzzle is failed, so try again! |

## Goodies

| Feature | What it does |
|---|---|
| Power-ups | Fly through a hexagon to grab it. A Shield beats one gobbler, a Split forks your comet and a Freeze stops wandering gobblers, each for one shot. A Dodge hides a secret sidestep on one of your blips that makes the next enemy comet go "Nope!": pick the blip, press Left or Right, then Confirm. |
| Board themes | Meadow plays it straight, Ice keeps your comet turning after you let go and Windy pushes it sideways |
| Quick setup | Pick Easy, Medium or Hard in one tap, or open Custom to tune every knob |
| Wardrobe | Win matches and earn puzzle stars to dress your blips in bow ties, shades and more |
| Pick up where you left off | Close the app mid-match and it resumes right where you were |
| Friendly nudges | A soft pulse shows a launcher if you wait a while, and a gentle tone warns when your comet nears a gobbler |

## Settings and accessibility

| Setting | What it does |
|---|---|
| Tilt to steer | On by default. Tilt to steer, tap anywhere to BONK. A four-step calibration learns your comfy angle and how far you like to lean. |
| Show tap guide | A TAP! sticker and a BONK NOW! button when a blip is hittable |
| Sound, Buzz | Sound effects and vibration |
| Reduce motion | Calms shakes, bobbing and animations. It follows your system setting until you switch it. |
| Colour-blind colours | Sky blue and orange teams that stay apart for every common type of colour blindness. Teams also differ by shape, round versus square. |

On a keyboard, the arrow keys steer and Space bonks.

## Run it locally

Wiggle Bonk is plain HTML, CSS and JavaScript with no build step and no dependencies.

```sh
python3 -m http.server 8080
```

Then open http://localhost:8080. Tilt steering needs HTTPS on a real phone.

## Checks

| Task | Command |
|---|---|
| All checks (unit tests, then headless Chrome flows) | `./check.sh` |
| Unit tests only | `node --test tests/*.test.js` |
| Screenshots and layout audit at four viewports | `python3 -m http.server 8080` in one shell, then `env -u TMPDIR node tests/screenshots.mjs http://localhost:8080/ docs/screenshots` |
| Frame-time profile (phone viewport, DPR 3, CPU throttling) | `env -u TMPDIR node tests/perf.mjs http://localhost:8080/ docs/perf <label>` |
| Refresh precache hashes after bumping `CACHE` in `sw.js` | `node tests/hash-assets.mjs` |

The browser checks need Google Chrome at `/usr/bin/google-chrome`. The `package.json` scripts wrap the same commands for npm users.

## More docs

| File | Contents |
|---|---|
| [docs/RULES.md](docs/RULES.md) | Every rule, mode, setup option, setting, storage key and Back route |
| [DESIGN.md](DESIGN.md) | The "Sticker Arcade" look, controls, screens and motion |
| [docs/perf/METHOD.md](docs/perf/METHOD.md), [docs/perf/RESULTS.md](docs/perf/RESULTS.md) | How performance is measured, and the numbers |
| [HANDOFF.md](HANDOFF.md) | Project state, verification and what is still untested |
