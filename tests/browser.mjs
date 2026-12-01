/** Headless Chrome checks over CDP: matches, Back and history, steering, setup rules, themes, power-ups, puzzles, wardrobe, daily board, layout at every viewport. */
import { launchChrome, sleep } from './cdp.mjs';
import {
  fresh, state, snap, setSettings, setSetup, startMode, bonk, centre, placeByHand, pickLauncher, steerUntilTouching, toScreen, layoutIssues, setViewport, waitArmed, VIEWPORTS,
} from './flows.mjs';
import { createWorld, placeGobblers, dailySeed, dateKey, roundSeed, playAiTurn, rng, turnSeed } from '../src/logic.js';
import { setupOption, SETUP_KEYS, dailySetup, boardFor, clampSetup } from '../src/rules.js';
import { SETTINGS_SPEC } from '../src/logic.js';
import { leanFromUp, upFromAngles, sensitivityFromRange, steerFromLean } from '../src/tilt.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:8080/';
const seeds = (process.argv[3] ?? '1,2,3').split(',').map(Number);
const c = await launchChrome();
const seen = { guided: true, calibrated: true, sound: false, vibration: false, powerUps: false };
let failed = 0;

const only = process.env.ONLY ? process.env.ONLY.split('|') : null;
async function check(name, fn) {
  if (only && !only.some((o) => name.includes(o))) return;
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
const hidden = (id) => c.evaluate(`document.getElementById(${JSON.stringify(id)}).hidden`);
const clickBack = () => c.evaluate("(() => { const b = [...document.querySelectorAll('[data-back], #place-back')].find((x) => !x.closest('[hidden]') && !x.hidden); if (!b) return false; b.click(); return true; })()");
const historyBack = () => c.evaluate('history.back(); true');
async function readyFor(query, stored, values = {}) {
  await fresh(c, base, query, stored);
  await startMode(c, 'ai', values);
  await c.click('#shuffle-btn');
  await c.click('#ready-btn');
  await waitState('select', 15000);
}
async function launchLevel(index, stored = seen, progress = null) {
  await fresh(c, base, '?seed=1', stored);
  if (progress) {
    await c.evaluate(`localStorage.setItem('wiggle-bonk.campaign.v1', ${JSON.stringify(JSON.stringify(progress))}); true`);
    await c.navigate(`${base}?seed=1`);
    await waitState('menu');
  }
  await c.click('#open-campaign');
  await waitState('campaign');
  await c.click(`.level-tile[data-level="${index}"]`);
  await waitState('select');
}
async function holdField(side, ms) {
  const box = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); return { l: r.left, w: r.width, t: r.top, h: r.height }; })()");
  const x = side === 'left' ? box.l + box.w * 0.2 : box.l + box.w * 0.8;
  const y = box.t + box.h * 0.45;
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(ms);
  const s = await snap(c);
  s.overlay = await c.evaluate("[...document.querySelectorAll('#app > *')].some((el) => !el.hidden && el.offsetWidth && getComputedStyle(el).backgroundImage.includes('gradient') && getComputedStyle(el).position === 'absolute')");
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  return s;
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
      expect(await c.evaluate("document.querySelectorAll('#rain i').length") === 36 && !(await hidden('rain')), 'confetti rains on the win screen');
      expect(await hidden('hud'), 'hud steps aside for the win screen');
      expect(await text('over-you-name') === 'Bot A' && await text('over-them-name') === 'Bot B', 'tally sides carry names');
      expect(await text('over-kicker') === 'Best of 5', await text('over-kicker'));
      const winnerIcon = await c.evaluate("document.getElementById('over-blip').dataset.side");
      expect(winnerIcon === match.winner, `winner badge ${winnerIcon}`);
      expect(await hidden('share-btn'), 'share only for the daily board');
      return `score=${d.score} rounds=${match.history.length}`;
    });
  }

  await check('first launch lands on home, the first game start runs the warm-up with verb prompts and a tilt calibration offer', async () => {
    const goal = () => c.evaluate("[document.getElementById('goal-text').textContent, document.getElementById('goal-calib').hidden]");
    await fresh(c, base, '?seed=14');
    await waitState('menu');
    expect((await snap(c)).settings.guided === false, 'first launch shows home with the warm-up still owed');
    await c.click('#play-ai');
    await waitState('select', 15000);
    const first = await snap(c);
    expect(first.mode === 'guided' && first.level === 0 && first.settings.guided === false && !('tutorialSeen' in first.settings), `first game start: ${first.mode} ${first.level}`);
    const plain = await goal();
    expect(plain[0] === 'Tap your blip to launch' && plain[1], `no tilt reading hides calibration: ${plain}`);
    await fresh(c, base, '?seed=14', { tiltSteer: true, tiltChosen: true });
    await c.click('#play-pvp');
    await waitState('select', 15000);
    await c.evaluate("window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 0 })); true");
    await c.waitFor("!document.getElementById('goal-calib').hidden", 2000);
    await c.click('#goal-calib');
    await waitState('calibrate');
    await c.press('Escape');
    await waitState('select', 15000);
    const back = await snap(c);
    expect(back.mode === 'guided' && back.level === 0 && back.settings.calibrated === true, `Back from calibration resumes step 1: ${back.state} ${back.mode} ${back.level}`);
    await fresh(c, base, '?seed=14', { tutorialSeen: true });
    await waitState('menu');
    expect((await snap(c)).settings.guided === true, 'an old tutorial flag skips the warm-up');
  });

  await check('the home help button opens a chooser: Play warm-up replays it, Read cards shows seven cards in the control mode', async () => {
    await fresh(c, base, '?seed=14', seen);
    await c.click('#open-help');
    await waitState('help');
    await c.click('#help-warmup');
    await waitState('select', 15000);
    expect((await snap(c)).mode === 'guided' && (await snap(c)).level === 0, 'Play warm-up replays the warm-up');
    await fresh(c, base, '?seed=14', seen);
    await c.click('#open-help');
    await c.click('#help-cards');
    await waitState('tutorial');
    expect(await c.evaluate('document.body.dataset.tutorialStep') === '0' && await text('tut-count') === '1 / 7', 'cards start at 1 of 7');
    expect(await c.evaluate("getComputedStyle(document.getElementById('tut-prev')).visibility") === 'hidden', 'Previous hides on the first card');
    const copy = await c.evaluate("document.getElementById('carousel').textContent");
    expect(/Tilt to steer/.test(copy) && /No tilt sensor\? Hold a side/.test(copy) && /Tap anywhere/.test(copy) && /Shield/.test(copy) && /Dodge/.test(copy) && /Confirm/.test(copy), 'before tilt is known the cards teach tilt, the touch fallback, power-ups and Dodge');
    for (let i = 1; i < 7; i++) {
      await c.click('#tut-next');
      await c.waitFor(`document.body.dataset.tutorialStep === "${i}"`);
    }
    expect(await text('tut-next') === 'Done', 'the last card says Done');
    await c.click('#tut-next');
    await waitState('help');
    await c.click('#help-cards');
    await clickBack();
    await waitState('help');
    await clickBack();
    await waitState('menu');
    await fresh(c, base, '?seed=14', { ...seen, tiltSteer: false, tiltChosen: true });
    await c.click('#open-help');
    await c.click('#help-cards');
    const off = await c.evaluate("[document.body.dataset.steerCopy, document.getElementById('carousel').textContent, getComputedStyle(document.querySelector('.tut-card .art-touch')).display]");
    expect(off[0] === 'touch' && /Hold a side to steer/.test(off[1]) && /Hit BONK! right then/.test(off[1]) && !/Tap anywhere/.test(off[1]) && off[2] !== 'none', `tilt off teaches touch steering: ${off[0]}`);
    await fresh(c, base, '?seed=14', { ...seen, tiltSteer: true, tiltChosen: true });
    await c.click('#open-help');
    await c.click('#help-cards');
    await c.evaluate("window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 0 })); true");
    const tilt = await c.evaluate("[document.body.dataset.steerCopy, document.getElementById('tut-steer-text').textContent, document.getElementById('tut-bonk-text').textContent]");
    expect(tilt[0] === 'tilt' && !/No tilt sensor/.test(tilt[1]) && !/BONK! button/.test(tilt[2]), `first reading repaints the cards: ${tilt}`);
  });

  await check('mobile tilt: default on, iOS permission asked, tap anywhere bonks, Pause pauses, calibration and steering scale with lean', async () => {
    const ios = await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__perm = 0; for (const Api of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (Api) Api.requestPermission = async () => { window.__perm++; return 'granted'; };" });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    c.input.touch = true;
    const leanOf = (gamma) => leanFromUp(upFromAngles(40, gamma), 0);
    const hold = (gamma) => c.evaluate(`(() => { clearInterval(window.__tilt); window.__tilt = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: ${gamma} })), 30); return true; })()`);
    const touchCentre = async (sel) => { const p = await centre(c, sel); await c.tapAt(p.x, p.y); };
    try {
      await fresh(c, base, '?seed=13', { calibrated: true, sound: false, vibration: false, guided: true });
      const s0 = await snap(c);
      expect(await c.evaluate("document.body.classList.contains('touch')") && s0.settings.tiltSteer === true, `touch phone defaults to tilt: ${s0.settings.tiltSteer}`);

      const sens = [];
      for (const [neutral, right, left] of [[0, 8, 8], [4, 18, 14], [-3, 32, 28], [2, 60, 50]]) {
        await fresh(c, base, '?seed=17', { calibrated: true, sound: false, vibration: false, guided: true, tiltSteer: true, tiltChosen: true });
        await c.click('#open-settings');
        await c.click('#open-calibrate');
        await waitState('calibrate');
        for (const [step, gamma] of [['right', neutral], ['left', neutral + right], ['test', neutral - left]]) {
          await hold(gamma);
          await sleep(120);
          await touchCentre('#calib-set');
          await c.waitFor(`document.getElementById('calibrate').dataset.step === '${step}'`, 3000);
        }
        await touchCentre('#calib-set');
        await waitState('settings', 3000);
        const saved = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.settings.v1'))");
        const n = leanOf(neutral);
        const want = sensitivityFromRange(leanOf(neutral + right) - n, n - leanOf(neutral - left), SETTINGS_SPEC.tiltSensitivity);
        expect(Math.abs(saved.neutralTilt - n) < 0.5 && saved.tiltSensitivity === want && want >= SETTINGS_SPEC.tiltSensitivity.min && want <= SETTINGS_SPEC.tiltSensitivity.max, `lean ${right}/${left}: saved ${saved.neutralTilt.toFixed(2)} ${saved.tiltSensitivity}, want ${n.toFixed(2)} ${want}`);
        sens.push(saved.tiltSensitivity);
      }
      expect(sens.every((v, i) => i === 0 || v <= sens[i - 1]) && sens[0] > sens[sens.length - 1], `wider lean gives lower sensitivity: ${sens}`);
      await c.evaluate('clearInterval(window.__tilt); true');

      await fresh(c, base, '?seed=13', { ...seen, holeCount: 0, tiltSteer: true, tiltChosen: true, neutralTilt: 0, tiltSensitivity: 1 });
      await startMode(c, 'ai');
      await c.click('#shuffle-btn');
      await touchCentre('#ready-btn');
      await waitState('select', 15000);
      expect(await c.evaluate('window.__perm') >= 2, `iOS-style permission requested: ${await c.evaluate('window.__perm')}`);
      await pickLauncher(c);
      await waitState('aim');
      const gammas = [-30, -15, -6, -2, 0, 2, 6, 15, 30];
      const steer = await c.evaluate(`${JSON.stringify(gammas)}.map((g) => { window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: g })); return window.wiggleBonk.snapshot().steer; })`);
      const want = gammas.map((g) => steerFromLean(leanOf(g), 0, 1));
      expect(steer.every((v, i) => Math.abs(v - want[i]) < 1e-6) && steer.every((v, i) => i === 0 || v >= steer[i - 1]) && steer[4] === 0 && steer[0] === -steer[8] && Math.abs(steer[6] / steer[7] - leanOf(6) / leanOf(15)) < 0.01, `steer ${steer.map((v) => v.toFixed(2))}`);
      await hold(15);
      const h0 = (await snap(c)).turn.heading;
      await sleep(250);
      const h1 = (await snap(c)).turn.heading;
      await hold(-15);
      await sleep(250);
      const h2 = (await snap(c)).turn.heading;
      expect(h1 > h0 + 0.1 && h2 < h1 - 0.1, `heading follows lean: ${h0.toFixed(2)} ${h1.toFixed(2)} ${h2.toFixed(2)}`);
      await hold(0);
      await waitArmed(c);
      expect(await text('bonk-btn') === 'Tap anywhere!', await text('bonk-btn'));
      const field = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left + r.width * 0.2, y: r.top + r.height * 0.5 }; })()");
      await c.tapAt(field.x, field.y);
      await c.waitFor('document.body.dataset.state !== "aim"', 1500);

      await readyFor('?seed=13', { ...seen, holeCount: 0, tiltSteer: true, tiltChosen: true, neutralTilt: 0 });
      await hold(0);
      await pickLauncher(c);
      await waitState('aim');
      await touchCentre('#pause-btn');
      await waitState('paused');
      expect((await snap(c)).turn?.phase !== undefined, 'Pause keeps the turn alive');
      return `sensitivity=${sens.join('/')} steer=${steer.map((v) => v.toFixed(2)).join('/')} permissions=${await c.evaluate('window.__perm')}`;
    } finally {
      await c.evaluate('clearInterval(window.__tilt); true').catch(() => {});
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: ios.identifier });
    }
  });

  await check('settings persist, tilt is on by default and its sensitivity and calibration depend on it', async () => {
    await fresh(c, base, '?seed=14', seen);
    await c.click('#open-settings');
    await waitState('settings');
    const read = "(() => { const f = document.getElementById('settings-form').elements; return { tilt: f.tiltSteer.checked, sens: f.tiltSensitivity.disabled, why: document.querySelector('[data-why-setting=tiltSensitivity]').textContent, calib: document.getElementById('open-calibrate').hidden, guide: f.tapGuide.checked }; })()";
    const on = await c.evaluate(read);
    expect(on.tilt && !on.sens && !on.calib && on.guide, JSON.stringify(on));
    await c.evaluate("(() => { document.getElementById('settings-form').elements.tiltSteer.click(); return true; })()");
    const off = await c.evaluate(read);
    expect(!off.tilt && off.sens && off.calib && /Tilt to steer/.test(off.why), JSON.stringify(off));
    expect(JSON.parse(await c.evaluate("localStorage.getItem('wiggle-bonk.settings.v1')")).tiltChosen === true, 'switching tilt records the choice');
    await c.click('#close-settings');
    await setSettings(c, { tiltSteer: true, vibration: false, tiltSensitivity: 1.7, tapGuide: false });
    expect(!(await hidden('open-calibrate')), 'calibrate offered once tilt is on');
    await c.click('#close-settings');
    await c.navigate(`${base}?seed=14`);
    await waitState('menu');
    const stored = await c.evaluate('JSON.parse(localStorage.getItem("wiggle-bonk.settings.v1"))');
    expect(stored.tiltSteer === true && stored.tiltSensitivity === 1.7 && stored.tapGuide === false && stored.vibration === false, JSON.stringify(stored));
    await c.evaluate('localStorage.setItem("wiggle-bonk.settings.v1", "{not json"); true');
    await c.navigate(`${base}?seed=14`);
    await waitState('menu');
    expect((await snap(c)).settings.guided === false, 'garbage storage resets to first-run defaults');
  });

  await check('setup screen: per-mode options, remembered choices, read-only daily, surprise me', async () => {
    await fresh(c, base, '?seed=14', seen);
    await c.click('#play-ai');
    await waitState('setup');
    expect(await text('setup-title') === 'Play the Bots' && !(await c.evaluate("document.querySelector('[data-opt=difficulty]').hidden")), 'bot brains for bots');
    await setSetup(c, { difficulty: 'hard', theme: 'ice', rounds: 3, tracerSpeed: 'fast', holeCount: 5 });
    await c.navigate(`${base}?seed=14`);
    await waitState('menu');
    expect(await text('diff-chip') === 'Custom', 'menu chip shows the chosen preset or Custom');
    await c.click('#play-ai');
    const kept = await c.evaluate("(() => { const f = document.getElementById('setup-form').elements; return [f.difficulty.value, f.theme.value, f.rounds.value, f.tracerSpeed.value, f.holeCount.value]; })()");
    expect(JSON.stringify(kept) === JSON.stringify(['hard', 'ice', '3', 'fast', '5']), `remembered ${kept}`);
    await clickBack();
    await waitState('menu');
    await c.click('#play-pvp');
    await waitState('setup');
    expect(await text('setup-title') === 'Play with Friend' && await c.evaluate("document.querySelector('[data-opt=difficulty]').hidden"), 'no bot brains with a friend');
    await clickBack();
    await c.click('#play-daily');
    await waitState('setup');
    const daily = await c.evaluate("(() => ({ lock: document.getElementById('setup-lock').hidden ? '' : document.getElementById('setup-lock').textContent, form: document.getElementById('setup-form').hidden, surprise: document.getElementById('surprise-btn').hidden, summary: document.getElementById('daily-summary').hidden ? '' : document.getElementById('daily-summary').textContent }))()");
    const want = { meadow: 'Meadow', ice: 'Ice', windy: 'Windy' }[dailySetup(new Date()).theme];
    expect(/same for everyone/.test(daily.lock) && daily.form && daily.surprise && daily.summary.includes(want) && /Best of 5/.test(daily.summary), JSON.stringify(daily));
    await clickBack();
    await c.click('#play-ai');
    await waitState('setup');
    const before = JSON.stringify((await snap(c)).setupDraft);
    let changed = false;
    for (let i = 0; i < 4 && !changed; i++) { await c.click('#surprise-btn'); changed = JSON.stringify((await snap(c)).setupDraft) !== before; }
    const mix = (await snap(c)).setupDraft;
    expect(changed && mix.difficulty === 'hard', 'surprise me mixes things up and keeps bot brains');
    for (const key of SETUP_KEYS) if (mix[key] === true || (key === 'gobblerMove' && mix[key] !== 'off')) expect(setupOption(key, 'ai', mix).enabled, `surprise offered unavailable ${key}`);
  });

  await check('setup UI matches the rules table for every enumerated combination and disabled options cannot be reached', async () => {
    await fresh(c, base, '?seed=14', seen);
    const bad = [];
    let combos = 0;
    for (const mode of ['ai', 'pvp']) {
      await c.click(`#play-${mode}`);
      await waitState('setup');
      const grid = mode === 'daily' ? [{}] : [];
      if (mode !== 'daily') for (const holeCount of [0, 6]) for (const gobblerMove of ['off', 'fast']) for (const powerUps of [true, false]) for (const freeze of [true, false]) grid.push({ holeCount, gobblerMove, powerUps, freeze });
      for (const values of grid) {
        combos++;
        if (values.holeCount !== undefined) {
          await setSetup(c, { holeCount: 6, powerUps: true });
          await setSetup(c, { gobblerMove: values.gobblerMove, freeze: values.freeze });
          await setSetup(c, { holeCount: values.holeCount, powerUps: values.powerUps });
        }
        const s = await snap(c);
        const ui = await c.evaluate("Object.fromEntries([...document.querySelectorAll('#setup-form [data-opt]')].map((el) => [el.dataset.opt, { hidden: el.hidden, enabled: el.dataset.enabled === 'true', inputs: [...el.querySelectorAll('input')].every((i) => i.disabled !== (el.dataset.enabled === 'true')) }]))");
        for (const key of SETUP_KEYS) {
          const want = setupOption(key, mode, s.setupDraft);
          const got = ui[key];
          if (got.hidden !== !want.offered || (want.offered && got.enabled !== want.enabled) || !got.inputs) bad.push(`${mode} ${JSON.stringify(values)} ${key}: ui ${JSON.stringify(got)} rules ${JSON.stringify(want)}`);
          if (want.offered && !want.enabled && !want.locked) {
            const why = await c.evaluate(`(() => { const w = document.querySelector('[data-why="${key}"]'); return w ? (w.hidden ? null : w.textContent) : 'n/a'; })()`);
            if (why !== 'n/a' && why !== want.reason) bad.push(`${mode} ${key} reason ${why}`);
          }
        }
        for (const key of ['freeze', 'shield', 'gobblerMove', 'holeSize']) {
          if (setupOption(key, mode, s.setupDraft).enabled) continue;
          const draft = JSON.stringify((await snap(c)).setupDraft);
          await c.evaluate(`(() => { const el = document.querySelector('#setup-form [data-opt="${key}"] input:not(:checked)') || document.querySelector('#setup-form [data-opt="${key}"] input'); el.click(); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
          if (JSON.stringify((await snap(c)).setupDraft) !== draft) bad.push(`${mode} reached disabled ${key}`);
        }
      }
      await clickBack();
      await waitState('menu');
    }
    expect(bad.length === 0, bad.slice(0, 6).join('\n'));
    await fresh(c, base, '?seed=14', seen);
    await startMode(c, 'ai', { holeCount: 6, gobblerMove: 'off', powerUps: true, freeze: true, shield: true, split: true });
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    const live = await snap(c);
    expect(!live.world.powerKinds.includes('freeze') && live.world.powers.every((p) => p.kind !== 'freeze'), `freeze never drops without moving gobblers ${JSON.stringify(live.world.powerKinds)}`);
    return `${combos} combinations`;
  });

  await check('Back works on every view and goes to the page before it', async () => {
    const trail = [];
    const backTo = async (want, how = clickBack) => { await how(); await waitState(want, 4000); trail.push(want); };
    await fresh(c, base, '?seed=17', seen);
    for (const [open, screen] of [['#open-help', 'help'], ['#open-settings', 'settings'], ['#open-campaign', 'campaign'], ['#open-wardrobe', 'wardrobe']]) {
      await c.click(open);
      await waitState(screen);
      await backTo('menu');
    }
    await fresh(c, base, '?seed=17', { ...seen, tiltSteer: true, tiltChosen: true });
    await c.click('#open-settings');
    await c.click('#open-calibrate');
    await waitState('calibrate');
    await backTo('settings');
    await backTo('menu');
    await c.click('#play-ai');
    await waitState('setup');
    await c.click('#start-btn');
    await waitState('place');
    await backTo('setup');
    await c.click('#start-btn');
    await waitState('place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await backTo('paused', () => c.press('Escape'));
    await backTo('select', () => c.click('#resume-btn'));
    await backTo('paused', () => c.click('#pause-btn'));
    await backTo('select', () => c.press('Escape'));
    await fresh(c, base, '?seed=17', { ...seen, holeCount: 0, baseCount: 1 });
    await startMode(c, 'ai');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto the blip');
    await bonk(c);
    await waitState('round', 6000);
    await backTo('paused', () => c.press('Escape'));
    await backTo('round', () => c.press('Escape'));
    await fresh(c, base, '?seed=17', seen);
    await startMode(c, 'pvp');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('handoff');
    expect((await c.evaluate("document.querySelector('#handoff [data-back]').getAttribute('aria-label')")).includes('pause'), 'handoff Back names where it goes');
    await backTo('paused');
    await backTo('handoff', () => c.press('Escape'));
    await c.click('#handoff-go');
    await waitState('place');
    await backTo('paused', () => c.click('#place-back'));
    await sleep(150);
    const hiddenP1 = await drawn();
    expect(hiddenP1.bases.player === 0, `player 2 never sees player 1 blips after Back ${JSON.stringify(hiddenP1.bases)} ${await state(c)}`);
    await fresh(c, base, '?demo&speed=80&seed=2', seen);
    await c.waitFor('document.body.dataset.result', 240000);
    await backTo('menu', () => c.press('Escape'));
    await fresh(c, base, '?seed=17', { ...seen, holeCount: 0, baseCount: 1 });
    await startMode(c, 'ai', { rounds: 3 });
    for (let k = 0; k < 40 && (await state(c)) !== 'over'; k++) {
      await c.waitFor('["select", "round", "over", "place"].includes(document.body.dataset.state)', 30000);
      const st = await state(c);
      if (st === 'round') await c.click('#round');
      else if (st === 'place') { await c.click('#shuffle-btn'); await c.click('#ready-btn'); await sleep(100); }
      else if (st === 'select') {
        await pickLauncher(c);
        await waitState('aim');
        if (await steerUntilTouching(c)) await bonk(c);
        await c.waitFor('document.body.dataset.state !== "aim"', 15000);
        await sleep(100);
      }
    }
    await backTo('menu', () => c.press('Escape'));
    await launchLevel(0);
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'puzzle 1 blip touched');
    await bonk(c);
    await waitState('levelover', 6000);
    await backTo('campaign', () => c.press('Escape'));
    await backTo('menu');
    const exits = await c.evaluate(`Object.fromEntries(['pause', 'round', 'over', 'levelover', 'handoff', 'help', 'tutorial', 'settings', 'calibrate', 'setup', 'campaign', 'wardrobe'].map((id) => [id, { back: document.querySelectorAll('#' + id + ' [data-back]').length, buttons: document.querySelectorAll('#' + id + ' button').length }]))`);
    for (const id of ['pause', 'over', 'levelover']) expect(exits[id].back === 0 && exits[id].buttons >= 2, `${id} uses its own exits, no corner Back: ${JSON.stringify(exits[id])}`);
    expect(exits.round.back === 1 && exits.round.buttons === 1, `the round scene continues on any tap and keeps one corner Pause: ${JSON.stringify(exits.round)}`);
    for (const id of ['handoff', 'help', 'tutorial', 'settings', 'calibrate', 'setup', 'campaign', 'wardrobe']) expect(exits[id].back === 1, `${id} has one Back`);
    return trail.join(' > ');
  });

  await check('the browser and Android back gesture follows the same Back rules, and the first Back on the menu leaves the app', async () => {
    await fresh(c, base, '?seed=17', seen);
    expect(!(await snap(c)).history, 'the menu leaves history alone so back exits the app');
    await c.click('#open-settings');
    await waitState('settings');
    expect((await snap(c)).history, 'one history entry while away from the menu');
    await historyBack();
    await waitState('menu');
    await c.click('#play-ai');
    await waitState('setup');
    await c.click('#start-btn');
    await waitState('place');
    await historyBack();
    await waitState('setup');
    await c.click('#start-btn');
    await waitState('place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await historyBack();
    await waitState('paused');
    await historyBack();
    await waitState('select');
    await c.click('#pause-btn');
    await c.click('#quit-btn');
    await waitState('menu');
    await sleep(300);
    expect(await state(c) === 'menu', 'quitting to the menu never bounces');
    await c.click('#open-wardrobe');
    await waitState('wardrobe');
    await historyBack();
    await waitState('menu');
    await c.click('#play-ai');
    await c.click('#start-btn');
    await waitState('place');
    await c.evaluate("window.__page = 1; document.getElementById('place-back').click(); history.back(); true");
    await sleep(500);
    expect(await state(c) === 'menu' && await c.evaluate('window.__page === 1'), `placement Back then hardware Back is exactly two steps, no double pop: ${await state(c)}`);
    await c.evaluate("setTimeout(() => history.back(), 0); true");
    await c.waitFor('window.__page === undefined', 4000);
    await waitState('menu');
    await c.evaluate("window.__page = 2; true");
    await c.click('#open-settings');
    await waitState('settings');
    await c.click('#close-settings');
    await waitState('menu');
    await c.evaluate("setTimeout(() => history.back(), 0); true");
    await c.waitFor('window.__page === undefined', 4000);
  });

  await check('hold the left or right half of the field to steer; field presses never end the turn', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    await sleep(200);
    expect(await hidden('steer-hint'), 'the steering stickers belong to the guided warm-up only');
    const h0 = (await snap(c)).turn.heading;
    const quick = await holdField('left', 40);
    expect(quick.steer < 0 && quick.steer > -1, `a quick touch only nudges: ${quick.steer}`);
    const left = await holdField('left', 300);
    expect(left.state === 'aim' && left.steer === -1 && left.turn.heading < h0 - 0.2, `left half steers left ${JSON.stringify({ s: left.steer, h0, h: left.turn.heading })}`);
    expect(!left.overlay, 'steering paints no gradient overlay');
    await sleep(60);
    expect((await snap(c)).steer === 0, 'letting go flies straight');
    const h1 = (await snap(c)).turn.heading;
    const right = await holdField('right', 300);
    expect(right.state === 'aim' && right.steer === 1 && right.turn.heading > h1 + 0.2, `right half steers right ${right.steer}`);
    await sleep(40);
    expect(await state(c) === 'aim', 'pressing the field never bonks or ends the turn');
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return (s.armed && s.turn.touching < 0) || s.state !== "aim"; })()', 8000);
    expect(await state(c) === 'aim', 'the steered line is still flying when BONK is pressed');
    await bonk(c);
    await c.waitFor('document.body.dataset.outcome', 3000);
    const end = await c.evaluate('({ outcome: document.body.dataset.outcome, tip: window.wiggleBonk.snapshot().turn?.tip })');
    expect(end.outcome === 'tap', `a BONK with nothing under the tip is a miss ${JSON.stringify(end)}`);
  });

  await check('BONK is ignored until armed, then a BONK with nothing under the tip is a miss', async () => {
    await readyFor('?seed=8', { ...seen, baseCount: 3, holeCount: 0, difficulty: 'easy' });
    await pickLauncher(c);
    await waitState('aim');
    expect(await c.evaluate("document.getElementById('bonk-btn').getAttribute('aria-disabled')") === 'true', 'BONK starts unarmed');
    await bonk(c);
    await c.press(' ');
    await sleep(60);
    let s = await snap(c);
    expect(s.state === 'aim' && !s.armed, `early bonks ignored: ${s.state}`);
    await waitArmed(c);
    s = await snap(c);
    expect(s.turn.tip.y < 380 && s.turn.travelled >= 40, `armed only past midfield: ${JSON.stringify(s.turn.tip)}`);
    expect(await text('bonk-btn') === 'BONK!', await text('bonk-btn'));
    await bonk(c);
    await c.waitFor('document.body.dataset.outcome === "tap"');
    expect(await state(c) === 'resolve', 'turn resolves');
    await sleep(250);
    const t = await c.evaluate("(() => { const r = document.getElementById('toast').getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); return { off: Math.abs((r.top + r.bottom) / 2 - (a.top + a.bottom) / 2), bg: getComputedStyle(document.getElementById('toast')).backgroundColor }; })()");
    expect(t.off < 24 && !/rgba\(.*, 0\.\d+\)/.test(t.bg), `toast sits at the centre of the screen, opaque: ${JSON.stringify(t)}`);
  });

  await check('BONK while the tip touches an enemy blip destroys it, with the tap guide by default', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0 });
    const before = (await snap(c)).world.bases.enemy.filter((b) => b.alive).length;
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await sleep(40);
    const guide = { label: await text('bonk-btn'), hot: await c.evaluate("document.getElementById('bonk-btn').classList.contains('hot')"), ...(await drawn()) };
    expect(guide.label === 'BONK NOW!' && guide.hot && guide.labels === 1 && guide.rings === 1, `tap guide shows by default: ${JSON.stringify({ l: guide.label, labels: guide.labels })}`);
    await bonk(c);
    await c.waitFor('document.body.dataset.outcome === "hit"');
    const after = (await snap(c)).world.bases.enemy.filter((b) => b.alive).length;
    expect(after === before - 1, `enemy blips ${before} -> ${after}`);
    return `enemy blips ${before} -> ${after}`;
  });

  await check('manual placement: add, remove, reject overlap, ready', async () => {
    await fresh(c, base, '?seed=8', { ...seen, baseCount: 3, holeCount: 0, difficulty: 'easy' });
    await startMode(c, 'ai');
    expect(await c.evaluate('document.getElementById("ready-btn").disabled'), 'ready disabled before placing');
    expect((await snap(c)).world.holes.length === 0, 'no gobblers while planting');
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

  await check('Play with Friend hands off between placements and turns, flipping for player 2', async () => {
    await fresh(c, base, '?seed=17', seen);
    expect(await text('play-pvp') === 'Play with Friend', await text('play-pvp'));
    await startMode(c, 'pvp');
    expect((await snap(c)).world.bases.enemy.length === 0, 'player 2 places by hand');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('handoff');
    expect((await text('handoff-title')).includes('Player 2'), 'handoff names player 2');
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
    await c.click('#handoff-go');
    await waitState('select');
    s = await snap(c);
    expect(s.flip && s.turnSide === 'enemy', 'player 2 turn is flipped');
    await pickLauncher(c);
    await waitState('aim');
    const h0 = (await snap(c)).turn.heading;
    const held = await holdField('right', 300);
    expect(held.turn.side === 'enemy' && held.steer === 1 && held.turn.heading > h0 + 0.2, `player 2 holding their right half steers to their right ${h0} -> ${held.turn.heading}`);
    const tipScreen = await toScreen(c, held.turn.tip);
    await sleep(300);
    const later = await toScreen(c, (await snap(c)).turn.tip);
    expect(later.x > tipScreen.x, 'and the line bends right on their flipped screen');
  });

  await check('hiding the page pauses the game', async () => {
    await fresh(c, base, '?seed=6', seen);
    await startMode(c, 'ai');
    await c.evaluate("Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); true");
    await waitState('paused');
    await c.evaluate('delete document.hidden; true');
    await c.click('#resume-btn');
    await waitState('place');
  });

  await check('toasts leave on a timer under reduced motion', async () => {
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      await readyFor('?seed=23', { ...seen, holeCount: 0 });
      await pickLauncher(c);
      await waitState('aim');
      await waitArmed(c);
      await bonk(c);
      await c.waitFor("document.getElementById('toast').classList.contains('show')", 2000);
      await sleep(400);
      expect(await c.evaluate("getComputedStyle(document.getElementById('toast')).opacity") === '1', 'toast visible');
      await sleep(2000);
      const after = await c.evaluate("(() => { const t = document.getElementById('toast'); return { show: t.classList.contains('show'), opacity: getComputedStyle(t).opacity }; })()");
      expect(!after.show && after.opacity === '0', `toast still showing: ${JSON.stringify(after)}`);
    } finally {
      await c.send('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  await check('touch: copy never mentions keys, field halves steer, a second finger BONKs while steering', async () => {
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    c.input.touch = true;
    try {
      await readyFor('?seed=13', { ...seen, holeCount: 0 });
      expect(await c.evaluate("document.body.classList.contains('touch')"), 'touch device detected');
      const selectCopy = await text('prompt-text');
      expect(!/←|→|Space|key/i.test(selectCopy), `select copy: ${selectCopy}`);
      await pickLauncher(c);
      await waitState('aim');
      expect(await text('bonk-btn') === 'Hold a side to steer', await text('bonk-btn'));
      expect(!(await hidden('bonk-btn')) && !(await c.evaluate("document.querySelector('.pad')")), 'BONK visible, no corner pads');
      const right = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left + r.width * 0.85, y: r.top + r.height * 0.45 }; })()");
      const h0 = (await snap(c)).turn.heading;
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: right.x, y: right.y, id: 1 }] });
      await sleep(300);
      const s = await snap(c);
      expect(s.state === 'aim' && s.turn.heading > h0 + 0.2, `right half steers right: ${h0} -> ${s.turn.heading}`);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const box = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left + r.width * 0.15, y: r.top + r.height * 0.45 }; })()");
      const h1 = (await snap(c)).turn.heading;
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 2 }] });
      await sleep(250);
      const t = await snap(c);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      expect(t.state === 'aim' && t.steer === -1 && t.turn.heading < h1 - 0.15, `left half steers left by touch ${t.steer}`);
      const copy = await c.evaluate("document.getElementById('bonk-btn').textContent + ' ' + document.getElementById('prompt-text').textContent");
      expect(!/←|→|Space|key/i.test(copy), `touch copy: ${copy}`);
      if (await state(c) === 'aim') { await waitArmed(c); await bonk(c); }
      await waitState('resolve', 3000);
      await readyFor('?seed=13', { ...seen, holeCount: 0 });
      await pickLauncher(c);
      await waitState('aim');
      expect(await steerUntilTouching(c), 'steered onto an enemy blip');
      const bonkAt = await centre(c, '#bonk-btn');
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }, { x: bonkAt.x, y: bonkAt.y, id: 2 }] });
      await sleep(60);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await c.waitFor('document.body.dataset.outcome === "hit"', 2000);
    } finally {
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
  });

  await check('gobblers and enemy blips hide while blips are planted and return for play', async () => {
    await fresh(c, base, '?seed=8', seen);
    await startMode(c, 'ai');
    await sleep(80);
    expect((await snap(c)).world.holes.length === 0 && (await drawn()).holes === 0, 'no gobblers exist or draw while placing');
    expect((await drawn()).bases.enemy === 0, 'enemy blips stay hidden while placing');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await sleep(80);
    const s = await snap(c);
    expect(s.world.holes.length > 0 && (await drawn()).holes === s.world.holes.length, 'every gobbler drawn once play starts');
    expect((await drawn()).bases.enemy === s.world.bases.enemy.length, 'enemy blips drawn once play starts');
    for (const side of ['enemy', 'player']) {
      const guarded = s.world.bases[side].filter((b) => s.world.holes.some((h) => Math.abs(h.x - b.x) < 4)).length;
      expect(guarded >= 2, `${side} lanes guarded: ${guarded}`);
    }
  });

  await check('turning the tap guide off hides TAP stickers, rings and the BONK NOW pulse', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0, tapGuide: false });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await sleep(40);
    const g = { label: await text('bonk-btn'), hot: await c.evaluate("document.getElementById('bonk-btn').classList.contains('hot')"), ...(await drawn()) };
    expect(g.label === 'BONK!' && !g.hot && g.labels === 0 && g.rings === 0, JSON.stringify({ l: g.label, hot: g.hot, labels: g.labels }));
    await bonk(c);
    await c.waitFor('document.body.dataset.outcome === "hit"');
  });

  await check('a hit shakes the screen lightly and buzzes; reduced motion keeps only the buzz', async () => {
    for (const reduce of [false, true]) {
      await c.send('Emulation.setEmulatedMedia', { features: reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
      await readyFor('?seed=13', { ...seen, holeCount: 0, vibration: true });
      await c.evaluate('window.__buzz = []; navigator.vibrate = (p) => { window.__buzz.push(p); return true; }; true');
      await pickLauncher(c);
      await waitState('aim');
      expect(await steerUntilTouching(c), 'steered onto an enemy blip');
      await bonk(c);
      await c.waitFor('document.body.dataset.outcome === "hit"');
      await sleep(30);
      const s = await snap(c);
      const d = await drawn();
      const buzz = await c.evaluate('window.__buzz');
      if (reduce) expect(s.shakePeak === 0 && d.shake.x === 0 && d.shake.y === 0, `no shake ${JSON.stringify(d.shake)}`);
      else expect(s.shakePeak === 1 && (d.shake.x !== 0 || d.shake.y !== 0) && Math.abs(d.shake.x) <= 5, `shake ${JSON.stringify(d.shake)}`);
      expect(buzz.some((p) => JSON.stringify(p) === '[40,30,90]'), `haptic ${JSON.stringify(buzz)}`);
    }
    await c.send('Emulation.setEmulatedMedia', { features: [] });
  });

  await check('best of 3: round sheet, pips and the bots opening round 2', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0, baseCount: 1 }, { rounds: 3 });
    expect(await c.evaluate("document.querySelectorAll('#pips-you i').length") === 2, 'two pips for best of 3');
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto the only enemy blip');
    await bonk(c);
    await waitState('round', 6000);
    expect(await text('round-you') === '1' && await text('round-them') === '0', 'tally 1 : 0');
    expect((await text('round-kicker')) === 'Round 1 of 3', await text('round-kicker'));
    expect(/First to 2/.test(await text('round-text')), await text('round-text'));
    await sleep(700);
    const tally = await c.evaluate("(() => { const mid = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, h: r.height, w: r.width }; }; const icons = [...document.querySelectorAll('#round .tally-blip')].map(mid); const names = ['round-you-name', 'round-them-name'].map((id) => mid(document.getElementById(id))); const digits = ['round-you', 'round-them'].map((id) => mid(document.getElementById(id))); const group = (i) => (icons[i].y - icons[i].h / 2 + names[i].y + names[i].h / 2) / 2; return { icon: Math.min(...icons.map((r) => r.h)), sameSize: Math.abs(icons[0].w - icons[1].w), under: Math.max(...icons.map((r, i) => Math.abs(r.x - names[i].x))), centred: Math.max(...digits.map((d, i) => Math.abs(d.y - group(i)))), level: Math.abs(digits[0].y - digits[1].y) }; })()");
    expect(tally.icon >= 40 && tally.sameSize < 1 && tally.under < 2 && tally.centred < 6 && tally.level < 1, `tally avatars 40px, equal, names centred under them, scores level and centred on each group: ${JSON.stringify(tally)}`);
    expect(await hidden('hud'), 'hud hidden behind the round sheet');
    await c.click('#round');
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

  await check('themes change the board: ice slides, windy blows with visible streaks', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0 }, { theme: 'ice' });
    await sleep(80);
    expect((await snap(c)).world.theme === 'ice' && (await drawn()).theme === 'ice', 'ice board');
    await pickLauncher(c);
    await waitState('aim');
    const held = await holdField('right', 400);
    await sleep(250);
    const later = await snap(c);
    expect(later.turn.heading > held.turn.heading + 0.03, `the line keeps turning on ice ${held.turn.heading} -> ${later.turn.heading}`);
    await readyFor('?seed=13', { ...seen, holeCount: 0 }, { theme: 'windy' });
    await sleep(120);
    const w = await snap(c);
    const d = await drawn();
    expect(w.world.theme === 'windy' && Math.abs(w.world.wind) > 0 && d.streaks > 0, `windy board ${w.world.wind} streaks ${d.streaks}`);
    await pickLauncher(c);
    await waitState('aim');
    const t0 = (await snap(c)).turn.tip;
    await sleep(700);
    const t1 = (await snap(c)).turn;
    expect(Math.sign(t1.tip.x - t0.x) === Math.sign(w.world.wind) && Math.abs(t1.tip.x - t0.x) > 4, `wind drift ${t0.x} -> ${t1.tip.x}`);
  });

  await check('moving gobblers wander during a turn and stay put between turns', async () => {
    await readyFor('?seed=14', { ...seen, holeCount: 6 }, { gobblerMove: 'fast' });
    await sleep(80);
    const still = (await drawn()).holePositions;
    expect(JSON.stringify(still) === JSON.stringify((await snap(c)).world.holes.map((h) => ({ x: h.x, y: h.y, r: h.r }))), 'planted spots while choosing a launcher');
    await pickLauncher(c);
    await waitState('aim');
    await sleep(500);
    const moving = (await drawn()).holePositions;
    expect(moving.some((h, i) => Math.abs(h.x - still[i].x) > 2), 'gobblers moved once the line launched');
  });

  await check('power-ups: shield saves the line, split forks it, freeze stops the wanderers', async () => {
    await launchLevel(4, seen, { stars: [1, 1, 1, 1] });
    await sleep(100);
    let s = await snap(c);
    expect(s.world.powers[0].kind === 'shield' && (await drawn()).powers.includes('shield'), 'shield bubble drawn');
    await c.tapAt(...Object.values(await toScreen(c, s.world.bases.player[0])));
    await waitState('aim');
    await c.waitFor('window.wiggleBonk.snapshot().turn && window.wiggleBonk.snapshot().turn.shield', 3000);
    expect((await drawn()).shields >= 1, 'shield bubble around the tip');
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || (s.turn && !s.turn.shield); })()', 5000);
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || s.turn.tip.y < 340; })()', 5000);
    s = await snap(c);
    expect(s.state === 'aim' && s.turn.tip.y < 360, `survived the gobbler wall ${s.state} ${JSON.stringify(s.turn?.tip)}`);
    await launchLevel(6, seen, { stars: Array(6).fill(1) });
    s = await snap(c);
    await c.tapAt(...Object.values(await toScreen(c, s.world.bases.player[0])));
    await c.waitFor('window.wiggleBonk.snapshot().turn && window.wiggleBonk.snapshot().turn.twin', 3000);
    await sleep(60);
    expect((await drawn()).branches === 2, 'two branches drawn');
    await launchLevel(9, seen, { stars: Array(9).fill(1) });
    s = await snap(c);
    await c.tapAt(...Object.values(await toScreen(c, s.world.bases.player[0])));
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || (s.turn && s.turn.frozen); })()', 4000);
    const f0 = (await drawn()).holePositions;
    await sleep(300);
    const d = await drawn();
    expect((await snap(c)).turn?.frozen && d.frozen && JSON.stringify(d.holePositions) === JSON.stringify(f0), 'frozen gobblers stop and turn icy');
  });

  await check('dodge: the armed blip shows its hop arrow, hops when the comet nears and the arrow is spent', async () => {
    await launchLevel(12, seen, { stars: Array(12).fill(1) });
    await sleep(100);
    let s = await snap(c);
    expect(s.world.dodges.enemy && (await drawn()).dodges.includes('enemy'), 'hop arrow drawn on the armed blip');
    const x0 = s.world.bases.enemy[0].x;
    await c.tapAt(...Object.values(await toScreen(c, s.world.bases.player[0])));
    await waitState('aim');
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || (s.turn && s.turn.dodged); })()', 6000);
    await sleep(60);
    s = await snap(c);
    expect(s.world.dodges.enemy === null && s.world.bases.enemy[0].x > x0 + 20 && !(await drawn()).dodges.length && /Nope/.test(await text('toast')), `hopped right with a Nope ${x0} -> ${s.world.bases.enemy[0].x}`);
  });

  await check('dodge arming is explicit: pick a blip, then Left or Right, then Confirm, by mouse and by keyboard, mirrored for a flipped turn', async () => {
    const owe = async (side, mode) => {
      await fresh(c, base, '?seed=5', seen);
      await startMode(c, mode);
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      if (mode === 'pvp') {
        await waitState('handoff');
        await c.click('#handoff-go');
        await waitState('place');
        await c.click('#shuffle-btn');
        await c.click('#ready-btn');
        await waitState('handoff');
        await c.click('#handoff-go');
      }
      try { await waitState('select', 20000); } catch { throw new Error(`no select before arming: ${await state(c)}`); }
      await c.evaluate(`(() => { const r = JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')); r.round.turnSide = ${JSON.stringify(side)}; r.round.world.dodgeOwed = { [${JSON.stringify(side)}]: true }; localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify(r)); return true; })()`);
      await c.navigate(`${base}?seed=5`);
      if (mode === 'pvp') { await waitState('handoff', 5000); await c.click('#handoff-go'); }
      try { await waitState('arm', 5000); } catch { throw new Error(`resume did not arm: ${await state(c)} ${JSON.stringify((await snap(c)).world?.dodgeOwed)}`); }
    };
    const bar = () => c.evaluate("['arm-left', 'arm-right', 'arm-confirm'].map((id) => { const b = document.getElementById(id); return [b.disabled, b.getAttribute('aria-pressed')]; })");
    await owe('player', 'ai');
    expect(!(await hidden('armbar')) && (await bar()).every(([d]) => d), 'Left, Right and Confirm wait for a blip');
    let s = await snap(c);
    await c.tapAt(...Object.values(await toScreen(c, s.world.bases.player[1])));
    expect((await bar())[2][0] && !(await bar())[0][0], 'a picked blip enables the directions but not Confirm');
    expect((await snap(c)).state === 'arm', 'tapping a blip never arms it by itself');
    await c.click('#arm-left');
    expect((await bar())[0][1] === 'true' && !(await bar())[2][0], 'Left is pressed and Confirm is ready');
    await sleep(80);
    const marks = (await drawn()).dodgeMarks;
    expect(marks.length === 1 && marks[0].index === 1 && marks[0].screenDir === -1, `the preview arrow points left on screen: ${JSON.stringify(marks)}`);
    await c.click('#arm-confirm');
    await waitState('select', 4000);
    s = await snap(c);
    expect(s.world.dodges.player.index === 1 && s.world.dodges.player.dir === -1 && await hidden('armbar'), `armed left on blip 1: ${JSON.stringify(s.world.dodges.player)}`);
    await owe('player', 'ai');
    await c.press('ArrowRight');
    await c.press('Enter');
    expect(await c.evaluate("document.activeElement.id") === 'arm-left' && (await snap(c)).state === 'arm', 'Enter without a direction moves focus to the direction buttons');
    await c.press('ArrowRight');
    expect(await c.evaluate("document.activeElement.id") === 'arm-right', 'arrow keys switch the direction');
    await c.press('Tab');
    await c.press('Enter');
    await waitState('select', 4000);
    expect((await snap(c)).world.dodges.player.dir === 1, 'keyboard arms to the right');
    await owe('enemy', 'pvp');
    s = await snap(c);
    expect(s.flip, 'the second player sees the board flipped');
    await c.tapAt(...Object.values(await toScreen(c, s.world.bases.enemy[0])));
    await c.click('#arm-right');
    await sleep(80);
    const flipped = (await drawn()).dodgeMarks[0];
    expect(flipped && flipped.screenDir === 1, `the arrow faces the flipped player's right: ${JSON.stringify(flipped)}`);
    await c.click('#arm-confirm');
    await waitState('select', 4000);
    expect((await snap(c)).world.dodges.enemy.dir === -1, 'screen right on a flipped board is world left');
  });

  await check('puzzles: stars, saved progress and unlocking in order', async () => {
    await launchLevel(0);
    expect(await text('score-you-name') === 'Shots left' && await text('score-you') === '4', 'shots left in the HUD');
    const icons = await c.evaluate("(() => { const t = getComputedStyle(document.querySelector('.score-them .dot')); const y = getComputedStyle(document.querySelector('.score-you .dot')); return { target: t.backgroundImage, star: y.clipPath, bg: y.backgroundColor }; })()");
    expect(/radial/.test(icons.target) && /255, 210, 63/.test(icons.bg), `neutral counters (ink target, sun shot dot), not team dots: ${JSON.stringify(icons)}`);
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'touching the blip');
    await bonk(c);
    await waitState('levelover', 6000);
    expect(await c.evaluate("document.querySelectorAll('#level-stars i.on').length") === 3, '3 stars at par');
    expect(!(await hidden('level-next')), 'next puzzle offered');
    const progress = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.campaign.v1'))");
    expect(progress.stars[0] === 3, JSON.stringify(progress));
    await c.click('#level-list');
    await waitState('campaign');
    const tiles = await c.evaluate("[...document.querySelectorAll('.level-tile')].map((t) => t.getAttribute('aria-disabled'))");
    expect(tiles[0] === 'false' && tiles[1] === 'false' && tiles.slice(2).every((x) => x === 'true'), `unlock order ${tiles}`);
    expect(/3 of 39/.test(await text('campaign-stars')), await text('campaign-stars'));
    await c.click('.level-tile[data-level="5"]');
    await sleep(150);
    expect(await state(c) === 'campaign' && /Clear puzzle 5 first/.test(await text('toast')), `locked puzzle explains itself: ${await text('toast')}`);
  });

  await check('wardrobe: locked outfits explain themselves, unlocked ones are worn in play without changing team shapes', async () => {
    await fresh(c, base, '?seed=13', { ...seen, holeCount: 0 });
    await c.click('#open-wardrobe');
    await waitState('wardrobe');
    await c.click('.outfit-card[data-outfit="bowtie"]');
    await sleep(100);
    expect(/Win 1 match/.test(await text('toast')), await text('toast'));
    const card = await c.evaluate("(() => { const c = document.querySelector('.outfit-card[data-outfit=bowtie]'); const heights = [...document.querySelectorAll('.outfit-card')].map((x) => Math.round(x.getBoundingClientRect().height)); return { status: c.querySelector('.outfit-status').textContent, pill: c.querySelector('.outfit-progress').textContent, heights: new Set(heights).size }; })()");
    expect(card.status === 'Win 1 vs bots' && card.pill === '0 / 1 wins' && card.heights === 1, JSON.stringify(card));
    await setViewport(c, { width: 360, height: 640 });
    const fold = await c.evaluate("(() => { const cards = [...document.querySelectorAll('.outfit-card')]; const sub = document.getElementById('wardrobe-sub').getBoundingClientRect(); return { sub: sub.height, row2: cards[3].getBoundingClientRect().bottom, vh: innerHeight, preview: cards[0].querySelector('canvas').getBoundingClientRect().width }; })()");
    await setViewport(c, { width: 390, height: 844 });
    expect(fold.sub < 34 && fold.row2 <= fold.vh && fold.preview >= 96, `wardrobe fits a locked row above the fold at 360x640: ${JSON.stringify(fold)}`);
    expect((JSON.parse(await c.evaluate("localStorage.getItem('wiggle-bonk.settings.v1')")).outfit ?? 'none') === 'none', 'locked outfit not worn');
    await c.evaluate("localStorage.setItem('wiggle-bonk.stats.v1', JSON.stringify({ wins: 1 })); true");
    await clickBack();
    await c.click('#open-wardrobe');
    await waitState('wardrobe');
    await c.click('.outfit-card[data-outfit="bowtie"]');
    expect(await c.evaluate("document.querySelector('.outfit-card[data-outfit=bowtie]').getAttribute('aria-pressed')") === 'true', 'bow tie worn');
    await c.navigate(`${base}?seed=13`);
    await waitState('menu');
    await startMode(c, 'ai');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await sleep(80);
    const d = await drawn();
    expect(d.outfits === d.bases.player && d.shapes.player === 'round' && d.shapes.enemy === 'square', `outfits ${d.outfits} on ${d.bases.player} blips, shapes ${JSON.stringify(d.shapes)}`);
  });

  await check('the daily board is the same seeded layout for everyone today, whatever their setup', async () => {
    await fresh(c, base, '', { ...seen, holeCount: 0, baseCount: 8 });
    expect(/^[A-Z][a-z]{2} \d{1,2}$/.test(await text('daily-chip')), `chip ${await text('daily-chip')}`);
    await startMode(c, 'daily');
    const s = await snap(c);
    const fixed = boardFor(dailySetup(new Date()));
    const seed = roundSeed(dailySeed(new Date()), 1);
    const expected = createWorld(seed, fixed).world;
    expect(JSON.stringify(s.world.bases.enemy) === JSON.stringify(expected.bases.enemy), 'bot blips match the UTC date seed');
    expect(s.daily === dateKey(new Date()) && s.mode === 'daily' && s.world.theme === fixed.theme, `daily ${s.daily}`);
    const tag = await c.evaluate("(() => { const t = document.querySelector('#place-text .daily-tag'); return t && { text: t.textContent, transform: getComputedStyle(t).transform }; })()");
    expect(tag && /^[A-Z][a-z]{2} \d{1,2}$/.test(tag.text) && tag.transform === 'none', `date sits in the hint pill: ${JSON.stringify(tag)}`);
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await c.waitFor('["select", "ai"].includes(document.body.dataset.state)', 8000);
    const played = await snap(c);
    const holes = placeGobblers({ ...expected, bases: played.world.bases }, seed, fixed).world.holes;
    expect(JSON.stringify(played.world.holes) === JSON.stringify(holes), `gobblers follow the date seed and the planted lanes ${JSON.stringify(played.world.holes).slice(0, 120)} vs ${JSON.stringify(holes).slice(0, 120)}`);
    await waitState('select', 15000);
    expect(await c.evaluate("Boolean(document.querySelector('#prompt-text .daily-tag'))"), 'date in the prompt pill during play');
    await c.press('Escape');
    await c.click('#quit-btn');
    await waitState('menu');
    await c.navigate(`${base}?seed=99`);
    await waitState('menu');
    await startMode(c, 'daily');
    expect(JSON.stringify((await snap(c)).world.bases.enemy) === JSON.stringify(s.world.bases.enemy), 'replaying gives the same board');
    expect(clampSetup(dailySetup(new Date())).difficulty === 'medium', 'medium bots');
  });

  await check('daily runs count from the first Ready: quitting is a scored loss, backing out before that is free, replays are practice', async () => {
    const today = dateKey(new Date());
    const store = () => c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.daily.v1') || '{}')");
    await fresh(c, base, '', seen);
    await startMode(c, 'daily');
    await c.click('#place-back');
    await waitState('setup');
    expect(!(await store())[today], 'backing out of the first placement records nothing');
    await c.click('#start-btn');
    await waitState('place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    let st = await store();
    expect(st[today]?.status === 'playing', `attempt marked on Ready ${JSON.stringify(st)}`);
    await c.click('#pause-btn');
    expect(await hidden('restart-btn'), 'no Start over on the daily board');
    await c.click('#quit-btn');
    await waitState('menu');
    st = await store();
    expect(st[today].status === 'abandoned' && st[today].result === 'lose', `quitting abandons ${JSON.stringify(st)}`);
    expect(await text('daily-chip') === 'Lost 0-0', `chip ${await text('daily-chip')}`);
    const before = JSON.stringify(st);
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await c.press('Escape');
    await waitState('paused');
    await c.click('#quit-btn');
    await waitState('menu');
    expect(JSON.stringify(await store()) === before, 'practice runs never touch the scored entry');
    await c.evaluate("localStorage.removeItem('wiggle-bonk.daily.v1'); true");
    await c.navigate(base);
    await waitState('menu');
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await c.press('Escape');
    await c.click('#quit-btn');
    await waitState('menu');
    st = await store();
    expect(st[today].status === 'abandoned', `quitting abandons ${JSON.stringify(st)}`);
  });

  await check('a scored daily attempt shows on the menu chip', async () => {
    const today = dateKey(new Date());
    await fresh(c, base, '', seen);
    await c.evaluate(`localStorage.setItem('wiggle-bonk.daily.v1', JSON.stringify({ '${today}': { result: 'win', score: '3-1', rounds: 4, bonks: 13 } })); true`);
    await c.navigate(base);
    await waitState('menu');
    expect(await text('daily-chip') === 'Won 3-1', `chip ${await text('daily-chip')}`);
  });

  await check('legacy saved settings carry over to the new name and seed the bot setup', async () => {
    await c.navigate(base);
    await c.evaluate(`localStorage.clear(); localStorage.setItem('tracer.settings.v2', JSON.stringify({ tutorialSeen: true, calibrated: true, difficulty: 'hard', sound: false, holeCount: 3 })); true`);
    await c.navigate(base);
    await waitState('menu');
    expect(await text('diff-chip') === 'Custom' && (await snap(c)).setupStore.ai.custom.difficulty === 'hard', 'difficulty carried over');
    await c.click('#play-ai');
    expect(await c.evaluate("document.getElementById('setup-form').elements.holeCount.value") === '3', 'board carried over');
  });

  await check('portrait container on desktop: centered, 9:19.5 to 9:16, field inside', async () => {
    try {
      await setViewport(c, { width: 1280, height: 800, mobile: false });
      await fresh(c, base, '?seed=18', seen);
      const box = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); const g = document.getElementById('game').getBoundingClientRect(); const a = document.getElementById('app'); return { l: r.left, r: innerWidth - r.right, w: r.width, h: r.height, cw: a.clientWidth, ch: a.clientHeight, gw: g.width, gh: g.height }; })()");
      const ratio = box.w / box.h;
      expect(ratio >= 9 / 19.5 - 0.01 && ratio <= 9 / 16 + 0.01, `ratio ${ratio}`);
      expect(Math.abs(box.l - box.r) < 2, `centered ${box.l} vs ${box.r}`);
      expect(Math.abs(box.gw - box.cw) < 1 && Math.abs(box.gh - box.ch) < 1, `canvas fills the inside of the frame ${JSON.stringify(box)}`);
      expect((await c.evaluate('getComputedStyle(document.body).backgroundImage')).includes('gradient'), 'backdrop outside the container');
      await setViewport(c, { width: 390, height: 844 });
      const phone = await c.evaluate("document.getElementById('app').getBoundingClientRect().width");
      expect(Math.abs(phone - 390) < 1, `phones use the full width: ${phone}`);
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('toggle knobs sit centred in their tracks and segmented controls share single dividers', async () => {
    await fresh(c, base, '?seed=18', seen);
    await c.click('#open-settings');
    await sleep(400);
    const knobs = await c.evaluate(`[...document.querySelectorAll('#settings .switch')].map((sw) => {
      const r = sw.getBoundingClientRect(); const cs = getComputedStyle(sw); const k = getComputedStyle(sw, '::after');
      const bw = parseFloat(cs.borderTopWidth); const innerH = r.height - 2 * bw; const kh = parseFloat(k.height);
      const label = sw.parentElement.querySelector('.toggle-text').getBoundingClientRect();
      return { inset: (innerH - kh) / 2, left: parseFloat(k.left), box: k.boxSizing, mid: Math.abs((label.top + label.bottom) / 2 - (r.top + r.bottom) / 2) };
    })`);
    expect(knobs.every((k) => k.box === 'border-box' && Math.abs(k.inset - k.left) < 0.6 && k.mid < 4), `knobs ${JSON.stringify(knobs)}`);
    await clickBack();
    await c.click('#play-ai');
    await c.evaluate("document.getElementById('custom').open = true; true");
    await sleep(400);
    const seg = await c.evaluate(`[...document.querySelectorAll('#setup .seg')].filter((s) => s.offsetParent).map((s) => {
      const labels = [...s.querySelectorAll('label')]; const rs = labels.map((l) => l.getBoundingClientRect());
      const gaps = rs.slice(1).map((r, i) => r.left - rs[i].right);
      const dividers = labels.slice(1).map((l) => getComputedStyle(l).borderLeftWidth);
      const spans = labels.map((l) => getComputedStyle(l.querySelector('span')).borderLeftWidth);
      return { gaps, dividers, spans, radius: getComputedStyle(s).borderTopLeftRadius, overflow: getComputedStyle(s).overflow };
    })`);
    expect(seg.length >= 4 && seg.every((g) => g.gaps.every((x) => Math.abs(x) < 0.6) && g.dividers.every((d) => d === '3px') && g.spans.every((d) => d === '0px') && g.overflow === 'hidden' && parseFloat(g.radius) > 20), JSON.stringify(seg[0]));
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
      await fresh(c, base, '?seed=18', { sound: false, vibration: false, tiltSteer: true, tiltChosen: true });
      await c.click('#play-ai');
      await waitState('select', 15000);
      await c.evaluate("window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 0 })); true");
      await c.waitFor("!document.getElementById('goal-calib').hidden", 2000);
      await audit('warm-up step 1');
      await c.click('#goal-calib');
      await waitState('calibrate');
      await audit('calibrate');
      await fresh(c, base, '?seed=18', { ...seen, powerUps: true, gobblerMove: 'off', holeCount: 0 });
      await audit('menu');
      await c.click('#open-help');
      await audit('help chooser');
      await c.click('#help-cards');
      for (let i = 0; i < 7; i++) {
        if (i) { await c.click('#tut-next'); await sleep(600); }
        await audit(`card ${i + 1}`);
      }
      await clickBack();
      await clickBack();
      await c.click('#open-settings');
      await audit('settings');
      await clickBack();
      await c.click('#open-campaign');
      await audit('campaign');
      await clickBack();
      await c.click('#open-wardrobe');
      await sleep(200);
      await audit('wardrobe');
      await clickBack();
      await c.click('#play-daily');
      await audit('daily setup');
      await clickBack();
      await c.click('#play-ai');
      await audit('setup with reasons');
      await c.evaluate("document.getElementById('setup').scrollTop = 99999; true");
      await sleep(200);
      await audit('setup scrolled');
      await c.click('#start-btn');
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
        await readyFor('?seed=13', { ...seen, powerUps: true, gobblerMove: 'slow' });
        await pickLauncher(c);
        await waitState('aim');
        for (let k = 0; k < 12 && (await state(c)) === 'aim'; k++) {
          for (const issue of await layoutIssues(c)) found.push(`aim with moving gobblers @${vp.width}x${vp.height}: ${issue}`);
          await sleep(120);
        }
      }
      await setViewport(c, { width: 390, height: 844 });
      await readyFor('?seed=13', { ...seen, holeCount: 0, baseCount: 1 });
      await pickLauncher(c);
      await waitState('aim');
      expect(await steerUntilTouching(c), 'steered onto an enemy blip');
      await bonk(c);
      await waitState('round', 6000);
      await audit('round');
      await fresh(c, base, '?seed=17', seen);
      await startMode(c, 'pvp');
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await audit('handoff');
      await launchLevel(0);
      await pickLauncher(c);
      await waitState('aim');
      if (await steerUntilTouching(c)) await bonk(c);
      await waitState('levelover', 8000);
      await audit('puzzle cleared');
      await fresh(c, base, '?demo&speed=80&seed=2', seen);
      await c.waitFor('document.body.dataset.result', 240000);
      await audit('match win');
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
    expect(found.length === 0, found.join('\n'));
  });

  await check('warm-up guides and pop-ups such as BONK! sit clear of the HUD, centred, at every viewport', async () => {
    const found = [];
    const audit = async (label, vp) => { for (const issue of await layoutIssues(c)) found.push(`${label} @${vp.width}x${vp.height}: ${issue}`); };
    try {
      for (const vp of VIEWPORTS) {
        await setViewport(c, vp);
        await fresh(c, base, '?seed=1', { calibrated: true, sound: false, vibration: false, guided: true });
        await c.click('#open-help');
        await c.click('#help-warmup');
        await waitState('select', 15000);
        for (let step = 0; step < 3; step++) {
          let bonked = false;
          for (let attempt = 0; attempt < 3 && !bonked; attempt++) {
            await c.waitFor('document.body.dataset.state === "select" && window.wiggleBonk.snapshot().mode === "guided"', 20000);
            await audit(`warm-up step ${step + 1} select`, vp);
            await pickLauncher(c);
            await waitState('aim');
            await sleep(150);
            await audit(`warm-up step ${step + 1} aim`, vp);
            if (await steerUntilTouching(c)) {
              await bonk(c);
              await c.waitFor("document.querySelector('#toast.show.hit') !== null", 2000);
              await sleep(250);
              await audit(`warm-up step ${step + 1} BONK burst`, vp);
              bonked = true;
            } else await c.waitFor('window.wiggleBonk.snapshot().state !== "aim"', 9000);
          }
          expect(bonked, `bonked in warm-up step ${step + 1} @${vp.width}x${vp.height}`);
          await waitState('levelover', 8000);
          await audit(`warm-up step ${step + 1} cleared`, vp);
          if (step < 2) await c.click('#level-next');
        }
      }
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
      await readyFor('?seed=21', { ...seen, holeCount: 0 });
      const issues = await layoutIssues(c);
      await pickLauncher(c);
      await waitState('aim');
      issues.push(...await layoutIssues(c));
      expect(issues.length === 0, issues.join('\n'));
      await waitArmed(c);
      await bonk(c);
      await waitState('resolve', 3000);
    } finally {
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('"Too slow!" while tracing shows on the BONK button, not over the bog', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || s.turn.touching < 0; })()', 4000);
    const s = await snap(c);
    if (s.state === 'aim') {
      const p = { text: await text('bonk-btn'), slow: await c.evaluate("document.getElementById('bonk-btn').classList.contains('slow')"), toast: await c.evaluate("document.getElementById('toast').classList.contains('show')") };
      expect(p.text === 'Too slow!' && p.slow && !p.toast, JSON.stringify(p));
    }
    await waitState('resolve', 8000);
    return s.state === 'aim' ? 'slip seen on the button' : 'turn ended before slipping';
  });

  await check('placement hints are properly capitalised', async () => {
    await fresh(c, base, '?seed=17', seen);
    await startMode(c, 'ai');
    const first = await text('place-text');
    await c.click('#shuffle-btn');
    const ready = await text('place-text');
    expect(first.startsWith('Tap your patch') && ready === 'Ready when you are!', `${first} / ${ready}`);
    await fresh(c, base, '?seed=17', seen);
    await startMode(c, 'pvp');
    expect((await text('place-text')).startsWith('Player 1, tap your patch'), await text('place-text'));
  });

  await check('destroyed blips keep their team shape and the touched face draws above the tip', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0 });
    await pickLauncher(c);
    await waitState('aim');
    expect(await steerUntilTouching(c), 'steered onto an enemy blip');
    await sleep(30);
    expect((await drawn()).faceOnTop, 'face redrawn above the tip');
    await bonk(c);
    await c.waitFor('document.body.dataset.outcome === "hit"');
    await sleep(60);
    expect((await drawn()).puddles.includes('square'), JSON.stringify((await drawn()).puddles));
  });

  await check('Let\'s go ignores a second press while a match is starting', async () => {
    await fresh(c, base, '?seed=17', seen);
    await c.click('#play-ai');
    await waitState('setup');
    await c.evaluate("(() => { const b = document.getElementById('start-btn'); b.click(); b.click(); return true; })()");
    await waitState('place');
    await sleep(200);
    const s = await snap(c);
    expect(s.matches === 1 && s.mode === 'ai', `matches ${s.matches} mode ${s.mode}`);
  });

  await check('calibration walks neutral, right, left and a live test, then saves neutral and sensitivity', async () => {
    await fresh(c, base, '?seed=17', { ...seen, tiltSteer: true, tiltChosen: true });
    await c.click('#open-settings');
    await c.click('#open-calibrate');
    await waitState('calibrate');
    const lean = (gamma) => c.evaluate(`(() => { clearInterval(window.__tilt); window.__tilt = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: ${gamma} })), 30); return true; })()`);
    const step = () => c.evaluate('document.getElementById("calibrate").dataset.step');
    await lean(6);
    await sleep(150);
    await c.click('#calib-set');
    await sleep(100);
    expect(await c.evaluate("document.getElementById('calib-skip').disabled && document.getElementById('calib-set').disabled && document.querySelector('#calibrate [data-back]').disabled"), 'buttons locked while sampling');
    expect(!(await c.click('#calib-skip')), 'skip cannot fire mid-sample');
    await c.waitFor('document.getElementById("calibrate").dataset.step === "right"', 3000);
    await lean(8);
    await c.click('#calib-set');
    await sleep(800);
    expect(await step() === 'right', 'a tiny tilt does not advance');
    await lean(26);
    await c.click('#calib-set');
    await c.waitFor('document.getElementById("calibrate").dataset.step === "left"', 3000);
    await lean(-14);
    await c.click('#calib-set');
    await c.waitFor('document.getElementById("calibrate").dataset.step === "test"', 3000);
    expect(/Sensitivity/.test(await c.evaluate("document.getElementById('calib-text').textContent")), 'test step shows the sensitivity');
    await c.click('#calib-set');
    await waitState('settings', 3000);
    const saved = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.settings.v1'))");
    await c.evaluate('clearInterval(window.__tilt); true');
    expect(Math.abs(saved.neutralTilt) > 1 && saved.tiltSensitivity !== 1 && saved.calibrated, JSON.stringify(saved));
  });

  await check('tilt steering only steers when switched on', async () => {
    for (const tiltSteer of [false, true]) {
      await readyFor('?seed=13', { ...seen, holeCount: 0, tiltSteer, tiltChosen: true, neutralTilt: 0 });
      await c.evaluate("window.__tilt = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 20 })), 30); true");
      await pickLauncher(c);
      await waitState('aim');
      await sleep(300);
      const s = await snap(c);
      await c.evaluate('clearInterval(window.__tilt); true');
      expect(tiltSteer ? s.steer > 0.3 && !(await hidden('tiltmeter')) : s.steer === 0 && await hidden('tiltmeter'), `tiltSteer=${tiltSteer} steer=${s.steer}`);
    }
  });

  await check('with tilt, a tap anywhere bonks and Pause still pauses', async () => {
    for (const tiltSteer of [false, true]) {
      await readyFor('?seed=13', { ...seen, holeCount: 0, tiltSteer, tiltChosen: true, neutralTilt: 0 });
      await c.evaluate("window.__tilt = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 0 })), 30); true");
      await pickLauncher(c);
      await waitState('aim');
      await c.waitFor('document.getElementById("bonk-btn").getAttribute("aria-disabled") === "false"', 5000);
      await c.tapAt(30, 420);
      await sleep(150);
      const after = await state(c);
      expect(tiltSteer ? after !== 'aim' : after === 'aim', `tiltSteer=${tiltSteer} state=${after}`);
      if (tiltSteer) {
        await readyFor('?seed=13', { ...seen, holeCount: 0, tiltSteer, tiltChosen: true, neutralTilt: 0 });
        await pickLauncher(c);
        await waitState('aim');
        await c.click('#pause-btn');
        await waitState('paused');
      }
      await c.evaluate('clearInterval(window.__tilt); true');
    }
  });

  await check('the setup and settings bars stay compact at 360x640', async () => {
    try {
      await setViewport(c, { width: 360, height: 640 });
      await fresh(c, base, '?seed=18', { sound: false, vibration: false, guided: true });
      await waitState('menu');
      for (const [open, id] of [['#open-settings', 'settings'], ['#play-ai', 'setup']]) {
        await c.click(open);
        await sleep(300);
        const bar = await c.evaluate(`(() => { const b = document.querySelector('#${id} .settings-actions').getBoundingClientRect(); const tops = [...document.querySelectorAll('#${id} .settings-actions .btn')].filter((x) => !x.hidden).map((x) => Math.round(x.getBoundingClientRect().top)); const s = document.getElementById('${id}'); return { h: b.height, rows: new Set(tops).size, scrollable: s.scrollHeight > s.clientHeight + 4, cue: !s.classList.contains('at-end') }; })()`);
        expect(bar.h <= 72 && bar.rows === 1 && (!bar.scrollable || bar.cue), `${id} ${JSON.stringify(bar)}`);
        await clickBack();
        await waitState('menu');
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
      await startMode(c, 'ai');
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
      if (path === '__blank') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>blank</title>'); return; }
      try { const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path)); res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html' }); res.end(body); } catch { res.writeHead(404); res.end(); }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    let closed = false;
    try {
      await c.navigate(`${url}__blank`);
      await c.evaluate("Promise.all([caches.open('another-app-v1'), caches.open('wiggle-bonk-v1')]).then(([a]) => a.put('/x', new Response('x'))).then(() => true)");
      await c.navigate(url);
      await c.evaluate(`localStorage.setItem('wiggle-bonk.settings.v1', ${JSON.stringify(JSON.stringify(seen))}); true`);
      await c.waitFor('navigator.serviceWorker.ready.then(() => true)', 15000);
      await c.waitFor("caches.keys().then((k) => !k.includes('wiggle-bonk-v1'))", 8000);
      expect(await c.evaluate("caches.keys().then((k) => k.includes('another-app-v1'))"), 'a foreign cache on the shared origin survives activation');
      await c.navigate(url);
      await c.waitFor('Boolean(navigator.serviceWorker.controller)', 8000);
      const cacheName = (await readFile(join(root, 'sw.js'), 'utf8')).match(/const CACHE = '([^']+)'/)[1];
      await c.waitFor(`caches.keys().then((k) => k.includes('${cacheName}'))`, 8000);
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      closed = true;
      await c.navigate(url);
      await c.waitFor('document.body.dataset.state === "menu"', 10000);
      await c.click('#open-campaign');
      await c.waitFor('document.body.dataset.state === "campaign"', 5000);
      await c.evaluate("document.querySelector('#campaign [data-back]').click(); true");
      await c.waitFor('document.body.dataset.state === "menu"', 5000);
      await c.click('#play-ai');
      await c.click('#start-btn');
      await c.waitFor('document.body.dataset.state === "place"', 5000);
      await c.evaluate('navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).then(() => true)');
    } finally {
      if (!closed) await new Promise((r) => server.close(r));
    }
  });

  await check('the daily prompt stays on one line at 360x640', async () => {
    try {
      await setViewport(c, { width: 360, height: 640 });
      await fresh(c, base, '', seen);
      await startMode(c, 'daily');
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

  await check('no side stripe bands and no letterbox at any viewport; shake has overscan', async () => {
    const found = [];
    try {
      for (const vp of VIEWPORTS) {
        await setViewport(c, vp);
        await readyFor('?seed=18', seen);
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

  await check('a reload resumes the scored daily run, and a shot in flight counts as a miss', async () => {
    const today = dateKey(new Date());
    const store = () => c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.daily.v1') || '{}')");
    await fresh(c, base, '', seen);
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    const before = await snap(c);
    const run = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.run.v1'))");
    expect(run && run.owner === (await snap(c)).sessionId, 'this page owns the run');
    await sleep(1800);
    expect((await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')).beat")) > run.beat, 'heartbeat keeps the run fresh');
    await c.navigate(base);
    await waitState('select', 5000);
    let s = await snap(c);
    expect(s.mode === 'daily' && JSON.stringify(s.world.bases) === JSON.stringify(before.world.bases) && (await store())[today].status === 'playing', 'resumed the same board, still scored');
    await pickLauncher(c);
    await waitState('aim');
    await c.navigate(base);
    await c.waitFor('["ai", "resolve", "select"].includes(document.body.dataset.state)', 5000);
    s = await snap(c);
    expect(s.mode === 'daily' && s.turnSide === 'enemy' && /miss/.test(await text('toast')), `mid-shot reload counts as a miss: ${s.turnSide} ${await text('toast')}`);
    await c.press('Escape');
    await waitState('paused');
    await c.click('#quit-btn');
    await waitState('menu');
    expect((await store())[today].status === 'abandoned' && !(await c.evaluate("localStorage.getItem('wiggle-bonk.run.v1')")), 'only an explicit quit forfeits');
  });

  await check('page ownership: a duplicated tab never shares the run, a stale run resumes, and a tab that lost it steps back', async () => {
    const today = dateKey(new Date());
    await fresh(c, base, '', seen);
    const id1 = (await snap(c)).sessionId;
    await c.navigate(base);
    await waitState('menu');
    expect((await snap(c)).sessionId !== id1 && !(await c.evaluate("Object.keys(sessionStorage).some((k) => k.startsWith('wiggle-bonk'))")), 'every page load gets its own id, nothing a duplicated tab could copy');
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await c.evaluate("(() => { window.addEventListener('pagehide', (e) => e.stopImmediatePropagation(), true); const r = JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')); r.owner = 'duplicate-tab'; r.beat = Date.now() + 4000; localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify(r)); return true; })()");
    await c.navigate(base);
    await waitState('menu');
    let st = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.daily.v1'))");
    expect(st[today].status === 'playing' && await text('daily-chip') === 'In play', `a live run in another tab is left alone: ${JSON.stringify(st[today])}`);
    await c.evaluate("(() => { const r = JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')); r.beat = Date.now() - 60000; localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify(r)); return true; })()");
    await c.navigate(base);
    await c.waitFor('["select", "ai"].includes(document.body.dataset.state)', 5000);
    const me = (await snap(c)).sessionId;
    expect((await snap(c)).mode === 'daily' && (await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')).owner")) === me, 'a stale run resumes here and this page owns it');
    await c.evaluate("(() => { const r = JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')); r.owner = 'tab-b'; r.beat = Date.now(); localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify(r)); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); return true; })()");
    await waitState('menu', 3000);
    st = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.daily.v1'))");
    expect(/Continued in another tab/.test(await text('toast')) && st[today].status === 'playing', `the returning tab steps back without forfeiting: ${await text('toast')}`);
    await c.evaluate("localStorage.removeItem('wiggle-bonk.run.v1'); localStorage.removeItem('wiggle-bonk.daily.v1'); true");
    await c.navigate(base);
    await waitState('menu');
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select');
    await c.evaluate("window.dispatchEvent(new StorageEvent('storage', { key: 'wiggle-bonk.run.v1', newValue: JSON.stringify({ ...JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')), owner: 'tab-c' }) })); true");
    await waitState('menu', 3000);
    expect(/Continued in another tab/.test(await text('toast')), 'a takeover seen through a storage event also steps back');
  });

  await check("Let's go checks the setup is still open after the motion prompt and uses the latest choices", async () => {
    await fresh(c, base, '?seed=17', seen);
    await c.click('#play-ai');
    await waitState('setup');
    await c.evaluate("document.getElementById('start-btn').click(); document.querySelector('#setup [data-back]').click(); true");
    await sleep(400);
    expect(await state(c) === 'menu' && (await snap(c)).matches === 0, `leaving setup cancels the start: ${await state(c)}`);
    await c.click('#play-ai');
    await waitState('setup');
    await c.evaluate("document.getElementById('start-btn').click(); document.querySelector('#setup-form input[name=theme][value=ice]').click(); true");
    await waitState('place');
    expect((await snap(c)).world.theme === 'ice', 'the board uses the setup as it was after the prompt');
  });

  await check('a daily setup left open across UTC midnight starts today\'s board with a friendly note', async () => {
    await fresh(c, base, '', seen);
    await c.click('#play-daily');
    await waitState('setup');
    await c.evaluate("(() => { const D = Date; window.__D = D; window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + 86400000])); } static now() { return D.now() + 86400000; } }; return true; })()");
    try {
      await c.click('#start-btn');
      await waitState('place');
      await sleep(500);
      const s = await snap(c);
      const day = new Date(Date.now() + 86400000);
      const expected = createWorld(roundSeed(dailySeed(day), 1), boardFor(dailySetup(day))).world;
      expect(s.daily === dateKey(day) && JSON.stringify(s.world.bases.enemy) === JSON.stringify(expected.bases.enemy) && /new Daily Board/.test(await text('toast')), `date ${s.daily} toast ${await text('toast')}`);
    } finally {
      await c.evaluate('window.Date = window.__D; true');
    }
  });

  await check('a bot shot interrupted by a reload replays exactly from the saved turn', async () => {
    await fresh(c, base, '?seed=14', seen);
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await c.waitFor('["select", "ai"].includes(document.body.dataset.state)');
    if ((await state(c)) === 'select') {
      await pickLauncher(c);
      await waitState('aim');
      await waitArmed(c);
      await bonk(c);
    }
    await waitState('ai', 8000);
    await sleep(900);
    const run = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.run.v1'))");
    await c.navigate(base);
    await c.waitFor('document.body.dataset.outcome && document.body.dataset.turnSide === "enemy"', 15000);
    const got = await c.evaluate('document.body.dataset.outcome');
    const { turn } = playAiTurn(run.round.world, 'enemy', rng(turnSeed(run.round.seed, run.round.turnCount)), run.setup.difficulty);
    const want = turn.outcome.kind === 'hit' ? 'hit' : turn.outcome.cause === 'edge' && turn.slipped > 0 ? 'slow' : turn.outcome.cause;
    expect(run.round.turnSide === 'enemy' && !run.midTurn && got === want, `replayed ${got}, expected ${want}`);
    await c.press('Escape');
    await c.click('#quit-btn');
  });


  await check('performance: DPR capped at 2, the frame loop rests behind menus and pause, the terrain is painted once per shot', async () => {
    try {
      await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await fresh(c, base, '?seed=13', seen);
      await waitState('menu');
      await sleep(400);
      const d = await drawn();
      const size = await c.evaluate("({ w: document.getElementById('game').width, cw: document.getElementById('game').clientWidth })");
      expect(d.dpr === 2 && size.w === size.cw * 2, `pixel ratio ${d.dpr}, canvas ${JSON.stringify(size)}`);
      const restMenu = await c.evaluate('window.wiggleBonk.snapshot().running');
      const f0 = (await drawn()).frames;
      await sleep(600);
      expect(!restMenu && (await drawn()).frames === f0, 'nothing draws behind the menu');
      await startMode(c, 'ai', { holeCount: 0, tracerSpeed: 'slow', powerUps: false });
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await waitState('select');
      await pickLauncher(c);
      await waitState('aim');
      await sleep(250);
      const p0 = (await drawn()).backPaints;
      await sleep(1800);
      const s = await snap(c);
      const d2 = await drawn();
      expect(s.state === 'aim' && d2.backPaints === p0, `no full repaints while the comet flies (${p0} to ${d2.backPaints}, ${s.state})`);
      await c.click('#pause-btn');
      await waitState('paused');
      await sleep(300);
      const f1 = (await drawn()).frames;
      await sleep(600);
      expect((await drawn()).frames === f1 && !(await c.evaluate('window.wiggleBonk.snapshot().running')), 'the paused board is drawn once');
      await c.click('#resume-btn');
      await waitState('aim');
    } finally {
      await setViewport(c, { width: 390, height: 844 });
    }
  });

  await check('icon-only Back, Pause and Menu buttons have labels, and sheet buttons share one height', async () => {
    await readyFor('?seed=3', seen);
    await c.click('#pause-btn');
    await waitState('paused');
    const pause = await c.evaluate("['resume-btn', 'restart-btn', 'quit-btn'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().height))");
    expect(new Set(pause).size === 1, `pause buttons ${pause}`);
    const icons = await c.evaluate("[...document.querySelectorAll('.btn-icon, .icon-btn')].map((b) => ({ label: b.getAttribute('aria-label'), text: b.textContent.trim() }))");
    expect(icons.length >= 10 && icons.every((b) => b.label && b.label.length > 2 && b.text === ''), JSON.stringify(icons));
    await c.click('#quit-btn');
    await waitState('menu');
  });

  await check('setup: Easy, Medium and Hard up front, grouped Custom tucked away, choices remembered and v1 setups migrated', async () => {
    await fresh(c, base, '?seed=4', { guided: true, calibrated: true, sound: false, vibration: false });
    await c.click('#play-ai');
    await waitState('setup');
    const first = await c.evaluate("({ preset: document.querySelector('input[name=preset]:checked')?.value, open: document.getElementById('custom').open, groups: document.querySelectorAll('#custom .group').length, theme: !!document.querySelector('#setup-form > [data-opt=theme]') })");
    expect(first.preset === 'medium' && !first.open && first.groups === 4 && first.theme, JSON.stringify(first));
    await setSetup(c, { preset: 'hard' });
    let s = await snap(c);
    expect(s.setupDraft.tracerSpeed === 'fast' && s.setupDraft.difficulty === 'hard' && s.setupStore.ai.preset === 'hard', JSON.stringify(s.setupStore.ai));
    await setSetup(c, { theme: 'ice' });
    s = await snap(c);
    expect(s.setupStore.ai.preset === 'hard' && s.setupDraft.theme === 'ice', 'the theme never breaks a preset');
    await setSetup(c, { holeCount: 2 });
    s = await snap(c);
    expect(s.setupStore.ai.preset === 'custom' && s.setupDraft.holeCount === 2 && s.setupDraft.tracerSpeed === 'fast', 'tweaking starts a custom mix from the preset');
    await clickBack();
    await waitState('menu');
    expect(await text('diff-chip') === 'Custom', await text('diff-chip'));
    await c.evaluate(`localStorage.removeItem('wiggle-bonk.setup.v2'); localStorage.setItem('wiggle-bonk.setup.v1', JSON.stringify({ ai: { difficulty: 'easy', holeCount: 5, theme: 'windy' }, pvp: {} })); true`);
    await sleep(100);
    await c.navigate(`${base}?seed=4`);
    await waitState('menu');
    s = await snap(c);
    expect(s.setupStore.version === 2 && s.setupStore.ai.preset === 'custom' && s.setupStore.ai.custom.holeCount === 5 && s.setupStore.ai.theme === 'windy' && s.setupStore.pvp.preset === 'medium', JSON.stringify(s.setupStore));
    expect(await c.evaluate("localStorage.getItem('wiggle-bonk.setup.v1') !== null"), 'the v1 key is left untouched');
  });

  await check('reduce motion follows the system until switched, and gates the CSS animations', async () => {
    try {
      await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await fresh(c, base, '?seed=4', seen);
      await waitState('menu');
      const dur = () => c.evaluate("getComputedStyle(document.querySelector('.logo-line span')).animationDuration");
      expect((await snap(c)).motion === 'reduce' && (await dur()) !== '2.4s', `system reduce stills the logo (${await dur()})`);
      await setSettings(c, {});
      expect(await c.evaluate("document.getElementById('settings-form').elements.reduceMotion.checked"), 'the toggle starts at the system value');
      await setSettings(c, { reduceMotion: false });
      expect((await snap(c)).motion === 'full' && (await snap(c)).settings.reduceMotion === false, 'switching it off overrides the system');
      await clickBack();
      await waitState('menu');
      expect((await dur()) === '2.4s', `logo wobbles again (${await dur()})`);
      await c.send('Emulation.setEmulatedMedia', { features: [] });
      await setSettings(c, { reduceMotion: true });
      expect((await snap(c)).motion === 'reduce', 'switching it on works without the system setting');
    } finally {
      await c.send('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  await check('colour-blind colours repaint blips, gobblers and the HUD', async () => {
    await fresh(c, base, '?seed=4', seen);
    await setSettings(c, { palette: true });
    await clickBack();
    await readyFor('?seed=4', { ...seen, palette: 'safe' });
    const d = await drawn();
    const dot = await c.evaluate("getComputedStyle(document.querySelector('.dot-mint')).backgroundColor");
    expect(d.palette === 'safe' && dot === 'rgb(86, 180, 233)', `${d.palette} ${dot}`);
  });

  await check('idle hint: a quiet pulse on the launcher after a few idle seconds, never under reduced motion', async () => {
    await readyFor('?seed=5', seen);
    expect(!(await drawn()).idlePulse, 'no pulse straight away');
    await c.waitFor('window.wiggleBonk.drawn().idlePulse', 7000);
    await readyFor('?seed=5', { ...seen, reduceMotion: true });
    await sleep(5000);
    expect(!(await drawn()).idlePulse, 'reduced motion keeps it off');
  });

  await check('guided warm-up: a new player clears three steps before the first real game, and only it shows the steering hint', async () => {
    await fresh(c, base, '?seed=1', { calibrated: true, sound: false, vibration: false, guided: false });
    const at = async (want, timeout) => { try { await waitState(want, timeout); } catch { const q = await snap(c); throw new Error(`wanted ${want}: ${JSON.stringify({ state: q.state, mode: q.mode, level: q.level, shots: q.shots, guided: q.settings.guided })}`); } };
    await at('menu');
    await c.click('#play-ai');
    await at('select', 15000);
    expect((await snap(c)).mode === 'guided', 'the first game start opens the warm-up');
    for (let step = 0; step < 3; step++) {
      await at('select', 15000);
      await pickLauncher(c);
      await waitState('aim');
      const prompt = () => text('goal-text');
      if (step === 0) expect(await prompt() === 'Hit the BONK! button', `step 1 goes from launch to bonk: ${await prompt()}`);
      if (step === 1) {
        expect(await prompt() === 'Hold a side to steer', `step 2 waits for steering: ${await prompt()}`);
        await c.waitFor("!document.getElementById('steer-hint').hidden", 1500);
        expect((await snap(c)).steerHint, 'the steering hint shows in the warm-up');
        const before = (await snap(c)).nearCues;
        await c.waitFor('window.wiggleBonk.snapshot().state !== "aim"', 9000);
        const after = await snap(c);
        expect(after.nearCues === before + 1, `one near-gobbler cue for the one gobbler (${before} to ${after.nearCues})`);
        await c.waitFor('document.body.dataset.state === "select" && window.wiggleBonk.snapshot().mode === "guided"', 20000);
        await pickLauncher(c);
        await waitState('aim');
      }
      if (await steerUntilTouching(c)) {
        if (step === 1) expect(await prompt() === 'Hit the BONK! button', `steering advances step 2 to bonk: ${await prompt()}`);
        await bonk(c);
      }
      await waitState('levelover', 8000);
      expect(!(await hidden('level-next')), `step ${step + 1} cleared`);
      await c.click('#level-next');
    }
    await waitState('setup');
    expect((await snap(c)).settings.guided === true, 'the warm-up is remembered');
    await setSetup(c, { holeCount: 0, powerUps: false });
    await c.click('#start-btn');
    await waitState('place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('select', 15000);
    await pickLauncher(c);
    await waitState('aim');
    expect(await hidden('steer-hint'), 'no steering hint in normal play');
  });

  await check('any match resumes after a reload, and a Play with Friend match resumes at a handoff', async () => {
    await readyFor('?seed=5', seen);
    await c.navigate(`${base}?seed=5`);
    await c.waitFor('["select", "ai", "resolve"].includes(document.body.dataset.state)', 8000);
    const s = await snap(c);
    expect(s.mode === 'ai' && s.world.bases.player.length > 0, `bot match resumed ${s.mode}`);
    await waitState('select', 15000);
    await c.press('Escape');
    await c.click('#quit-btn');
    await waitState('menu');
    expect(!(await c.evaluate("localStorage.getItem('wiggle-bonk.run.v1')")), 'quitting drops the saved match');
    await fresh(c, base, '?seed=8', seen);
    await startMode(c, 'pvp');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await c.click('#handoff-go');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState('handoff');
    await c.navigate(`${base}?seed=8`);
    await waitState('handoff');
    expect((await snap(c)).mode === 'pvp', 'resumes at a handoff so the right player holds the phone');
    await c.click('#handoff-go');
    await waitState('select');
    await c.press('Escape');
    await c.click('#quit-btn');
    await c.evaluate(`localStorage.setItem('wiggle-bonk.dailyrun.v1', JSON.stringify({ date: '2000-01-01', owner: 'old', beat: 0, match: { wins: { player: 0, enemy: 0 }, history: [] } })); true`);
    await c.navigate(base);
    await waitState('menu');
    expect(await c.evaluate("localStorage.getItem('wiggle-bonk.dailyrun.v1') === null && localStorage.getItem('wiggle-bonk.run.v1') === null"), 'the legacy daily run key is migrated, then expires as an old date');
  });

  await check('between rounds: big centred text, tap anywhere to continue, no bottom buttons', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0, baseCount: 1 });
    await pickLauncher(c);
    await waitState('aim');
    await steerUntilTouching(c);
    await bonk(c);
    await waitState('round', 6000);
    await sleep(1500);
    expect(!(await c.evaluate('window.wiggleBonk.snapshot().running')), 'the loop rests on the round scene once nothing moves');
    const ui = await c.evaluate("({ buttons: [...document.querySelectorAll('#round button')].map((b) => b.getAttribute('aria-label')), go: document.getElementById('round-go').textContent })");
    expect(ui.buttons.length === 1 && ui.buttons[0] === 'Pause' && /^Tap for round/.test(ui.go), JSON.stringify(ui));
    await c.click('#round');
    await waitState('place');
  });


  await check('only an on-screen match can be taken over: a first-run tab in the warm-up ignores another tab saving a match', async () => {
    await fresh(c, base, '?seed=2', { sound: false, vibration: false });
    await c.click('#play-ai');
    await waitState('select', 15000);
    const other = JSON.stringify({ mode: 'ai', owner: 'tab-b', beat: Date.now(), match: { wins: { player: 0, enemy: 0 }, history: [], rounds: 5, toWin: 3, winner: null }, setup: {}, matchSeed: 1, round: { seed: 1, turnCount: 1, turnSide: 'player', world: null } });
    await c.evaluate(`localStorage.setItem('wiggle-bonk.run.v1', ${JSON.stringify(other)}); window.dispatchEvent(new StorageEvent('storage', { key: 'wiggle-bonk.run.v1', newValue: ${JSON.stringify(other)} })); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); true`);
    await sleep(1800);
    expect((await snap(c)).mode === 'guided' && !/another tab/.test(await text('toast')), `${await state(c)} ${await text('toast')}`);
  });

  await check('a malformed saved match is dropped and the game boots to the menu', async () => {
    await fresh(c, base, '?seed=2', seen);
    await c.evaluate(`localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify({ mode: 'ai', owner: 'x', beat: 0, match: { wins: { player: 0, enemy: 0 }, history: [] } })); true`);
    await c.navigate(`${base}?seed=2`);
    await waitState('menu');
    expect(await c.evaluate("localStorage.getItem('wiggle-bonk.run.v1') === null"), 'the broken run is removed');
    await c.navigate(`${base}?seed=2`);
    await waitState('menu');
  });


  await check('two tabs: starting a match claims the run slot from another live tab, and only a takeover of the same run steps a tab back', async () => {
    await fresh(c, base, '?seed=5', seen);
    const foreign = { mode: 'ai', runId: 'tab-a-run', owner: 'tab-a', beat: Date.now(), match: { wins: { player: 0, enemy: 0 }, history: [], rounds: 5, toWin: 3, winner: null }, setup: {}, matchSeed: 9, round: { seed: 9, turnCount: 1, turnSide: 'player', world: null } };
    await c.evaluate(`localStorage.setItem('wiggle-bonk.run.v1', ${JSON.stringify(JSON.stringify(foreign))}); true`);
    await c.navigate(`${base}?seed=5`);
    await waitState('menu');
    await c.evaluate(`setInterval(() => { const r = JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')); if (r && r.owner === 'tab-a') localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify({ ...r, beat: Date.now() })); }, 500); true`);
    await startMode(c, 'ai');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await c.waitFor('["select", "ai"].includes(document.body.dataset.state)', 8000);
    await c.evaluate(`window.dispatchEvent(new StorageEvent('storage', { key: 'wiggle-bonk.run.v1', newValue: ${JSON.stringify(JSON.stringify(foreign))} })); true`);
    await sleep(3500);
    const mine = await c.evaluate("JSON.parse(localStorage.getItem('wiggle-bonk.run.v1'))");
    const s = await snap(c);
    expect(['select', 'ai', 'aim', 'resolve'].includes(s.state) && mine.owner === s.sessionId && !/another tab/.test(await text('toast')), `the new match keeps playing and owns the slot: ${s.state} ${mine.owner}`);
    await c.evaluate("(() => { const r = JSON.parse(localStorage.getItem('wiggle-bonk.run.v1')); const t = { ...r, owner: 'tab-b', beat: Date.now() }; localStorage.setItem('wiggle-bonk.run.v1', JSON.stringify(t)); window.dispatchEvent(new StorageEvent('storage', { key: 'wiggle-bonk.run.v1', newValue: JSON.stringify(t) })); return true; })()");
    await waitState('menu', 4000);
    expect(/another tab/.test(await text('toast')), 'another tab resuming this same run steps this tab back');
  });

  await check('the comet leaves no persistent line behind it', async () => {
    await readyFor('?seed=13', { ...seen, holeCount: 0 });
    const pixelAt = (p) => c.evaluate(`(() => { const q = window.wiggleBonk.toScreen(${p.x}, ${p.y}); const cv = document.getElementById('game'); const r = cv.getBoundingClientRect(); const k = cv.width / r.width; return [...cv.getContext('2d').getImageData(Math.round((q.x - r.left) * k), Math.round((q.y - r.top) * k), 1, 1).data]; })()`);
    await pickLauncher(c);
    await waitState('aim');
    await c.waitFor('window.wiggleBonk.drawn().frames > 0', 2000);
    await sleep(100);
    const t0 = (await snap(c)).turn;
    const spot = { x: t0.tip.x + Math.cos(t0.heading) * 80, y: t0.tip.y + Math.sin(t0.heading) * 80 };
    let before = await pixelAt(spot);
    for (let k = 0; k < 10 && before[3] !== 255; k++) { await sleep(30); before = await pixelAt(spot); }
    expect(before[3] === 255, `the board is drawn before sampling: ${before}`);
    const p0 = (await drawn()).backPaints;
    await c.waitFor(`(() => { const t = window.wiggleBonk.snapshot().turn; return !t || Math.hypot(t.tip.x - ${spot.x}, t.tip.y - ${spot.y}) > 70 && t.travelled > 150; })()`, 6000);
    const s = await snap(c);
    const after = await pixelAt(spot);
    const shift = Math.max(...[0, 1, 2].map((k) => Math.abs(after[k] - before[k])));
    expect(s.state === 'aim', `still flying: ${s.state}`);
    expect(shift < 40 && (await drawn()).backPaints === p0, `the path looks as it did before the comet passed (${before} then ${after}), and the terrain is not repainted`);
    await c.click('#pause-btn');
    await waitState('paused');
    await c.click('#quit-btn');
  });

  await check('the canvas backing store tracks the #app box when it changes without a window resize', async () => {
    const fits = "(() => { const a = document.getElementById('app'), g = document.getElementById('game'), r = devicePixelRatio; return Math.abs(g.width - Math.round(a.clientWidth * r)) <= 1 && Math.abs(g.height - Math.round(a.clientHeight * r)) <= 1 ? 'ok' : JSON.stringify([g.width, g.height, a.clientWidth, a.clientHeight, r]); })()";
    await c.evaluate("document.getElementById('app').style.height = '200px'; true");
    await sleep(150);
    const squeezed = await c.evaluate(fits);
    await c.evaluate("document.getElementById('app').style.height = ''; true");
    await sleep(150);
    const restored = await c.evaluate(fits);
    await setViewport(c, { width: 200, height: 120 });
    await setViewport(c, { width: 390, height: 844 });
    const grown = await c.evaluate(fits);
    expect(squeezed === 'ok' && restored === 'ok' && grown === 'ok', JSON.stringify({ squeezed, restored, grown }));
  });
  await check('no page errors', async () => { expect(c.errors.length === 0, c.errors.join('\n')); });
} finally {
  await c.close();
}
process.exit(failed ? 1 : 0);
