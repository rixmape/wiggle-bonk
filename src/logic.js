/** Pure game rules for Tracer: world generation, tracer and shot physics, and the AI. */
export const W = 360;
export const H = 640;
export const ZONES = {
  enemy: { top: 50, bottom: 190 },
  holes: { top: 240, bottom: 400 },
  playerY: 570,
};
export const BASE_R = 22;
export const HOLE_COUNT = 7;
export const HOLE_R = { min: 9, max: 14 };
export const PLAYER_XS = [54, 138, 222, 306];
export const TRACER_SPEED = 110;
export const TURN_RATE = 1.6;
export const MAX_DEVIATION = (75 * Math.PI) / 180;
export const SHOT_SPEED = 650;
export const STEP = 3;
export const AI_AIM_SD = 0.18;

export const opponent = (side) => (side === 'player' ? 'enemy' : 'player');
const forwardHeading = (side) => (side === 'player' ? -Math.PI / 2 : Math.PI / 2);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Seeded mulberry32 generator returning floats in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

function placeCircles(rand, count, rMin, rMax, box, gap) {
  const out = [];
  for (let tries = 0; out.length < count; tries++) {
    if (tries > 20000) throw new Error('circle placement failed');
    const r = rMin + rand() * (rMax - rMin);
    const x = box.left + r + rand() * (box.right - box.left - 2 * r);
    const y = box.top + r + rand() * (box.bottom - box.top - 2 * r);
    if (out.every((c) => Math.hypot(c.x - x, c.y - y) >= c.r + r + gap)) out.push({ x, y, r });
  }
  return out;
}

export function createWorld(seed) {
  const rand = rng(seed);
  const enemy = placeCircles(rand, 4, BASE_R, BASE_R,
    { left: 8, right: W - 8, top: ZONES.enemy.top, bottom: ZONES.enemy.bottom }, 18)
    .map((c) => ({ ...c, alive: true }));
  const holes = placeCircles(rand, HOLE_COUNT, HOLE_R.min, HOLE_R.max,
    { left: 6, right: W - 6, top: ZONES.holes.top, bottom: ZONES.holes.bottom }, 26);
  const player = PLAYER_XS.map((x) => ({ x, y: ZONES.playerY, r: BASE_R, alive: true }));
  return { bases: { player, enemy }, holes };
}

export const aliveIndices = (world, side) =>
  world.bases[side].flatMap((b, i) => (b.alive ? [i] : []));

export function loser(world) {
  if (aliveIndices(world, 'player').length === 0) return 'player';
  if (aliveIndices(world, 'enemy').length === 0) return 'enemy';
  return null;
}

export function startTurn(world, side, baseIndex) {
  const base = world.bases[side][baseIndex];
  if (!base || !base.alive) throw new Error(`base ${side}[${baseIndex}] is not available`);
  const heading = forwardHeading(side);
  const start = { x: base.x + Math.cos(heading) * base.r, y: base.y + Math.sin(heading) * base.r };
  return { side, baseIndex, heading, points: [start], lengths: [0], phase: 'trace', shotDist: 0, outcome: null };
}

function hazardAt(world, p) {
  if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return 'edge';
  return world.holes.some((h) => dist(h, p) <= h.r) ? 'hole' : null;
}

const targetAt = (world, side, p) =>
  world.bases[opponent(side)].findIndex((b) => b.alive && dist(b, p) <= b.r);

export const tipOf = (turn) => turn.points[turn.points.length - 1];

/** Advances a tracing turn by dt seconds with steer in [-1, 1]. */
export function stepTrace(world, turn, dt, steer) {
  if (turn.phase !== 'trace') return turn;
  const fwd = forwardHeading(turn.side);
  const heading = fwd + clamp(wrapAngle(turn.heading + clamp(steer, -1, 1) * TURN_RATE * dt - fwd),
    -MAX_DEVIATION, MAX_DEVIATION);
  let remaining = TRACER_SPEED * dt;
  const points = [...turn.points];
  const lengths = [...turn.lengths];
  while (remaining > 1e-9) {
    const d = Math.min(STEP, remaining);
    remaining -= d;
    const tip = points[points.length - 1];
    const p = { x: tip.x + Math.cos(heading) * d, y: tip.y + Math.sin(heading) * d };
    points.push(p);
    lengths.push(lengths[lengths.length - 1] + d);
    const hazard = hazardAt(world, p);
    if (hazard) return { ...turn, heading, points, lengths, phase: 'done', outcome: { kind: 'miss', cause: hazard, by: 'tracer', at: p } };
  }
  return { ...turn, heading, points, lengths };
}

