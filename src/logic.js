/** Pure, seeded game rules for Wiggle Bonk: settings, world generation, placement, tracer, tap rule, AI, matches and daily boards. */
export const W = 360;
export const H = 760;
export const ZONES = {
  enemy: { left: 8, right: W - 8, top: 100, bottom: 250 },
  holes: { left: 4, right: W - 4, top: 285, bottom: 475 },
  player: { left: 8, right: W - 8, top: 510, bottom: 660 },
};
export const TRACER = { speed: 118, slowdown: 0.5, grace: 0.15, turnRate: 1.9, maxDeviation: (72 * Math.PI) / 180, step: 2.5 };
export const GUARD_SCALE = 1.3;
export const HIT_PAD = 4;
export const BASE_GAP = 8;
export const HOLE_GAP = 24;
export const SIDES = ['player', 'enemy'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];

export const SETTINGS_SPEC = {
  holeSize: { min: 8, max: 26, step: 1, fallback: 14 },
  holeCount: { min: 0, max: 14, step: 1, fallback: 7 },
  baseSize: { min: 16, max: 34, step: 1, fallback: 24 },
  baseCount: { min: 1, max: 8, step: 1, fallback: 4 },
  tiltSensitivity: { min: 0.5, max: 2.5, step: 0.1, fallback: 1 },
};
export const DEFAULT_SETTINGS = Object.freeze({
  ...Object.fromEntries(Object.entries(SETTINGS_SPEC).map(([k, s]) => [k, s.fallback])),
  difficulty: 'medium',
  sound: true,
  vibration: true,
  neutralTilt: 0,
  calibrated: false,
  tutorialSeen: false,
  tapGuide: true,
});
export const BOARD_KEYS = ['holeSize', 'holeCount', 'baseSize', 'baseCount'];

export const AI_LEVELS = {
  easy: { aimSd: 1.5, reaction: 0.8, fumble: 0.25, scout: 1, lookahead: 46, holeScale: 0.8, wobble: 0.55 },
  medium: { aimSd: 1.6, reaction: 0.68, fumble: 0.14, scout: 3, lookahead: 52, holeScale: 0.85, wobble: 0.5 },
  hard: { aimSd: 1.6, reaction: 0.4, fumble: 0.05, scout: 64, lookahead: 56, holeScale: 0.85, wobble: 0.45 },
};
const PERFECT_EYE = { lookahead: 75, holeScale: 1, holeMargin: 9, wobble: 0, wobblePhase: 0 };

export const opponent = (side) => (side === 'player' ? 'enemy' : 'player');
const forwardHeading = (side) => (side === 'player' ? -Math.PI / 2 : Math.PI / 2);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const snap = (v, step) => Math.round(v / step) * step;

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

/** Returns a complete, valid settings object from any untrusted input. */
export function clampSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { ...DEFAULT_SETTINGS };
  for (const [key, spec] of Object.entries(SETTINGS_SPEC)) {
    const n = typeof src[key] === 'string' && src[key].trim() === '' ? NaN : Number(src[key]);
    out[key] = Number.isFinite(n) ? Number(snap(clamp(n, spec.min, spec.max), spec.step).toFixed(2)) : spec.fallback;
  }
  out.difficulty = DIFFICULTIES.includes(src.difficulty) ? src.difficulty : DEFAULT_SETTINGS.difficulty;
  for (const key of ['sound', 'vibration', 'calibrated', 'tutorialSeen', 'tapGuide']) {
    out[key] = typeof src[key] === 'boolean' ? src[key] : DEFAULT_SETTINGS[key];
  }
  const tilt = Number(src.neutralTilt);
  out.neutralTilt = Number.isFinite(tilt) ? clamp(tilt, -60, 60) : 0;
  return out;
}

function scatter(rand, count, radiusOf, box, gap, attempts = 3000, existing = []) {
  const out = [];
  for (let tries = 0; out.length < count && tries < attempts; tries++) {
    const r = radiusOf();
    const span = { x: box.right - box.left - 2 * r, y: box.bottom - box.top - 2 * r };
    if (span.x < 0 || span.y < 0) continue;
    const c = { x: box.left + r + rand() * span.x, y: box.top + r + rand() * span.y, r };
    if (existing.every((o) => dist(o, c) >= o.r + r + gap) && out.every((o) => dist(o, c) >= o.r + r + gap)) out.push(c);
  }
  return out;
}

