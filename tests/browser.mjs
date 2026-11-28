/** Runs fast-forwarded AI-vs-AI demo games in headless Chrome over CDP and checks they finish. */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:8137/';
const seeds = (process.argv[3] ?? '1,2,3,4,5').split(',').map(Number);
const profile = mkdtempSync(join(tmpdir(), 'tracer-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, '--window-size=390,844', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeLog = '';
chrome.stderr.on('data', (d) => { chromeLog += d; });
chrome.on('exit', (c) => { if (c) console.error('chrome exited', c, chromeLog.slice(-500)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastError;
async function target() {
  for (let i = 0; i < 150; i++) {
    try { return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch (e) { lastError = e; await sleep(200); }
  }
  throw new Error(`chrome did not start: ${lastError?.cause?.message ?? lastError}\n${chromeLog.slice(-800)}`);
}

const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description);
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(JSON.stringify(msg.params.args));
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.result.value;

await send('Runtime.enable');
let failed = 0;
for (const seed of seeds) {
  await send('Page.navigate', { url: `${base}?demo&speed=40&seed=${seed}` });
  let data = {};
  for (let t = 0; t < 120 && !data.result; t++) { await sleep(500); data = (await evaluate('({...document.body.dataset})')) ?? {}; }
  const ok = data.result === 'win' || data.result === 'lose';
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} seed=${seed} state=${data.state} result=${data.result} rounds=${data.rounds}`);
}
const key = async (k, code) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: k === ' ' ? 32 : 39 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: k === ' ' ? 32 : 39 });
};
await send('Page.navigate', { url: `${base}?seed=11` });
await sleep(1500);
await evaluate("document.getElementById('start').click()");
await sleep(300);
const states = [await evaluate('document.body.dataset.state')];
await key(' ', 'Space');
await sleep(300);
states.push(await evaluate('document.body.dataset.state'));
await sleep(1200);
await key(' ', 'Space');
let seen = new Set();
for (let t = 0; t < 40; t++) { await sleep(150); seen.add(await evaluate('document.body.dataset.state')); }
const enemyAfterPlayer = seen.has('pause') && (seen.has('enemy') || seen.has('select'));
const controlsOk = states[0] === 'select' && states[1] === 'player' && enemyAfterPlayer;
if (!controlsOk) failed++;
console.log(`${controlsOk ? 'PASS' : 'FAIL'} player controls: ${states.join(' -> ')} -> ${[...seen].join(',')}`);
if (errors.length) { console.log('page errors:', errors); failed++; }
ws.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
