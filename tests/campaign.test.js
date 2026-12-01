import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, GUIDED, guidedCopy, guidedPrompt, MAX_STARS, levelWorld, levelSetup, starsFor, clampProgress, recordLevel, totalStars, restockLevel } from '../src/campaign.js';
import { OUTFITS, outfitById, clampStats, recordWin } from '../src/wardrobe.js';
import { ZONES, W, POWER, wouldReach, validatePlacement, POWER_KINDS, THEMES, startTurn, stepTrace, perfectSteer, tapTargets, searchReach } from '../src/logic.js';
import { effectiveSetup, setupOption, outfitOption } from '../src/rules.js';
import { TEAM_SHAPE } from '../src/render.js';

test('the solo trail has at least 12 hand-made puzzles that teach every mechanic', () => {
  assert.ok(LEVELS.length >= 12);
  assert.equal(MAX_STARS, LEVELS.length * 3);
  assert.equal(new Set(LEVELS.map((l) => l.name)).size, LEVELS.length);
  const used = new Set(LEVELS.flatMap((l) => [l.theme, l.gobblerMove !== 'off' ? `move-${l.gobblerMove}` : null, ...l.powers.map((p) => p.kind), l.dodges ? 'dodge' : null]));
  for (const need of [...THEMES, ...POWER_KINDS, 'move-slow', 'move-fast']) assert.ok(used.has(need), `some puzzle uses ${need}`);
  for (const [i, l] of LEVELS.entries()) {
    assert.equal(l.id, i);
    assert.ok(l.hint.length > 10 && !/—/.test(l.hint));
    assert.ok(l.par >= 1 && l.shots === l.par + 3);
  }
});

test('every puzzle board is legal and every enemy blip can be reached by a perfect steerer', () => {
  for (const l of LEVELS) {
    const w = levelWorld(l);
    assert.deepEqual(w, levelWorld(l), 'deterministic');
    assert.equal(validatePlacement(w.bases.player, 'player', w.baseR, w.bases.player.length).ok, true, `${l.name} player blips`);
    assert.equal(validatePlacement(w.bases.enemy, 'enemy', w.baseR, w.bases.enemy.length).ok, true, `${l.name} enemy blips`);
    for (const h of w.holes) assert.ok((l.gobblerMove === 'off' ? h.x - h.r >= 0 && h.x + h.r <= W : h.x >= ZONES.holes.left && h.x <= ZONES.holes.right) && h.y >= ZONES.holes.top && h.y <= ZONES.holes.bottom, `${l.name} gobbler in the bog`);
    for (const p of w.powers) for (const h of w.holes) assert.ok(Math.hypot(p.x - h.x, p.y - h.y) > h.r + POWER.r, `${l.name} power-up clear of gobblers`);
    assert.ok(l.par >= Math.ceil(l.enemy.length / (l.powers.some((p) => p.kind === 'split') ? 2 : 1)), `${l.name}: each shot bonks one blip, two with a split`);
    for (const t of w.bases.enemy.keys()) {
      assert.ok(w.bases.player.some((_, b) => wouldReach(w, 'player', b, t) || reachWithPower(w, b, t) || searchReach(w, 'player', b, t, { step: 0.25, grid: 8 })), `${l.name}: enemy ${t} is reachable`);
    }
  }
});

test('puzzles fix their own setup through the rules table', () => {
  for (const l of LEVELS) {
    const eff = effectiveSetup('campaign', { theme: 'windy', holeCount: 0 }, levelSetup(l));
    assert.equal(eff.theme, l.theme);
    assert.equal(eff.gobblerMove, l.holes.length ? l.gobblerMove : 'off');
    for (const key of ['theme', 'holeCount', 'gobblerMove']) assert.equal(setupOption(key, 'campaign', {}).locked, true);
  }
});

test('stars: 3 at par, 2 one over, 1 otherwise; progress keeps the best and survives garbage', () => {
  const l = LEVELS[3];
  assert.deepEqual([starsFor(l, l.par), starsFor(l, l.par + 1), starsFor(l, l.par + 2), starsFor(l, l.shots)], [3, 2, 1, 1]);
  assert.deepEqual(clampProgress('junk').stars, LEVELS.map(() => 0));
  assert.deepEqual(clampProgress({ stars: [9, -2, 'x', 2.4] }).stars.slice(0, 4), [3, 0, 0, 2]);
  let p = recordLevel(null, 0, 2);
  p = recordLevel(p, 0, 1);
  assert.equal(p.stars[0], 2, 'a worse run never lowers the best');
  p = recordLevel(p, 0, 3);
  p = recordLevel(p, 1, 1);
  assert.equal(totalStars(p), 4);
});

test('outfits are face accessories only, so team shape coding stays intact', () => {
  assert.equal(new Set(OUTFITS.map((o) => o.id)).size, OUTFITS.length);
  assert.ok(OUTFITS.length >= 5);
  for (const o of OUTFITS) {
    assert.equal(o.layer, 'face');
    assert.ok(!('shape' in o) && !('body' in o) && !('topper' in o));
  }
  assert.deepEqual(TEAM_SHAPE, { player: 'round', enemy: 'square' });
  assert.equal(outfitById('nope').id, 'none');
  const free = OUTFITS.filter((o) => outfitOption(o, { stars: 0, wins: 0 }).enabled);
  assert.deepEqual(free.map((o) => o.id), ['none']);
  assert.ok(OUTFITS.some((o) => o.unlock.stars) && OUTFITS.some((o) => o.unlock.wins), 'earned through stars and through wins');
  assert.ok(OUTFITS.every((o) => (o.unlock.stars ?? 0) <= MAX_STARS), 'every outfit is earnable');
  assert.deepEqual(clampStats('junk'), { wins: 0 });
  assert.deepEqual(recordWin(recordWin({ wins: 2 }, true), false), { wins: 3 });
});