/** Deterministic staggered grid of up to count circles inside box, or null if they cannot fit. */
export function gridFit(count, r, box, gap) {
  const cell = 2 * r + gap;
  const cols = Math.floor((box.right - box.left + gap) / cell);
  const rows = Math.floor((box.bottom - box.top + gap) / cell);
  if (cols * rows < count || cols < 1) return null;
  const usedRows = Math.ceil(count / cols);
  const out = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, count - row * cols);
    const x0 = (box.left + box.right) / 2 - ((inRow - 1) * cell) / 2;
    const y0 = (box.top + box.bottom) / 2 - ((usedRows - 1) * cell) / 2;
    out.push({ x: x0 + (i % cols) * cell, y: y0 + row * cell, r });
  }
  return out;
}

/** Largest base radius not above wanted for which count bases fit in a base zone. */
export function fittingBaseRadius(count, wanted) {
  for (let r = wanted; r >= 10; r--) if (gridFit(count, r, ZONES.player, BASE_GAP)) return r;
  return 10;
}

/** Random non-overlapping bases for a side; falls back to a tidy grid so it always succeeds. */
export function randomBases(rand, side, count, r) {
  const box = ZONES[side];
  const scattered = scatter(rand, count, () => r, box, BASE_GAP + 6);
  const circles = scattered.length === count ? scattered : gridFit(count, r, box, BASE_GAP);
  return circles.map((c) => ({ x: c.x, y: c.y, r, alive: true }));
}

/** Puts one gobbler in the straight lane below each enemy blip, as far as the hole budget allows, so straight shots rarely land. */
export function guardLanes(rand, enemy, count, r) {
  const box = ZONES.holes;
  const order = enemy.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const holes = [];
  for (const i of order) {
    if (holes.length >= count) break;
    for (let tries = 0; tries < 200; tries++) {
      const c = { x: clamp(enemy[i].x + (rand() - 0.5) * 6, box.left + r, box.right - r), y: box.top + r + rand() * (box.bottom - box.top - 2 * r), r };
      if (holes.every((h) => dist(h, c) >= h.r + r + HOLE_GAP)) { holes.push(c); break; }
    }
  }
  return holes;
}

/** Builds a world from seed and settings, auto-adjusting anything that cannot fit. */
export function createWorld(seed, rawSettings = DEFAULT_SETTINGS) {
  const settings = clampSettings(rawSettings);
  const rand = rng(seed);
  const notes = [];
  const baseR = fittingBaseRadius(settings.baseCount, settings.baseSize);
  if (baseR < settings.baseSize) notes.push(`Blips shrunk to size ${baseR} so ${settings.baseCount} fit.`);
  const enemy = randomBases(rand, 'enemy', settings.baseCount, baseR);
  const holeR = settings.holeSize;
  const guards = guardLanes(rand, enemy, settings.holeCount, holeR * GUARD_SCALE);
  const free = scatter(rand, settings.holeCount - guards.length, () => holeR * (0.8 + rand() * 0.4), ZONES.holes, HOLE_GAP, 4000, guards);
  const holes = [...guards, ...free].map((h) => ({ x: h.x, y: h.y, r: Number(h.r.toFixed(2)) }));
  if (holes.length < settings.holeCount) notes.push(`Only ${holes.length} of ${settings.holeCount} gobblers fit.`);
  return { world: { holes, baseR, baseCount: settings.baseCount, bases: { player: [], enemy } }, notes };
}

export const withBases = (world, side, bases) => ({ ...world, bases: { ...world.bases, [side]: bases } });

/** Moves p to the nearest point where a base of radius r stays fully inside the side's zone. */
export function clampToZone(p, side, r) {
  const z = ZONES[side];
  return { x: clamp(p.x, z.left + r, z.right - r), y: clamp(p.y, z.top + r, z.bottom - r) };
}

export const overlaps = (bases, p, r, ignore = -1) =>
  bases.some((b, i) => i !== ignore && dist(b, p) < b.r + r + BASE_GAP);

