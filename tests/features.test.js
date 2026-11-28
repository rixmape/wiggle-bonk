import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  W, H, MATCH, DAILY, DEFAULT_SETTINGS, BOARD_KEYS, newMatch, recordRound, roundNumber, firstSide, roundSeed, dateKey, dailySeed,
  pathLength, pathUntil, clampSettings, createWorld, startTurn, stepTrace, tapArmed, placeGobblers, recordDaily, dailyShare, beginDaily, updateDaily, closeDaily, settleDaily, randomBases, rng, withBases,
} from '../src/logic.js';
import { existsSync } from 'node:fs';
import { terrainProps, rippleAt, cloudX, BANDS, TERRAIN } from '../src/terrain.js';
import { TEAM_SHAPE, shakeOffset, tapLabelSpot } from '../src/render.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a best-of-five match ends when one side takes three rounds', () => {
  let m = newMatch();
  assert.equal(roundNumber(m), 1);
  for (const w of ['player', 'enemy', 'player', 'enemy']) m = recordRound(m, w);
  assert.deepEqual([m.wins, m.winner, roundNumber(m)], [{ player: 2, enemy: 2 }, null, 5]);
  m = recordRound(m, 'enemy');
  assert.equal(m.winner, 'enemy');
  assert.equal(m.history.length, MATCH.rounds);
  assert.equal(recordRound(m, 'player'), m, 'a finished match ignores extra rounds');
  let sweep = newMatch();
  for (let i = 0; i < MATCH.toWin; i++) sweep = recordRound(sweep, 'player');
  assert.deepEqual([sweep.winner, sweep.history.length], ['player', 3]);
  assert.throws(() => recordRound(newMatch(), 'nobody'));
  assert.deepEqual(newMatch(), { wins: { player: 0, enemy: 0 }, history: [], winner: null });
});

test('rounds alternate who launches first and get distinct seeds', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(firstSide), ['player', 'enemy', 'player', 'enemy', 'player']);
  const seeds = [1, 2, 3, 4, 5].map((r) => roundSeed(77, r));
  assert.equal(seeds[0], 77);
  assert.equal(new Set(seeds).size, 5);
  assert.deepEqual(seeds, [1, 2, 3, 4, 5].map((r) => roundSeed(77, r)));
});

test('the daily seed depends only on the UTC calendar date', () => {
  const morning = new Date(Date.UTC(2026, 10, 28, 0, 0, 1));
  const night = new Date(Date.UTC(2026, 10, 28, 23, 59, 59));
  assert.equal(dateKey(morning), '2026-11-28');
  assert.equal(dailySeed(morning), dailySeed(night));
  assert.notEqual(dailySeed(morning), dailySeed(new Date(Date.UTC(2026, 10, 29, 0, 0, 1))));
  assert.equal(dateKey(new Date('2027-01-05T23:30:00-05:00')), '2027-01-06', 'a New York evening already counts as the next UTC day');
  const keys = new Set();
  for (let d = 1; d <= 365; d++) keys.add(dailySeed(new Date(Date.UTC(2026, 0, d, 9))));
  assert.equal(keys.size, 365, 'every day of a year gets its own board');
});

test('the daily board ignores personal settings so everyone gets the same layout', () => {
  assert.deepEqual(Object.keys(DAILY.board).sort(), [...BOARD_KEYS].sort());
  for (const k of BOARD_KEYS) assert.equal(DAILY.board[k], DEFAULT_SETTINGS[k]);
  const seed = dailySeed(new Date(Date.UTC(2026, 10, 28, 8)));
  const a = createWorld(roundSeed(seed, 1), { ...DAILY.board }).world;
  const b = createWorld(roundSeed(seed, 1), { ...clampSettings({ holeCount: 2, baseCount: 8 }), ...DAILY.board }).world;
  assert.deepEqual(a, b);
  assert.equal(DAILY.difficulty, 'medium');
});

test('ghost paths replay a prefix of the last tracer by travelled distance', () => {
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }];
  assert.equal(pathLength(pts), 20);
  assert.deepEqual(pathUntil(pts, 0), [{ x: 0, y: 0 }]);
  assert.deepEqual(pathUntil(pts, 15), [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 5, y: 10 }]);
  assert.deepEqual(pathUntil(pts, 99), pts);
  assert.deepEqual(pathUntil([], 5), []);
  const world = { holes: [], baseR: 24, baseCount: 1, bases: { enemy: [], player: [{ x: 180, y: 600, r: 24, alive: true }] } };
  let turn = startTurn(world, 'player', 0);
  for (let i = 0; i < 60; i++) turn = stepTrace(world, turn, 1 / 60, 0.4);
  assert.ok(Math.abs(pathLength(turn.points) - turn.travelled) < 1e-6, 'path length matches the travelled distance');
});

