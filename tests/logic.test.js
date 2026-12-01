import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  W, H, ZONES, HIT_PAD, TRACER, DEFAULT_SETTINGS, SETTINGS_SPEC, BOARD_SPEC, DEFAULT_BOARD, DIFFICULTIES, clampSettings, clampBoard, createWorld, randomBases, rng,
  startTurn, stepTrace, tap, loser, withBases, addBase, moveBase, removeBase, validatePlacement, clampToZone, gridFit,
  playAiTurn, opponent, aliveIndices, stockPowers,
} from '../src/logic.js';

const R = 24;
const field = (enemy = [{ x: 180, y: 150, r: R, alive: true }], holes = []) => ({
  holes, baseR: R, baseCount: enemy.length, bases: { enemy, player: [{ x: 180, y: 600, r: R, alive: true }] },
});
const advance = (world, turn, seconds, steer = 0) => {
  for (let t = 0; t < seconds && turn.phase === 'trace'; t += 1 / 60) turn = stepTrace(world, turn, 1 / 60, steer);
  return turn;
};
const traceUntil = (world, turn, pred) => {
  for (let f = 0; f < 3000 && turn.phase === 'trace' && !pred(turn); f++) turn = stepTrace(world, turn, 1 / 60, 0);
  return turn;
};

test('holes occupy a quarter of the screen height between the base zones', () => {
  assert.equal((ZONES.holes.bottom - ZONES.holes.top) / H, 0.25);
  assert.ok(ZONES.enemy.bottom < ZONES.holes.top && ZONES.holes.bottom < ZONES.player.top);
  for (const [a, b] of [['enemy', 'player'], ['holes', 'holes']]) {
    assert.equal(ZONES[a].top, H - ZONES[b].bottom, 'zones mirror so pass-and-play flips cleanly');
  }
});

test('tap scores only while the tip is touching an enemy base, and destroys it', () => {
  const world = field();
  const turn = traceUntil(world, startTurn(world, 'player', 0), (t) => t.touching === 0);
  assert.equal(turn.phase, 'trace');
  const res = tap(world, turn);
  assert.deepEqual([res.turn.phase, res.turn.outcome.kind, res.turn.outcome.index], ['done', 'hit', 0]);
  assert.equal(res.world.bases.enemy[0].alive, false);
  assert.equal(world.bases.enemy[0].alive, true);
  assert.equal(loser(res.world), 'enemy');
});

test('tap with the tip away from every base is a miss that ends the turn', () => {
  const world = field();
  const turn = advance(world, startTurn(world, 'player', 0), 0.5);
  assert.equal(turn.touching, -1);
  const res = tap(world, turn);
  assert.deepEqual([res.turn.phase, res.turn.outcome.kind, res.turn.outcome.cause], ['done', 'miss', 'tap']);
  assert.equal(res.world, world);
});

test('passing through a base without tapping never scores', () => {
  const world = field();
  const turn = advance(world, startTurn(world, 'player', 0), 20);
  assert.deepEqual([turn.outcome.kind, turn.outcome.cause], ['miss', 'edge']);
  assert.ok(turn.points.some((p) => Math.hypot(p.x - 180, p.y - 150) < R));
});

test('the hit window is the base radius plus a small pad', () => {
  const world = field();
  const entered = traceUntil(world, startTurn(world, 'player', 0), (t) => t.touching === 0);
  const tip = entered.points.at(-1);
  assert.ok(Math.hypot(tip.x - 180, tip.y - 150) <= R + HIT_PAD);
  assert.ok(Math.hypot(tip.x - 180, tip.y - 150) > R + HIT_PAD - 3);
});

test('the tracer slows down while the tip is inside an enemy base', () => {
  const world = field();
  const inside = traceUntil(world, startTurn(world, 'player', 0), (t) => t.inside);
  const outside = startTurn(world, 'player', 0);
  const step = (t) => stepTrace(world, t, 0.1, 0).travelled - t.travelled;
  assert.ok(Math.abs(step(inside) - TRACER.speed * TRACER.slowdown * 0.1) < 1e-9);
  assert.ok(Math.abs(step(outside) - TRACER.speed * 0.1) < 1e-9);
  const out = traceUntil(world, inside, (t) => !t.inside);
  const window = (out.travelled - inside.travelled) / (TRACER.speed * TRACER.slowdown);
  assert.ok(window > 0.8, `time inside ${window.toFixed(2)}s`);
});