function reachWithPower(world, b, t) {
  let turn = startTurn(world, 'player', b);
  const target = world.bases.enemy[t];
  for (let f = 0; f < 1200 && turn.phase === 'trace'; f++) {
    const p = world.powers.find((_, i) => !turn.taken.includes(i));
    turn = stepTrace(world, turn, 1 / 30, perfectSteer(world, turn, p ? { x: p.x, y: p.y, r: 1 } : target, turn.shield));
    if (tapTargets(turn).includes(t)) return true;
  }
  return false;
}

test('power-up puzzles need their mechanic: an exhaustive steering search fails without it and succeeds with it', () => {
  const byKind = (k) => LEVELS.find((l) => l.powers.length === 1 && l.powers[0].kind === k);
  const opts = { step: 0.25, grid: 8 };
  for (const kind of ['shield', 'freeze']) {
    const l = byKind(kind);
    const w = levelWorld(l);
    const bare = { ...w, powers: [] };
    for (const t of w.bases.enemy.keys()) {
      assert.ok(!w.bases.player.some((_, b) => searchReach(bare, 'player', b, t, opts)), `${l.name}: no steering reaches blip ${t} without the ${kind}`);
      assert.ok(w.bases.player.some((_, b) => reachWithPower(w, b, t) || searchReach(w, 'player', b, t, opts)), `${l.name}: blip ${t} reachable with the ${kind}`);
    }
  }
  const fork = byKind('split');
  assert.ok(fork.par < fork.enemy.length, 'par needs one split shot to bonk two blips');
  const w = levelWorld(fork);
  let turn = startTurn(w, 'player', 0);
  for (let f = 0; f < 900 && turn.phase === 'trace' && tapTargets(turn).length < 2; f++) turn = stepTrace(w, turn, 1 / 60, 0);
  assert.equal(tapTargets(turn).length, 2, 'one forked shot reaches both blips');
  const spent = { ...w, powers: [] };
  assert.deepEqual(restockLevel(spent, fork).powers, fork.powers, 'power-ups come back for the next shot');
});

test('the guided warm-up is three short reachable boards that teach launch, steering and the edge rule', () => {
  assert.equal(GUIDED.length, 3);
  for (const [i, l] of GUIDED.entries()) {
    const w = levelWorld(l);
    assert.equal(l.id, i);
    assert.equal(l.enemy.length, 1, 'one blip per step');
    assert.ok(l.shots >= l.par + 3, 'room for mistakes');
    assert.ok(!/[—;]/.test(l.hint) && !/\w: /.test(l.hint), `${l.name} hint has no em dash, semicolon or colon`);
    assert.ok(w.bases.player.some((_, b) => wouldReach(w, 'player', b, 0) || searchReach(w, 'player', b, 0, { step: 0.25, grid: 8 })), `${l.name} is reachable`);
  }
  assert.equal(wouldReach(levelWorld(GUIDED[0]), 'player', 0, 0), true, 'step 1 needs no steering');
  assert.ok(GUIDED[1].holes.length > 0 && /Tilt your phone/.test(GUIDED[1].hint), 'step 2 teaches steering round a gobbler');
  assert.match(guidedCopy(GUIDED[1], 'touch').hint, /Hold the left or right half/, 'touch fallback teaches half-screen steering');
  assert.match(GUIDED[2].hint, /comet leaves the field, the shot is lost/);
  for (const l of GUIDED) for (const mode of ['tilt', 'touch']) {
    const { goal } = guidedCopy(l, mode);
    assert.ok(goal.length >= 2 && goal.length <= 3 && goal.every((g) => g.length <= 36), `${l.name} ${mode} has one-line verb prompts`);
  }
  assert.equal(GUIDED[0].goal.length, 2, 'step 1 needs no steering prompt');
  assert.match(GUIDED[0].goal[1], /BONK/, 'step 1 teaches BONK by name');
});

test('warm-up prompts advance only when the player launches, steers, then reaches the blip', () => {
  const steer = GUIDED[1];
  const at = (mode, moment) => guidedPrompt(steer, mode, { launched: false, steered: false, glowing: false, ...moment });
  assert.equal(at('tilt', {}), 'Tap your blip to launch');
  assert.equal(at('tilt', { launched: true }), 'Tilt to steer');
  assert.equal(at('touch', { launched: true }), 'Hold a side to steer');
  assert.equal(at('tilt', { launched: true, steered: true }), 'Tap anywhere to BONK!');
  assert.equal(at('touch', { launched: true, glowing: true }), 'Hit the BONK! button');
  assert.equal(guidedPrompt(GUIDED[0], 'tilt', { launched: true, steered: false, glowing: false }), 'Tap anywhere to BONK!', 'a board without steering goes straight to bonk');
});

test('warm-up and puzzle copy names touch steering only in touch mode', () => {
  const touchWords = /hold (a|the left)|half|button/i;
  for (const l of GUIDED) for (const t of [...guidedCopy(l, 'tilt').goal, guidedCopy(l, 'tilt').hint]) assert.ok(!touchWords.test(t), `tilt copy "${t}"`);
  for (const l of LEVELS) assert.ok(!touchWords.test(l.hint), `puzzle hint "${l.hint}" fits both modes`);
  assert.match(guidedCopy(GUIDED[0], 'touch').goal[1], /BONK! button/);
  for (const l of GUIDED) assert.match(guidedCopy(l, 'touch').goal.join(' '), /BONK! button/, `${l.name} has touch wording`);
  for (const l of GUIDED) for (const t of [...l.touch?.goal ?? [], l.touch?.hint ?? '']) assert.ok(!/[—;]/.test(t));
});