export function baseAt(bases, p, slop = 0) {
  let best = -1;
  bases.forEach((b, i) => { if (dist(b, p) <= b.r + slop && (best < 0 || dist(b, p) < dist(bases[best], p))) best = i; });
  return best;
}

/** Adds a base at p (clamped into the zone); rejects overlaps and extra bases. */
export function addBase(bases, p, side, r, count) {
  if (bases.length >= count) return { ok: false, reason: 'full', bases };
  const c = clampToZone(p, side, r);
  if (overlaps(bases, c, r)) return { ok: false, reason: 'overlap', bases };
  return { ok: true, bases: [...bases, { ...c, r, alive: true }] };
}

/** Moves base i to p (clamped into the zone); rejects overlaps. */
export function moveBase(bases, i, p, side) {
  const b = bases[i];
  if (!b) return { ok: false, reason: 'missing', bases };
  const c = clampToZone(p, side, b.r);
  if (overlaps(bases, c, b.r, i)) return { ok: false, reason: 'overlap', bases, at: c };
  return { ok: true, bases: bases.map((o, k) => (k === i ? { ...o, ...c } : o)) };
}

export const removeBase = (bases, i) => bases.filter((_, k) => k !== i);

/** Checks a full placement: right count, inside the zone, no overlaps. */
export function validatePlacement(bases, side, r, count) {
  if (bases.length !== count) return { ok: false, reason: bases.length < count ? 'too-few' : 'too-many' };
  for (const [i, b] of bases.entries()) {
    const c = clampToZone(b, side, r);
    if (b.r !== r || Math.abs(c.x - b.x) > 1e-9 || Math.abs(c.y - b.y) > 1e-9) return { ok: false, reason: 'outside', index: i };
    if (overlaps(bases, b, r, i)) return { ok: false, reason: 'overlap', index: i };
  }
  return { ok: true };
}

export const aliveIndices = (world, side) => world.bases[side].flatMap((b, i) => (b.alive ? [i] : []));

export function loser(world) {
  if (aliveIndices(world, 'player').length === 0) return 'player';
  if (aliveIndices(world, 'enemy').length === 0) return 'enemy';
  return null;
}

export const tipOf = (turn) => turn.points[turn.points.length - 1];

export function startTurn(world, side, baseIndex) {
  const base = world.bases[side][baseIndex];
  if (!base || !base.alive) throw new Error(`base ${side}[${baseIndex}] is not available`);
  const heading = forwardHeading(side);
  const start = { x: base.x + Math.cos(heading) * base.r, y: base.y + Math.sin(heading) * base.r };
  return { side, baseIndex, heading, points: [start], travelled: 0, touching: -1, touchTime: 0, inside: false, grace: 0, slipped: 0, phase: 'trace', outcome: null };
}

function hazardAt(world, p) {
  if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return 'edge';
  return world.holes.some((h) => dist(h, p) <= h.r) ? 'hole' : null;
}

/** Index of the opposing live base the point is inside (with HIT_PAD), or -1. */
export function baseUnder(world, side, p) {
  const foes = world.bases[opponent(side)];
  let best = -1;
  foes.forEach((b, i) => {
    if (b.alive && dist(b, p) <= b.r + HIT_PAD && (best < 0 || dist(b, p) < dist(foes[best], p))) best = i;
  });
  return best;
}