test('a tap just after the tip leaves still scores, within the grace only', () => {
  const world = field();
  const left = traceUntil(world, traceUntil(world, startTurn(world, 'player', 0), (t) => t.inside), (t) => !t.inside);
  assert.equal(left.touching, 0, 'still tappable in the grace');
  assert.equal(tap(world, left).turn.outcome.kind, 'hit');
  const late = traceUntil(world, left, (t) => t.touching === -1);
  assert.equal(late.slipped, 1, 'leaving without a tap is counted as a slip');
  assert.ok(late.travelled - left.travelled <= TRACER.speed * (TRACER.grace + 1 / 60) + 1e-9);
  assert.equal(tap(world, late).turn.outcome.cause, 'tap');
  assert.equal(advance(world, late, 20).slipped, 1);
});

test('straight unsteered launches rarely touch an enemy blip at default settings', () => {
  let launches = 0;
  let touched = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { world: w0 } = createWorld(seed);
    const world = withBases(w0, 'player', randomBases(rng(seed * 7 + 3), 'player', w0.baseCount, w0.baseR));
    for (const i of aliveIndices(world, 'player')) {
      let t = startTurn(world, 'player', i);
      let hit = false;
      while (t.phase === 'trace') { t = stepTrace(world, t, 1 / 60, 0); hit ||= t.touching >= 0; }
      launches++;
      if (hit) touched++;
    }
  }
  const rate = touched / launches;
  console.log(`straight-launch touch rate: ${rate.toFixed(3)} over ${launches} launches`);
  assert.ok(rate < 0.2, `rate ${rate}`);
});

test('every enemy lane gets a guard gobbler when the hole budget allows', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const { world } = createWorld(seed);
    for (const e of world.bases.enemy) assert.ok(world.holes.some((h) => Math.abs(h.x - e.x) < 4), `seed ${seed} lane at ${e.x}`);
  }
  assert.equal(createWorld(1, { holeCount: 2 }).world.holes.length, 2);
  assert.equal(createWorld(1, { holeCount: 0 }).world.holes.length, 0);
});

test('touch time accumulates while the tip stays on the same base', () => {
  const world = field();
  let turn = traceUntil(world, startTurn(world, 'player', 0), (t) => t.touching === 0);
  const t0 = turn.touchTime;
  turn = stepTrace(world, turn, 1 / 60, 0);
  turn = stepTrace(world, turn, 1 / 60, 0);
  assert.ok(Math.abs(turn.touchTime - t0 - 2 / 60) < 1e-9);
});

test('destroyed bases cannot be hit or launched from', () => {
  const world = field([{ x: 180, y: 150, r: R, alive: false }]);
  assert.throws(() => startTurn(world, 'enemy', 0));
  const turn = advance(world, startTurn(world, 'player', 0), 3.3);
  assert.equal(turn.touching, -1);
  assert.equal(tap(world, turn).turn.outcome.kind, 'miss');
});

test('holes and edges end the turn', () => {
  const holed = field([], [{ x: 180, y: 380, r: 12 }]);
  assert.equal(advance(holed, startTurn(holed, 'player', 0), 20).outcome.cause, 'hole');
  const open = field([]);
  const t = advance(open, startTurn(open, 'player', 0), 20, 1);
  assert.equal(t.outcome.cause, 'edge');
  assert.ok(t.points.at(-1).x > W - 3);
});

test('steering is relative to the traveller and cannot loop back', () => {
  const world = field();
  const up = advance(world, startTurn(world, 'player', 0), 1, 1);
  const down = advance(world, startTurn(world, 'enemy', 0), 1, 1);
  assert.ok(up.points.at(-1).x > 180, 'player steer right goes screen right');
  assert.ok(down.points.at(-1).x < 180, 'enemy steer right goes toward its own right');
  const long = advance(world, startTurn(world, 'player', 0), 20, -1);
  for (let i = 1; i < long.points.length; i++) assert.ok(long.points[i].y <= long.points[i - 1].y + 1e-9);
});

