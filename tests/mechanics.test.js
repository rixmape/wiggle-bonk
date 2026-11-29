import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  W, ZONES, TRACER, SPEEDS, MOVES, MOVE_AMP, POWER, WIND, POWER_KINDS, startTurn, stepTrace, tap, tapTarget, settleTurn, holeAt, holesAt, windFor,
  stockPowers, createWorld, placeGobblers, randomBases, withBases, rng, playAiTurn, opponent, loser, aliveIndices, THEMES, tapTargets, rampSteer, STEER_RAMP, straightCrossing, HOLE_REACH, GOBBLER_RIM, COMET_R, turnSeed,
} from '../src/logic.js';

const R = 24;
const board = (extra = {}) => ({
  holes: [], baseR: R, baseCount: 1, theme: 'meadow', speed: 1, move: 'off', wind: 0, powers: [], powerKinds: [],
  bases: { enemy: [{ x: 180, y: 150, r: R, alive: true }], player: [{ x: 180, y: 600, r: R, alive: true }] }, ...extra,
});
const run = (world, turn, seconds, steer = 0) => {
  for (let t = 0; t < seconds && turn.phase === 'trace'; t += 1 / 60) turn = stepTrace(world, turn, 1 / 60, typeof steer === 'function' ? steer(t) : steer);
  return turn;
};

test('a shield carries the line through exactly one gobbler', () => {
  const holes = [{ x: 180, y: 420, r: 16 }];
  const bare = board({ holes });
  assert.equal(run(bare, startTurn(bare, 'player', 0), 6).outcome.cause, 'hole');
  const shielded = board({ holes, powers: [{ x: 180, y: 500, kind: 'shield' }], powerKinds: ['shield'] });
  let turn = run(shielded, startTurn(shielded, 'player', 0), 1);
  assert.equal(turn.shield, true, 'picked up the shield');
  turn = run(shielded, turn, 1.4);
  assert.deepEqual([turn.phase, turn.shield, turn.pops], ['trace', false, 1], 'the shield popped and the line lives on');
  const twice = board({ holes: [...holes, { x: 180, y: 330, r: 16 }], powers: [{ x: 180, y: 500, kind: 'shield' }], powerKinds: ['shield'] });
  const end = run(twice, startTurn(twice, 'player', 0), 8);
  assert.deepEqual([end.outcome.cause, end.pops], ['hole', 1], 'a second gobbler still eats the line');
  assert.equal(run(board({ holes, powers: [{ x: 180, y: 500, kind: 'shield' }] }), startTurn(shielded, 'player', 0), 8).outcome.cause, 'edge');
});

test('a split shot forks the line, either tip can bonk, and one tip lives on if the other is gobbled', () => {
  const world = board({ powers: [{ x: 180, y: 520, kind: 'split' }], powerKinds: ['split'],
    bases: { enemy: [{ x: 56, y: 160, r: R, alive: true }, { x: 304, y: 160, r: R, alive: true }], player: [{ x: 180, y: 600, r: R, alive: true }] } });
  let turn = run(world, startTurn(world, 'player', 0), 1);
  assert.ok(turn.twin, 'a twin branch appeared');
  turn = run(world, turn, 0.4);
  const a = turn.points.at(-1);
  const b = turn.twin.points.at(-1);
  assert.ok(Math.abs(a.x - b.x) > 20, `branches fork apart ${a.x} vs ${b.x}`);
  let hit = null;
  for (let f = 0; f < 600 && turn.phase === 'trace' && !hit; f++) {
    turn = stepTrace(world, turn, 1 / 60, 0);
    if (tapTarget(turn) >= 0) hit = tap(world, turn);
  }
  assert.ok(hit && hit.turn.outcome.kind === 'hit', 'one of the forks reached a blip');
  const eatTwin = board({ powers: [{ x: 180, y: 520, kind: 'split' }], powerKinds: ['split'], holes: [{ x: 140, y: 380, r: 26 }] });
  let fork = run(eatTwin, startTurn(eatTwin, 'player', 0), 2.2);
  assert.deepEqual([fork.twin, fork.stubs.length, fork.phase], [null, 1, 'trace'], 'the left fork was gobbled, the right one flies on');
  assert.ok(fork.points.at(-1).x > 180);
  const eatMain = board({ powers: [{ x: 180, y: 520, kind: 'split' }], powerKinds: ['split'], holes: [{ x: 220, y: 380, r: 26 }] });
  fork = run(eatMain, startTurn(eatMain, 'player', 0), 2.2);
  assert.deepEqual([fork.twin, fork.stubs.length, fork.phase], [null, 1, 'trace'], 'the twin takes over when the main tip is gobbled');
  assert.ok(fork.points.at(-1).x < 180);
  const plain = stepTrace(board(), startTurn(board(), 'player', 0), 1 / 60, 0);
  assert.equal(plain.twin, null);
});