/** Advances a tracing turn by dt seconds; steer in [-1, 1] turns toward the traveller's right. The tracer slows inside an enemy base and stays tappable for a short grace after leaving. Passing over bases never scores. */
export function stepTrace(world, turn, dt, steer) {
  if (turn.phase !== 'trace') return turn;
  const fwd = forwardHeading(turn.side);
  const heading = fwd + clamp(wrapAngle(turn.heading + clamp(steer, -1, 1) * TRACER.turnRate * dt - fwd),
    -TRACER.maxDeviation, TRACER.maxDeviation);
  const distance = TRACER.speed * (turn.inside ? TRACER.slowdown : 1) * dt;
  let remaining = distance;
  const added = [];
  let tip = tipOf(turn);
  while (remaining > 1e-9) {
    const d = Math.min(TRACER.step, remaining);
    remaining -= d;
    tip = { x: tip.x + Math.cos(heading) * d, y: tip.y + Math.sin(heading) * d };
    added.push(tip);
    const hazard = hazardAt(world, tip);
    if (hazard) {
      return { ...turn, heading, points: turn.points.concat(added), travelled: turn.travelled + distance - remaining,
        touching: -1, touchTime: 0, inside: false, grace: 0, slipped: turn.slipped + (turn.touching >= 0 ? 1 : 0),
        phase: 'done', outcome: { kind: 'miss', cause: hazard, at: tip } };
    }
  }
  const under = baseUnder(world, turn.side, tip);
  const lingering = under < 0 && turn.touching >= 0 && turn.grace > dt;
  const touching = under >= 0 ? under : lingering ? turn.touching : -1;
  const grace = under >= 0 ? TRACER.grace : lingering ? turn.grace - dt : 0;
  const slipped = turn.slipped + (turn.touching >= 0 && touching !== turn.touching && under < 0 ? 1 : 0);
  const touchTime = touching >= 0 && touching === turn.touching ? turn.touchTime + dt : 0;
  return { ...turn, heading, points: turn.points.concat(added), travelled: turn.travelled + distance, touching, touchTime, inside: under >= 0, grace, slipped };
}

/** Resolves a tap: hits the base the tip is touching (grace included), otherwise the turn ends as a miss. */
export function tap(world, turn) {
  if (turn.phase !== 'trace') return { world, turn };
  const at = tipOf(turn);
  const foe = opponent(turn.side);
  const index = turn.touching;
  if (index < 0 || !world.bases[foe][index]?.alive) return { world, turn: { ...turn, phase: 'done', outcome: { kind: 'miss', cause: 'tap', at } } };
  const bases = world.bases[foe].map((b, i) => (i === index ? { ...b, alive: false } : b));
  return { world: withBases(world, foe, bases), turn: { ...turn, phase: 'done', outcome: { kind: 'hit', index, at } } };
}

function steerToward(world, turn, target, aimOffset, eye) {
  const tip = tipOf(turn);
  const desired = Math.atan2(target.y - tip.y, target.x + aimOffset * target.r - tip.x);
  let steer = clamp(wrapAngle(desired - turn.heading) * 3 + eye.wobble * Math.sin(turn.travelled / 23 + eye.wobblePhase), -1, 1);
  const dir = { x: Math.cos(turn.heading), y: Math.sin(turn.heading) };
  for (const h of world.holes) {
    const rel = { x: h.x - tip.x, y: h.y - tip.y };
    const along = rel.x * dir.x + rel.y * dir.y;
    const across = rel.x * dir.y - rel.y * dir.x;
    if (along > 0 && along < eye.lookahead && Math.abs(across) < h.r * eye.holeScale + eye.holeMargin) steer = across > 0 ? 1 : -1;
  }
  return steer;
}

function wouldReach(world, side, baseIndex, targetIndex) {
  let turn = startTurn(world, side, baseIndex);
  const target = world.bases[opponent(side)][targetIndex];
  for (let f = 0; f < 1200 && turn.phase === 'trace'; f++) {
    turn = stepTrace(world, turn, 1 / 30, steerToward(world, turn, target, 0, PERFECT_EYE));
    if (turn.touching === targetIndex) return true;
  }
  return false;
}

/** Chooses the AI's launch base, target, aim offset in base radii, reaction delay, early fumble and imperfect hole-spotting eye. */
export function planAi(world, side, rand, difficulty = 'medium') {
  const level = AI_LEVELS[difficulty] ?? AI_LEVELS.medium;
  const own = aliveIndices(world, side);
  const foes = aliveIndices(world, opponent(side));
  if (!own.length || !foes.length) throw new Error('AI has no legal move');
  const pairs = own.flatMap((b) => foes.map((t) => [b, t]));
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  const scouted = pairs.slice(0, level.scout);
  const [baseIndex, targetIndex] = scouted.find(([b, t]) => wouldReach(world, side, b, t)) ?? scouted[0];
  const fumbleAt = rand() < level.fumble ? 60 + rand() * 240 : null;
  const eye = {
    lookahead: level.lookahead * (0.7 + rand() * 0.6),
    holeScale: level.holeScale * (0.8 + rand() * 0.4),
    holeMargin: 4,
    wobble: level.wobble * (0.5 + rand()),
    wobblePhase: rand() * Math.PI * 2,
  };
  return { baseIndex, targetIndex, aimOffset: gaussian(rand) * level.aimSd, reaction: level.reaction * (0.6 + rand() * 0.8), fumbleAt, eye };
}

