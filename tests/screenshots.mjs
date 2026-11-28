/** Captures the key screens at 390x844 into docs/screenshots (or the directory given as argv[3]). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome, sleep } from './cdp.mjs';
import { fresh, setSettings, placeByHand, pickLauncher, steerUntilTouching, snap } from './flows.mjs';

const base = process.argv[2] ?? 'http://localhost:8080/';
const out = process.argv[3] ?? 'docs/screenshots';
mkdirSync(out, { recursive: true });
const c = await launchChrome();
const shot = async (name, settle = 500) => { await sleep(settle); writeFileSync(join(out, `${name}.png`), await c.screenshot()); console.log('saved', name); };
const seen = { tutorialSeen: true, calibrated: true, sound: false, vibration: false };

try {
  await fresh(c, base, '?seed=7', { sound: false, vibration: false });
  await shot('01-tutorial-place', 1200);
  await c.click('#tut-next'); await c.click('#tut-next');
  await shot('02-tutorial-tilt', 1400);
  await c.click('#tut-next');
  await shot('02-tutorial-tap', 1400);
  await c.click('#tut-next');
  await shot('02-tutorial-avoid', 1400);
  await c.click('#tut-skip');
  await shot('03-calibrate', 800);

  await fresh(c, base, '?seed=7', seen);
  await shot('04-menu', 1200);
  await setSettings(c, { holeCount: 14, holeSize: 26, baseCount: 8, baseSize: 34 });
  await shot('05-settings', 600);
  await setSettings(c, { holeCount: 7, holeSize: 14, baseCount: 4, baseSize: 24 });
  await c.click('#close-settings');

  await c.click('#play-ai');
  await c.waitFor('document.body.dataset.state === "place"');
  await placeByHand(c);
  const s = await snap(c);
  const b = s.place.bases[1];
  const from = await c.evaluate(`window.tracer.toScreen(${b.x}, ${b.y})`);
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + 30, y: from.y - 30, button: 'left', buttons: 1 });
  await shot('06-placement', 400);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x + 30, y: from.y - 30, button: 'left', buttons: 0, clickCount: 1 });
  await c.click('#ready-btn');
  await c.waitFor('document.body.dataset.state === "select"');
  await shot('07-select', 700);

  await fresh(c, base, '?seed=3', { ...seen, holeCount: 0 });
  await c.click('#play-ai');
  await c.waitFor('document.body.dataset.state === "place"');
  await c.click('#shuffle-btn');
  await c.click('#ready-btn');
  await c.waitFor('document.body.dataset.state === "select"');
  await pickLauncher(c);
  await c.waitFor('document.body.dataset.state === "aim"');
  await sleep(500);
  const touching = await steerUntilTouching(c);
  if (touching) await c.evaluate('void 0');
  await shot('08-aim-glow', 30);
  await c.tapAt(195, 420);
  await shot('09-bonk', 250);

  await fresh(c, base, '?seed=5', seen);
  await c.click('#play-pvp');
  await c.waitFor('document.body.dataset.state === "place"');
  await c.click('#shuffle-btn');
  await c.click('#ready-btn');
  await shot('10-handoff', 700);
  await c.click('#handoff-go');
  await c.click('#shuffle-btn');
  await shot('11-p2-placement', 500);

  await fresh(c, base, '?seed=2&demo&speed=30', seen);
  await c.waitFor('document.body.dataset.state === "ai" && window.tracer.snapshot().turn', 8000);
  await c.evaluate('void 0');
  await shot('12-demo-trace', 120);
  await c.waitFor('document.body.dataset.result', 60000);
  await shot('13-game-over', 900);
  if (c.errors.length) console.log('page errors:', c.errors);
} finally {
  await c.close();
}
