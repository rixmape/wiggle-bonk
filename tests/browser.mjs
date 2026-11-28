/** Headless Chrome checks over CDP: demo games, tutorial, settings, placement, tap hit and miss, pass-and-play. */
import { launchChrome, sleep } from './cdp.mjs';
import { fresh, state, snap, setSettings, placeByHand, pickLauncher, steerUntilTouching, toScreen } from './flows.mjs';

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

try {
  for (const seed of seeds) {
    await check(`demo game seed=${seed}`, async () => {
      await c.navigate(`${base}?demo&speed=40&seed=${seed}`);
      await c.waitFor('document.body.dataset.result', 60000);
      const d = await c.evaluate('({ ...document.body.dataset })');
      expect(d.result === 'win' || d.result === 'lose', `result ${d.result}`);
      expect(d.state === 'over', `state ${d.state}`);
      return `result=${d.result} rounds=${d.rounds}`;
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
    await setSettings(c, { holeCount: 0, baseCount: 3, baseSize: 99, difficulty: 'hard', vibration: false, tiltSensitivity: 1.7 });
    await c.click('#close-settings');
    await c.navigate(`${base}?seed=4`);
    await waitState('menu');
    const stored = await c.evaluate('JSON.parse(localStorage.getItem("tracer.settings.v2"))');
    expect(stored.holeCount === 0 && stored.baseCount === 3 && stored.baseSize === 34 && stored.difficulty === 'hard' && stored.tiltSensitivity === 1.7, JSON.stringify(stored));
    expect(await c.evaluate('document.getElementById("diff-chip").textContent') === 'Hard', 'menu chip shows difficulty');
    await c.click('#open-settings');
    const form = await c.evaluate('(() => { const f = document.getElementById("settings-form").elements; return [f.holeCount.value, f.baseCount.value, f.difficulty.value, f.vibration.checked]; })()');
    expect(JSON.stringify(form) === JSON.stringify(['0', '3', 'hard', false]), `form ${form}`);
    await c.evaluate('localStorage.setItem("tracer.settings.v2", "{not json"); true');
    await c.navigate(`${base}?seed=4`);
    expect(await state(c) === 'tutorial', 'garbage storage resets to first-run defaults');
  });

  await check('manual placement: add, remove, reject overlap, ready', async () => {
    await fresh(c, base, '?seed=8', { ...seen, baseCount: 3, holeCount: 0, difficulty: 'easy' });
    await c.click('#play-ai');
    await waitState('place');
    expect(await c.evaluate('document.getElementById("ready-btn").disabled'), 'ready disabled before placing');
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
    await sleep(250);
    await c.tapAt(195, 420);
    await c.waitFor('document.body.dataset.outcome === "tap"');
    expect(await state(c) === 'resolve', 'turn resolves');
    await waitState('ai', 4000);
    await waitState('select', 20000);
  });

  await check('tap while the tip touches an enemy blip destroys it', async () => {
    const before = (await snap(c)).world.bases.enemy.filter((b) => b.alive).length;
    await pickLauncher(c);
    await waitState('aim');
    const touching = await steerUntilTouching(c);
    expect(touching, 'steered onto an enemy blip');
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
    await sleep(200);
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
      await sleep(200);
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
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      expect(s.state === 'aim', `holding a pad never taps: ${s.state}`);
      expect(s.turn.heading > h0 + 0.2, `pad steers right: ${h0} -> ${s.turn.heading}`);
      await c.tapAt(195, 420);
      await waitState('resolve', 3000);
    } finally {
      c.input.touch = false;
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
  });

  await check('no page errors', async () => { expect(c.errors.length === 0, c.errors.join('\n')); });
} finally {
  await c.close();
}
process.exit(failed ? 1 : 0);