test('moving gobblers sway from where they were planted, stay in the bog, and freeze stops them', () => {
  const world = board({ move: 'fast', holes: [{ x: 180, y: 380, r: 14 }, { x: 60, y: 330, r: 20 }] });
  assert.deepEqual(holesAt(world, null), world.holes, 'still between turns');
  for (const [i, h] of world.holes.entries()) {
    assert.deepEqual(holeAt(world, h, i, 0), h);
    const xs = Array.from({ length: 200 }, (_, k) => holeAt(world, h, i, k * 0.05).x);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 20, 'it really moves');
    for (const x of xs) assert.ok(x >= ZONES.holes.left && x <= ZONES.holes.right && Math.abs(x - h.x) <= 2 * MOVE_AMP + 1e-9);
  }
  assert.deepEqual(holeAt({ ...world, move: 'off' }, world.holes[0], 0, 3), world.holes[0]);
  assert.ok(MOVES.fast > MOVES.slow && MOVES.off === 0);
  const freezer = board({ move: 'fast', holes: [{ x: 60, y: 330, r: 14 }], powers: [{ x: 180, y: 500, kind: 'freeze' }], powerKinds: ['freeze'] });
  let turn = run(freezer, startTurn(freezer, 'player', 0), 1.2);
  assert.notEqual(turn.frozenAt, null, 'freeze collected');
  const at = holesAt(freezer, turn);
  turn = run(freezer, turn, 0.8);
  assert.deepEqual(holesAt(freezer, turn), at, 'frozen gobblers stay put');
});

test('ice keeps the line turning after you let go, meadow stops at once', () => {
  const meadow = run(board(), startTurn(board(), 'player', 0), 0.5, 1);
  const meadowAfter = run(board(), meadow, 0.3, 0);
  assert.ok(Math.abs(meadowAfter.heading - meadow.heading) < 1e-9);
  const ice = board({ theme: 'ice' });
  const slid = run(ice, startTurn(ice, 'player', 0), 0.5, 1);
  const after = run(ice, slid, 0.3, 0);
  assert.ok(after.heading - slid.heading > 0.05, `ice keeps turning ${slid.heading} -> ${after.heading}`);
  const lazy = run(ice, startTurn(ice, 'player', 0), 0.2, 1);
  const quick = run(board(), startTurn(board(), 'player', 0), 0.2, 1);
  assert.ok(lazy.heading < quick.heading, 'ice is slower to respond');
});

test('wind drifts the line sideways and only blows on windy boards', () => {
  const calm = run(board(), startTurn(board(), 'player', 0), 2);
  const windy = board({ theme: 'windy', wind: WIND.speed });
  const blown = run(windy, startTurn(windy, 'player', 0), 2);
  assert.ok(Math.abs(calm.points.at(-1).x - 180) < 1e-6);
  assert.ok(blown.points.at(-1).x - 180 > 30, `drifted ${blown.points.at(-1).x}`);
  const left = board({ theme: 'windy', wind: -WIND.speed });
  assert.ok(run(left, startTurn(left, 'player', 0), 2).points.at(-1).x < 150);
  assert.equal(windFor('meadow', 7), 0);
  assert.equal(windFor('ice', 7), 0);
  const signs = new Set(Array.from({ length: 40 }, (_, s) => Math.sign(windFor('windy', s * 13))));
  assert.deepEqual([...signs].sort(), [-1, 1]);
  assert.equal(windFor('windy', 5), windFor('windy', 5));
});

