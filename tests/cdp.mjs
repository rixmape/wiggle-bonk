/** Minimal headless Chrome driver over the DevTools protocol for the browser test and screenshots. */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Port Chrome chose for DevTools, read from the profile once it is listening. */
const devtoolsPort = (profile) => Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);

export async function launchChrome({ width = 390, height = 844 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'wiggle-bonk-'));
  const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  chrome.stderr.on('data', (d) => { log += d; });
  let page;
  let lastError;
  for (let i = 0; i < 150 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${devtoolsPort(profile)}/json`)).json()).find((t) => t.type === 'page'); } catch (e) { lastError = e; await sleep(200); }
  }
  if (!page) throw new Error(`chrome did not start: ${lastError?.cause?.message ?? lastError}\n${log.slice(-800)}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(JSON.stringify(msg.params.args));
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(`evaluate failed: ${expression}\n${res.exceptionDetails.exception?.description}`);
    return res.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });

  const navigate = async (url) => { await send('Page.navigate', { url }); await sleep(900); };
  const waitFor = async (expr, timeout = 8000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const v = await evaluate(expr).catch(() => undefined);
      if (v) return v;
      await sleep(60);
    }
    throw new Error(`timed out waiting for ${expr}`);
  };
  const click = (selector) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled || el.closest('[hidden]')) return false; el.click(); return true; })()`);
  const mouse = async (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse' });
  const input = { touch: false };
  const tapAt = async (x, y) => {
    if (input.touch) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 9 }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return;
    }
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
  };
  const drag = async (from, to, steps = 8) => {
    await mouse('mousePressed', from.x, from.y);
    for (let i = 1; i <= steps; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await mouse('mouseReleased', to.x, to.y);
  };
  const KEYCODES = { ArrowLeft: 37, ArrowRight: 39, ' ': 32, Escape: 27, Tab: 9, Enter: 13 };
  const key = (type, k) => send('Input.dispatchKeyEvent', { type, key: k, code: k === ' ' ? 'Space' : k, windowsVirtualKeyCode: KEYCODES[k], ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  const press = async (k) => { await key('keyDown', k); await key('keyUp', k); };
  const screenshot = async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
  const close = async () => { ws.close(); chrome.kill(); await sleep(300); rmSync(profile, { recursive: true, force: true }); };
  return { input, send, evaluate, navigate, waitFor, click, tapAt, drag, key, press, screenshot, close, errors };
}