export const fire = (turn) => (turn.phase === 'trace' ? { ...turn, phase: 'shot', shotDist: 0 } : turn);

/** Position at arc length d along the drawn path, extended straight past the tip. */
export function pointAlong(turn, d) {
  const { points, lengths, heading } = turn;
  const total = lengths[lengths.length - 1];
  if (d >= total) {
    const tip = points[points.length - 1];
    return { x: tip.x + Math.cos(heading) * (d - total), y: tip.y + Math.sin(heading) * (d - total) };
  }
  let lo = 0;
  let hi = lengths.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid] <= d) lo = mid; else hi = mid;
  }
  const span = lengths[hi] - lengths[lo] || 1;
  const t = (d - lengths[lo]) / span;
  return { x: points[lo].x + (points[hi].x - points[lo].x) * t, y: points[lo].y + (points[hi].y - points[lo].y) * t };
}

function destroy(world, side, index) {
  const bases = world.bases[side].map((b, i) => (i === index ? { ...b, alive: false } : b));
  return { ...world, bases: { ...world.bases, [side]: bases } };
}

/** Advances a fired shot; returns the possibly updated world and turn. */
export function stepShot(world, turn, dt) {
  if (turn.phase !== 'shot') return { world, turn };
  let d = turn.shotDist;
  const end = d + SHOT_SPEED * dt;
  while (d < end) {
    d = Math.min(end, d + STEP);
    const p = pointAlong(turn, d);
    const hit = targetAt(world, turn.side, p);
    if (hit >= 0) {
      return {
        world: destroy(world, opponent(turn.side), hit),
        turn: { ...turn, shotDist: d, phase: 'done', outcome: { kind: 'hit', index: hit, at: p } },
      };
    }
    const hazard = hazardAt(world, p);
    if (hazard) return { world, turn: { ...turn, shotDist: d, phase: 'done', outcome: { kind: 'miss', cause: hazard, by: 'shot', at: p } } };
  }
  return { world, turn: { ...turn, shotDist: d } };
}

/** Index of the opposing base a shot fired now would hit, or -1. */
export function predictHit(world, turn) {
  const start = turn.lengths[turn.lengths.length - 1];
  for (let d = start; d < start + W + H; d += STEP) {
    const p = pointAlong(turn, d);
    const hit = targetAt(world, turn.side, p);
    if (hit >= 0) return hit;
    if (hazardAt(world, p)) return -1;
  }
  return -1;
}

/** Chooses the AI's launch base, target and aim error. */
export function planAi(world, side, rand, aimSd = AI_AIM_SD) {
  const own = aliveIndices(world, side);
  const foes = aliveIndices(world, opponent(side));
  if (!own.length || !foes.length) throw new Error('AI has no legal move');
  const baseIndex = own[Math.floor(rand() * own.length)];
  const base = world.bases[side][baseIndex];
  const targetIndex = foes.reduce((best, i) =>
    Math.abs(world.bases[opponent(side)][i].x - base.x) < Math.abs(world.bases[opponent(side)][best].x - base.x) ? i : best);
  const extra = 10 + rand() * 50;
  const fireLine = side === 'enemy' ? ZONES.holes.bottom + extra : ZONES.holes.top - extra;
  return { baseIndex, targetIndex, aimError: gaussian(rand) * aimSd, fireLine };
}

/** AI input for one frame: steer toward the target while dodging holes, fire on crossing the planned fire line. */
export function aiInput(world, turn, plan) {
  const tip = tipOf(turn);
  const target = world.bases[opponent(turn.side)][plan.targetIndex];
  const desired = Math.atan2(target.y - tip.y, target.x - tip.x) + plan.aimError;
  let steer = clamp(wrapAngle(desired - turn.heading) * 3, -1, 1);
  const dir = { x: Math.cos(turn.heading), y: Math.sin(turn.heading) };
  for (const h of world.holes) {
    const rel = { x: h.x - tip.x, y: h.y - tip.y };
    const along = rel.x * dir.x + rel.y * dir.y;
    const across = rel.x * dir.y - rel.y * dir.x;
    if (along > 0 && along < 70 && Math.abs(across) < h.r + 10) steer = across > 0 ? 1 : -1;
  }
  const pastLine = turn.side === 'enemy' ? tip.y > plan.fireLine : tip.y < plan.fireLine;
  return { steer, fire: pastLine };
}