test('line speed scales how far the tracer goes each second', () => {
  for (const [name, k] of Object.entries(SPEEDS)) {
    const w = board({ speed: k });
    const t = stepTrace(w, startTurn(w, 'player', 0), 0.1, 0);
    assert.ok(Math.abs(t.travelled - TRACER.speed * k * 0.1) < 1e-9, name);
  }
  assert.ok(SPEEDS.slow < SPEEDS.normal && SPEEDS.normal < SPEEDS.fast);
  assert.equal(createWorld(1, { tracerSpeed: 'fast' }).world.speed, SPEEDS.fast);
});

test('power-ups drop only of allowed kinds, clear of gobbler rows, and vanish once collected', () => {
  for (let seed = 1; seed <= 80; seed++) {
    const kinds = POWER_KINDS.filter((_, i) => (seed >> i) & 1);
    const { world: w0 } = createWorld(seed, { powerKinds: kinds, gobblerMove: seed % 2 ? 'slow' : 'off' });
    const planted = placeGobblers(withBases(w0, 'player', randomBases(rng(seed), 'player', 4, w0.baseR)), seed, { powerKinds: kinds }).world;
    const world = stockPowers(planted, seed);
    assert.deepEqual(world, stockPowers(planted, seed), 'deterministic');
    assert.ok(world.powers.length <= POWER.perRound);
    if (!kinds.length) assert.equal(world.powers.length, 0);
    for (const p of world.powers) {
      assert.ok(kinds.includes(p.kind));
      assert.ok(p.x - POWER.r >= 0 && p.x + POWER.r <= W && p.y >= ZONES.holes.top && p.y <= ZONES.holes.bottom);
      for (const h of world.holes) assert.ok(Math.hypot(p.x - h.x, p.y - h.y) >= h.r + POWER.r, 'never under a gobbler');
    }
  }
  const world = board({ powers: [{ x: 180, y: 500, kind: 'split' }, { x: 40, y: 400, kind: 'shield' }], powerKinds: ['split', 'shield'] });
  const turn = run(world, startTurn(world, 'player', 0), 1);
  assert.deepEqual(turn.taken, [0]);
  assert.deepEqual(settleTurn(world, turn).powers, [{ x: 40, y: 400, kind: 'shield' }]);
  const settled = settleTurn(world, startTurn(world, 'player', 0));
  assert.deepEqual([settled.powers, settled.sway], [world.powers, 1], 'nothing collected, sway phase moves on');
});

test('AI games finish on every theme with moving gobblers and power-ups', () => {
  for (const theme of ['meadow', 'ice', 'windy']) for (const gobblerMove of ['off', 'slow', 'fast']) {
    const seed = theme.length * 10 + gobblerMove.length;
    const rand = rng(seed);
    const { world: w0 } = createWorld(seed, { theme, gobblerMove, powerKinds: POWER_KINDS });
    let world = stockPowers(placeGobblers(withBases(w0, 'player', randomBases(rand, 'player', w0.baseCount, w0.baseR)), seed, { gobblerMove }).world, seed);
    let side = 'player';
    let turns = 0;
    while (!loser(world) && turns < 2000) {
      ({ world } = playAiTurn(world, side, rand, 'hard'));
      if (!world.powers.length) world = stockPowers(world, seed + turns);
      side = opponent(side);
      turns++;
    }
    assert.ok(loser(world), `${theme} ${gobblerMove} finished in ${turns} turns`);
    assert.equal(aliveIndices(world, loser(world)).length, 0);
  }
});

test('guards cover drifted and swaying lanes: straight shots land under 10% on every theme and gobbler speed', () => {
  for (const theme of THEMES) for (const gobblerMove of Object.keys(MOVES)) for (const side of ['player', 'enemy']) {
    let launches = 0;
    let touched = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const board = { theme, gobblerMove };
      const { world: w0 } = createWorld(seed, board);
      const world = placeGobblers(withBases(w0, 'player', randomBases(rng(seed * 7 + 3), 'player', w0.baseCount, w0.baseR)), seed, board).world;
      for (const i of aliveIndices(world, side)) {
        let t = startTurn(world, side, i);
        let hit = false;
        while (t.phase === 'trace') { t = stepTrace(world, t, 1 / 60, 0); hit ||= t.touching >= 0; }
        launches++;
        if (hit) touched++;
      }
    }
    assert.ok(touched / launches < 0.1, `${theme} ${gobblerMove} ${side}: ${(touched / launches).toFixed(3)}`);
  }
  const windy = { wind: 20, speed: 1 };
  const b = { x: 100, y: 600, r: 24 };
  assert.ok(Math.abs(straightCrossing(windy, 'player', b, 380).x - (100 + (20 * 196) / TRACER.speed)) < 1e-9);
});