/** AI input for one frame: steer toward the target, dodge holes, tap once the tip has been on a base long enough. */
export function aiInput(world, turn, plan) {
  const target = world.bases[opponent(turn.side)][plan.targetIndex];
  const steer = steerToward(world, turn, target, plan.aimOffset, plan.eye);
  const fumble = plan.fumbleAt !== null && turn.travelled >= plan.fumbleAt;
  return { steer, tap: fumble || (turn.touching >= 0 && turn.touchTime >= plan.reaction) };
}

/** Plays one full AI turn at a fixed frame rate; returns the new world and finished turn. */
export function playAiTurn(world, side, rand, difficulty, dt = 1 / 60) {
  const plan = planAi(world, side, rand, difficulty);
  let turn = startTurn(world, side, plan.baseIndex);
  let w = world;
  for (let f = 0; f < 5000 && turn.phase === 'trace'; f++) {
    const cmd = aiInput(w, turn, plan);
    ({ world: w, turn } = cmd.tap ? tap(w, turn) : { world: w, turn: stepTrace(w, turn, dt, cmd.steer) });
  }
  return { world: w, turn };
}

export const MATCH = { rounds: 5, toWin: 3 };

export const newMatch = () => ({ wins: { player: 0, enemy: 0 }, history: [], winner: null });

/** Records a finished round; the first side to MATCH.toWin round wins takes the best-of-five match. */
export function recordRound(match, winner) {
  if (!SIDES.includes(winner)) throw new Error(`unknown side ${winner}`);
  if (match.winner) return match;
  const wins = { ...match.wins, [winner]: match.wins[winner] + 1 };
  return { wins, history: [...match.history, winner], winner: wins[winner] >= MATCH.toWin ? winner : null };
}

export const roundNumber = (match) => match.history.length + 1;

/** Side that launches first in a round: the player opens odd rounds, the opponent even ones. */
export const firstSide = (round) => (round % 2 === 1 ? 'player' : 'enemy');

/** Seed for a given round of a match, derived from the match seed. */
export const roundSeed = (seed, round) => (seed + Math.imul(round - 1, 0x9e3779b1)) >>> 0;