test('settings and boards clamp to their ranges and survive garbage', () => {
  assert.deepEqual(clampSettings(undefined), { ...DEFAULT_SETTINGS });
  assert.deepEqual(clampSettings('junk'), { ...DEFAULT_SETTINGS });
  const wild = clampSettings({ tiltSensitivity: '1.234', sound: 'yes', vibration: false, neutralTilt: 400, tiltSteer: 'on', outfit: '<script>' });
  assert.equal(wild.tiltSensitivity, 1.2);
  assert.equal(wild.sound, true);
  assert.equal(wild.vibration, false);
  assert.equal(wild.neutralTilt, 60);
  assert.equal(wild.tiltSteer, true, 'tilt steering is on until the player picks');
  assert.equal(clampSettings({ tiltSteer: false }).tiltSteer, true, 'an unpicked saved off migrates to on');
  assert.equal(clampSettings({ tiltSteer: false, tiltChosen: true }).tiltSteer, false);
  assert.equal(wild.outfit, 'none');
  assert.equal(clampSettings({ tiltSensitivity: 99 }).tiltSensitivity, SETTINGS_SPEC.tiltSensitivity.max);
  assert.deepEqual(clampBoard(undefined), { ...DEFAULT_BOARD, powerKinds: [] });
  const board = clampBoard({ holeSize: 999, holeCount: -4, baseSize: 'big', baseCount: 3.6, theme: 'lava', tracerSpeed: 'warp', gobblerMove: 'fast', powerKinds: ['freeze', 'laser', 'shield'] });
  assert.equal(board.holeSize, BOARD_SPEC.holeSize.max);
  assert.equal(board.holeCount, BOARD_SPEC.holeCount.min);
  assert.equal(board.baseSize, BOARD_SPEC.baseSize.fallback);
  assert.equal(board.baseCount, 4);
  assert.deepEqual([board.theme, board.tracerSpeed, board.gobblerMove], ['meadow', 'normal', 'fast']);
  assert.deepEqual(board.powerKinds, ['shield', 'freeze']);
  assert.equal(clampBoard({ holeCount: '', baseCount: null }).holeCount, BOARD_SPEC.holeCount.fallback);
  assert.equal(clampBoard({ baseCount: Infinity }).baseCount, BOARD_SPEC.baseCount.fallback);
  assert.deepEqual(clampBoard(clampBoard({ holeSize: 13 })), clampBoard({ holeSize: 13 }));
});

test('world generation is deterministic and respects zones', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const { world } = createWorld(seed);
    assert.deepEqual(world, createWorld(seed).world);
    assert.equal(world.bases.enemy.length, DEFAULT_BOARD.baseCount);
    assert.equal(validatePlacement(world.bases.enemy, 'enemy', world.baseR, world.baseCount).ok, true);
    for (const h of world.holes) {
      assert.ok(h.y - h.r >= ZONES.holes.top - 1e-9 && h.y + h.r <= ZONES.holes.bottom + 1e-9);
      assert.ok(h.x - h.r >= 0 && h.x + h.r <= W);
    }
  }
});

test('generation never hangs and auto-adjusts at extreme settings', () => {
  const corners = [];
  for (const holeSize of [8, 26]) for (const holeCount of [0, 14]) for (const baseSize of [16, 34]) for (const baseCount of [1, 8]) corners.push({ holeSize, holeCount, baseSize, baseCount });
  for (const s of corners) {
    for (let seed = 1; seed <= 5; seed++) {
      const t0 = performance.now();
      const { world, notes } = createWorld(seed, s);
      assert.ok(performance.now() - t0 < 500, 'generation is fast');
      assert.equal(world.bases.enemy.length, s.baseCount);
      assert.ok(world.holes.length <= s.holeCount);
      assert.equal(validatePlacement(world.bases.enemy, 'enemy', world.baseR, s.baseCount).ok, true);
      if (world.holes.length < s.holeCount) assert.ok(notes.some((n) => n.includes('gobblers')));
      for (let i = 0; i < world.holes.length; i++) for (let j = i + 1; j < world.holes.length; j++) {
        const [a, b] = [world.holes[i], world.holes[j]];
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r);
      }
    }
  }
  const crowded = createWorld(1, { holeSize: 26, holeCount: 14 });
  assert.ok(crowded.notes.length > 0 && crowded.world.holes.length > 0);
});

test('random bases always fit, falling back to a grid', () => {
  for (let seed = 0; seed < 40; seed++) {
    const bases = randomBases(rng(seed), 'player', 8, 34);
    assert.equal(validatePlacement(bases, 'player', 34, 8).ok, true);
  }
  assert.equal(gridFit(50, 34, ZONES.player, 8), null);
});

