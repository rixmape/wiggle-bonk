/** Captures every key screen at each phone and desktop viewport into docs/screenshots/<W>x<H>/ and reports layout issues per shot. */
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome, sleep } from './cdp.mjs';
import { fresh, setSettings, setSetup, startMode, bonk, placeByHand, pickLauncher, steerUntilTouching, snap, toScreen, layoutIssues, VIEWPORTS } from './flows.mjs';

const base = process.argv[2] ?? 'http://localhost:8080/';
const outRoot = process.argv[3] ?? 'docs/screenshots';
const only = process.argv[4] ? process.argv[4].split(',') : null;
const seen = { guided: true, calibrated: true, sound: false, vibration: false, powerUps: false };
const waitState = (c, s, timeout) => c.waitFor(`document.body.dataset.state === ${JSON.stringify(s)}`, timeout);
let problems = 0;

async function capture(vp) {
  const dir = join(outRoot, `${vp.width}x${vp.height}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const c = await launchChrome({ width: vp.width, height: vp.height });
  if (vp.mobile === false) await c.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: false });
  const shot = async (name, settle = 500, audit = true) => {
    await sleep(settle);
    writeFileSync(join(dir, `${name}.png`), await c.screenshot());
    const issues = audit ? await layoutIssues(c) : [];
    problems += issues.length;
    console.log(`${vp.width}x${vp.height} ${name}${issues.length ? ` ISSUES ${JSON.stringify(issues)}` : ' ok'}`);
  };
  const back = () => c.evaluate("(() => { const b = [...document.querySelectorAll('[data-back]')].find((x) => !x.closest('[hidden]')); b.click(); return true; })()");
  const ready = async (query, stored, values = {}) => {
    await fresh(c, base, query, stored);
    await startMode(c, 'ai', values);
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState(c, 'select');
  };
  const level = async (index) => {
    await fresh(c, base, '?seed=1', seen);
    await c.evaluate(`localStorage.setItem('wiggle-bonk.campaign.v1', JSON.stringify({ stars: [3, 3, 2, 3, 1, 3, 2, 3, 3, 1, 0, 0] })); true`);
    await c.navigate(`${base}?seed=1`);
    await waitState(c, 'menu');
    await c.click('#open-campaign');
    await c.click(`.level-tile[data-level="${index}"]`);
    await waitState(c, 'select');
    await sleep(2700);
    const s = await snap(c);
    const q = await toScreen(c, s.world.bases.player[0]);
    await c.tapAt(q.x, q.y);
    await waitState(c, 'aim');
  };
  try {
    await fresh(c, base, '?seed=18', { sound: false, vibration: false, tiltSteer: true, tiltChosen: true });
    await c.click('#play-ai');
    await waitState(c, 'select', 15000);
    await c.evaluate("window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 40, gamma: 0 })); true");
    await c.waitFor("!document.getElementById('goal-calib').hidden", 2000);
    await shot('01-warm-up-calibrate-offer', 800);
    await c.click('#goal-calib');
    await waitState(c, 'calibrate');
    await shot('02-calibrate', 800);

    await fresh(c, base, '?seed=18', seen);
    await shot('03-menu', 1200);
    await c.click('#open-help');
    await shot('03-how-to-play', 700);
    await c.click('#help-cards');
    for (let i = 0; i < 7; i++) {
      if (i) await c.click('#tut-next');
      await shot(`03-card-${i + 1}`, 1100);
    }
    await fresh(c, base, '?seed=18', seen);
    await setSettings(c, {});
    await shot('04-settings', 700);
    await back();

    await c.click('#play-ai');
    await setSetup(c, { preset: 'medium' });
    await shot('05-setup-presets', 700);
    await setSetup(c, { holeCount: 7, powerUps: true, gobblerMove: 'off' });
    await c.evaluate("document.getElementById('custom').open = true; document.getElementById('setup').scrollTop = 99999; true");
    await shot('06-setup-custom', 500);
    await back();
    await c.click('#play-daily');
    await shot('07-setup-daily', 700);
    await back();

    await c.click('#play-ai');
    await setSetup(c, { powerUps: false });
    await c.click('#start-btn');
    await waitState(c, 'place');
    await placeByHand(c);
    const s = await snap(c);
    const b = s.place.bases[1];
    const from = await c.evaluate(`window.wiggleBonk.toScreen(${b.x}, ${b.y})`);
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + 30, y: from.y - 30, button: 'left', buttons: 1 });
    await shot('08-placement', 400);
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x + 30, y: from.y - 30, button: 'left', buttons: 0, clickCount: 1 });
    await c.click('#ready-btn');
    await waitState(c, 'select');
    await shot('09-select-meadow', 700);

    for (const seed of [13, 14, 6, 21, 11, 10, 17, 8]) {
      await ready(`?seed=${seed}`, seen);
      await pickLauncher(c);
      await waitState(c, 'aim');
      if (await steerUntilTouching(c)) break;
    }
    await shot('10-aim-bonk-now', 20);
    await bonk(c);
    await shot('11-bonk-shake', 120, false);

    await ready('?seed=17', seen, { theme: 'ice', powerUps: true, gobblerMove: 'slow' });
    await shot('12-ice-board', 2900);
    await ready('?seed=6', seen, { theme: 'windy', powerUps: true });
    await sleep(2800);
    await pickLauncher(c);
    await waitState(c, 'aim');
    const box = await c.evaluate("(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left + r.width * 0.8, y: r.top + r.height * 0.45 }; })()");
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', buttons: 1, clickCount: 1 });
    await shot('13-windy-hold-right', 450);
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', buttons: 0, clickCount: 1 });

    await level(4);
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || (s.turn && s.turn.shield); })()', 4000);
    await shot('14-power-shield', 250);
    await level(6);
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || (s.turn && s.turn.twin); })()', 4000);
    await shot('15-power-split', 450);
    await level(9);
    await c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.state !== "aim" || (s.turn && s.turn.frozen); })()', 4000);
    await shot('16-power-freeze', 250);

    await fresh(c, base, '?seed=17', seen);
    await startMode(c, 'pvp');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await shot('17-handoff', 700);
    await c.click('#handoff');
    await c.click('#shuffle-btn');
    await shot('18-p2-placement', 500);
    await c.click('#ready-btn');
    await c.click('#handoff');
    await waitState(c, 'select');
    await c.click('#pause-btn');
    await shot('19-pause', 600);

    await ready('?seed=13', { ...seen, holeCount: 0, baseCount: 1 });
    await pickLauncher(c);
    await waitState(c, 'aim');
    await steerUntilTouching(c);
    await bonk(c);
    await waitState(c, 'round', 6000);
    await shot('20-round-over', 900);

    await fresh(c, base, '?seed=18', seen);
    await startMode(c, 'daily');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState(c, 'select');
    await shot('21-daily-board', 600);

    await fresh(c, base, '?seed=1', seen);
    await c.evaluate(`localStorage.setItem('wiggle-bonk.campaign.v1', JSON.stringify({ stars: [3, 2, 1, 3, 0] })); localStorage.setItem('wiggle-bonk.stats.v1', JSON.stringify({ wins: 1 })); true`);
    await c.navigate(`${base}?seed=1`);
    await waitState(c, 'menu');
    await c.click('#open-campaign');
    await shot('22-puzzles', 600);
    await back();
    await c.click('#open-wardrobe');
    await c.click('.outfit-card[data-outfit="shades"]');
    await shot('23-wardrobe', 600);
    await back();
    await c.click('#open-campaign');
    await c.click('.level-tile[data-level="0"]');
    await waitState(c, 'select');
    await pickLauncher(c);
    await waitState(c, 'aim');
    if (await steerUntilTouching(c)) await bonk(c);
    await waitState(c, 'levelover', 8000);
    await shot('24-puzzle-cleared', 900);

    await fresh(c, base, '?seed=1', { calibrated: true, sound: false, vibration: false, guided: false });
    await c.click('#play-ai');
    await waitState(c, 'select');
    await sleep(2400);
    await shot('27-guided-warm-up', 300);
    await pickLauncher(c);
    await waitState(c, 'aim');
    await shot('28-guided-steer-hint', 250);

    await ready('?seed=18', { ...seen, palette: 'safe' });
    await shot('29-colour-blind-colours', 2600);

    await fresh(c, base, '?seed=2&demo&speed=60', seen);
    await c.waitFor('document.body.dataset.state === "ai" && window.wiggleBonk.snapshot().turn', 8000);
    await shot('25-demo-trace', 60);
    await c.waitFor('document.body.dataset.result', 180000);
    await shot('26-match-win', 1200);
    if (c.errors.length) { problems += c.errors.length; console.log('page errors:', c.errors); }
  } finally {
    await c.close();
  }
}

for (const vp of VIEWPORTS.filter((v) => !only || only.includes(`${v.width}x${v.height}`))) await capture(vp);
console.log(problems ? `${problems} layout issues` : 'no layout issues');
process.exit(problems ? 1 : 0);