test('guard order starts from a seeded side, so neither team is favoured', () => {
  let player = 0;
  let total = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const { world: w0 } = createWorld(seed, { holeCount: 3 });
    const { guarded } = placeGobblers(withBases(w0, 'player', randomBases(rng(seed), 'player', 4, w0.baseR)), seed, { holeCount: 3 });
    player += guarded.filter((s) => s === 'player').length;
    total += guarded.length;
  }
  assert.ok(Math.abs(player / total - 0.5) < 0.05, `player share ${(player / total).toFixed(3)}`);
});

test('a split shot bonks with both tips at once', () => {
  const world = board({ powers: [{ x: 180, y: 490, kind: 'split' }], powerKinds: ['split'],
    bases: { enemy: [{ x: 56, y: 160, r: R, alive: true }, { x: 304, y: 160, r: R, alive: true }], player: [{ x: 180, y: 610, r: R, alive: true }] } });
  let turn = startTurn(world, 'player', 0);
  for (let f = 0; f < 900 && turn.phase === 'trace' && tapTargets(turn).length < 2; f++) turn = stepTrace(world, turn, 1 / 60, 0);
  assert.deepEqual(tapTargets(turn).sort(), [0, 1], 'mirrored forks reach both blips together');
  const res = tap(world, turn);
  assert.deepEqual([res.turn.outcome.kind, res.turn.outcome.indices.length, loser(res.world)], ['hit', 2, 'enemy']);
});

test('touch steering ramps up over a short hold so quick taps only nudge', () => {
  let r = rampSteer(null, 1, 1 / 60);
  assert.ok(r.steer > 0 && r.steer < 0.2);
  for (let i = 0; i < 20; i++) r = rampSteer(r, 1, 1 / 60);
  assert.equal(r.steer, 1);
  assert.ok(STEER_RAMP >= 0.12 && STEER_RAMP <= 0.15);
  const flip = rampSteer(r, -1, 1 / 60);
  assert.ok(flip.steer < 0 && flip.steer > -0.2, 'changing sides starts the ramp again');
  assert.deepEqual(rampSteer(r, 0, 1 / 60), { dir: 0, held: 0, steer: 0 });
});

test('both split tips steer the same way, and the surviving tip keeps steering the same way after the other is gobbled', () => {
  const open = board({ powers: [{ x: 180, y: 520, kind: 'split' }], powerKinds: ['split'] });
  let turn = run(open, startTurn(open, 'player', 0), 0.9);
  assert.ok(turn.twin);
  const before = { main: turn.heading, twin: turn.twin.heading };
  turn = stepTrace(open, turn, 0.1, 1);
  assert.ok(turn.heading > before.main && turn.twin.heading > before.twin, 'one steer turns both tips the same way');
  const eatMain = board({ powers: [{ x: 180, y: 520, kind: 'split' }], powerKinds: ['split'], holes: [{ x: 220, y: 380, r: 26 }] });
  let fork = run(eatMain, startTurn(eatMain, 'player', 0), 2.2);
  assert.deepEqual([fork.twin, fork.stubs.length, fork.phase], [null, 1, 'trace'], 'the left tip took over');
  const h = fork.heading;
  fork = stepTrace(eatMain, fork, 0.1, 1);
  assert.ok(fork.heading > h, 'steering right still turns right after the takeover');
});

test('the trace is frame-rate independent: distance, touches and the slow hit window match at 30, 60 and 120 fps', () => {
  const world = board({ bases: { enemy: [{ x: 180, y: 300, r: 10, alive: true }], player: [{ x: 180, y: 600, r: R, alive: true }] } });
  const results = [30, 60, 120].map((fps) => {
    let t = startTurn(world, 'player', 0);
    let touch = 0;
    let seen = false;
    for (let f = 0; f < fps * 4 && t.phase === 'trace'; f++) {
      const before = t.touching;
      t = stepTrace(world, t, 1 / fps, 0);
      if (t.touching >= 0 || before >= 0) seen = true;
      if (t.touching >= 0) touch = Math.max(touch, t.touchTime);
    }
    return { travelled: t.travelled, seen, touch, slipped: t.slipped };
  });
  for (const r of results) {
    assert.ok(r.seen, 'even at 30 fps the tip registers the small blip');
    assert.ok(Math.abs(r.travelled - results[1].travelled) < TRACER.step, `travelled ${r.travelled} vs ${results[1].travelled}`);
    assert.ok(Math.abs(r.touch - results[1].touch) < 1 / 30 + 1e-9, `touch window ${r.touch} vs ${results[1].touch}`);
    assert.equal(r.slipped, 1);
  }
});

