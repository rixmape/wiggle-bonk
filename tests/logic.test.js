import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  W, H, ZONES, BASE_R, createWorld, startTurn, stepTrace, fire, stepShot, pointAlong,
  loser, planAi, aiInput, rng, predictHit,
} from '../src/logic.js';

const emptyWorld = (enemy = [{ x: 180, y: 120, r: BASE_R, alive: true }]) => ({
  holes: [],
  bases: { enemy, player: [{ x: 180, y: ZONES.playerY, r: BASE_R, alive: true }] },
});

const run = (world, turn, steer = 0, maxT = 20) => {
  for (let t = 0; t < maxT && turn.phase === 'shot'; t += 1 / 60) ({ world, turn } = stepShot(world, turn, 1 / 60));
  for (let t = 0; t < maxT && turn.phase === 'trace'; t += 1 / 60) turn = stepTrace(world, turn, 1 / 60, steer);
  return { world, turn };
};

test('world is deterministic and respects zones', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const w = createWorld(seed);
    assert.deepEqual(w, createWorld(seed));
    assert.equal(w.bases.enemy.length, 4);
    assert.equal(w.bases.player.length, 4);
    for (const b of w.bases.enemy) {
      assert.ok(b.y - b.r >= ZONES.enemy.top && b.y + b.r <= ZONES.enemy.bottom);
      assert.ok(b.x - b.r >= 0 && b.x + b.r <= W);
    }
    for (const h of w.holes) assert.ok(h.y - h.r >= ZONES.holes.top && h.y + h.r <= ZONES.holes.bottom);
    const all = [...w.bases.enemy, ...w.holes];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r);
    }
  }
});

test('holes cover about a quarter of the screen height', () => {
  assert.equal((ZONES.holes.bottom - ZONES.holes.top) / H, 0.25);
});

test('tracer goes straight up without steering and ends at the top edge', () => {
  const world = emptyWorld([]);
  const { turn } = run(world, startTurn(world, 'player', 0));
  assert.equal(turn.phase, 'done');
  assert.deepEqual([turn.outcome.kind, turn.outcome.cause], ['miss', 'edge']);
  for (const p of turn.points) assert.ok(Math.abs(p.x - 180) < 1e-9);
});

test('positive steer bends the player tracer right, negative left', () => {
  const world = emptyWorld([]);
  let right = startTurn(world, 'player', 0);
  let left = right;
  for (let i = 0; i < 60; i++) { right = stepTrace(world, right, 1 / 60, 1); left = stepTrace(world, left, 1 / 60, -1); }
  assert.ok(right.points.at(-1).x > 180 && left.points.at(-1).x < 180);
});

test('steering is capped so the tracer cannot loop back', () => {
  const world = emptyWorld([]);
  let turn = startTurn(world, 'player', 0);
  for (let i = 0; i < 600 && turn.phase === 'trace'; i++) turn = stepTrace(world, turn, 1 / 60, 1);
  for (let i = 1; i < turn.points.length; i++) assert.ok(turn.points[i].y <= turn.points[i - 1].y + 1e-9);
});

test('tracer touching a hole ends the turn', () => {
  const world = { ...emptyWorld([]), holes: [{ x: 180, y: 300, r: 10 }] };
  const { turn } = run(world, startTurn(world, 'player', 0));
  assert.deepEqual([turn.outcome.kind, turn.outcome.cause, turn.outcome.by], ['miss', 'hole', 'tracer']);
});

test('shot retraces the drawn curve then continues straight', () => {
  const world = emptyWorld([]);
  let turn = startTurn(world, 'player', 0);
  for (let i = 0; i < 60; i++) turn = stepTrace(world, turn, 1 / 60, 1);
  const mid = Math.floor(turn.points.length / 2);
  const p = pointAlong(turn, turn.lengths[mid]);
  assert.ok(Math.hypot(p.x - turn.points[mid].x, p.y - turn.points[mid].y) < 1e-9);
  const tip = turn.points.at(-1);
  const beyond = pointAlong(turn, turn.lengths.at(-1) + 50);
  assert.ok(Math.abs(beyond.x - (tip.x + Math.cos(turn.heading) * 50)) < 1e-9);
});

test('a fired shot destroys the enemy base it reaches', () => {
  const world = emptyWorld();
  let turn = startTurn(world, 'player', 0);
  for (let i = 0; i < 30; i++) turn = stepTrace(world, turn, 1 / 60, 0);
  assert.equal(predictHit(world, turn), 0);
  const res = run(world, fire(turn));
  assert.equal(res.turn.outcome.kind, 'hit');
  assert.equal(res.world.bases.enemy[0].alive, false);
  assert.equal(world.bases.enemy[0].alive, true);
  assert.equal(loser(res.world), 'enemy');
});

test('a shot that misses every base ends on the edge', () => {
  const world = emptyWorld([{ x: 40, y: 120, r: BASE_R, alive: true }]);
  let turn = startTurn(world, 'player', 0);
  for (let i = 0; i < 10; i++) turn = stepTrace(world, turn, 1 / 60, 0);
  const res = run(world, fire(turn));
  assert.deepEqual([res.turn.outcome.kind, res.turn.outcome.by], ['miss', 'shot']);
});

test('destroyed bases cannot launch and are not hit again', () => {
  const world = emptyWorld([{ x: 180, y: 120, r: BASE_R, alive: false }]);
  assert.throws(() => startTurn(world, 'enemy', 0));
  let turn = startTurn(world, 'player', 0);
  turn = stepTrace(world, turn, 0.1, 0);
  assert.equal(run(world, fire(turn)).turn.outcome.cause, 'edge');
});

test('AI wins a fair share of turns and always terminates', () => {
  let hits = 0;
  const N = 300;
  for (let s = 0; s < N; s++) {
    const world = createWorld(s + 1000);
    const rand = rng(s);
    const plan = planAi(world, 'enemy', rand);
    let turn = startTurn(world, 'enemy', plan.baseIndex);
    let w = world;
    for (let f = 0; f < 3000 && turn.phase !== 'done'; f++) {
      if (turn.phase === 'trace') {
        const cmd = aiInput(w, turn, plan);
        turn = cmd.fire ? fire(turn) : stepTrace(w, turn, 1 / 60, cmd.steer);
      } else ({ world: w, turn } = stepShot(w, turn, 1 / 60));
    }
    assert.equal(turn.phase, 'done');
    if (turn.outcome.kind === 'hit') hits++;
  }
  const rate = hits / N;
  console.log(`AI enemy hit rate: ${rate.toFixed(3)} over ${N} seeded turns`);
  assert.ok(rate > 0.25 && rate < 0.9, `hit rate ${rate}`);
});