/** UTC calendar date as YYYY-MM-DD, so the daily board flips at the same moment worldwide. */
export function dateKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** FNV-1a hash of the UTC date, so everyone gets the same daily board on the same day. */
export function dailySeed(date) {
  let h = 0x811c9dc5;
  for (const ch of `daily:${dateKey(date)}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h >>> 0;
}

export const DAILY = Object.freeze({ difficulty: 'medium', board: Object.fromEntries(BOARD_KEYS.map((k) => [k, DEFAULT_SETTINGS[k]])) });

/** Total length of a polyline. */
export const pathLength = (points) => points.reduce((sum, p, i) => (i ? sum + dist(points[i - 1], p) : 0), 0);

/** Prefix of a polyline up to a travelled distance, ending on an interpolated point. */
export function pathUntil(points, distance) {
  if (!points.length) return [];
  const out = [points[0]];
  let left = Math.max(0, distance);
  for (let i = 1; i < points.length; i++) {
    const d = dist(points[i - 1], points[i]);
    if (d >= left) {
      if (left > 0) {
        const k = left / d;
        out.push({ x: points[i - 1].x + (points[i].x - points[i - 1].x) * k, y: points[i - 1].y + (points[i].y - points[i - 1].y) * k });
      }
      return out;
    }
    left -= d;
    out.push(points[i]);
  }
  return out;
}

export const ARM = { distance: 40 };

/** True once a tracer may be tapped: it has travelled ARM.distance and its tip has left its own half. */
export function tapArmed(turn) {
  if (!turn || turn.phase !== 'trace') return false;
  const tip = tipOf(turn);
  const leftHome = turn.side === 'player' ? tip.y < H / 2 : tip.y > H / 2;
  return turn.travelled >= ARM.distance && leftHome;
}

/** Replaces the gobblers once both teams are planted: guards the straight lanes of both teams, alternating, within the hole budget, then scatters the rest. */
export function placeGobblers(world, seed, rawSettings = DEFAULT_SETTINGS) {
  const settings = clampSettings(rawSettings);
  const rand = rng((seed ^ 0x5bd1e995) >>> 0);
  const box = ZONES.holes;
  const r = settings.holeSize * GUARD_SCALE;
  const lanes = (side) => {
    const xs = world.bases[side].map((b) => b.x);
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  };
  const foe = lanes('enemy');
  const own = lanes('player');
  const order = [];
  for (let i = 0; i < Math.max(foe.length, own.length); i++) {
    if (i < foe.length) order.push(foe[i]);
    if (i < own.length) order.push(own[i]);
  }
  const guards = [];
  for (const x of order) {
    if (guards.length >= settings.holeCount) break;
    if (guards.some((h) => Math.abs(h.x - x) < 4)) continue;
    for (let tries = 0; tries < 400; tries++) {
      const gr = tries < 200 ? r : settings.holeSize;
      const c = { x: clamp(x + (rand() - 0.5) * 6, box.left + gr, box.right - gr), y: box.top + gr + rand() * (box.bottom - box.top - 2 * gr), r: gr };
      if (guards.every((h) => dist(h, c) >= h.r + gr + HOLE_GAP)) { guards.push(c); break; }
    }
  }
  const free = scatter(rand, settings.holeCount - guards.length, () => settings.holeSize * (0.8 + rand() * 0.4), box, HOLE_GAP, 4000, guards);
  const holes = [...guards, ...free].map((h) => ({ x: h.x, y: h.y, r: Number(h.r.toFixed(2)) }));
  const notes = holes.length < settings.holeCount ? [`Only ${holes.length} of ${settings.holeCount} gobblers fit.`] : [];
  return { world: { ...world, holes }, notes };
}

/** Adds a finished daily match to the store, keeping only the first scored attempt per date. */
export function recordDaily(store, date, entry) {
  const safe = store && typeof store === 'object' ? store : {};
  if (safe[date]) return safe;
  return { ...safe, [date]: { result: entry.result, score: entry.score, rounds: entry.rounds, bonks: entry.bonks } };
}

/** Copyable one-line result for a daily attempt. */
export const dailyShare = (date, e) =>
  `Wiggle Bonk Daily ${date}: ${e.result === 'win' ? 'beat the bots' : 'lost to the bots'} ${e.score} in ${e.rounds} round${e.rounds === 1 ? '' : 's'} with ${e.bonks} bonk${e.bonks === 1 ? '' : 's'}.`;

const dailyStore = (store) => (store && typeof store === 'object' ? store : {});

/** Starts a daily run: the first run of a date is scored and saved at once as an attempt in progress, later runs are practice. */
export function beginDaily(store, date) {
  const safe = dailyStore(store);
  if (safe[date]) return { store: safe, scored: false };
  return { store: { ...safe, [date]: { status: 'playing', result: 'lose', score: '0-0', rounds: 0, bonks: 0 } }, scored: true };
}

/** Updates the scored attempt of a date with its running score while it is still in progress. */
export function updateDaily(store, date, progress) {
  const safe = dailyStore(store);
  if (safe[date]?.status !== 'playing') return safe;
  return { ...safe, [date]: { ...safe[date], ...progress, status: 'playing' } };
}

/** Closes the scored attempt of a date: with a final entry it is done, without one it counts as an abandoned loss at the score so far. */
export function closeDaily(store, date, final = null) {
  const safe = dailyStore(store);
  if (safe[date]?.status !== 'playing') return safe;
  return { ...safe, [date]: final ? { ...final, status: 'done' } : { ...safe[date], result: 'lose', status: 'abandoned' } };
}

/** Marks every attempt still in progress as abandoned, for runs cut short by a reload or a closed tab. */
export function settleDaily(store) {
  const safe = dailyStore(store);
  return Object.fromEntries(Object.entries(safe).map(([d, e]) => [d, e?.status === 'playing' ? { ...e, result: 'lose', status: 'abandoned' } : e]));
}
