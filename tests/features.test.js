import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  W, H, DEFAULT_SETTINGS, newMatch, recordRound, roundNumber, openerFor, roundSeed, dateKey, dailySeed, THEMES,
  clampSettings, migrateSettings, createWorld, startTurn, stepTrace, tapArmed, placeGobblers, dailyRunAction, settleDailyExcept, DAILY_RUN, recordDaily, dailyShare, beginDaily, updateDaily, closeDaily, settleDaily, randomBases, rng, withBases,
} from '../src/logic.js';
import { dailySetup, effectiveSetup, boardFor, clampSetup } from '../src/rules.js';
import { existsSync } from 'node:fs';
import { terrainProps, rippleAt, cloudX, streakX, BANDS, TERRAIN, THEME_TERRAIN } from '../src/terrain.js';
import { TEAM_SHAPE, shakeOffset, tapLabelSpot, LOOKAHEAD, FORK, MAX_DPR } from '../src/render.js';
import { runAction, nearGobblers, shareGrid, SHARE_TILES, RUN_MODES, POWER, HOLE_REACH } from '../src/logic.js';
import { SETUP_RULES, PRESET_NOTES, TUTORIAL_COPY, outfitOption } from '../src/rules.js';
import { LEVELS, GUIDED } from '../src/campaign.js';
import { OUTFITS } from '../src/wardrobe.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a best-of-five match ends when one side takes three rounds', () => {
  let m = newMatch();
  assert.equal(roundNumber(m), 1);
  for (const w of ['player', 'enemy', 'player', 'enemy']) m = recordRound(m, w);
  assert.deepEqual([m.wins, m.winner, roundNumber(m)], [{ player: 2, enemy: 2 }, null, 5]);
  m = recordRound(m, 'enemy');
  assert.equal(m.winner, 'enemy');
  assert.equal(m.history.length, m.rounds);
  assert.equal(recordRound(m, 'player'), m, 'a finished match ignores extra rounds');
  let sweep = newMatch();
  for (let i = 0; i < sweep.toWin; i++) sweep = recordRound(sweep, 'player');
  assert.deepEqual([sweep.winner, sweep.history.length], ['player', 3]);
  assert.throws(() => recordRound(newMatch(), 'nobody'));
  assert.deepEqual(newMatch(), { wins: { player: 0, enemy: 0 }, history: [], winner: null, rounds: 5, toWin: 3 });
});

test('best of 3 and best of 7 need a majority of rounds, other counts fall back to 5', () => {
  for (const [rounds, toWin] of [[3, 2], [5, 3], [7, 4]]) {
    let m = newMatch(rounds);
    assert.equal(m.toWin, toWin);
    for (let i = 0; i < toWin - 1; i++) m = recordRound(recordRound(m, 'player'), 'enemy');
    assert.equal(m.winner, null);
    m = recordRound(m, 'enemy');
    assert.equal(m.winner, 'enemy');
    assert.equal(m.history.length, rounds);
  }
  assert.equal(newMatch(4).rounds, 5);
});

test('a seeded coin picks who opens the match, then the loser of each round opens the next', () => {
  let player = 0;
  for (let seed = 1; seed <= 1000; seed++) if (openerFor(newMatch(), seed) === 'player') player++;
  assert.ok(Math.abs(player / 1000 - 0.5) < 0.05, `match openers ${player} of 1000 by player`);
  assert.equal(openerFor(newMatch(), 7), openerFor(newMatch(), 7), 'deterministic');
  assert.equal(openerFor(recordRound(newMatch(), 'player'), 7), 'enemy');
  assert.equal(openerFor(recordRound(recordRound(newMatch(), 'player'), 'enemy'), 7), 'player');
});