test('manual placement keeps bases in the zone, apart, and at the right count', () => {
  let bases = [];
  let res = addBase(bases, { x: -50, y: 9999 }, 'player', R, 3);
  assert.ok(res.ok);
  bases = res.bases;
  assert.deepEqual({ x: bases[0].x, y: bases[0].y }, clampToZone({ x: -50, y: 9999 }, 'player', R));
  res = addBase(bases, { x: bases[0].x + 10, y: bases[0].y }, 'player', R, 3);
  assert.deepEqual([res.ok, res.reason], [false, 'overlap']);
  bases = addBase(bases, { x: 180, y: 600 }, 'player', R, 3).bases;
  bases = addBase(bases, { x: 300, y: 560 }, 'player', R, 3).bases;
  assert.equal(addBase(bases, { x: 100, y: 540 }, 'player', R, 3).reason, 'full');
  assert.equal(validatePlacement(bases, 'player', R, 3).ok, true);
  assert.equal(moveBase(bases, 1, { x: 300, y: 560 }, 'player').reason, 'overlap');
  const moved = moveBase(bases, 1, { x: 180, y: 0 }, 'player');
  assert.ok(moved.ok && moved.bases[1].y === ZONES.player.top + R);
  assert.equal(validatePlacement(removeBase(bases, 0), 'player', R, 3).reason, 'too-few');
  assert.equal(validatePlacement([...bases.slice(0, 2), { ...bases[2], y: 100 }], 'player', R, 3).reason, 'outside');
  assert.equal(validatePlacement([bases[0], bases[1], { ...bases[1], x: bases[1].x + 5 }], 'player', R, 3).reason, 'overlap');
});

test('AI turns terminate, bots make human mistakes, and harder bots hit more often', () => {
  const rates = {};
  for (const difficulty of DIFFICULTIES) {
    const counts = { hit: 0, hole: 0, edge: 0, tap: 0 };
    const N = 400;
    for (let s = 0; s < N; s++) {
      const { world } = createWorld(s + 500);
      const full = withBases(world, 'player', randomBases(rng(s + 9), 'player', world.baseCount, world.baseR));
      const { turn } = playAiTurn(full, 'enemy', rng(s), difficulty);
      assert.equal(turn.phase, 'done');
      counts[turn.outcome.kind === 'hit' ? 'hit' : turn.outcome.cause]++;
    }
    rates[difficulty] = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / N]));
  }
  console.log('AI outcome rates per turn:', JSON.stringify(rates));
  const target = { easy: 0.3, medium: 0.47, hard: 0.72 };
  for (const d of DIFFICULTIES) {
    assert.ok(Math.abs(rates[d].hit - target[d]) < 0.07, `${d} hit rate ${rates[d].hit}`);
    assert.ok(rates[d].hole > 0.02, `${d} falls into holes sometimes: ${rates[d].hole}`);
  }
  assert.ok(rates.easy.hole > rates.hard.hole);
});

test('AI-vs-AI games finish at every difficulty and at extreme settings', () => {
  const configs = [{}, { holeCount: 14, holeSize: 26 }, { baseCount: 8, baseSize: 16 }, { baseCount: 1, holeCount: 0 },
    { theme: 'ice', gobblerMove: 'slow', powerKinds: ['shield', 'split', 'freeze'] }, { theme: 'windy', gobblerMove: 'fast', tracerSpeed: 'fast', powerKinds: ['split'] }, { tracerSpeed: 'slow', powerKinds: ['shield'] }];
  for (const difficulty of DIFFICULTIES) {
    for (const [k, cfg] of configs.entries()) {
      const seed = 31 + k;
      const rand = rng(seed);
      const { world: w0 } = createWorld(seed, cfg);
      let world = stockPowers(withBases(w0, 'player', randomBases(rand, 'player', w0.baseCount, w0.baseR)), seed);
      let side = 'player';
      let turns = 0;
      while (!loser(world) && turns < 3000) {
        ({ world } = playAiTurn(world, side, rand, difficulty));
        side = opponent(side);
        turns++;
      }
      assert.ok(loser(world), `${difficulty} ${JSON.stringify(cfg)} finished in ${turns} turns`);
      assert.equal(aliveIndices(world, loser(world)).length, 0);
    }
  }
});