test('the tap guide setting defaults on and survives garbage', () => {
  assert.equal(DEFAULT_SETTINGS.tapGuide, true);
  assert.equal(clampSettings({}).tapGuide, true);
  assert.equal(clampSettings({ tapGuide: false }).tapGuide, false);
  assert.equal(clampSettings({ tapGuide: 'no' }).tapGuide, true);
});

test('playfield scenery is deterministic, stays in bounds and keeps its bands in zone order', () => {
  const a = terrainProps();
  assert.deepEqual(a, terrainProps());
  assert.notDeepEqual(a, terrainProps(1));
  for (const list of [a.tufts, a.flowers, a.pebbles, a.pads, a.ripples]) {
    assert.ok(list.length > 0);
    for (const p of list) assert.ok(p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H, JSON.stringify(p));
  }
  for (const p of a.pads) assert.ok(p.y > BANDS.holes.top && p.y < BANDS.holes.bottom, 'lily pads float in the bog');
  assert.ok(BANDS.enemy.bottom < BANDS.holes.top && BANDS.holes.bottom < BANDS.player.top);
  for (const r of a.ripples) {
    assert.deepEqual(rippleAt(r, 0), rippleAt(r, 4.5 * 3), 'ripples loop');
    assert.ok(rippleAt(r, 1.7).alpha <= 0.16);
  }
  for (const cl of a.clouds) for (const t of [0, 13, 999]) assert.ok(cloudX(cl, t) >= -150 && cloudX(cl, t) <= W + 150);
  assert.ok(Object.values(TERRAIN).every((c) => /^#[0-9a-f]{6}$/.test(c)));
});

test('each team has its own body shape and topper, not only its own colour', () => {
  assert.notEqual(TEAM_SHAPE.player, TEAM_SHAPE.enemy);
  const html = read('index.html');
  const symbol = (id) => html.slice(html.indexOf(`<symbol id="${id}"`), html.indexOf('</symbol>', html.indexOf(`<symbol id="${id}"`)));
  assert.match(symbol('blip-mint'), /class="body-round"/);
  assert.match(symbol('blip-melon'), /<rect class="body-square"/);
  assert.doesNotMatch(symbol('blip-melon'), /body-round/);
  assert.match(read('src/styles.css'), /\.dot-melon \{ border-radius: 5px; \}/);
});

test('screen shake is light, deterministic and zero when idle', () => {
  assert.deepEqual(shakeOffset(0, 3), { x: 0, y: 0 });
  assert.deepEqual(shakeOffset(1, 0.25), shakeOffset(1, 0.25));
  for (let t = 0; t < 1; t += 0.01) {
    const o = shakeOffset(1, t);
    assert.ok(Math.abs(o.x) <= 5 && Math.abs(o.y) <= 4);
  }
});

test('the app is named Wiggle Bonk everywhere and every path is base-relative', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual([manifest.name, manifest.short_name, manifest.orientation, manifest.start_url, manifest.scope], ['Wiggle Bonk', 'Wiggle Bonk', 'portrait', './', './']);
  const html = read('index.html');
  assert.match(html, /<title>Wiggle Bonk<\/title>/);
  assert.match(read('icon.svg'), /<title>Wiggle Bonk<\/title>/);
  for (const m of html.matchAll(/\s(?:href|src)="([^"#][^"]*)"/g)) assert.ok(!m[1].startsWith('/'), `absolute path ${m[1]}`);
  for (const icon of manifest.icons) assert.ok(!icon.src.startsWith('/'));
  assert.match(read('src/main.js'), /register\('\.\/sw\.js'\)/);
  for (const file of ['index.html', 'manifest.webmanifest', 'src/main.js', 'src/render.js', 'src/logic.js', 'sw.js', 'package.json', 'README.md', 'DESIGN.md']) {
    assert.doesNotMatch(read(file), /\bTracer\b(?! line)/, `${file} still names the game Tracer`);
    assert.doesNotMatch(read(file), /\u2014/, `${file} has an em dash`);
  }
});

test('a tracer cannot be tapped until it has travelled and left its own half', () => {
  const world = { holes: [], baseR: 24, baseCount: 1, bases: { enemy: [{ x: 180, y: 160, r: 24, alive: true }], player: [{ x: 180, y: 600, r: 24, alive: true }] } };
  for (const side of ['player', 'enemy']) {
    let turn = startTurn(world, side, 0);
    assert.equal(tapArmed(turn), false);
    let armedAt = null;
    for (let f = 0; f < 600 && turn.phase === 'trace'; f++) {
      turn = stepTrace(world, turn, 1 / 60, 0);
      if (armedAt === null && tapArmed(turn)) armedAt = turn.points.at(-1);
    }
    assert.ok(armedAt, `${side} arms eventually`);
    assert.ok(side === 'player' ? armedAt.y < H / 2 : armedAt.y > H / 2);
  }
  assert.equal(tapArmed(null), false);
});

test('gobblers planted after placement guard both teams lanes within the budget', () => {
  let playerGuarded = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { world: w0 } = createWorld(seed);
    const world = withBases(w0, 'player', randomBases(rng(seed + 100), 'player', 4, w0.baseR));
    const a = placeGobblers(world, seed);
    assert.deepEqual(a, placeGobblers(world, seed), 'deterministic');
    assert.equal(a.world.holes.length, 7);
    const lanes = [...world.bases.enemy, ...world.bases.player].map((b) => b.x);
    const guarded = lanes.filter((x) => a.world.holes.some((h) => Math.abs(h.x - x) < 4)).length;
    const distinct = new Set(lanes.map((x) => Math.round(x / 4))).size;
    assert.ok(guarded >= Math.min(7, distinct) - 1, `seed ${seed}: ${guarded} of ${lanes.length} lanes guarded`);
    for (const side of ['enemy', 'player']) {
      const mine = world.bases[side].filter((b) => a.world.holes.some((h) => Math.abs(h.x - b.x) < 4)).length;
      assert.ok(mine >= 2, `seed ${seed}: only ${mine} ${side} lanes guarded`);
      if (side === 'player') playerGuarded += mine;
    }
    for (let i = 0; i < a.world.holes.length; i++) for (let j = i + 1; j < a.world.holes.length; j++) {
      const [p, q] = [a.world.holes[i], a.world.holes[j]];
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= p.r + q.r);
    }
  }
  assert.ok(playerGuarded / 240 > 0.7, `player lanes guarded ${playerGuarded} of 240`);
  const { world } = createWorld(1, { holeCount: 2 });
  assert.equal(placeGobblers(withBases(world, 'player', randomBases(rng(1), 'player', 4, 24)), 1, { holeCount: 2 }).world.holes.length, 2);
  assert.equal(placeGobblers(world, 1, { holeCount: 0 }).world.holes.length, 0);
});

test('only the first daily attempt is scored and the share line is accurate', () => {
  const win = { result: 'win', score: '3-1', rounds: 4, bonks: 13 };
  const s1 = recordDaily({}, '2026-11-28', win);
  const s2 = recordDaily(s1, '2026-11-28', { result: 'lose', score: '0-3', rounds: 3, bonks: 2 });
  assert.equal(s2, s1);
  assert.deepEqual(recordDaily('junk', '2026-11-29', win), { '2026-11-29': win });
  assert.equal(dailyShare('2026-11-28', win), 'Wiggle Bonk Daily 2026-11-28: beat the bots 3-1 in 4 rounds with 13 bonks.');
  assert.equal(dailyShare('2026-11-28', { result: 'lose', score: '0-3', rounds: 3, bonks: 1 }), 'Wiggle Bonk Daily 2026-11-28: lost to the bots 0-3 in 3 rounds with 1 bonk.');
});

test('the tracer-stub folder redirects old installs and retires their service worker', () => {
  assert.ok(existsSync(new URL('../tracer-stub/index.html', import.meta.url)));
  const html = read('tracer-stub/index.html');
  assert.match(html, /url=\.\.\/wiggle-bonk\//);
  assert.match(html, /endsWith\('\/tracer\/'\)/, 'only the old /tracer/ registration is removed');
  assert.match(html, /startsWith\('tracer-'\)/, 'only tracer-* caches are deleted');
  assert.doesNotMatch(html + read('tracer-stub/sw.js'), /keys\(\)\)?\.map\(\(k\) => caches\.delete/, 'never deletes every cache');
  assert.match(html, /location\.replace\('\.\.\/wiggle-bonk\/'\)/);
  const sw = read('tracer-stub/sw.js');
  assert.match(sw, /registration\.unregister\(\)/);
  assert.match(sw, /filter\(\(k\) => k\.startsWith\('tracer-'\)\)/);
  assert.match(sw, /skipWaiting/);
  assert.doesNotMatch(html + sw, /\u2014/);
});

test('the service worker caches only good http responses and falls back after a timeout', () => {
  const sw = read('sw.js');
  assert.match(sw, /response\.ok/);
  assert.match(sw, /\^https\?:/);
  assert.match(sw, /cache: 'reload'/);
  assert.match(sw, /NETWORK_TIMEOUT_MS = 3000/);
  assert.match(sw, /catch \{\}/);
});

test('the TAP! sticker sits away from the approach, clear of gobblers and inside the field', () => {
  const size = { w: 70, h: 34 };
  const b = { x: 180, y: 180, r: 24 };
  const fromBelow = tapLabelSpot(b, { x: 180, y: 208 }, [], size);
  assert.ok(fromBelow.y < b.y, 'approach from below puts the sticker above');
  const fromLeft = tapLabelSpot(b, { x: 154, y: 190 }, [], size);
  assert.ok(fromLeft.x > b.x, 'approach from the left puts it to the right');
  const holes = [{ x: 180, y: 112, r: 20 }];
  const spot = tapLabelSpot(b, { x: 180, y: 208 }, holes, size);
  const nx = Math.max(spot.x - 35, Math.min(180, spot.x + 35)), ny = Math.max(spot.y - 17, Math.min(112, spot.y + 17));
  assert.ok(Math.hypot(nx - 180, ny - 112) >= 26, 'steers clear of the gobbler');
  for (const x of [26, 334]) {
    const s = tapLabelSpot({ x, y: 130, r: 24 }, { x, y: 158 }, [], size);
    assert.ok(s.x - 35 >= 2 && s.x + 35 <= W - 2 && s.y - 17 >= 72, `inside the field at x=${x}`);
  }
});

test('a daily run is scored from the first moment and abandoning it counts as a loss', () => {
  const day = '2026-11-28';
  const a = beginDaily({}, day);
  assert.equal(a.scored, true);
  assert.equal(a.store[day].status, 'playing');
  const b = beginDaily(a.store, day);
  assert.deepEqual([b.scored, b.store], [false, a.store], 'second start is practice');
  const mid = updateDaily(a.store, day, { score: '1-0', rounds: 1, bonks: 4 });
  assert.equal(mid[day].score, '1-0');
  const quit = closeDaily(mid, day);
  assert.deepEqual([quit[day].status, quit[day].result, quit[day].score], ['abandoned', 'lose', '1-0']);
  assert.equal(closeDaily(quit, day, { result: 'win', score: '3-1', rounds: 4, bonks: 9 }), quit, 'first entry stays');
  assert.equal(updateDaily(quit, day, { score: '2-0' }), quit);
  const done = closeDaily(mid, day, { result: 'win', score: '3-1', rounds: 4, bonks: 9 });
  assert.equal(done[day].status, 'done');
  const reloaded = settleDaily({ [day]: { ...mid[day] }, '2026-11-27': done[day] });
  assert.deepEqual([reloaded[day].status, reloaded[day].result, reloaded['2026-11-27'].status], ['abandoned', 'lose', 'done']);
  assert.deepEqual(settleDaily('junk'), {});
});

test('tutorial art stays inside its rounded card and the desktop frame matches the field aspect', () => {
  const html = read('index.html');
  const avoid = html.slice(html.indexOf('art-avoid'), html.indexOf('</svg>', html.indexOf('art-avoid')));
  assert.match(avoid, /<clipPath id="avoid-clip"><rect x="10" y="10" width="280" height="180" rx="24"\/>/);
  assert.match(avoid, /<g clip-path="url\(#avoid-clip\)"><rect x="10"[^>]*\/><rect x="276"[^>]*\/><\/g>/);
  assert.match(read('src/styles.css'), /width: calc\(\(100dvh - 56px\) \* 360 \/ 760 \+ 8px\)/);
});
