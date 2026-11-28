/** Headless Chrome checks over CDP: matches, tutorial, settings, placement, tap hit and miss, ghost, daily board, shake, pass-and-play, layout at every viewport. */
import { launchChrome, sleep } from './cdp.mjs';
import { fresh, state, snap, setSettings, placeByHand, pickLauncher, steerUntilTouching, toScreen, layoutIssues, setViewport, waitArmed, VIEWPORTS } from './flows.mjs';
import { createWorld, placeGobblers, dailySeed, dateKey, roundSeed, DAILY } from '../src/logic.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:8080/';
const seeds = (process.argv[3] ?? '1,2,3').split(',').map(Number);
const c = await launchChrome();
const seen = { tutorialSeen: true, calibrated: true, sound: false, vibration: false };
let failed = 0;

async function check(name, fn) {
  try {
    const detail = await fn();
    console.log(`PASS ${name}${detail ? ` ${detail}` : ''}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const waitState = (s, timeout) => c.waitFor(`document.body.dataset.state === ${JSON.stringify(s)}`, timeout);
const drawn = () => c.evaluate('window.wiggleBonk.drawn()');
const text = (id) => c.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
async function readyFor(query, stored) {
  await fresh(c, base, query, stored);
  await c.click('#play-ai');
  await waitState('place');
  await c.click('#shuffle-btn');
  await c.click('#ready-btn');
  await waitState('select');
}

try {
  for (const seed of seeds) {
    await check(`demo best-of-five match seed=${seed}`, async () => {
      await c.navigate(`${base}?demo&speed=60&seed=${seed}`);
      await c.waitFor('document.body.dataset.result', 240000);
      const d = await c.evaluate('({ ...document.body.dataset })');
      const { match } = await snap(c);
      expect(d.result === 'win' || d.result === 'lose', `result ${d.result}`);
      expect(d.state === 'over', `state ${d.state}`);
      const wins = [match.wins.player, match.wins.enemy];
      expect(Math.max(...wins) === 3 && Math.min(...wins) <= 2 && match.history.length === wins[0] + wins[1], `score ${wins}`);
      expect(await c.evaluate("document.querySelectorAll('#rain i').length") === 36 && !(await c.evaluate("document.getElementById('rain').hidden")), 'confetti rains on the win screen');
      expect(await c.evaluate("document.getElementById('hud').hidden"), 'hud steps aside for the win screen');
    expect(await text('over-you-name') === 'Bot A' && await text('over-them-name') === 'Bot B', 'tally sides carry names');
    const winnerIcon = await c.evaluate("document.querySelector('#over-blip use').getAttribute('href')");
    expect(winnerIcon === (match.winner === 'player' ? '#blip-mint' : '#blip-melon'), `winner badge ${winnerIcon}`);
    expect(await c.evaluate("document.getElementById('share-btn').hidden"), 'share only for the daily board');
      return `score=${d.score} rounds=${match.history.length}`;
    });
  }

  await check('tutorial on first launch, then calibration offer, then menu', async () => {
    await fresh(c, base, '?seed=4');
    expect(await state(c) === 'tutorial', `first state ${await state(c)}`);
    for (let i = 1; i < 5; i++) {
      await c.click('#tut-next');
      await c.waitFor(`document.body.dataset.tutorialStep === "${i}"`);
    }
    await c.waitFor('document.getElementById("tut-next").textContent.includes("play")');
    await c.click('#tut-prev');
    await c.waitFor('document.body.dataset.tutorialStep === "3"');
    await c.click('#tut-next');
    await c.click('#tut-next');
    await waitState('calibrate');
    await c.waitFor('document.getElementById("calib-set").textContent === "Got it"', 4000);
    await c.click('#calib-set');
    await waitState('menu');
    await c.navigate(`${base}?seed=4`);
    await waitState('menu');
    await c.click('#open-tutorial');
    await waitState('tutorial');
    expect(await c.evaluate('document.body.dataset.tutorialStep') === '0', 'tutorial restarts at step 1');
    await c.click('#tut-skip');
    await waitState('menu');
  });

  await check('settings persist across reloads and garbage storage falls back to defaults', async () => {
    await fresh(c, base, '?seed=4', seen);
    await c.click('#open-settings');
    await waitState('settings');
    expect(await c.evaluate("document.getElementById('settings-form').elements.tapGuide.checked"), 'tap guide defaults on');
    await setSettings(c, { holeCount: 0, baseCount: 3, baseSize: 99, difficulty: 'hard', vibration: false, tiltSensitivity: 1.7, tapGuide: false });
    await c.click('#close-settings');
    await c.navigate(`${base}?seed=4`);
    await waitState('menu');
    const stored = await c.evaluate('JSON.parse(localStorage.getItem("wiggle-bonk.settings.v1"))');
    expect(stored.holeCount === 0 && stored.baseCount === 3 && stored.baseSize === 34 && stored.difficulty === 'hard' && stored.tiltSensitivity === 1.7 && stored.tapGuide === false, JSON.stringify(stored));
    expect(await c.evaluate('document.getElementById("diff-chip").textContent') === 'Hard', 'menu chip shows difficulty');
    await c.click('#open-settings');
    const form = await c.evaluate('(() => { const f = document.getElementById("settings-form").elements; return [f.holeCount.value, f.baseCount.value, f.difficulty.value, f.vibration.checked, f.tapGuide.checked]; })()');
    expect(JSON.stringify(form) === JSON.stringify(['0', '3', 'hard', false, false]), `form ${form}`);
    await c.evaluate('localStorage.setItem("wiggle-bonk.settings.v1", "{not json"); true');
    await c.navigate(`${base}?seed=4`);
    expect(await state(c) === 'tutorial', 'garbage storage resets to first-run defaults');
  });

  await check('manual placement: add, remove, reject overlap, ready', async () => {
    await fresh(c, base, '?seed=8', { ...seen, baseCount: 3, holeCount: 0, difficulty: 'easy' });
    await c.click('#play-ai');
    await waitState('place');
    expect(await c.evaluate('document.getElementById("ready-btn").disabled'), 'ready disabled before placing');
    expect((await snap(c)).world.holes.length === 0, 'this board has no gobblers to begin with');
    await placeByHand(c);
    let s = await snap(c);
    expect(s.place.bases.length === 3, `placed ${s.place.bases.length}`);
    const [a, b] = s.place.bases;
    const qa = await toScreen(c, a);
    await c.tapAt(qa.x, qa.y);
    s = await snap(c);
    expect(s.place.bases.length === 2, 'tapping a blip picks it up');
    await c.tapAt(qa.x, qa.y);
    s = await snap(c);
    expect(s.place.bases.length === 3, 'tapping empty ground plants a blip');
    const before = JSON.stringify(s.place.bases);
    const from = await toScreen(c, s.place.bases[2]);
    const onto = await toScreen(c, b);
    await c.drag(from, onto);
    s = await snap(c);
    expect(JSON.stringify(s.place.bases) === before, 'drag onto another blip is rejected');
    await c.drag(from, { x: from.x, y: from.y + 30 });
    s = await snap(c);
    expect(JSON.stringify(s.place.bases) !== before, 'drag to free ground moves the blip');
    await c.click('#ready-btn');
    await waitState('select');
  });

  await check('tap with nothing under the tip is a miss', async () => {
    await pickLauncher(c);
    await waitState('aim');
    await waitArmed(c);
    await c.tapAt(195, 420);
    await c.waitFor('document.body.dataset.outcome === "tap"');
    expect(await state(c) === 'resolve', 'turn resolves');
    await waitState('ai', 4000);
    await waitState('select', 20000);
  });

  await check('the last tracer path comes back as a faint ghost on the next turn', async () => {
    let s = await snap(c);
    expect(s.ghost && s.ghost.side === 'player' && s.ghost.length > 20, `ghost ${JSON.stringify(s.ghost)}`);
    await sleep(80);
    expect((await drawn()).ghost, 'ghost drawn while picking a launcher');
    await pickLauncher(c);
    await waitState('aim');
    await sleep(200);
    s = await snap(c);
    expect(s.ghost && s.turn.travelled > 0 && (await drawn()).ghost, 'ghost replays alongside the live tracer');
    await c.tapAt(195, 420);
    await waitState('select', 20000);
  });

  await check('tap while the tip touches an enemy blip destroys it', async () => {
    const before = (await snap(c)).world.bases.enemy.filter((b) => b.alive).length;
    await pickLauncher(c);
    await waitState('aim');
    const touching = await steerUntilTouching(c);
    expect(touching, 'steered onto an enemy blip');
    await sleep(40);
    const guide = { prompt: await text('prompt-text'), ...(await drawn()) };
    expect(guide.prompt === 'TAP NOW!' && guide.labels === 1 && guide.rings === 1, `tap guide shows by default: ${JSON.stringify(guide)}`);
    await c.tapAt(195, 420);
    await c.waitFor('document.body.dataset.outcome === "hit"');
    const after = (await snap(c)).world.bases.enemy.filter((b) => b.alive).length;
    expect(after === before - 1, `enemy blips ${before} -> ${after}`);
    return `enemy blips ${before} -> ${after}`;
  });

  await check('pass-and-play hands off between placements and turns, flipping for player 2', async () => {
    await fresh(c, base, '?seed=5', seen);
    await c.click('#play-pvp');
    await waitState('place');
    expect((await snap(c)).world.bases.enemy.length === 0, 'player 2 places by hand');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('handoff');
    expect((await c.evaluate('document.getElementById("handoff-title").textContent')).includes('Player 2'), 'handoff names player 2');
    await c.click('#handoff-go');
    await waitState('place');
    let s = await snap(c);
    expect(s.flip && s.place.side === 'enemy', 'player 2 places on a flipped view');
    await sleep(80);
    expect((await drawn()).bases.player === 0, 'player 1 blips stay hidden while player 2 plants');
    await c.press('Escape');
    await waitState('paused');
    await sleep(80);
    expect((await drawn()).bases.player === 0, 'still hidden under the pause sheet');
    await c.click('#resume-btn');
    await waitState('place');
    await placeByHand(c, 'enemy');
    s = await snap(c);
    expect(s.place.bases.length === s.world.baseCount && s.place.bases.every((b) => b.y < 260), 'player 2 taps land in their own zone');
    await c.click('#ready-btn');
    await waitState('handoff');
    await c.click('#handoff-go');
    await waitState('select');
    expect(!(await snap(c)).flip, 'player 1 sees an unflipped view');
    await pickLauncher(c);
    await waitState('aim');
    await waitArmed(c);
    await c.press(' ');
    await waitState('handoff', 4000);
    expect((await c.evaluate('document.getElementById("handoff-title").textContent')).includes('Player 2'), 'turn handoff names player 2');
    await c.click('#handoff-go');
    await waitState('select');
    s = await snap(c);
    expect(s.flip && s.turnSide === 'enemy', 'player 2 turn is flipped');
    await pickLauncher(c);
    await waitState('aim');
    s = await snap(c);
    expect(s.turn.side === 'enemy', 'player 2 launched their own tracer');
  });

  await check('hiding the page pauses the game', async () => {
    await fresh(c, base, '?seed=6', seen);
    await c.click('#play-ai');
    await waitState('place');
    await c.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); true");
    await waitState('paused');
    await c.evaluate("delete document.hidden; true");
    await c.click('#resume-btn');
    await waitState('place');
  });

  await check('toasts leave on a timer under reduced motion', async () => {
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      await fresh(c, base, '?seed=12', { ...seen, holeCount: 0 });
      await c.click('#play-ai');
      await waitState('place');
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await waitState('select');
      await pickLauncher(c);
      await waitState('aim');
      await waitArmed(c);
      await c.tapAt(195, 420);
      await c.waitFor("document.getElementById('toast').classList.contains('show')", 2000);
      await sleep(400);
      expect(await c.evaluate("getComputedStyle(document.getElementById('toast')).opacity") === '1', 'toast visible');
      await sleep(2000);
      const after = await c.evaluate("(() => { const t = document.getElementById('toast'); return { show: t.classList.contains('show'), opacity: getComputedStyle(t).opacity, transform: getComputedStyle(t).transform }; })()");
      expect(!after.show && after.opacity === '0', `toast still showing: ${JSON.stringify(after)}`);
    } finally {
      await c.send('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  await check('touch device without tilt steers with hold pads and copy never mentions keys', async () => {
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    c.input.touch = true;
    try {
      await fresh(c, base, '?seed=9', { ...seen, holeCount: 0 });
      expect(await c.evaluate("document.body.classList.contains('touch')"), 'touch device detected');
      expect(await c.evaluate("getComputedStyle(document.querySelector('.hint')).display") === 'none', 'keyboard hint hidden on touch');
      await c.click('#play-ai');
      await waitState('place');
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await waitState('select');
      const selectCopy = await c.evaluate("document.getElementById('prompt-text').textContent");
      expect(/pads/.test(selectCopy) && !/←|→|Space|key/i.test(selectCopy), `pads explained before launch: ${selectCopy}`);
      await pickLauncher(c);
      await waitState('aim');
      const copy = await c.evaluate("document.getElementById('prompt-text').textContent + ' ' + document.getElementById('toast').textContent");
      expect(!/←|→|Space|key/i.test(copy), `touch copy: ${copy}`);
      expect(await c.evaluate("!document.getElementById('pad-right').hidden && !document.getElementById('pad-left').hidden"), 'pads visible');
      const pad = await c.evaluate("(() => { const r = document.getElementById('pad-right').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
      const h0 = (await snap(c)).turn.heading;
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x, y: pad.y, id: 1 }] });
      await sleep(350);
      const s = await snap(c);
      expect(s.state === 'aim', `holding a pad never taps: ${s.state}`);
      expect(s.turn.heading > h0 + 0.2, `pad steers right: ${h0} -> ${s.turn.heading}`);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      if (await state(c) === 'aim') await c.tapAt(195, 420);
      await waitState('resolve', 3000);
    } finally {
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
  });

  await check('gobblers hide while blips are planted and return for play', async () => {
    await fresh(c, base, '?seed=8', seen);
    await c.click('#play-ai');
    await waitState('place');
    await sleep(80);
    expect((await snap(c)).world.holes.length === 0 && (await drawn()).holes === 0, 'no gobblers exist or draw while placing');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await sleep(80);
    const s = await snap(c);
    expect(s.world.holes.length > 0 && (await drawn()).holes === s.world.holes.length, 'every gobbler drawn once play starts');
    for (const side of ['enemy', 'player']) {
      const guarded = s.world.bases[side].filter((b) => s.world.holes.some((h) => Math.abs(h.x - b.x) < 4)).length;
      expect(guarded >= 2, `${side} lanes guarded: ${guarded}`);
    }
  });

  await check('turning the tap guide off hides TAP stickers, rings and the TAP NOW prompt', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0, tapGuide: false });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await sleep(40);
    const g = { prompt: await text('prompt-text'), hot: await c.evaluate("document.getElementById('prompt').classList.contains('hot')"), ...(await drawn()) };
    expect(g.prompt !== 'TAP NOW!' && !g.hot && g.labels === 0 && g.rings === 0, JSON.stringify(g));
    await c.tapAt(195, 420);
    await c.waitFor('document.body.dataset.outcome === "hit"');
  });

  await check('a hit shakes the screen lightly and buzzes', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0, vibration: true });
    await c.evaluate('window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); return true; }; true');
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await c.tapAt(195, 420);
    await c.waitFor('document.body.dataset.outcome === "hit"');
    await sleep(30);
    const s = await snap(c);
    const d = await drawn();
    const buzz = await c.evaluate('window.__buzz');
    expect(s.shakePeak === 1 && (d.shake.x !== 0 || d.shake.y !== 0) && Math.abs(d.shake.x) <= 5, `shake ${JSON.stringify(d.shake)}`);
    expect(buzz.some((p) => JSON.stringify(p) === '[40,30,90]'), `haptic ${JSON.stringify(buzz)}`);
  });

  await check('reduced motion turns the shake and ambient motion off but keeps the haptic', async () => {
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      await readyFor('?seed=3', { ...seen, holeCount: 0, vibration: true });
      await c.evaluate('window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); return true; }; true');
      await pickLauncher(c);
      await waitState('aim');
      expect(await steerUntilTouching(c), 'steered onto an enemy blip');
      await c.tapAt(195, 420);
      await c.waitFor('document.body.dataset.outcome === "hit"');
      await sleep(30);
      const d = await drawn();
      expect((await snap(c)).shakePeak === 0 && d.shake.x === 0 && d.shake.y === 0, `shake ${JSON.stringify(d.shake)}`);
      expect((await c.evaluate('window.__buzz')).length > 0, 'haptic still fires');
    } finally {
      await c.send('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  await check('winning a round shows the tally, then the next round starts with the bots launching first', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0, baseCount: 1 });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto the only enemy blip');
    await c.tapAt(195, 420);
    await waitState('round', 6000);
    expect(await text('round-you') === '1' && await text('round-them') === '0', 'tally 1 : 0');
    expect((await text('round-kicker')).includes('Round 1 of 5'), await text('round-kicker'));
    expect(await c.evaluate("document.getElementById('hud').hidden"), 'hud hidden behind the round sheet');
    await c.click('#next-round');
    await waitState('place');
    const s = await snap(c);
    expect(s.match.wins.player === 1 && s.world.bases.enemy.every((b) => b.alive), 'fresh board for round 2');
    expect(await c.evaluate("document.querySelectorAll('#pips-you i.won').length") === 1, 'hud pip shows the round win');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('ai');
    expect((await snap(c)).turnSide === 'enemy', 'bots open round 2');
  });

  await check('rematch is one tap from the win screen', async () => {
    await fresh(c, base, '?demo&speed=80&seed=11', seen);
    await c.waitFor('document.body.dataset.result', 240000);
    expect(await text('again-btn') === 'Rematch!', 'rematch button');
    await c.click('#again-btn');
    await c.waitFor('document.body.dataset.state !== "over"');
    const s = await snap(c);
    expect(s.match.history.length === 0 && s.match.winner === null && !(await c.evaluate('document.body.dataset.result')), `fresh match ${JSON.stringify(s.match)}`);
  });

  await check('the daily board is the same seeded layout for everyone today, whatever their settings', async () => {
    await fresh(c, base, '', { ...seen, holeCount: 0, baseCount: 8 });
    expect(/^[A-Z][a-z]{2} \d{1,2}$/.test(await text('daily-chip')), `chip ${await text('daily-chip')}`);
    await c.click('#play-daily');
    await waitState('place');
    const s = await snap(c);
    const seed = roundSeed(dailySeed(new Date()), 1);
    const expected = createWorld(seed, DAILY.board).world;
    expect(JSON.stringify(s.world.bases.enemy) === JSON.stringify(expected.bases.enemy), 'bot blips match the UTC date seed');
    expect(s.daily === dateKey(new Date()) && s.mode === 'daily', `daily ${s.daily}`);
    const tag = await c.evaluate("(() => { const t = document.querySelector('#place-text .daily-tag'); return t && { text: t.textContent, transform: getComputedStyle(t).transform, toast: document.getElementById('toast').classList.contains('show') }; })()");
    expect(tag && /^[A-Z][a-z]{2} \d{1,2}$/.test(tag.text) && tag.transform === 'none' && !tag.toast, `date sits in the hint pill, no toast: ${JSON.stringify(tag)}`);
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    const played = await snap(c);
    const holes = placeGobblers({ ...expected, bases: played.world.bases }, seed, DAILY.board).world.holes;
    expect(JSON.stringify(played.world.holes) === JSON.stringify(holes), 'gobblers follow the date seed and the planted lanes');
    expect(await c.evaluate("Boolean(document.querySelector('#prompt-text .daily-tag'))"), 'date in the prompt pill during play');
    await c.navigate(`${base}?seed=99`);
    await waitState('menu');
    await c.click('#play-daily');
    await waitState('place');
    expect(JSON.stringify((await snap(c)).world) === JSON.stringify(s.world), 'replaying gives the same board');
  });

  await check('a scored daily attempt shows on the menu chip', async () => {
    const today = dateKey(new Date());
    await fresh(c, base, '', seen);
    await c.evaluate(`localStorage.setItem('wiggle-bonk.daily.v1', JSON.stringify({ '${today}': { result: 'win', score: '3-1', rounds: 4, bonks: 13 } })); true`);
    await c.navigate(base);
    await waitState('menu');
    expect(await text('daily-chip') === 'Won 3-1', `chip ${await text('daily-chip')}`);
  });

  await check('legacy saved settings carry over to the new name', async () => {
    await c.navigate(base);
    await c.evaluate(`localStorage.clear(); localStorage.setItem('tracer.settings.v2', JSON.stringify({ tutorialSeen: true, calibrated: true, difficulty: 'hard', sound: false })); true`);
    await c.navigate(base);
    await waitState('menu');
    expect(await text('diff-chip') === 'Hard', 'difficulty carried over');
  });

  await check('portrait container on desktop: centered, 9:19.5 to 9:16, field inside', async () => {
    try {
      await setViewport(c, { width: 1280, height: 800, mobile: false });
      await fresh(c, base, '?seed=7', seen);
      const box = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); const g = document.getElementById('game').getBoundingClientRect(); const a = document.getElementById('app'); return { l: r.left, r: innerWidth - r.right, w: r.width, h: r.height, cw: a.clientWidth, ch: a.clientHeight, gw: g.width, gh: g.height }; })()");
      const ratio = box.w / box.h;
      expect(ratio >= 9 / 19.5 - 0.01 && ratio <= 9 / 16 + 0.01, `ratio ${ratio}`);
      expect(Math.abs(box.l - box.r) < 2, `centered ${box.l} vs ${box.r}`);
      expect(Math.abs(box.gw - box.cw) < 1 && Math.abs(box.gh - box.ch) < 1, `canvas fills the inside of the frame ${JSON.stringify(box)}`);
      const bg = await c.evaluate('getComputedStyle(document.body).backgroundImage');
      expect(bg.includes('gradient'), 'backdrop outside the container');
      await setViewport(c, { width: 390, height: 844 });
      const phone = await c.evaluate("document.getElementById('app').getBoundingClientRect().width");
      expect(Math.abs(phone - 390) < 1, `phones use the full width: ${phone}`);
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('no overlaps, overflow or clipped text on any screen at 360x640, 390x844, 430x932 and desktop', async () => {
    const found = [];
    const audit = async (label) => {
      for (const vp of VIEWPORTS) {
        await setViewport(c, vp);
        for (const issue of await layoutIssues(c)) found.push(`${label} @${vp.width}x${vp.height}: ${issue}`);
      }
      await setViewport(c, { width: 390, height: 844 });
    };
    try {
      await fresh(c, base, '?seed=7', { sound: false, vibration: false });
      for (let i = 0; i < 5; i++) {
        if (i) { await c.click('#tut-next'); await sleep(600); }
        await audit(`tutorial ${i + 1}`);
      }
      await c.click('#tut-skip');
      await waitState('calibrate');
      await audit('calibrate');
      await fresh(c, base, '?seed=7', seen);
      await audit('menu');
      await c.click('#open-settings');
      await audit('settings');
      await c.click('#close-settings');
      await c.click('#play-ai');
      await waitState('place');
      await placeByHand(c);
      await audit('placement');
      await c.click('#ready-btn');
      await waitState('select');
      await audit('select');
      await c.click('#pause-btn');
      await audit('pause');
      await c.click('#resume-btn');
      for (const vp of VIEWPORTS) {
        await setViewport(c, vp);
        await readyFor('?seed=3', seen);
        await pickLauncher(c);
        await waitState('aim');
        for (let k = 0; k < 12 && (await state(c)) === 'aim'; k++) {
          for (const issue of await layoutIssues(c)) found.push(`aim with gobblers @${vp.width}x${vp.height}: ${issue}`);
          await sleep(120);
        }
      }
      await setViewport(c, { width: 390, height: 844 });
      await fresh(c, base, '?seed=3', { ...seen, holeCount: 0, baseCount: 1 });
      await c.click('#play-ai');
      await waitState('place');
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await waitState('select');
      await pickLauncher(c);
      await waitState('aim');
      expect(await steerUntilTouching(c), 'steered onto an enemy blip');
      await c.tapAt(195, 420);
      await waitState('round', 6000);
      await audit('round');
      await fresh(c, base, '?seed=5', seen);
      await c.click('#play-pvp');
      await waitState('place');
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await audit('handoff');
      await fresh(c, base, '?demo&speed=80&seed=2', seen);
      await c.waitFor('document.body.dataset.result', 240000);
      await audit('match win');
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
    expect(found.length === 0, found.join('\n'));
  });

  await check('touch aiming fits above the blips at the smallest phone', async () => {
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    c.input.touch = true;
    try {
      await setViewport(c, { width: 360, height: 640 });
      await readyFor('?seed=9', { ...seen, holeCount: 0 });
      const issues = await layoutIssues(c);
      await pickLauncher(c);
      await waitState('aim');
      issues.push(...await layoutIssues(c));
      expect(issues.length === 0, issues.join('\n'));
      await waitArmed(c);
      await c.tapAt(180, 320);
      await waitState('resolve', 3000);
    } finally {
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('taps right after launch are ignored until the tip leaves its own half', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    await c.tapAt(195, 420);
    await sleep(60);
    await c.press(' ');
    await sleep(60);
    let s = await snap(c);
    expect(s.state === 'aim' && !s.armed, `early taps ignored: ${s.state}`);
    await waitArmed(c);
    s = await snap(c);
    expect(s.turn.tip.y < 380 && s.turn.travelled >= 40, `armed only past midfield: ${JSON.stringify(s.turn.tip)}`);
    await c.tapAt(195, 420);
    await waitState('resolve', 3000);
  });

  await check('"Too slow!" while tracing shows in the prompt pill, not over the bog', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || s.turn.touching < 0; })()', 4000);
    const s = await snap(c);
    if (s.state === 'aim') {
      const p = { text: await text('prompt-text'), slow: await c.evaluate("document.getElementById('prompt').classList.contains('slow')"), toast: await c.evaluate("document.getElementById('toast').classList.contains('show')") };
      expect(p.text === 'Too slow!' && p.slow && !p.toast, JSON.stringify(p));
    }
    await waitState('resolve', 8000);
    return s.state === 'aim' ? 'slip seen in pill' : 'turn ended before slipping';
  });

  await check('placement hints are properly capitalised', async () => {
    await fresh(c, base, '?seed=5', seen);
    await c.click('#play-ai');
    await waitState('place');
    const first = await text('place-text');
    await c.click('#shuffle-btn');
    const ready = await text('place-text');
    expect(first.startsWith('Tap your patch') && ready === 'Ready when you are!', `${first} / ${ready}`);
    await fresh(c, base, '?seed=5', seen);
    await c.click('#play-pvp');
    await waitState('place');
    expect((await text('place-text')).startsWith('Player 1, tap your patch'), await text('place-text'));
  });

  await check('destroyed blips keep their team shape', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await c.tapAt(195, 420);
    await c.waitFor('document.body.dataset.outcome === "hit"');
    await sleep(60);
    expect((await drawn()).puddles.includes('square'), JSON.stringify((await drawn()).puddles));
  });

  await check('menu buttons ignore a second press while a match is starting', async () => {
    await fresh(c, base, '?seed=5', seen);
    await c.evaluate("(() => { const b = document.getElementById('play-ai'); b.click(); b.click(); document.getElementById('play-pvp').click(); return true; })()");
    await waitState('place');
    await sleep(200);
    const s = await snap(c);
    expect(s.matches === 1 && s.mode === 'ai', `matches ${s.matches} mode ${s.mode}`);
  });

  await check('calibration locks Skip while sampling and lands once', async () => {
    await fresh(c, base, '?seed=5', seen);
    await c.click('#open-settings');
    await c.click('#open-calibrate');
    await waitState('calibrate');
    await c.evaluate("window.__tilt = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 6 })), 30); true");
    await sleep(150);
    await c.click('#calib-set');
    await sleep(100);
    expect(await c.evaluate("document.getElementById('calib-skip').disabled && document.getElementById('calib-set').disabled"), 'both buttons locked while sampling');
    expect(!(await c.click('#calib-skip')), 'skip cannot fire mid-sample');
    await waitState('settings', 3000);
    await sleep(700);
    expect(await state(c) === 'settings', `stays put: ${await state(c)}`);
    const neutral = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.settings.v1')).neutralTilt");
    await c.evaluate('clearInterval(window.__tilt); true');
    expect(Math.abs(neutral) > 1, `neutral recorded ${neutral}`);
  });

  await check('tutorial art keeps its shape and settings toggles sit above the fold at 360x640', async () => {
    try {
      await setViewport(c, { width: 360, height: 640 });
      await fresh(c, base, '?seed=7', { sound: false, vibration: false });
      const art = await c.evaluate("(() => { const a = document.querySelector('.tut-card .art').getBoundingClientRect(); const card = document.querySelector('.tut-card').getBoundingClientRect(); return { ratio: a.width / a.height, share: a.height / card.height }; })()");
      expect(Math.abs(art.ratio - 1.5) < 0.05 && art.share <= 0.5, JSON.stringify(art));
      await c.click('#tut-skip');
      await c.click('#calib-skip');
      await waitState('menu');
      await c.click('#open-settings');
      await sleep(300);
      const fold = await c.evaluate("(() => { const bar = document.querySelector('.settings-actions').getBoundingClientRect().top; const r = (sel) => document.querySelector(sel).getBoundingClientRect().bottom; return { bar, guide: r('.toggle-wide'), brains: r('.segmented'), cue: !document.getElementById('settings').classList.contains('at-end') }; })()");
      expect(fold.guide < fold.bar && fold.brains < fold.bar, `toggles above the fold ${JSON.stringify(fold)}`);
      const scrollable = await c.evaluate("(() => { const s = document.getElementById('settings'); return s.scrollHeight > s.clientHeight + 4; })()");
      expect(!scrollable || fold.cue, 'scroll cue shows while more settings hide below');
      if (scrollable) {
        await c.evaluate("(() => { const s = document.getElementById('settings'); s.scrollTop = s.scrollHeight; s.dispatchEvent(new Event('scroll')); return true; })()");
        expect(await c.evaluate("document.getElementById('settings').classList.contains('at-end')"), 'cue clears at the bottom');
      }
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('framed desktop field is symmetric and taps land where they point', async () => {
    try {
      await setViewport(c, { width: 1280, height: 800, mobile: false });
      await fresh(c, base, '?seed=8', { ...seen, baseCount: 3 });
      const g = await c.evaluate("(() => { const app = document.getElementById('app'); const r = app.getBoundingClientRect(); const cv = document.getElementById('game').getBoundingClientRect(); const L = window.wiggleBonk.toScreen(0, 380); const R = window.wiggleBonk.toScreen(360, 380); const inL = r.left + app.clientLeft; const inR = inL + app.clientWidth; return { cw: cv.width, aw: app.clientWidth, ch: cv.height, ah: app.clientHeight, cl: cv.left, inL, left: L.x - inL, right: inR - R.x }; })()");
      expect(Math.abs(g.cw - g.aw) < 0.5 && Math.abs(g.ch - g.ah) < 0.5 && Math.abs(g.cl - g.inL) < 0.5, `canvas fits inside the border ${JSON.stringify(g)}`);
      expect(Math.abs(g.left - g.right) < 0.5, `symmetric margins ${g.left} vs ${g.right}`);
      const back = await c.evaluate('(() => { const p = window.wiggleBonk.toScreen(123, 456); return window.wiggleBonk.toWorld(p.x, p.y); })()');
      expect(Math.abs(back.x - 123) < 1e-6 && Math.abs(back.y - 456) < 1e-6, JSON.stringify(back));
      await c.click('#play-ai');
      await waitState('place');
      const q = await toScreen(c, { x: 180, y: 585 });
      await c.tapAt(q.x, q.y);
      const b = (await snap(c)).place.bases[0];
      expect(b && Math.abs(b.x - 180) < 0.6 && Math.abs(b.y - 585) < 0.6, `tap planted at ${JSON.stringify(b)}`);
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('the service worker boots the game offline after one online visit', async () => {
    const root = new URL('../', import.meta.url).pathname;
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
    const server = createServer(async (req, res) => {
      const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
      try { const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path)); res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html' }); res.end(body); } catch { res.writeHead(404); res.end(); }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    let closed = false;
    try {
      await c.navigate(url);
      await c.evaluate(`localStorage.setItem('wiggle-bonk.settings.v1', ${JSON.stringify(JSON.stringify(seen))}); true`);
      await c.waitFor('navigator.serviceWorker.ready.then(() => true)', 15000);
      await c.navigate(url);
      await c.waitFor('Boolean(navigator.serviceWorker.controller)', 8000);
      const cacheName = (await readFile(join(root, 'sw.js'), 'utf8')).match(/const CACHE = '([^']+)'/)[1];
      await c.waitFor(`caches.keys().then((k) => k.includes('${cacheName}'))`, 8000);
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      closed = true;
      await c.navigate(url);
      await c.waitFor('document.body.dataset.state === "menu"', 10000);
      await c.click('#play-ai');
      await c.waitFor('document.body.dataset.state === "place"', 5000);
      await c.evaluate('navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).then(() => true)');
    } finally {
      if (!closed) await new Promise((r) => server.close(r));
    }
  });

  await check('holding a steer pad, a second finger on the field still taps a hit', async () => {
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    c.input.touch = true;
    try {
      await readyFor('?seed=3', { ...seen, holeCount: 0 });
      await pickLauncher(c);
      await waitState('aim');
      expect(await steerUntilTouching(c), 'steered onto an enemy blip');
      const pad = await c.evaluate("(() => { const r = document.getElementById('pad-left').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x, y: pad.y, id: 1 }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x, y: pad.y, id: 1 }, { x: 195, y: 300, id: 2 }] });
      await sleep(80);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await c.waitFor('document.body.dataset.outcome === "hit"', 2000);
    } finally {
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
  });

  await check('daily runs count from the start: reload or quit is a scored loss, replays are practice', async () => {
    const today = dateKey(new Date());
    const store = () => c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.daily.v1') || '{}')");
    await fresh(c, base, '', seen);
    await c.click('#play-daily');
    await waitState('place');
    let st = await store();
    expect(st[today]?.status === 'playing', `attempt marked at start ${JSON.stringify(st)}`);
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await c.click('#pause-btn');
    expect(await c.evaluate("document.getElementById('restart-btn').hidden"), 'no Start over on the daily board');
    await c.navigate(base);
    await waitState('menu');
    st = await store();
    expect(st[today].status === 'abandoned' && st[today].result === 'lose', `reload abandons ${JSON.stringify(st)}`);
    expect(await text('daily-chip') === 'Lost 0-0', `chip ${await text('daily-chip')}`);
    const before = JSON.stringify(st);
    await c.click('#play-daily');
    await waitState('place');
    await c.press('Escape');
    await waitState('paused');
    await c.click('#quit-btn');
    await waitState('menu');
    expect(JSON.stringify(await store()) === before, 'practice runs never touch the scored entry');
    await c.evaluate("localStorage.removeItem('wiggle-bonk.daily.v1'); true");
    await c.navigate(base);
    await waitState('menu');
    await c.click('#play-daily');
    await waitState('place');
    await c.press('Escape');
    await waitState('paused');
    await c.click('#quit-btn');
    await waitState('menu');
    st = await store();
    expect(st[today].status === 'abandoned', `quitting abandons ${JSON.stringify(st)}`);
  });

  await check('the daily prompt stays on one line at 360x640', async () => {
    try {
      await setViewport(c, { width: 360, height: 640 });
      await fresh(c, base, '', seen);
      await c.evaluate("localStorage.removeItem('wiggle-bonk.daily.v1'); true");
      await c.click('#play-daily');
      await waitState('place');
      const placeH = await c.evaluate("document.getElementById('place-text').getBoundingClientRect().height");
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await waitState('select');
      const promptH = await c.evaluate("document.getElementById('prompt-text').getBoundingClientRect().height");
      expect(placeH < 48 && promptH < 48, `one line: place ${placeH}px, prompt ${promptH}px`);
      await c.press('Escape');
      await waitState('paused');
      await c.click('#quit-btn');
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('settings buttons take one compact row at 360x640', async () => {
    try {
      await setViewport(c, { width: 360, height: 640 });
      await fresh(c, base, '', seen);
      await c.click('#open-settings');
      await sleep(300);
      const bar = await c.evaluate("(() => { const b = document.querySelector('.settings-actions').getBoundingClientRect(); const tops = [...document.querySelectorAll('.settings-actions .btn')].map((x) => Math.round(x.getBoundingClientRect().top)); const fade = getComputedStyle(document.querySelector('.settings-actions'), '::before').height; const label = getComputedStyle(document.querySelector('.settings-actions'), '::after').content; return { h: b.height, rows: new Set(tops).size, fade, label }; })()");
      expect(bar.h <= 72 && bar.rows === 1 && parseFloat(bar.fade) <= 20 && (bar.label === 'none' || bar.label === 'normal'), JSON.stringify(bar));
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('no side stripe bands and no letterbox at any viewport; shake has overscan', async () => {
    const found = [];
    try {
      for (const vp of VIEWPORTS) {
        await setViewport(c, vp);
        await readyFor('?seed=7', seen);
        await sleep(150);
        const v = await c.evaluate('window.wiggleBonk.view()');
        const d = await drawn();
        if (d.overscan < 6) found.push(`overscan ${d.overscan}`);
        if (vp.mobile === false && (v.ox > 0.5 || v.oy > 0.5)) found.push(`desktop letterbox ox=${v.ox} oy=${v.oy}`);
        if (v.ox > 6) {
          const px = await c.evaluate(`(() => { const cv = document.getElementById('game'); const k = cv.width / cv.clientWidth; const t = document.createElement('canvas'); t.width = 1; t.height = 1; const g = t.getContext('2d'); g.drawImage(cv, Math.floor(${v.ox / 2} * k), Math.floor(${v.oy + 380 * v.scale} * k), 1, 1, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; })()`);
          const near = (c2) => Math.hypot(px[0] - c2[0], px[1] - c2[1], px[2] - c2[2]) < 60;
          if (near([34, 17, 77]) || near([255, 210, 63])) found.push(`${vp.width}x${vp.height} side band pixel ${px}`);
        }
      }
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
    expect(found.length === 0, found.join('\n'));
  });

  await check('the touched blip face draws above the tracer tip', async () => {
    await readyFor('?seed=3', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await sleep(30);
    expect((await drawn()).faceOnTop, 'face redrawn above the tip');
    await c.tapAt(195, 420);
  });

  await check('visiting the old /tracer/ stub keeps /wiggle-bonk/ working offline on the same origin', async () => {
    const root = new URL('../', import.meta.url).pathname;
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
    const send = async (res, file) => {
      try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/html' }); res.end(body); } catch { res.writeHead(404); res.end(); }
    };
    const server = createServer(async (req, res) => {
      const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (path === '/tracer/__old') { res.writeHead(200, { 'content-type': 'text/html' }); res.end("<!doctype html><script>navigator.serviceWorker.register('./sw.js').then(() => caches.open('tracer-v3')).then(() => { document.title = 'ready'; });</script>"); return; }
      if (path.startsWith('/tracer/')) return send(res, join(root, 'tracer-stub', path.slice(8) || 'index.html'));
      if (path.startsWith('/wiggle-bonk/')) { const rest = path.slice(13); return send(res, join(root, rest === '' || rest.endsWith('/') ? `${rest}index.html` : rest)); }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const cache = (await readFile(join(root, 'sw.js'), 'utf8')).match(/const CACHE = '([^']+)'/)[1];
    let closed = false;
    try {
      await c.navigate(`${origin}/wiggle-bonk/`);
      await c.evaluate(`localStorage.setItem('wiggle-bonk.settings.v1', ${JSON.stringify(JSON.stringify(seen))}); true`);
      await c.waitFor('navigator.serviceWorker.ready.then(() => true)', 15000);
      await c.waitFor(`caches.keys().then((k) => k.includes('${cache}'))`, 8000);
      await c.navigate(`${origin}/tracer/__old`);
      await c.waitFor("document.title === 'ready'", 8000);
      await c.navigate(`${origin}/tracer/`);
      await c.waitFor("location.pathname === '/wiggle-bonk/'", 8000);
      const after = await c.evaluate("Promise.all([caches.keys(), navigator.serviceWorker.getRegistrations().then((rs) => rs.map((r) => new URL(r.scope).pathname))]).then(([k, s]) => ({ k, s }))");
      expect(after.k.includes(cache) && !after.k.includes('tracer-v3'), `caches ${JSON.stringify(after.k)}`);
      expect(after.s.includes('/wiggle-bonk/') && !after.s.includes('/tracer/'), `registrations ${JSON.stringify(after.s)}`);
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      closed = true;
      await c.navigate(`${origin}/wiggle-bonk/`);
      await c.waitFor('document.body.dataset.state === "menu"', 10000);
      await c.evaluate('navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).then(() => true)');
    } finally {
      if (!closed) await new Promise((r) => server.close(r));
    }
  });

  await check('no page errors', async () => { expect(c.errors.length === 0, c.errors.join('\n')); });
} finally {
  await c.close();
}
process.exit(failed ? 1 : 0);
