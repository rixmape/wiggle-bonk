/** Hand-made solo puzzle boards: level data, puzzle worlds, star ratings and saved progress. */
import { SPEEDS } from './logic.js';

const R = 24;
const P = (x, y) => ({ x, y });

export const LEVELS = Object.freeze([
  { name: 'First Bonk', hint: 'Launch, then BONK when the square blip glows.', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(180, 600)], enemy: [P(180, 170)], holes: [], powers: [], par: 1 },
  { name: 'Double Trouble', hint: 'Two blips, two launchers. Take your time.', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(100, 600), P(260, 600)], enemy: [P(100, 170), P(260, 170)], holes: [], powers: [], par: 2 },
  { name: 'Wiggle Round', hint: 'A gobbler blocks the lane. Steer around it.', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(180, 600)], enemy: [P(180, 170)], holes: [{ x: 180, y: 380, r: 22 }], powers: [], par: 1 },
  { name: 'Gobbler Gate', hint: 'Pick the launcher with the clearest path.', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(90, 600), P(270, 600)], enemy: [P(180, 150), P(60, 200)], holes: [{ x: 90, y: 360, r: 20 }, { x: 270, y: 360, r: 20 }, { x: 180, y: 430, r: 18 }], powers: [], par: 2 },
  { name: 'Shield Up', hint: 'Grab the shield bubble and plough through one gobbler.', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(180, 610)], enemy: [P(180, 160)], holes: [26, 77, 128, 180, 231, 282, 334].map((x) => ({ x, y: 380, r: 26 })),
    powers: [{ x: 180, y: 495, kind: 'shield' }], par: 1 },
  { name: 'Slippery Start', hint: 'Ice! Your comet keeps turning after you let go.', theme: 'ice', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(120, 600), P(240, 600)], enemy: [P(240, 170), P(120, 170)], holes: [{ x: 120, y: 380, r: 18 }, { x: 240, y: 380, r: 18 }], powers: [], par: 2 },
  { name: 'Fork It', hint: 'Grab the split, then one BONK knocks out both blips at once!', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(180, 610)], enemy: [P(56, 160), P(304, 160)], holes: [{ x: 180, y: 330, r: 16 }], powers: [{ x: 180, y: 490, kind: 'split' }], par: 1 },
  { name: 'Breezy', hint: 'The wind pushes your comet sideways. Aim upwind.', theme: 'windy', gobblerMove: 'off', tracerSpeed: 'normal', wind: 1,
    player: [P(100, 600), P(260, 600)], enemy: [P(200, 150), P(320, 190)], holes: [{ x: 150, y: 360, r: 18 }, { x: 290, y: 420, r: 18 }], powers: [], par: 2 },
  { name: 'Wanderers', hint: 'These gobblers sway once you launch. Watch the rhythm.', theme: 'meadow', gobblerMove: 'slow', tracerSpeed: 'normal', wind: 0,
    player: [P(80, 600), P(180, 600), P(280, 600)], enemy: [P(80, 170), P(180, 140), P(280, 170)], holes: [{ x: 80, y: 330, r: 18 }, { x: 180, y: 400, r: 18 }, { x: 280, y: 330, r: 18 }], powers: [], par: 3 },
  { name: 'Deep Freeze', hint: 'A wall of speedy gobblers slams shut! Grab the snowflake to freeze the gap open.', theme: 'meadow', gobblerMove: 'fast', tracerSpeed: 'normal', wind: 0,
    player: [P(180, 610)], enemy: [P(180, 160)], holes: [
      { x: 4, y: 450, r: 28, phase: 1.571 },
      { x: 31, y: 450, r: 28, phase: 1.789 },
      { x: 57, y: 450, r: 28, phase: 2.007 },
      { x: 84, y: 450, r: 28, phase: 2.225 },
      { x: 111, y: 450, r: 28, phase: 2.443 },
      { x: 137, y: 450, r: 28, phase: 2.662 },
      { x: 164, y: 450, r: 28, phase: 2.88 },
      { x: 226, y: 450, r: 28, phase: 2.356 },
      { x: 248, y: 450, r: 28, phase: 2.749 },
      { x: 269, y: 450, r: 28, phase: 3.142 },
      { x: 291, y: 450, r: 28, phase: 3.534 },
      { x: 313, y: 450, r: 28, phase: 3.927 },
      { x: 334, y: 450, r: 28, phase: 4.32 },
      { x: 356, y: 450, r: 28, phase: 4.712 },
    ], powers: [{ x: 180, y: 505, kind: 'freeze' }], par: 1 },
  { name: 'Ice Storm', hint: 'Slippery ice and wandering gobblers. Small nudges!', theme: 'ice', gobblerMove: 'slow', tracerSpeed: 'normal', wind: 0,
    player: [P(90, 600), P(270, 600)], enemy: [P(90, 150), P(180, 210), P(270, 150)], holes: [{ x: 130, y: 350, r: 18 }, { x: 230, y: 420, r: 18 }, { x: 60, y: 300, r: 14 }], powers: [], par: 3 },
  { name: 'Grand Bonk', hint: 'Wind, wanderers and goodies. Show them what you learned!', theme: 'windy', gobblerMove: 'slow', tracerSpeed: 'normal', wind: -1,
    player: [P(70, 600), P(180, 620), P(290, 600)], enemy: [P(60, 150), P(150, 200), P(230, 140), P(310, 200)],
    holes: [{ x: 80, y: 330, r: 18 }, { x: 180, y: 380, r: 20 }, { x: 280, y: 330, r: 18 }, { x: 130, y: 450, r: 16 }, { x: 240, y: 450, r: 16 }],
    powers: [{ x: 180, y: 490, kind: 'shield' }, { x: 300, y: 480, kind: 'split' }], par: 4 },
  { name: 'Nope Hop', hint: 'That blip hides a Dodge and hops right when you get close. Swing in from the right!', theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'normal', wind: 0,
    player: [P(180, 600)], enemy: [P(150, 170)], holes: [], powers: [], dodges: { enemy: { index: 0, dir: 1 } }, par: 1 },
].map((l, i) => Object.freeze({ ...l, id: i, shots: l.par + 3 })));

