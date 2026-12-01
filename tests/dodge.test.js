import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DODGE, startTurn, stepTrace, tap, tapTargets, settleTurn, armDodge, dodgeSpot, liveWorld, hideDodges, botDodge, planAi, stockPowers, dodgeWeight, rng, playAiTurn, POWER, perfectSteer,
} from '../src/logic.js';
import { LEVELS, levelWorld } from '../src/campaign.js';

const R = 24;
const blip = (x, y) => ({ x, y, r: R, alive: true });
const board = (extra = {}) => ({
  holes: [], baseR: R, baseCount: 1, theme: 'meadow', speed: 1, move: 'off', wind: 0, powers: [], powerKinds: ['dodge'],
  bases: { enemy: [blip(180, 150)], player: [blip(180, 600)] }, ...extra,
});
const run = (world, turn, seconds, steer = 0) => {
  for (let t = 0; t < seconds && turn.phase === 'trace' && !tapTargets(turn).length; t += 1 / 60) turn = stepTrace(world, turn, 1 / 60, steer);
  return turn;
};

test('an armed dodge fires once when an enemy comet comes within reach, hops the blip sideways and spoils a straight shot', () => {
  const plain = board();
  assert.deepEqual(tapTargets(run(plain, startTurn(plain, 'player', 0), 6)), [0], 'without a dodge the straight shot lands');
  const armed = armDodge(plain, 'enemy', 0, 1);
  const turn = run(armed, startTurn(armed, 'player', 0), 6);
  assert.equal(turn.dodged.side, 'enemy');
  assert.ok(turn.dodged.to.x - turn.dodged.from.x >= R, 'hopped right by at least a radius');
  const live = liveWorld(armed, turn);
  assert.equal(live.dodges.enemy, null, 'the trigger is spent');
  assert.deepEqual(liveWorld(live, turn), live, 'idempotent');
  assert.equal(live.bases.enemy[0].x, turn.dodged.to.x);
  assert.ok(turn.phase !== 'trace' || !tapTargets(turn).includes(0), 'a straight shot no longer lands');
  const after = settleTurn(tap(armed, turn).world, { ...turn, phase: 'done', outcome: { kind: 'miss', cause: 'tap' } });
  assert.equal(after.dodges.enemy, null);
  assert.equal(after.bases.enemy[0].x, turn.dodged.to.x, 'the blip stays where it hopped');
  const again = run(after, startTurn(after, 'player', 0), 6);
  assert.equal(again.dodged, null, 'no second hop');
});

test('own shots and far comets never fire a dodge, and the hop stays in the zone clear of teammates', () => {
  const w = armDodge(board({ bases: { enemy: [blip(180, 150)], player: [blip(40, 600), blip(100, 600)] } }), 'player', 0, -1);
  const turn = run(w, startTurn(w, 'player', 1), 6);
  assert.equal(turn.dodged, null, 'a teammate shot passes without firing it');
  const spot = dodgeSpot(w, 'player', 0, -1);
  assert.equal(spot, null, 'no room on the left wall');
  const right = dodgeSpot(w, 'player', 1, 1);
  assert.ok(right.x - 100 >= R && right.x + R <= 352);
  assert.ok(DODGE.reach > 4, 'fires before the hit pad');
});