test('rounds get distinct seeds', () => {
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

test('the daily board ignores personal setup so everyone gets the same layout', () => {
  const day = new Date(Date.UTC(2026, 10, 28, 8));
  assert.deepEqual(dailySetup(day), dailySetup(new Date(Date.UTC(2026, 10, 28, 22))));
  const mine = clampSetup({ holeCount: 2, baseCount: 8, theme: 'ice', rounds: 3, difficulty: 'hard' });
  assert.deepEqual(effectiveSetup('daily', mine, dailySetup(day)), effectiveSetup('daily', {}, dailySetup(day)));
  const seed = dailySeed(day);
  const a = createWorld(roundSeed(seed, 1), boardFor(dailySetup(day))).world;
  const b = createWorld(roundSeed(seed, 1), boardFor(effectiveSetup('daily', mine, dailySetup(day)))).world;
  assert.deepEqual(a, b);
  assert.equal(dailySetup(day).difficulty, 'medium');
  const themes = new Set();
  for (let d = 1; d <= 30; d++) themes.add(dailySetup(new Date(Date.UTC(2026, 0, d))).theme);
  assert.deepEqual([...themes].sort(), [...THEMES].sort(), 'the daily theme varies across a month');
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
  assert.deepEqual(Object.keys(THEME_TERRAIN).sort(), [...THEMES].sort());
  for (const t of THEMES) assert.deepEqual(Object.keys(THEME_TERRAIN[t]).sort(), Object.keys(TERRAIN).sort(), `${t} paints every layer`);
  for (const [x, y] of [['meadow', 'ice'], ['meadow', 'windy'], ['ice', 'windy']]) {
    for (const layer of ['bog', 'shore', 'meadowYou']) assert.notEqual(THEME_TERRAIN[x][layer], THEME_TERRAIN[y][layer], `${x} and ${y} differ on ${layer}`);
  }
  for (const r of a.ripples) assert.notEqual(streakX(r, 20, 1), streakX(r, -20, 1), 'streaks follow the wind direction');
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
  for (const file of ['index.html', 'manifest.webmanifest', 'src/main.js', 'src/render.js', 'src/logic.js', 'src/rules.js', 'src/campaign.js', 'src/wardrobe.js', 'src/terrain.js', 'src/styles.css', 'sw.js', 'package.json', 'README.md', 'DESIGN.md', 'HANDOFF.md']) {
    assert.doesNotMatch(read(file), /\bTracer\b(?! line)/, `${file} still names the game Tracer`);
    assert.doesNotMatch(read(file), /\u2014/, `${file} has an em dash`);
    assert.doesNotMatch(read(file), /Pass (&|&amp;|and) Play|pass-and-play/i, `${file} still says Pass & Play`);
    assert.doesNotMatch(read(file), /(?<!btn-)ghost/i, `${file} still mentions the removed ghost path`);
  }
  assert.match(read('index.html'), />Play with Friend</);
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
  assert.equal(dailyShare('2026-11-28', win), 'Wiggle Bonk Daily 2026-11-28\nBeat the bots 3-1 in 4 rounds\n13 bonks');
  assert.equal(dailyShare('2026-11-28', { result: 'lose', score: '0-3', rounds: 3, bonks: 1 }), 'Wiggle Bonk Daily 2026-11-28\nLost to the bots 0-3 in 3 rounds\n1 bonk');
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
  assert.match(sw, /ks\.filter\(\(k\) => k\.startsWith\('wiggle-bonk-'\) && k !== CACHE\)/, 'activate only clears old wiggle-bonk caches on the shared origin');
});

test('the TAP! sticker sits beside the line, clear of the path ahead, other blips, gobblers and the field edges', () => {
  const size = { w: 70, h: 34 };
  const b = { x: 180, y: 180, r: 24 };
  const up = -Math.PI / 2;
  const box = (s) => ({ left: s.x - 35, right: s.x + 35, top: s.y - 17, bottom: s.y + 17 });
  const near = (s, p, r) => { const q = box(s); return Math.hypot(p.x - Math.max(q.left, Math.min(p.x, q.right)), p.y - Math.max(q.top, Math.min(p.y, q.bottom))) < r; };
  const climbing = tapLabelSpot(b, { x: 180, y: 208 }, [], size, { heading: up });
  assert.ok(Math.abs(climbing.y - b.y) < Math.abs(climbing.x - b.x), 'a climbing line gets the sticker to its side');
  for (let d = 0; d <= LOOKAHEAD; d += 5) assert.ok(!near(climbing, { x: 180, y: 208 - d }, 6 + d * 0.3), 'never on the path ahead');
  const blocked = tapLabelSpot(b, { x: 180, y: 208 }, [], size, { heading: up, blips: [{ x: b.x + 70, y: b.y, r: 24 }] });
  assert.ok(blocked.x < b.x, 'steers away from the next blip');
  const holes = [{ x: 100, y: 180, r: 20 }];
  const both = tapLabelSpot(b, { x: 180, y: 208 }, holes, size, { heading: up, blips: [{ x: 260, y: 180, r: 24 }] });
  assert.ok(!near(both, holes[0], 26) && !near(both, { x: 260, y: 180 }, 24), 'clear of gobblers and blips together');
  for (const x of [26, 334]) {
    const s = tapLabelSpot({ x, y: 130, r: 24 }, { x, y: 158 }, [], size, { heading: up });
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

test('card art stays inside its rounded card, Dodge has its own card and the desktop frame matches the field aspect', () => {
  const html = read('index.html');
  const avoid = html.slice(html.indexOf('art-avoid'), html.indexOf('</svg>', html.indexOf('art-avoid')));
  assert.match(avoid, /<clipPath id="avoid-clip"><rect x="10" y="10" width="280" height="180" rx="24"\/>/);
  assert.match(avoid, /<g clip-path="url\(#avoid-clip\)" opacity="\.4"><rect x="10"[^>]*\/><rect x="284"[^>]*\/><\/g>/, 'soft edge lines stay inside the rounded card');
  assert.equal((html.match(/class="card tut-card"/g) ?? []).length, 7);
  assert.match(html, /art-dodge/);
  assert.match(read('src/styles.css'), /width: calc\(\(100dvh - 56px\) \* 360 \/ 760 \+ 8px\)/);
});

test('an in-progress daily run resumes in its own tab, stays put for another live tab and expires on later days', () => {
  const run = { date: '2026-11-28', owner: 'a', beat: 10_000, match: { wins: { player: 1, enemy: 0 } } };
  const at = (now, me, today = '2026-11-28') => dailyRunAction(run, { now, me, today });
  assert.equal(at(11_000, 'a'), 'resume', 'the same tab after a reload');
  assert.equal(at(11_000, 'b'), 'busy', 'another tab with a fresh heartbeat');
  assert.equal(at(10_000 + DAILY_RUN.staleMs + 1, 'b'), 'resume', 'a killed app resumes once its heartbeat is stale');
  assert.equal(at(11_000, 'b', '2026-11-29'), 'expire');
  assert.equal(dailyRunAction(null, { now: 0, me: 'a', today: 'x' }), 'none');
  assert.equal(dailyRunAction({ date: 3 }, { now: 0, me: 'a', today: 'x' }), 'none');
  const store = { '2026-11-28': { status: 'playing', result: 'lose' }, '2026-11-27': { status: 'playing', result: 'lose' } };
  const settled = settleDailyExcept(store, '2026-11-28');
  assert.deepEqual([settled['2026-11-28'].status, settled['2026-11-27'].status], ['playing', 'abandoned']);
  assert.equal(settleDailyExcept(store, null)['2026-11-28'].status, 'abandoned');
});

test('any saved match resumes after a reload: daily keeps its rules, others resume unless a live tab owns them', () => {
  const ctx = (now, me) => ({ now, me, today: '2026-11-29' });
  const round = { seed: 7, turnCount: 3, turnSide: 'player', world: null };
  const ai = { mode: 'ai', owner: 'a', beat: 10_000, match: newMatch(5), setup: {}, matchSeed: 42, round };
  assert.deepEqual(RUN_MODES, ['ai', 'pvp', 'daily']);
  assert.equal(runAction(ai, ctx(11_000, 'a')), 'resume');
  assert.equal(runAction(ai, ctx(11_000, 'b')), 'busy', 'one tab owns a match at a time');
  assert.equal(runAction(ai, ctx(10_000 + DAILY_RUN.staleMs + 1, 'b')), 'resume');
  assert.equal(runAction({ ...ai, mode: 'pvp', date: '2020-01-01' }, ctx(11_000, 'a')), 'resume', 'only daily runs expire with the date');
  const daily = { date: '2026-11-28', owner: 'a', beat: 10_000, match: newMatch(5), setup: {}, matchSeed: 1, round };
  assert.equal(runAction(daily, ctx(11_000, 'a')), 'expire', 'a run without a mode is a daily run');
  assert.equal(runAction({ ...daily, date: '2026-11-29' }, ctx(11_000, 'a')), dailyRunAction({ ...daily, date: '2026-11-29' }, ctx(11_000, 'a')));
  for (const junk of [null, 'x', { mode: 'ai' }]) assert.equal(runAction(junk, ctx(0, 'a')), 'none');
  for (const broken of [{ ...ai, round: undefined }, { ...ai, setup: null }, { ...ai, matchSeed: 'x' }, { ...ai, round: { ...round, turnSide: 'nobody' } }, { ...ai, match: { wins: {} } }, { ...ai, mode: 'campaign' }, { ...ai, round: { ...round, world: { bases: {} } } }]) {
    assert.equal(runAction(broken, ctx(11_000, 'a')), 'invalid', `a malformed run is dropped ${JSON.stringify(broken).slice(0, 80)}`);
  }
});

test('near-gobbler cue: only gobblers within the margin of a tip, never the one a shield is passing through', () => {
  const world = { ...createWorld(5, { holeCount: 0, baseCount: 1 }).world, holes: [{ x: 180, y: 400, r: 14 }, { x: 40, y: 300, r: 14 }] };
  const turn = { ...startTurn(withBases(world, 'player', [{ x: 180, y: 600, r: 24, alive: true }]), 'player', 0) };
  const at = (y, extra = {}) => ({ ...turn, ...extra, points: [{ x: 180, y }] });
  assert.deepEqual(nearGobblers(world, at(560), 16), []);
  assert.deepEqual(nearGobblers(world, at(400 + 14 + HOLE_REACH + 15), 16), [0]);
  assert.deepEqual(nearGobblers(world, at(430, { phased: 0 }), 16), [], 'a shielded pass is not a warning');
  assert.deepEqual(nearGobblers(world, at(430, { phase: 'done' }), 16), []);
  assert.deepEqual(nearGobblers(world, null, 16), []);
});

test('the daily share grid has one row per round with a burst per bonked blip', () => {
  const log = [{ won: true, bonks: 4 }, { won: false, bonks: 1 }, { won: true, bonks: 9 }];
  assert.deepEqual(shareGrid(log, 4), ['🟩💥💥💥💥', '🟥💥⬜⬜⬜', '🟩💥💥💥💥']);
  assert.deepEqual(shareGrid([], 4), []);
  assert.deepEqual(shareGrid('junk', 4), []);
  const text = dailyShare('2026-11-29', { result: 'win', score: '3-1', rounds: 4, bonks: 12, blips: 4, log: [...log, { won: true, bonks: 4 }] });
  assert.equal(text.split('\n').length, 6);
  assert.equal(text.split('\n')[0], 'Wiggle Bonk Daily 2026-11-29');
  assert.ok(!/[—;]/.test(text) && !/\w: /.test(text));
  assert.equal(Object.keys(SHARE_TILES).length, 4);
});

test('new settings: reduce motion follows the system until chosen, colour look and guided warm-up are validated', () => {
  assert.equal(clampSettings({}).reduceMotion, null);
  assert.equal(clampSettings({ reduceMotion: true }).reduceMotion, true);
  assert.equal(clampSettings({ reduceMotion: 'yes' }).reduceMotion, null);
  assert.equal(clampSettings({ palette: 'safe' }).palette, 'safe');
  assert.equal(clampSettings({ palette: 'neon' }).palette, 'standard');
  assert.equal(clampSettings({}).guided, false);
  assert.equal(clampSettings({ guided: true }).guided, true);
});

test('save migration: an old tutorial flag skips the warm-up, an explicit warm-up flag wins, and the flag is dropped', () => {
  assert.equal(clampSettings(migrateSettings({ tutorialSeen: true })).guided, true);
  assert.equal(clampSettings(migrateSettings({ tutorialSeen: true, guided: false })).guided, false);
  assert.equal(clampSettings(migrateSettings({ tutorialSeen: false })).guided, false);
  assert.equal('tutorialSeen' in clampSettings(migrateSettings({ tutorialSeen: true })), false);
  assert.deepEqual(migrateSettings('junk'), {});
});

test('the split badge fork stays clear of its hexagon edge at the largest sway', () => {
  const r = POWER.r;
  const inradius = r * Math.cos(Math.PI / 6);
  const k = r * FORK.scale;
  for (const pts of FORK.lines) {
    for (const [x, y] of pts) {
      const reach = Math.hypot(x * k, y * k) + FORK.width / 2;
      assert.ok(reach <= inradius - 3.5 / 2 - 1.5, `fork point reaches ${reach.toFixed(2)} of ${inradius.toFixed(2)}`);
    }
  }
});

test('the canvas pixel ratio is capped', () => {
  assert.equal(MAX_DPR, 2);
});

test('player-facing text has no em dashes, semicolons or colons inside sentences', () => {
  const html = read('index.html');
  const visible = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, (m) => m.replace(/<[^>]+>/g, ' '))
    .replace(/<span class="tally-colon"[^>]*>:<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ');
  const labels = [...html.matchAll(/(?:aria-label|title|content)="([^"]*)"/g)].map((m) => m[1]).filter((v) => !/^(width|#)/.test(v));
  const sources = [visible, ...labels, ...LEVELS.flatMap((l) => [l.name, l.hint]), ...GUIDED.flatMap((l) => [l.name, l.hint, ...l.goal, ...(l.touch ? [l.touch.hint, ...l.touch.goal] : [])]), ...Object.values(TUTORIAL_COPY).flatMap(Object.values), ...Object.values(PRESET_NOTES),
    ...OUTFITS.flatMap((o) => Object.values(outfitOption(o, { stars: 0, wins: 0 })).filter((v) => typeof v === 'string'))];
  for (const [key, rule] of Object.entries(SETUP_RULES)) for (const draft of [{ holeCount: 0, powerUps: false }, { holeCount: 0, powerUps: true }, { holeCount: 3, powerUps: true, gobblerMove: 'off' }]) { const why = rule.needs(clampSetup(draft)); if (why) sources.push(why); }
  const main = read('src/main.js');
  for (const m of main.matchAll(/(?:toast|flash|textContent = )\(?\s*(['`])((?:(?!\1).)+)\1/g)) sources.push(m[2]);
  for (const text of sources) {
    assert.ok(!/\u2014/.test(text), `em dash in "${text}"`);
    assert.ok(!/;/.test(text), `semicolon in "${text}"`);
    assert.ok(!/[A-Za-z0-9)]: +[A-Za-z]/.test(text), `colon inside a sentence in "${text}"`);
  }
});
