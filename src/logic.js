/** Pure, seeded game rules for Wiggle Bonk: board, world generation, placement, tracer physics, power-ups, tap rule, AI, matches and daily boards. */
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
export const COMET_R = 5;
export const GOBBLER_RIM = -4;
export const HOLE_REACH = GOBBLER_RIM + COMET_R;
export const BASE_GAP = 8;
export const HOLE_GAP = 24;
export const SIDES = ['player', 'enemy'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const THEMES = ['meadow', 'ice', 'windy'];
export const SPEEDS = Object.freeze({ slow: 0.8, normal: 1, fast: 1.25 });
export const MOVES = Object.freeze({ off: 0, slow: 0.7, fast: 1.4 });
export const POWER_KINDS = ['shield', 'split', 'freeze', 'dodge'];
export const POWER = Object.freeze({ r: 20, reach: 4, perRound: 2, gap: 12 });
export const DODGE = Object.freeze({ reach: 30, hop: 2.4, gap: 14, catchUp: 1.5, grant: 2 });
export const ICE = Object.freeze({ grip: 3 });
export const WIND = Object.freeze({ speed: 20 });
export const MOVE_AMP = 46;
export const GUARD_SHARE = 0.75;

export const BOARD_SPEC = {
  holeSize: { min: 8, max: 26, step: 1, fallback: 14 },
  holeCount: { min: 0, max: 14, step: 1, fallback: 7 },
  baseSize: { min: 16, max: 34, step: 1, fallback: 24 },
  baseCount: { min: 1, max: 8, step: 1, fallback: 4 },
};
export const SETTINGS_SPEC = {
  tiltSensitivity: { min: 0.5, max: 2.5, step: 0.1, fallback: 1 },
};
export const DEFAULT_BOARD = Object.freeze({
  ...Object.fromEntries(Object.entries(BOARD_SPEC).map(([k, s]) => [k, s.fallback])),
  theme: 'meadow',
  tracerSpeed: 'normal',
  gobblerMove: 'off',
  powerKinds: [],
});
export const DEFAULT_SETTINGS = Object.freeze({
  tiltSensitivity: SETTINGS_SPEC.tiltSensitivity.fallback,
  sound: true,
  vibration: true,
  neutralTilt: 0,
  calibrated: false,
  tapGuide: true,
  tiltSteer: true,
  tiltChosen: false,
  outfit: 'none',
  reduceMotion: null,
  palette: 'standard',
  guided: false,
});
export const PALETTES = ['standard', 'safe'];
export const BOARD_KEYS = Object.keys(BOARD_SPEC);
const SETTING_FLAGS = ['sound', 'vibration', 'calibrated', 'tapGuide', 'tiltSteer', 'tiltChosen', 'guided'];

export const AI_LEVELS = {
  easy: { aimSd: 1.5, reaction: 0.8, fumble: 0.25, scout: 1, lookahead: 46, holeScale: 0.8, wobble: 0.55, variants: 1 },
  medium: { aimSd: 1.6, reaction: 0.68, fumble: 0.14, scout: 3, lookahead: 52, holeScale: 0.85, wobble: 0.5, variants: 2 },
  hard: { aimSd: 1.4, reaction: 0.4, fumble: 0.05, scout: 64, lookahead: 62, holeScale: 0.95, wobble: 0.35, variants: 4 },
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

function clampNumbers(src, spec, out) {
  for (const [key, s] of Object.entries(spec)) {
    const n = typeof src[key] === 'string' && src[key].trim() === '' ? NaN : Number(src[key]);
    out[key] = Number.isFinite(n) ? Number(snap(clamp(n, s.min, s.max), s.step).toFixed(2)) : s.fallback;
  }
  return out;
}

const objectOr = (raw) => (raw && typeof raw === 'object' ? raw : {});

/** Maps a pre-warm-up save onto current flags: a player who saw the old card tutorial skips the warm-up. */
export function migrateSettings(raw) {
  const src = objectOr(raw);
  const { tutorialSeen, ...rest } = src;
  return tutorialSeen === true && typeof src.guided !== 'boolean' ? { ...rest, guided: true } : rest;
}

/** Returns complete, valid device settings from any untrusted input. */
export function clampSettings(raw) {
  const src = objectOr(raw);
  const out = clampNumbers(src, SETTINGS_SPEC, { ...DEFAULT_SETTINGS });
  for (const key of SETTING_FLAGS) out[key] = typeof src[key] === 'boolean' ? src[key] : DEFAULT_SETTINGS[key];
  if (!out.tiltChosen) out.tiltSteer = DEFAULT_SETTINGS.tiltSteer;
  const tilt = Number(src.neutralTilt);
  out.neutralTilt = Number.isFinite(tilt) ? clamp(tilt, -60, 60) : 0;
  out.outfit = typeof src.outfit === 'string' && /^[a-z]{1,20}$/.test(src.outfit) ? src.outfit : 'none';
  out.reduceMotion = typeof src.reduceMotion === 'boolean' ? src.reduceMotion : null;
  out.palette = PALETTES.includes(src.palette) ? src.palette : 'standard';
  return out;
}

/** Returns a complete, valid board (sizes, counts, theme, tracer speed, gobbler movement, power-up kinds) from any untrusted input. */
export function clampBoard(raw) {
  const src = objectOr(raw);
  const out = clampNumbers(src, BOARD_SPEC, {});
  out.theme = THEMES.includes(src.theme) ? src.theme : DEFAULT_BOARD.theme;
  out.tracerSpeed = Object.hasOwn(SPEEDS, src.tracerSpeed) ? src.tracerSpeed : DEFAULT_BOARD.tracerSpeed;
  out.gobblerMove = Object.hasOwn(MOVES, src.gobblerMove) ? src.gobblerMove : DEFAULT_BOARD.gobblerMove;
  out.powerKinds = Array.isArray(src.powerKinds) ? POWER_KINDS.filter((k) => src.powerKinds.includes(k)) : [];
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

/** Signed crosswind for a windy board, seeded so each round blows one way; zero on other themes. */
export const windFor = (theme, seed) => (theme === 'windy' ? (((seed >>> 3) & 1) ? 1 : -1) * WIND.speed : 0);

/** Builds a world from seed and board, auto-adjusting anything that cannot fit. */
export function createWorld(seed, rawBoard = DEFAULT_BOARD) {
  const board = clampBoard(rawBoard);
  const rand = rng(seed);
  const notes = [];
  const baseR = fittingBaseRadius(board.baseCount, board.baseSize);
  if (baseR < board.baseSize) notes.push(`Blips shrunk to size ${baseR} so ${board.baseCount} fit.`);
  const enemy = randomBases(rand, 'enemy', board.baseCount, baseR);
  const holeR = board.holeSize;
  const guards = guardLanes(rand, enemy, board.holeCount, holeR * GUARD_SCALE);
  const free = scatter(rand, board.holeCount - guards.length, () => holeR * (0.8 + rand() * 0.4), ZONES.holes, HOLE_GAP, 4000, guards);
  const holes = [...guards, ...free].map((h) => ({ x: h.x, y: h.y, r: Number(h.r.toFixed(2)) }));
  if (holes.length < board.holeCount) notes.push(`Only ${holes.length} of ${board.holeCount} gobblers fit.`);
  const world = {
    holes, baseR, baseCount: board.baseCount, bases: { player: [], enemy },
    theme: board.theme, speed: SPEEDS[board.tracerSpeed], move: board.gobblerMove, wind: windFor(board.theme, seed), powers: [], powerKinds: board.powerKinds,
  };
  return { world, notes };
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

/** Position of gobbler i at a turn time: moving gobblers sway sideways from where they were planted, static ones stay put. */
export function holeAt(world, h, i, time) {
  const w = MOVES[world.move] ?? 0;
  if (!w || !time) return h;
  const box = ZONES.holes;
  const phase = (h.phase ?? i * 2.399) + swayOffset(world);
  const x = h.x + (Math.sin(time * w + phase) - Math.sin(phase)) * MOVE_AMP;
  return { ...h, x: clamp(x, box.left, box.right) };
}

/** Seeded sway phase for the current turn: each settled turn shifts it, so gobblers never repeat the same rhythm. */
export const swayOffset = (world) => {
  const n = world.sway ?? 0;
  return n ? rng((Math.imul(n, 0x9e3779b1) ^ 0x7f4a7c15) >>> 0)() * Math.PI * 2 : 0;
};

/** Gobbler clock of a turn: frozen gobblers stop at the moment the freeze was collected. */
export const gobblerTime = (turn) => (turn ? turn.frozenAt ?? turn.time ?? 0 : 0);

/** Every gobbler at its position for a turn, or where it was planted between turns. */
export const holesAt = (world, turn) => world.holes.map((h, i) => holeAt(world, h, i, gobblerTime(turn)));

export function startTurn(world, side, baseIndex) {
  const base = world.bases[side][baseIndex];
  if (!base || !base.alive) throw new Error(`base ${side}[${baseIndex}] is not available`);
  const heading = forwardHeading(side);
  const start = { x: base.x + Math.cos(heading) * base.r, y: base.y + Math.sin(heading) * base.r };
  return {
    side, baseIndex, heading, spin: 0, points: [start], travelled: 0, touching: -1, touchTime: 0, inside: false, grace: 0, slipped: 0,
    time: 0, taken: [], shield: false, phased: -1, pops: 0, frozenAt: null, dodge: false, dodged: null, twin: null, stubs: [], phase: 'trace', outcome: null,
  };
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

const BRANCH_KEYS = ['points', 'heading', 'spin', 'travelled', 'touching', 'touchTime', 'inside', 'grace', 'slipped'];
const branchOf = (t) => Object.fromEntries(BRANCH_KEYS.map((k) => [k, t[k]]));

function advanceBranch(world0, side, shared, b, dt, steer, time0) {
  let world = liveWorld(world0, shared);
  const fwd = forwardHeading(side);
  const want = clamp(steer, -1, 1) * TRACER.turnRate;
  const base = TRACER.speed * (world.speed ?? 1);
  const powers = world.powers ?? [];
  let { heading, spin, travelled, touching, touchTime, inside, grace, slipped } = b;
  let s = shared;
  const added = [];
  let tip = b.points[b.points.length - 1];
  let left = dt;
  let time = time0 - dt;
  const done = (hazard) => ({ s, hazard, tip, b: { ...b, heading, spin, points: b.points.concat(added), travelled, touching, touchTime, inside, grace, slipped } });
  while (left > 1e-12) {
    const pace = base * (inside ? TRACER.slowdown : 1);
    const sub = Math.min(TRACER.step / pace, left);
    left -= sub;
    time += sub;
    spin = world.theme === 'ice' ? spin + (want - spin) * Math.min(1, sub * ICE.grip) : want;
    let dev = wrapAngle(heading + spin * sub - fwd);
    if (Math.abs(dev) > TRACER.maxDeviation) { dev = Math.sign(dev) * TRACER.maxDeviation; spin = 0; }
    heading = fwd + dev;
    const d = pace * sub;
    tip = { x: tip.x + Math.cos(heading) * d + (world.wind ?? 0) * sub, y: tip.y + Math.sin(heading) * d };
    travelled += d;
    added.push(tip);
    powers.forEach((p, i) => {
      if (s.taken.includes(i) || dist(p, tip) > POWER.r + POWER.reach) return;
      s = { ...s, taken: [...s.taken, i] };
      if (p.kind === 'shield') s.shield = true;
      if (p.kind === 'freeze' && s.frozenAt === null) s.frozenAt = time;
      if (p.kind === 'split') s.split = true;
      if (p.kind === 'dodge') s.dodge = true;
    });
    if (tip.x < 0 || tip.x > W || tip.y < 0 || tip.y > H) {
      slipped += touching >= 0 ? 1 : 0;
      touching = -1;
      return done('edge');
    }
    const at = s.frozenAt ?? time;
    const holes = world.holes.map((h, i) => holeAt(world, h, i, at));
    if (s.phased >= 0 && dist(holes[s.phased], tip) > holes[s.phased].r + HOLE_REACH) s = { ...s, phased: -1 };
    const hole = holes.findIndex((h, i) => i !== s.phased && dist(h, tip) <= h.r + HOLE_REACH);
    if (hole >= 0 && s.shield) s = { ...s, shield: false, phased: hole, pops: s.pops + 1 };
    else if (hole >= 0) {
      slipped += touching >= 0 ? 1 : 0;
      touching = -1;
      return done('hole');
    }
    if (!s.dodged) {
      const hop = dodgeTrigger(world, side, tip);
      if (hop) { s = { ...s, dodged: { ...hop, time } }; world = liveWorld(world, s); }
    }
    const under = baseUnder(world, side, tip);
    const lingering = under < 0 && touching >= 0 && grace > sub;
    const next = under >= 0 ? under : lingering ? touching : -1;
    if (touching >= 0 && next !== touching && under < 0) slipped += 1;
    touchTime = next >= 0 && next === touching ? touchTime + sub : next >= 0 ? sub : 0;
    grace = under >= 0 ? TRACER.grace : lingering ? grace - sub : 0;
    touching = next;
    inside = under >= 0;
  }
  return done(null);
}

const SPLIT_FORK = 0.32;

/** Advances a tracing turn by dt seconds; steer in [-1, 1] turns toward the traveller's right. Handles ice inertia, wind drift, moving gobblers, power-ups (shield, split, freeze) and the slow, graceful hit window. Passing over bases never scores. */
export function stepTrace(world, turn, dt, steer) {
  if (turn.phase !== 'trace') return turn;
  const time = turn.time + dt;
  const shared = { taken: turn.taken, shield: turn.shield, phased: turn.phased, pops: turn.pops, frozenAt: turn.frozenAt, dodge: turn.dodge, dodged: turn.dodged, split: false };
  const main = advanceBranch(world, turn.side, shared, branchOf(turn), dt, steer, time);
  let s = main.s;
  let twin = turn.twin;
  let stubs = turn.stubs;
  if (twin) {
    const t = advanceBranch(world, turn.side, { ...s, split: false }, twin, dt, steer, time);
    s = { ...t.s, split: s.split };
    if (t.hazard) { stubs = [...stubs, t.b.points]; twin = null; } else twin = t.b;
  }
  let mainB = main.b;
  if (s.split && !turn.twin && !twin && !main.hazard) {
    const fwd = forwardHeading(turn.side);
    const lean = wrapAngle(mainB.heading - fwd) >= 0 ? 1 : -1;
    const tip = main.tip;
    twin = { ...mainB, points: [tip], heading: mainB.heading - lean * SPLIT_FORK, spin: 0, touching: -1, touchTime: 0, inside: false, grace: 0, slipped: 0 };
    mainB = { ...mainB, heading: fwd + clamp(wrapAngle(mainB.heading - fwd) + lean * SPLIT_FORK, -TRACER.maxDeviation, TRACER.maxDeviation) };
  }
  const { split, ...keep } = s;
  const next = { ...turn, ...keep, time, stubs };
  if (main.hazard && twin) return { ...next, ...twin, slipped: mainB.slipped, travelled: mainB.travelled, twin: null, stubs: [...stubs, mainB.points] };
  if (main.hazard) {
    return { ...next, ...mainB, twin, touching: -1, touchTime: 0, inside: false, grace: 0,
      phase: 'done', outcome: { kind: 'miss', cause: main.hazard, at: main.tip } };
  }
  return { ...next, ...mainB, twin };
}

/** Enemy bases a tap would hit right now: every tip (main and split twin) touching a live blip bonks it. */
export const tapTargets = (turn) => [...new Set([turn.touching, turn.twin?.touching ?? -1].filter((i) => i >= 0))];

/** Index of the first enemy base a tap would hit right now, or -1. */
export const tapTarget = (turn) => tapTargets(turn)[0] ?? -1;

/** Resolves a tap: every tip touching an enemy blip (grace included) bonks it, otherwise the turn ends as a miss. */
export function tap(world, turn) {
  if (turn.phase !== 'trace') return { world, turn };
  const foe = opponent(turn.side);
  const indices = tapTargets(turn).filter((i) => world.bases[foe][i]?.alive);
  const at = turn.touching < 0 && turn.twin?.touching >= 0 ? tipOf(turn.twin) : tipOf(turn);
  if (!indices.length) return { world, turn: { ...turn, phase: 'done', outcome: { kind: 'miss', cause: 'tap', at } } };
  const bases = world.bases[foe].map((b, i) => (indices.includes(i) ? { ...b, alive: false } : b));
  return { world: withBases(world, foe, bases), turn: { ...turn, phase: 'done', outcome: { kind: 'hit', index: indices[0], indices, at } } };
}

/** World after a finished turn: collected power-ups are gone, a fired dodge has hopped, dodges are owed to their collector or to a side that lost DODGE.grant blips in one shot, and moving gobblers pick a new sway phase. */
export function settleTurn(world, turn) {
  const w = liveWorld(world, turn);
  const victim = opponent(turn.side);
  const crushed = turn.outcome?.kind === 'hit' && turn.outcome.indices.length >= DODGE.grant && (w.powerKinds ?? []).includes('dodge') && !w.dodges?.[victim];
  const owed = { ...w.dodgeOwed, ...(turn.dodge ? { [turn.side]: true } : {}), ...(crushed ? { [victim]: true } : {}) };
  return { ...w, sway: (w.sway ?? 0) + 1, powers: (w.powers ?? []).filter((_, i) => !turn.taken.includes(i)), dodgeOwed: owed };
}

/** Where blip index of side lands when it sidesteps toward dir (-1 left, 1 right): the farthest clear spot up to DODGE.hop radii away, inside the zone. */
export function dodgeSpot(world, side, index, dir) {
  const bases = world.bases[side];
  const b = bases[index];
  const live = bases.filter((o, i) => i !== index && o.alive);
  for (let f = 1; f > 0.05; f -= 0.1) {
    const c = clampToZone({ x: b.x + dir * f * DODGE.hop * b.r, y: b.y }, side, b.r);
    if (Math.abs(c.x - b.x) >= b.r && !live.some((o) => dist(o, c) < o.r + b.r + BASE_GAP)) return c;
  }
  return null;
}

/** The armed dodge the opposing side fires when tip comes within DODGE.reach of its blip, as { side, index, from, to }, or null. */
export function dodgeTrigger(world, side, tip) {
  const foe = opponent(side);
  const armed = world.dodges?.[foe];
  const b = armed && world.bases[foe][armed.index];
  if (!b?.alive || dist(b, tip) > b.r + DODGE.reach) return null;
  const to = dodgeSpot(world, foe, armed.index, armed.dir) ?? dodgeSpot(world, foe, armed.index, -armed.dir);
  return to ? { side: foe, index: armed.index, from: { x: b.x, y: b.y }, to } : null;
}

/** World with a turn's fired dodge applied: the blip stands at its new spot and the trigger is spent. Idempotent. */
export function liveWorld(world, turn) {
  const d = turn?.dodged;
  if (!d || !world.dodges?.[d.side]) return world;
  const bases = world.bases[d.side].map((b, i) => (i === d.index ? { ...b, x: d.to.x, y: d.to.y } : b));
  return { ...withBases(world, d.side, bases), dodges: { ...world.dodges, [d.side]: null } };
}

/** Arms side's owed dodge on its own live blip index with a hop toward dir (-1 or 1). */
export function armDodge(world, side, index, dir) {
  if (!world.bases[side][index]?.alive || (dir !== 1 && dir !== -1)) throw new Error(`cannot arm dodge on ${side}[${index}]`);
  return { ...world, dodges: { ...world.dodges, [side]: { index, dir } }, dodgeOwed: { ...world.dodgeOwed, [side]: false } };
}

/** The hop direction with more room for a blip, preferring toward the middle on a tie. */
export function roomierDir(world, side, index) {
  const b = world.bases[side][index];
  const room = (dir) => { const c = dodgeSpot(world, side, index, dir); return c ? Math.abs(c.x - b.x) : 0; };
  const toMiddle = b.x < W / 2 ? 1 : -1;
  return room(-toMiddle) > room(toMiddle) ? -toMiddle : toMiddle;
}

/** A bot's dodge: on the live blip with the most open ground in front of it, hopping toward the roomier side. */
export function botDodge(world, side) {
  const foes = world.bases[opponent(side)];
  const exposure = (b) => -world.holes.filter((h) => Math.abs(h.x - b.x) < h.r + b.r).length * 100 - Math.abs(b.x - W / 2) * 0.1
    + (foes.some((f) => f.alive && Math.abs(f.x - b.x) < b.r * 2) ? 50 : 0);
  const own = aliveIndices(world, side);
  const index = own.reduce((best, i) => (exposure(world.bases[side][i]) > exposure(world.bases[side][best]) ? i : best), own[0]);
  return { index, dir: roomierDir(world, side, index) };
}

/** World as side sees it: the opponent's armed dodge is hidden. */
export const hideDodges = (world, side) => (world.dodges?.[opponent(side)] ? { ...world, dodges: { ...world.dodges, [opponent(side)]: null } } : world);

/** Relative chance of a Dodge drop for side: grows by DODGE.catchUp per blip it trails by. */
export const dodgeWeight = (world, side) => 1 + DODGE.catchUp * Math.max(0, aliveIndices(world, opponent(side)).length - aliveIndices(world, side).length);

function steerToward(world, turn, target, aimOffset, eye) {
  const tip = tipOf(turn);
  const desired = Math.atan2(target.y - tip.y, target.x + aimOffset * target.r - tip.x);
  let steer = clamp(wrapAngle(desired - turn.heading) * 3 + eye.wobble * Math.sin(turn.travelled / 23 + eye.wobblePhase), -1, 1);
  const ice = world.theme === 'ice';
  if (ice) steer = clamp(steer - (turn.spin / TRACER.turnRate) * 0.6, -1, 1);
  const ahead = turn.heading + (ice ? turn.spin * 0.35 : 0);
  const dir = { x: Math.cos(ahead), y: Math.sin(ahead) };
  const reach = eye.lookahead * (ice ? 1.6 : 1);
  const now = gobblerTime(turn);
  const frozen = turn.frozenAt !== null && turn.frozenAt !== undefined;
  const pace = TRACER.speed * (world.speed ?? 1);
  for (const [i, h0] of world.holes.entries()) {
    const here = holeAt(world, h0, i, now);
    const soon = frozen ? here : holeAt(world, h0, i, now + Math.max(0, (here.x - tip.x) * dir.x + (here.y - tip.y) * dir.y) / pace);
    const h = soon;
    const rel = { x: h.x - tip.x, y: h.y - tip.y };
    const along = rel.x * dir.x + rel.y * dir.y;
    const across = rel.x * dir.y - rel.y * dir.x;
    if (along > 0 && along < reach && Math.abs(across) < (h.r + HOLE_REACH) * eye.holeScale + eye.holeMargin) steer = across > 0 ? 1 : -1;
  }
  return steer;
}

/** Steering of a flawless player toward a target; with ignoreHoles it ploughs straight on, as with a shield. */
export const perfectSteer = (world, turn, target, ignoreHoles = false) => steerToward(world, turn, target, 0, ignoreHoles ? { ...PERFECT_EYE, lookahead: 0 } : PERFECT_EYE);

const REACH_VARIANTS = [
  { aim: 0, eye: PERFECT_EYE },
  { aim: -0.7, eye: PERFECT_EYE },
  { aim: 0.7, eye: PERFECT_EYE },
  { aim: 0, eye: { ...PERFECT_EYE, lookahead: 110, holeMargin: 14 } },
];

function reachTurn(world, side, baseIndex, targetIndex, variant) {
  let turn = startTurn(world, side, baseIndex);
  const target = world.bases[opponent(side)][targetIndex];
  for (let f = 0; f < 1200 && turn.phase === 'trace'; f++) {
    turn = stepTrace(world, turn, 1 / 30, steerToward(world, turn, target, variant.aim, variant.eye));
    if (tapTargets(turn).includes(targetIndex)) return turn;
  }
  return null;
}
const reachesWith = (world, side, baseIndex, targetIndex, variant) => reachTurn(world, side, baseIndex, targetIndex, variant) !== null;
const reachGrabsDodge = (world, side, baseIndex, targetIndex, variants) => REACH_VARIANTS.slice(0, variants).some((v) => reachTurn(world, side, baseIndex, targetIndex, v)?.dodge);

/** True if a flawless steerer reaches enemy targetIndex from baseIndex under this world's physics, trying a few aim lines and lookaheads so ice momentum and moving gobblers are handled. */
export function wouldReach(world, side, baseIndex, targetIndex, variants = REACH_VARIANTS.length) {
  return REACH_VARIANTS.slice(0, variants).some((v) => reachesWith(world, side, baseIndex, targetIndex, v));
}

/** Exhaustive reachability: breadth-first search over steering sequences (left, straight, right every step seconds), merging near-identical states. True if any sequence touches the target. */
export function searchReach(world, side, baseIndex, targetIndex, { step = 0.2, limit = 30, grid = 5 } = {}) {
  let layer = [startTurn(world, side, baseIndex)];
  for (let k = 0; k < limit && layer.length; k++) {
    const seen = new Map();
    for (const turn of layer) {
      for (const steer of [-1, 0, 1]) {
        let t = turn;
        for (let f = 0; f < Math.round(step * 60) && t.phase === 'trace'; f++) {
          t = stepTrace(world, t, 1 / 60, steer);
          if (tapTargets(t).includes(targetIndex)) return true;
        }
        if (t.phase !== 'trace') continue;
        const tip = tipOf(t);
        const key = [Math.round(tip.x / grid), Math.round(tip.y / grid), Math.round(t.heading / 0.08), Math.round(t.spin / 0.4), t.taken.length, t.shield ? 1 : 0, t.twin ? 1 : 0].join(',');
        if (!seen.has(key)) seen.set(key, t);
      }
    }
    layer = [...seen.values()];
  }
  return false;
}

/** Chooses the AI's launch base, target, aim offset in base radii, reaction delay, early fumble and imperfect hole-spotting eye. */
export function planAi(seen, side, rand, difficulty = 'medium') {
  const world = hideDodges(seen, side);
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
  const wantsDodge = (world.powers ?? []).some((p) => p.kind === 'dodge') && !world.dodges?.[side] && !world.dodgeOwed?.[side];
  const grabber = wantsDodge ? scouted.find(([b, t]) => reachGrabsDodge(world, side, b, t, level.variants)) : null;
  const [baseIndex, targetIndex] = grabber ?? scouted.find(([b, t]) => wouldReach(world, side, b, t, level.variants)) ?? scouted[0];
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

/** AI input for one frame: steer toward the target, dodge gobblers where they are now, tap once a tip has been on a base long enough. */
export function aiInput(world, turn, plan) {
  const target = world.bases[opponent(turn.side)][plan.targetIndex];
  const steer = steerToward(world, turn, target, plan.aimOffset, plan.eye);
  const fumble = plan.fumbleAt !== null && turn.travelled >= plan.fumbleAt;
  const touch = turn.touching >= 0 ? turn.touchTime : turn.twin?.touching >= 0 ? turn.twin.touchTime : -1;
  return { steer, tap: fumble || touch >= plan.reaction };
}

/** Plays one full AI turn at a fixed frame rate; returns the new world and finished turn. */
export function playAiTurn(world, side, rand, difficulty, dt = 1 / 60) {
  const plan = planAi(world, side, rand, difficulty);
  let turn = startTurn(world, side, plan.baseIndex);
  let w = world;
  for (let f = 0; f < 5000 && turn.phase === 'trace'; f++) {
    w = liveWorld(w, turn);
    const cmd = aiInput(w, turn, plan);
    ({ world: w, turn } = cmd.tap ? tap(w, turn) : { world: w, turn: stepTrace(w, turn, dt, cmd.steer) });
  }
  return { world: settleTurn(w, turn), turn };
}

export const ROUND_CHOICES = [3, 5, 7];

/** New best-of-N match; the first side to win a majority of rounds takes it. */
export function newMatch(rounds = 5) {
  const n = ROUND_CHOICES.includes(rounds) ? rounds : 5;
  return { wins: { player: 0, enemy: 0 }, history: [], winner: null, rounds: n, toWin: Math.ceil(n / 2) };
}

/** Records a finished round; the first side to reach the match's toWin takes the match. */
export function recordRound(match, winner) {
  if (!SIDES.includes(winner)) throw new Error(`unknown side ${winner}`);
  if (match.winner) return match;
  const wins = { ...match.wins, [winner]: match.wins[winner] + 1 };
  return { ...match, wins, history: [...match.history, winner], winner: wins[winner] >= match.toWin ? winner : null };
}

export const roundNumber = (match) => match.history.length + 1;

/** Side that launches first in the next round: a seeded coin opens the match, then the loser of the last round opens. */
export function openerFor(match, seed) {
  const last = match.history[match.history.length - 1];
  if (last) return opponent(last);
  return rng((seed ^ 0x1b873593) >>> 0)() < 0.5 ? 'player' : 'enemy';
}

/** Seed for one turn's bot plan, so a resumed turn replays exactly. */
export const turnSeed = (roundSeedValue, turnCount) => (roundSeedValue ^ Math.imul(turnCount, 0x85ebca6b) ^ 0x9e3779b9) >>> 0;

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

export const ARM = { distance: 40 };
export const STEER_RAMP = 0.13;

/** Touch steering ramp: holding a direction builds from 0 to full over STEER_RAMP seconds, so quick taps only nudge. */
export function rampSteer(ramp, dir, dt) {
  if (!dir) return { dir: 0, held: 0, steer: 0 };
  const held = ramp && ramp.dir === dir ? ramp.held + dt : dt;
  return { dir, held, steer: dir * Math.min(1, held / STEER_RAMP) };
}

/** True once a tracer may be tapped: it has travelled ARM.distance and its tip has left its own half. */
export function tapArmed(turn) {
  if (!turn || turn.phase !== 'trace') return false;
  const tip = tipOf(turn);
  const leftHome = turn.side === 'player' ? tip.y < H / 2 : tip.y > H / 2;
  return turn.travelled >= ARM.distance && leftHome;
}

/** Where a straight shot from base b crosses height y, and when: wind drifts it sideways on the way. */
export function straightCrossing(world, side, b, y) {
  const pace = TRACER.speed * (world.speed ?? 1);
  const d = side === 'player' ? b.y - b.r - y : y - (b.y + b.r);
  return { x: b.x + ((world.wind ?? 0) * d) / pace, t: d / pace };
}

/** Replaces the gobblers once both teams are planted: guards the straight lanes of both teams where drifted shots cross the bog and swaying gobblers will be at that moment, alternating from a seeded side, then scatters the rest. */
export function placeGobblers(world, seed, rawBoard = DEFAULT_BOARD) {
  const board = clampBoard(rawBoard);
  const rand = rng((seed ^ 0x5bd1e995) >>> 0);
  const box = ZONES.holes;
  const r = board.holeSize * GUARD_SCALE;
  const w = MOVES[world.move ?? board.gobblerMove] ?? 0;
  const lanes = (side) => {
    const list = world.bases[side].map((b) => ({ side, b }));
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const playerFirst = rand() < 0.5;
  const [first, second] = playerFirst ? [lanes('player'), lanes('enemy')] : [lanes('enemy'), lanes('player')];
  const order = [];
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    if (i < first.length) order.push(first[i]);
    if (i < second.length) order.push(second[i]);
  }
  const guards = [];
  const covered = [];
  const tricky = w > 0 || (world.theme ?? board.theme) === 'ice';
  const budget = Math.min(board.holeCount, tricky ? Math.ceil(order.length * GUARD_SHARE) : order.length);
  for (const { side, b } of order) {
    if (guards.length >= budget) break;
    if (covered.some((c) => c.side === side && Math.abs(c.x - b.x) < 4)) continue;
    for (let tries = 0; tries < 400; tries++) {
      const gr = tries < 200 ? r : board.holeSize;
      const y = box.top + gr + rand() * (box.bottom - box.top - 2 * gr);
      const cross = straightCrossing(world, side, b, y);
      const phase = guards.length * 2.399 + swayOffset(world);
      const sway = w ? (Math.sin(cross.t * w + phase) - Math.sin(phase)) * MOVE_AMP : 0;
      const c = { x: clamp(cross.x - sway + (rand() - 0.5) * 6, box.left + gr, box.right - gr), y, r: gr, side };
      if (guards.every((h) => dist(h, c) >= h.r + gr + HOLE_GAP)) { guards.push(c); covered.push({ side, x: b.x }); break; }
    }
  }
  const free = scatter(rand, board.holeCount - guards.length, () => board.holeSize * (0.8 + rand() * 0.4), box, HOLE_GAP, 4000, guards);
  const holes = [...guards, ...free].map((h) => ({ x: h.x, y: h.y, r: Number(h.r.toFixed(2)) }));
  const notes = holes.length < board.holeCount ? [`Only ${holes.length} of ${board.holeCount} gobblers fit.`] : [];
  return { world: { ...world, holes }, notes, guarded: guards.map((g) => g.side) };
}

/** Seeded kind pick where Dodge counts dodgeWeight(world, side) and every other kind counts 1. */
function pickKind(kinds, r, world, side) {
  const weights = kinds.map((k) => (k === 'dodge' ? dodgeWeight(world, side) : 1));
  let left = r * weights.reduce((a, w) => a + w, 0);
  return kinds.find((_, i) => (left -= weights[i]) < 0) ?? kinds[kinds.length - 1];
}

/** Tops the board up to POWER.perRound power-ups of the allowed kinds, at seeded spots in the bog clear of gobbler paths and other power-ups; Dodge drops more often for side the further it trails. */
export function stockPowers(world, seed, side = 'player') {
  const kinds = world.powerKinds ?? [];
  const have = world.powers ?? [];
  if (!kinds.length || have.length >= POWER.perRound) return { ...world, powers: have };
  const rand = rng((seed ^ 0x2545f491) >>> 0);
  const box = { left: ZONES.holes.left + POWER.r + 6, right: ZONES.holes.right - POWER.r - 6, top: ZONES.holes.top + POWER.r, bottom: ZONES.holes.bottom - POWER.r };
  const sway = (MOVES[world.move] ?? 0) > 0 ? MOVE_AMP * 2 : 0;
  const clear = (p) => world.holes.every((h) => Math.abs(p.y - h.y) >= h.r + POWER.r + POWER.gap || Math.abs(p.x - h.x) >= h.r + POWER.r + POWER.gap + sway)
    && have.every((o) => dist(o, p) >= 2 * POWER.r + POWER.gap);
  const powers = [...have];
  for (let tries = 0; powers.length < POWER.perRound && tries < 400; tries++) {
    const p = { x: box.left + rand() * (box.right - box.left), y: box.top + rand() * (box.bottom - box.top), kind: pickKind(kinds, rand(), world, side) };
    if (clear(p) && powers.every((o) => dist(o, p) >= 2 * POWER.r + POWER.gap)) powers.push({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), kind: p.kind });
  }
  return { ...world, powers };
}

/** Adds a finished daily match to the store, keeping only the first scored attempt per date. */
export function recordDaily(store, date, entry) {
  const safe = store && typeof store === 'object' ? store : {};
  if (safe[date]) return safe;
  return { ...safe, [date]: { result: entry.result, score: entry.score, rounds: entry.rounds, bonks: entry.bonks } };
}

export const SHARE_TILES = Object.freeze({ won: '🟩', lost: '🟥', bonk: '💥', spare: '⬜' });

/** One emoji row per round: the round result, then a burst per enemy blip you bonked and a blank per blip left standing. */
export function shareGrid(log, blips) {
  if (!Array.isArray(log) || !log.length) return [];
  const width = clamp(Math.round(Number(blips) || 0), 1, BOARD_SPEC.baseCount.max);
  return log.map((r) => {
    const bonks = clamp(Math.round(Number(r?.bonks) || 0), 0, width);
    return (r?.won ? SHARE_TILES.won : SHARE_TILES.lost) + SHARE_TILES.bonk.repeat(bonks) + SHARE_TILES.spare.repeat(width - bonks);
  });
}

/** Copyable result for a daily attempt: a title line, the score line and, when the rounds were logged, an emoji grid. */
export function dailyShare(date, e) {
  const score = `${e.result === 'win' ? 'Beat the bots' : 'Lost to the bots'} ${e.score} in ${e.rounds} round${e.rounds === 1 ? '' : 's'}`;
  const grid = shareGrid(e.log, e.blips);
  const tail = grid.length ? grid : [`${e.bonks} bonk${e.bonks === 1 ? '' : 's'}`];
  return [`Wiggle Bonk Daily ${date}`, score, ...tail].join('\n');
}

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

export const DAILY_RUN = Object.freeze({ beatMs: 1500, staleMs: 5000 });

/** What boot should do with a saved in-progress daily run: resume it, leave it to the tab that owns it, expire it from an earlier date, or nothing. */
export function dailyRunAction(run, { now, me, today }) {
  if (!run || typeof run !== 'object' || typeof run.date !== 'string' || !run.match) return 'none';
  if (run.date !== today) return 'expire';
  if (run.owner !== me && now - (Number(run.beat) || 0) < DAILY_RUN.staleMs) return 'busy';
  return 'resume';
}

export const RUN_MODES = Object.freeze(['ai', 'pvp', 'daily']);

/** True when a saved match has everything a resume reads: match tally and history, setup, match seed and the round's seed, turn side and turn count. */
export function validRun(run) {
  const m = run.match;
  const r = run.round;
  return Boolean(m && typeof m === 'object' && m.wins && typeof m.wins === 'object' && Array.isArray(m.history) && Number.isFinite(m.toWin) && Number.isFinite(m.rounds)
    && run.setup && typeof run.setup === 'object' && Number.isFinite(run.matchSeed)
    && r && typeof r === 'object' && Number.isFinite(r.seed) && Number.isFinite(r.turnCount) && SIDES.includes(r.turnSide)
    && (r.world === null || (r.world && typeof r.world === 'object' && r.world.bases && Array.isArray(r.world.holes))));
}

/** What boot should do with any saved match in progress: daily runs follow dailyRunAction, other matches resume unless a live tab owns them. */
export function runAction(run, ctx) {
  if (!run || typeof run !== 'object' || !run.match) return 'none';
  const mode = run.mode ?? 'daily';
  if (!RUN_MODES.includes(mode) || !validRun(run)) return 'invalid';
  if (mode === 'daily') return dailyRunAction(run, ctx);
  if (run.owner !== ctx.me && ctx.now - (Number(run.beat) || 0) < DAILY_RUN.staleMs) return 'busy';
  return 'resume';
}

/** Gobblers within margin of any tip of a tracing turn, for a gentle warning cue. */
export function nearGobblers(world, turn, margin) {
  if (!turn || turn.phase !== 'trace') return [];
  const tips = [tipOf(turn), ...(turn.twin ? [tipOf(turn.twin)] : [])];
  return holesAt(world, turn).flatMap((h, i) => (i !== turn.phased && tips.some((t) => dist(h, t) <= h.r + HOLE_REACH + margin) ? [i] : []));
}

/** Marks attempts in progress as abandoned, except the date whose run can still be resumed or is owned by another tab. */
export function settleDailyExcept(store, keepDate) {
  const safe = dailyStore(store);
  return Object.fromEntries(Object.entries(safe).map(([d, e]) => [d, e?.status === 'playing' && d !== keepDate ? { ...e, result: 'lose', status: 'abandoned' } : e]));
}

/** Marks every attempt still in progress as abandoned, for runs cut short by a reload or a closed tab. */
export function settleDaily(store) {
  const safe = dailyStore(store);
  return Object.fromEntries(Object.entries(safe).map(([d, e]) => [d, e?.status === 'playing' ? { ...e, result: 'lose', status: 'abandoned' } : e]));
}
