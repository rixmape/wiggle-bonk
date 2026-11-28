/** Captures every key screen at each phone and desktop viewport into docs/screenshots/<W>x<H>/ and reports layout issues per shot. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome, sleep } from './cdp.mjs';
import { fresh, setSettings, placeByHand, pickLauncher, steerUntilTouching, snap, layoutIssues, waitArmed, VIEWPORTS } from './flows.mjs';

const base = process.argv[2] ?? 'http://localhost:8080/';
const outRoot = process.argv[3] ?? 'docs/screenshots';
const only = process.argv[4] ? process.argv[4].split(',') : null;
const seen = { tutorialSeen: true, calibrated: true, sound: false, vibration: false };
const waitState = (c, s, timeout) => c.waitFor(`document.body.dataset.state === ${JSON.stringify(s)}`, timeout);
let problems = 0;

async function capture(vp) {
  const dir = join(outRoot, `${vp.width}x${vp.height}`);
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
  try {
    await fresh(c, base, '?seed=7', { sound: false, vibration: false });
    for (let i = 0; i < 5; i++) {
      if (i) await c.click('#tut-next');
      await shot(`01-tutorial-${i + 1}`, 1100);
    }
    await c.click('#tut-skip');
    await shot('02-calibrate', 800);

    await fresh(c, base, '?seed=7', seen);
    await shot('03-menu', 1200);
    await setSettings(c, {});
    await shot('04-settings', 700);
    await c.click('#close-settings');

    await c.click('#play-ai');
    await waitState(c, 'place');
    await placeByHand(c);
    const s = await snap(c);
    const b = s.place.bases[1];
    const from = await c.evaluate(`window.wiggleBonk.toScreen(${b.x}, ${b.y})`);
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + 30, y: from.y - 30, button: 'left', buttons: 1 });
    await shot('05-placement-no-gobblers', 400);
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x + 30, y: from.y - 30, button: 'left', buttons: 0, clickCount: 1 });
    await c.click('#ready-btn');
    await waitState(c, 'select');
    await shot('06-select-terrain', 700);

    let touching = null;
    for (const seed of [3, 4, 6, 9, 11, 13, 17, 21]) {
      await fresh(c, base, `?seed=${seed}`, seen);
      await c.click('#play-ai');
      await waitState(c, 'place');
      await c.click('#shuffle-btn');
      await c.click('#ready-btn');
      await waitState(c, 'select');
      await pickLauncher(c);
      await waitState(c, 'aim');
      touching = await steerUntilTouching(c);
      if (touching) break;
    }
    await shot('07-aim-tap-guide', 20);
    await c.tapAt(vp.width / 2, vp.height / 2);
    await shot('08-bonk-shake', 120, false);
    await waitState(c, 'select', 30000);
    await shot('09-ghost-replay', 300);

    await fresh(c, base, '?seed=5', seen);
    await c.click('#play-pvp');
    await waitState(c, 'place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await shot('10-handoff', 700);
    await c.click('#handoff-go');
    await c.click('#shuffle-btn');
    await shot('11-p2-placement', 500);
    await c.click('#ready-btn');
    await c.click('#handoff-go');
    await waitState(c, 'select');
    await c.click('#pause-btn');
    await shot('12-pause', 600);

    await fresh(c, base, '?seed=3', { ...seen, holeCount: 0, baseCount: 1 });
    await c.click('#play-ai');
    await waitState(c, 'place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState(c, 'select');
    await pickLauncher(c);
    await waitState(c, 'aim');
    await steerUntilTouching(c);
    await c.tapAt(vp.width / 2, vp.height / 2);
    await waitState(c, 'round', 6000);
    await shot('13-round-over', 900);

    await fresh(c, base, '?seed=7', seen);
    await c.click('#play-daily');
    await waitState(c, 'place');
    await c.click('#shuffle-btn');
    await c.click('#ready-btn');
    await waitState(c, 'select');
    await shot('14-daily-board', 600);

    await fresh(c, base, '?seed=2&demo&speed=60', seen);
    await c.waitFor('document.body.dataset.state === "ai" && window.wiggleBonk.snapshot().turn', 8000);
    await shot('15-demo-trace', 60);
    await c.waitFor('document.body.dataset.result', 180000);
    await shot('16-match-win', 1200);
    if (c.errors.length) { problems += c.errors.length; console.log('page errors:', c.errors); }
  } finally {
    await c.close();
  }
}

for (const vp of VIEWPORTS.filter((v) => !only || only.includes(`${v.width}x${v.height}`))) await capture(vp);
console.log(problems ? `${problems} layout issues` : 'no layout issues');
process.exit(problems ? 1 : 0);
