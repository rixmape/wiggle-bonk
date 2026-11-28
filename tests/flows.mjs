/** Reusable in-page flows for the browser test and the screenshot script. */
import { sleep } from './cdp.mjs';

export const state = (c) => c.evaluate('document.body.dataset.state');
export const snap = (c) => c.evaluate('window.tracer.snapshot()');
export const toScreen = (c, p) => c.evaluate(`window.tracer.toScreen(${p.x}, ${p.y})`);

export async function fresh(c, base, query = '', stored = null) {
  await c.navigate(`${base}${query}`);
  await c.evaluate(`localStorage.clear(); ${stored ? `localStorage.setItem('tracer.settings.v2', ${JSON.stringify(JSON.stringify(stored))});` : ''} true`);
  await c.navigate(`${base}${query}`);
  await c.waitFor('document.body.dataset.state !== "boot"');
}

export async function setSettings(c, values) {
  await c.click('#open-settings');
  await c.waitFor('document.body.dataset.state === "settings"');
  for (const [name, value] of Object.entries(values)) {
    await c.evaluate(`(() => { const f = document.getElementById('settings-form');
      const el = f.elements[${JSON.stringify(name)}];
      if (el instanceof RadioNodeList) { f.querySelector('input[name=${name}][value=' + ${JSON.stringify(String(value))} + ']').click(); return; }
      if (el.type === 'checkbox') { if (el.checked !== ${JSON.stringify(value)}) el.click(); return; }
      el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  }
}

export async function placeByHand(c, side = 'player') {
  const s = await snap(c);
  const n = s.world.baseCount;
  const zone = side === 'player' ? { top: 510, bottom: 660 } : { top: 100, bottom: 250 };
  for (let i = 0; i < n; i++) {
    const p = { x: 30 + ((i + 0.5) * 300) / n, y: (zone.top + zone.bottom) / 2 + (i % 2 ? 40 : -40) };
    const q = await toScreen(c, p);
    await c.tapAt(q.x, q.y);
    await sleep(40);
  }
}

export async function pickLauncher(c) {
  const s = await snap(c);
  const side = s.turnSide;
  const foes = s.world.bases[side === 'player' ? 'enemy' : 'player'].filter((b) => b.alive);
  const own = s.world.bases[side].map((b, i) => ({ ...b, i })).filter((b) => b.alive);
  let best = own[0];
  let bestGap = Infinity;
  for (const b of own) for (const f of foes) if (Math.abs(b.x - f.x) < bestGap) { bestGap = Math.abs(b.x - f.x); best = b; }
  const q = await toScreen(c, best);
  await c.tapAt(q.x, q.y);
  return best;
}

export async function steerUntilTouching(c, timeout = 9000) {
  let held = null;
  const hold = async (k) => {
    if (held === k) return;
    if (held) await c.key('keyUp', held);
    if (k) await c.key('keyDown', k);
    held = k;
  };
  const end = Date.now() + timeout;
  try {
    while (Date.now() < end) {
      const s = await snap(c);
      if (!s.turn || s.turn.phase !== 'trace') return null;
      if (s.turn.touching >= 0) return s;
      const foes = s.world.bases[s.turn.side === 'player' ? 'enemy' : 'player'].filter((b) => b.alive);
      const { tip, heading } = s.turn;
      const target = foes.reduce((a, b) => (Math.hypot(b.x - tip.x, b.y - tip.y) < Math.hypot(a.x - tip.x, a.y - tip.y) ? b : a));
      const diff = Math.atan2(Math.sin(Math.atan2(target.y - tip.y, target.x - tip.x) - heading), Math.cos(Math.atan2(target.y - tip.y, target.x - tip.x) - heading));
      await hold(diff > 0.04 ? 'ArrowRight' : diff < -0.04 ? 'ArrowLeft' : null);
      await sleep(15);
    }
    return null;
  } finally { await hold(null); }
}