export const MAX_STARS = LEVELS.length * 3;

/** The guided warm-up that onboards every new player. Each goal is a verb prompt: launch, then steer when the board needs it, then bonk. */
export const GUIDED = Object.freeze([
  { name: 'Bonk!', goal: ['Tap your blip to launch', 'Tap anywhere to BONK!'], hint: 'Tap your round blip to launch. Tap anywhere when the square blip glows.',
    touch: { goal: ['Tap your blip to launch', 'Hit the BONK! button'], hint: 'Tap your round blip to launch. Hit BONK when the square blip glows.' }, theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'slow', wind: 0,
    player: [P(180, 600)], enemy: [P(180, 215)], holes: [], powers: [], par: 1 },
  { name: 'Steer', goal: ['Tap your blip to launch', 'Tilt to steer', 'Tap anywhere to BONK!'], hint: 'A gobbler blocks the way. Tilt your phone to curve past it.',
    touch: { goal: ['Tap your blip to launch', 'Hold a side to steer', 'Hit the BONK! button'], hint: 'A gobbler blocks the way. Hold the left or right half of the screen to curve past it.' }, theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'slow', wind: 0,
    player: [P(180, 600)], enemy: [P(180, 215)], holes: [{ x: 180, y: 390, r: 20 }], powers: [], par: 1 },
  { name: 'Mind the edge', goal: ['Tap your blip to launch', 'Tilt over to the far blip', 'Tap anywhere to BONK!'], hint: 'Steer over to the far blip. If your comet leaves the field, the shot is lost.',
    touch: { goal: ['Tap your blip to launch', 'Hold a side to reach the far blip', 'Hit the BONK! button'], hint: 'Steer over to the far blip. If your comet leaves the field, the shot is lost.' }, theme: 'meadow', gobblerMove: 'off', tracerSpeed: 'slow', wind: 0,
    player: [P(150, 600)], enemy: [P(290, 215)], holes: [], powers: [], par: 1 },
].map((l, i) => Object.freeze({ ...l, id: i, shots: l.par + 4 })));

/** Warm-up goal and hint for the active control mode. Tilt wording is the default. */
export const guidedCopy = (level, mode) => (mode === 'touch' && level.touch ? level.touch : { goal: level.goal, hint: level.hint });

/** The verb prompt for a warm-up moment: launch before the shot, steer until the player steers or reaches the blip, then bonk. */
export function guidedPrompt(level, mode, { launched, steered, glowing }) {
  const { goal } = guidedCopy(level, mode);
  if (!launched) return goal[0];
  return goal.length > 2 && !steered && !glowing ? goal[1] : goal.at(-1);
}

/** The fixed setup a puzzle plays with, for the setup rules and the HUD. */
export const levelSetup = (level) => ({ theme: level.theme, gobblerMove: level.gobblerMove, tracerSpeed: level.tracerSpeed, baseCount: level.enemy.length, baseSize: R, holeCount: level.holes.length, powerUps: level.powers.length > 0 });

/** A ready-to-play world for a puzzle: fixed blips, gobblers, power-ups, armed dodges, theme and wind. */
export function levelWorld(level) {
  const blip = (p) => ({ x: p.x, y: p.y, r: R, alive: true });
  return {
    holes: level.holes.map((h) => ({ ...h })), baseR: R, baseCount: level.enemy.length,
    bases: { player: level.player.map(blip), enemy: level.enemy.map(blip) },
    theme: level.theme, speed: SPEEDS[level.tracerSpeed], move: level.gobblerMove, wind: level.wind * 20,
    powers: level.powers.map((p) => ({ ...p })), powerKinds: [...new Set(level.powers.map((p) => p.kind))],
    dodges: { player: null, enemy: level.dodges?.enemy ? { ...level.dodges.enemy } : null },
  };
}

/** Stars for clearing a puzzle in a number of shots: 3 at par, 2 one over, otherwise 1. */
export const starsFor = (level, shots) => (shots <= level.par ? 3 : shots <= level.par + 1 ? 2 : 1);

/** Valid saved progress from any untrusted input: best stars per puzzle. */
export function clampProgress(raw) {
  const src = raw && typeof raw === 'object' && Array.isArray(raw.stars) ? raw.stars : [];
  return { stars: LEVELS.map((_, i) => { const n = Math.round(Number(src[i])); return Number.isFinite(n) ? Math.min(3, Math.max(0, n)) : 0; }) };
}

/** Progress after clearing puzzle index with some stars, keeping the best result. */
export function recordLevel(progress, index, stars) {
  const p = clampProgress(progress);
  return { stars: p.stars.map((s, i) => (i === index ? Math.max(s, stars) : s)) };
}

export const totalStars = (progress) => clampProgress(progress).stars.reduce((a, b) => a + b, 0);

/** Puzzle world for the next shot: collected power-ups come back so every shot can use the puzzle's mechanic. */
export const restockLevel = (world, level) => ({ ...world, sway: 0, powers: level.powers.map((p) => ({ ...p })) });