test('collecting a Dodge owes an arm to the collector, and losing two blips to one shot grants one', () => {
  const w = board({ powers: [{ x: 180, y: 500, kind: 'dodge' }] });
  const turn = run(w, startTurn(w, 'player', 0), 1.5);
  assert.equal(turn.dodge, true);
  const owed = settleTurn(w, { ...turn, phase: 'done', outcome: { kind: 'miss', cause: 'tap' } });
  assert.equal(owed.dodgeOwed.player, true);
  assert.equal(armDodge(owed, 'player', 0, 1).dodgeOwed.player, false);
  assert.throws(() => armDodge(owed, 'player', 3, 1));
  const two = board({ bases: { enemy: [blip(100, 150), blip(200, 150)], player: [blip(180, 600)] } });
  assert.equal(settleTurn({ ...two, powerKinds: ['dodge'] }, { side: 'player', taken: [], outcome: { kind: 'hit', indices: [0, 1] } }).dodgeOwed.enemy, true);
  assert.equal(settleTurn({ ...two, powerKinds: ['dodge'] }, { side: 'player', taken: [], outcome: { kind: 'hit', indices: [0] } }).dodgeOwed.enemy, undefined);
  assert.equal(settleTurn({ ...two, powerKinds: [] }, { side: 'player', taken: [], outcome: { kind: 'hit', indices: [0, 1] } }).dodgeOwed.enemy, undefined, 'only when Dodge is on');
});

test('bots never see a hidden dodge, arm their own on a live blip, and plan identically either way', () => {
  const w = board({ bases: { enemy: [blip(100, 150), blip(260, 150)], player: [blip(120, 600), blip(240, 600)] } });
  const armed = armDodge(w, 'player', 0, 1);
  assert.equal(hideDodges(armed, 'enemy').dodges.player, null);
  assert.deepEqual(hideDodges(armed, 'player'), armed, 'own dodge stays visible to its owner');
  const strip = ({ eye, ...rest }) => rest;
  assert.deepEqual(strip(planAi(armed, 'enemy', rng(9), 'hard')), strip(planAi(w, 'enemy', rng(9), 'hard')));
  const pick = botDodge(w, 'enemy');
  assert.ok(w.bases.enemy[pick.index].alive && [1, -1].includes(pick.dir));
  assert.deepEqual(playAiTurn(armed, 'enemy', rng(4), 'medium').turn.outcome, playAiTurn(armed, 'enemy', rng(4), 'medium').turn.outcome, 'deterministic');
});

test('Dodge drops grow with the blip deficit of the side about to shoot and stay seeded', () => {
  const even = board({ powerKinds: ['shield', 'dodge'], bases: { enemy: [blip(60, 150), blip(180, 150), blip(300, 150)], player: [blip(60, 600), blip(180, 600), blip(300, 600)] } });
  const behind = { ...even, bases: { ...even.bases, player: even.bases.player.map((b, i) => ({ ...b, alive: i === 0 })) } };
  assert.equal(dodgeWeight(even, 'player'), 1);
  assert.equal(dodgeWeight(behind, 'player'), 1 + 2 * DODGE.catchUp);
  assert.equal(dodgeWeight(behind, 'enemy'), 1, 'the leader gets no boost');
  const share = (world, side) => {
    let n = 0; let all = 0;
    for (let s = 1; s <= 300; s++) for (const p of stockPowers(world, s, side).powers) { all += 1; n += p.kind === 'dodge' ? 1 : 0; }
    return n / all;
  };
  assert.ok(share(behind, 'player') > share(even, 'player') + 0.15, `${share(behind, 'player')} vs ${share(even, 'player')}`);
  assert.deepEqual(stockPowers(behind, 7, 'player'), stockPowers(behind, 7, 'player'));
  const noDodge = { ...even, powerKinds: ['shield', 'split'] };
  assert.ok(stockPowers(noDodge, 3).powers.length <= POWER.perRound);
});

test('the Nope Hop puzzle arms its enemy blip, which hops away from a comet aimed at it', () => {
  const level = LEVELS.find((l) => l.dodges);
  const w = levelWorld(level);
  assert.deepEqual(w.dodges.enemy, level.dodges.enemy);
  const target = { ...w.bases.enemy[0] };
  let turn = startTurn(w, 'player', 0);
  for (let f = 0; f < 600 && turn.phase === 'trace' && !tapTargets(turn).length; f++) turn = stepTrace(w, turn, 1 / 60, perfectSteer(w, turn, target));
  assert.ok(turn.dodged, 'the blip hopped');
});