test('gobbler collision matches the drawing: the comet edge meets the rim', () => {
  assert.equal(HOLE_REACH, GOBBLER_RIM + COMET_R);
  for (const [off, eaten] of [[-0.5, true], [0.5, false]]) {
    const r = 18;
    const world = board({ holes: [{ x: 180 + r + HOLE_REACH + off, y: 380, r }] });
    const end = run(world, startTurn(world, 'player', 0), 6);
    assert.equal(end.outcome.cause === 'hole', eaten, `offset ${off}`);
  }
  const src = readFileSync(new URL('../src/render.js', import.meta.url), 'utf8');
  assert.match(src, /h\.r \+ GOBBLER_RIM/, 'the rim is drawn at the collision radius minus the comet radius');
  assert.match(src, /circle\(tip\.x, tip\.y, COMET_R\)/, 'the comet head is drawn at the radius collision assumes');
});

test('pacing: medium bots finish a round in a median of 25 turns or fewer on every theme and gobbler speed', () => {
  for (const theme of THEMES) for (const gobblerMove of Object.keys(MOVES)) {
    const turns = [];
    for (let seed = 1; seed <= 41; seed++) {
      const board0 = { theme, gobblerMove, powerKinds: ['shield', 'split', ...(gobblerMove === 'off' ? [] : ['freeze'])] };
      const { world: w0 } = createWorld(seed, board0);
      let world = withBases({ ...w0, holes: [] }, 'player', randomBases(rng(seed + 5), 'player', w0.baseCount, w0.baseR));
      world = stockPowers(placeGobblers(world, seed, board0).world, seed);
      let side = 'player';
      let n = 0;
      while (!loser(world) && n < 300) {
        ({ world } = playAiTurn(world, side, rng(turnSeed(seed, n)), 'medium'));
        if (!world.powers.length) world = stockPowers(world, seed + n);
        side = opponent(side);
        n++;
      }
      turns.push(n);
    }
    turns.sort((a, b) => a - b);
    assert.ok(turns[20] <= 25, `${theme} ${gobblerMove}: median ${turns[20]} turns`);
  }
});

test('hard bots stay hardest on every theme and gobbler speed', () => {
  for (const theme of THEMES) for (const gobblerMove of ['off', 'fast']) {
    const rate = {};
    for (const d of ['easy', 'medium', 'hard']) {
      let hits = 0;
      for (let s = 0; s < 100; s++) {
        const b = { theme, gobblerMove };
        const { world: w0 } = createWorld(s + 500, b);
        const w = placeGobblers(withBases(w0, 'player', randomBases(rng(s + 9), 'player', w0.baseCount, w0.baseR)), s + 500, b).world;
        if (playAiTurn(w, 'enemy', rng(s), d).turn.outcome.kind === 'hit') hits++;
      }
      rate[d] = hits / 100;
    }
    assert.ok(rate.easy < rate.medium && rate.medium < rate.hard, `${theme} ${gobblerMove}: ${JSON.stringify(rate)}`);
  }
});

test('a bot turn replays exactly from the saved world and its turn seed', () => {
  const { world: w0 } = createWorld(77, { theme: 'windy', gobblerMove: 'slow', powerKinds: ['shield'] });
  const world = stockPowers(placeGobblers(withBases(w0, 'player', randomBases(rng(3), 'player', 4, w0.baseR)), 77, { gobblerMove: 'slow' }).world, 77);
  const a = playAiTurn(world, 'enemy', rng(turnSeed(77, 4)), 'medium');
  const b = playAiTurn(world, 'enemy', rng(turnSeed(77, 4)), 'medium');
  assert.deepEqual(a.turn.outcome, b.turn.outcome);
  assert.notEqual(turnSeed(77, 4), turnSeed(77, 5));
});
