/** Frame-time profile in headless Chrome at a phone viewport, DPR 3 and CPU throttling: writes raw and summary JSON, and optionally enforces a budget. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome, sleep } from './cdp.mjs';
import { fresh, startMode, pickLauncher } from './flows.mjs';

const base = process.argv[2] ?? 'http://localhost:8080/';
const outDir = process.argv[3] ?? null;
const label = process.argv[4] ?? 'run';
const THROTTLE = Number(process.env.THROTTLE ?? 6);
const DPR = Number(process.env.DPR ?? 3);
const SECONDS = Number(process.env.SECONDS ?? 4);
const BUDGET = process.env.BUDGET ? JSON.parse(process.env.BUDGET) : null;
const VIEW = { width: 390, height: 844 };
const EXTRA = process.env.EXTRA ?? '';
const seen = { tutorialSeen: true, calibrated: true, sound: false, vibration: false, guided: true };

const c = await launchChrome(VIEW);
await c.send('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: DPR, mobile: true });
await c.send('Performance.enable');

const QUIET = new Set(['menu', 'setup', 'select-bounce', 'pause-over-board']);
const RECORDER = `(() => {
  window.__frames = [];
  window.__rec = true;
  let last = performance.now();
  const tick = (now) => { if (!window.__rec) return; window.__frames.push(now - last); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick); });
  return true;
})()`;

const metric = async () => Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

/** Records rAF intervals and main-thread task time for a while, optionally driving input in the background. */
async function record(name, seconds = SECONDS, drive = null) {
  await c.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  let quiet = null;
  if (QUIET.has(name)) {
    const q0 = await metric();
    const t0 = Date.now();
    await sleep(1500);
    const q1 = await metric();
    quiet = (q1.TaskDuration - q0.TaskDuration) / ((Date.now() - t0) / 1000);
  }
  const before = await metric();
  const wall0 = Date.now();
  await c.evaluate(RECORDER);
  const driving = drive ? drive() : null;
  await sleep(seconds * 1000);
  const frames = await c.evaluate('(window.__rec = false, window.__frames)');
  if (driving) await driving;
  const after = await metric();
  const wall = (Date.now() - wall0) / 1000;
  await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const task = after.TaskDuration - before.TaskDuration;
  return { name, frames, wall, quiet, taskSeconds: task, scriptSeconds: after.ScriptDuration - before.ScriptDuration, styleSeconds: after.RecalcStyleDuration - before.RecalcStyleDuration, layoutSeconds: after.LayoutDuration - before.LayoutDuration, state: await c.evaluate('document.body.dataset.state') };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
function summarise(r) {
  const f = r.frames.slice(2).filter((x) => x > 0);
  const sorted = [...f].sort((a, b) => a - b);
  const total = f.reduce((a, b) => a + b, 0) || 1;
  return {
    scenario: r.name, endState: r.state, frames: f.length, fps: Number((f.length / (total / 1000)).toFixed(1)),
    p50ms: Number(pct(sorted, 0.5)?.toFixed(1)), p95ms: Number(pct(sorted, 0.95)?.toFixed(1)), maxms: Number((sorted.at(-1) ?? 0).toFixed(1)),
    jankPct: Number(((100 * f.filter((x) => x > 20).length) / (f.length || 1)).toFixed(1)),
    busyPct: Number(((100 * r.taskSeconds) / r.wall).toFixed(1)),
    quietBusyPct: r.quiet === null ? null : Number((100 * r.quiet).toFixed(1)),
  };
}

async function wiggle(ms) {
  const end = Date.now() + ms;
  let k = 'ArrowLeft';
  while (Date.now() < end && (await c.evaluate('document.body.dataset.state')) === 'aim') {
    await c.key('keyDown', k);
    await sleep(350);
    await c.key('keyUp', k);
    k = k === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
  }
}

async function readyMatch(query, setup) {
  await fresh(c, base, query, seen);
  await startMode(c, 'ai', setup);
  await c.click('#shuffle-btn');
  await c.click('#ready-btn');
  await c.waitFor('document.body.dataset.state === "select"');
  await sleep(2600);
}

async function launchHuman() {
  for (let i = 0; i < 40 && (await c.evaluate('document.body.dataset.state')) !== 'select'; i++) await sleep(250);
  await pickLauncher(c);
  await c.waitFor('document.body.dataset.state === "aim"');
}

const results = [];
const SCENARIO_NOTES = 'quietBusyPct is main-thread task time over 1.5 s with no frame recorder running. Aim scenarios hold alternate arrow keys every 350 ms.';
try {
  await fresh(c, base, `?seed=18${EXTRA}`, seen);
  await c.waitFor('document.body.dataset.state === "menu"');
  await sleep(800);
  results.push(await record('menu'));

  await c.click('#play-ai');
  await sleep(600);
  results.push(await record('setup'));

  const still = { theme: 'meadow', gobblerMove: 'off', powerUps: false, tracerSpeed: 'slow', holeCount: 0 };
  await readyMatch(`?seed=13${EXTRA}`, still);
  results.push(await record('select-bounce'));

  await launchHuman();
  results.push(await record('aim-early', 1.5));
  results.push(await record('aim-long-line', 3, () => wiggle(3000)));

  const busy = { theme: 'windy', gobblerMove: 'fast', powerUps: true, tracerSpeed: 'slow', holeCount: 12 };
  await readyMatch(`?seed=6${EXTRA}`, busy);
  await launchHuman();
  results.push(await record('aim-moving-gobblers-powerups', 3, () => wiggle(3000)));

  await readyMatch(`?seed=6${EXTRA}`, busy);
  await c.click('#pause-btn');
  await sleep(500);
  results.push(await record('pause-over-board'));
} finally {
  await c.close();
}

const summary = { notes: SCENARIO_NOTES, extraQuery: EXTRA, label, date: new Date().toISOString(), viewport: VIEW, dpr: DPR, throttle: THROTTLE, seconds: SECONDS, scenarios: results.map(summarise) };
console.table(summary.scenarios);
if (outDir) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${label}-raw.json`), JSON.stringify({ ...summary, raw: results }, null, 1));
  writeFileSync(join(outDir, `${label}-summary.json`), JSON.stringify(summary, null, 2));
}
if (BUDGET) {
  const over = summary.scenarios.filter((s) => s.p95ms > BUDGET.p95ms || s.busyPct > BUDGET.busyPct);
  for (const s of over) console.log(`OVER BUDGET ${s.scenario}: p95 ${s.p95ms}ms, busy ${s.busyPct}%`);
  process.exit(over.length ? 1 : 0);
}
