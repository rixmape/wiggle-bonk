/** Reusable in-page flows for the browser test and the screenshot script. */
import { sleep } from './cdp.mjs';

export const state = (c) => c.evaluate('document.body.dataset.state');
export const snap = (c) => c.evaluate('window.wiggleBonk.snapshot()');
export const toScreen = (c, p) => c.evaluate(`window.wiggleBonk.toScreen(${p.x}, ${p.y})`);

/** Loads the game with only the given settings stored. The previous page is left first so it cannot write a saved match back after the wipe, and the history entry before the game boots with the same settings. */
export async function fresh(c, base, query = '', stored = null) {
  await c.navigate('about:blank');
  await c.send('Storage.clearDataForOrigin', { origin: new URL(base).origin, storageTypes: 'local_storage' });
  await c.navigate(`${base}${query}${query ? '&' : '?'}fresh`);
  await c.evaluate(`localStorage.clear(); ${stored ? `localStorage.setItem('wiggle-bonk.settings.v1', ${JSON.stringify(JSON.stringify(stored))});` : ''} true`);
  await c.send('Page.reload');
  await sleep(600);
  await c.navigate(`${base}${query}`);
  await c.waitFor('document.body.dataset.state !== "boot"');
}

const formSetter = (formId) => async (c, values) => {
  for (const [name, value] of Object.entries(values)) {
    await c.evaluate(`(() => { const f = document.getElementById('${formId}');
      const el = f.elements[${JSON.stringify(name)}];
      if (el instanceof RadioNodeList) { f.querySelector('input[name=${name}][value="' + ${JSON.stringify(String(value))} + '"]').click(); return; }
      if (el.type === 'checkbox') { if (el.checked !== ${JSON.stringify(value)}) el.click(); return; }
      el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  }
};
const fillSettings = formSetter('settings-form');

export async function setSettings(c, values) {
  await c.click('#open-settings');
  await c.waitFor('document.body.dataset.state === "settings"');
  await fillSettings(c, values);
}

/** Sets setup controls on the open setup screen. */
export const setSetup = formSetter('setup-form');

/** From the menu: opens a mode's setup, optionally changes it, and starts placement. */
export async function startMode(c, mode = 'ai', values = {}) {
  await c.click(`#play-${mode}`);
  await c.waitFor('document.body.dataset.state === "setup"');
  await setSetup(c, values);
  await c.click('#start-btn');
  await c.waitFor('document.body.dataset.state === "place"');
}

/** Centre of an element in CSS pixels. */
export const centre = (c, sel) => c.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);

/** Presses the BONK button like a finger or mouse would. */
export async function bonk(c) {
  const p = await centre(c, '#bonk-btn');
  await c.tapAt(p.x, p.y);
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
      const dir = { x: Math.cos(heading), y: Math.sin(heading) };
      let dodge = 0;
      for (const h of s.world.holes) {
        const along = (h.x - tip.x) * dir.x + (h.y - tip.y) * dir.y;
        const across = (h.x - tip.x) * dir.y - (h.y - tip.y) * dir.x;
        if (along > 0 && along < 70 && Math.abs(across) < h.r + 14) dodge = across > 0 ? 1 : -1;
      }
      const want = dodge ? (dodge > 0 ? 'ArrowRight' : 'ArrowLeft') : diff > 0.04 ? 'ArrowRight' : diff < -0.04 ? 'ArrowLeft' : null;
      await hold(want);
      await sleep(15);
    }
    return null;
  } finally { await hold(null); }
}

export const waitArmed = (c) => c.waitFor('(() => { const s = window.wiggleBonk.snapshot(); return s.armed || s.state !== "aim"; })()', 8000);

export const VIEWPORTS = [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 1280, height: 800, mobile: false }];

export async function setViewport(c, { width, height, mobile = true }) {
  await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile });
  await sleep(250);
}

const AUDIT = `(() => {
  const issues = [];
  const app = document.getElementById('app').getBoundingClientRect();
  const name = (el) => el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].join('.') + ' "' + (el.textContent || '').trim().slice(0, 24) + '"';
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && !el.closest('[hidden]') && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
  };
  const sel = '.screen:not([hidden]) :is(button, h1, h2, p, output, .tally, .level, .toggle, .field > span, legend, .seg, .chip, .stars, input[type=range], .mascot, .over-blip, .handoff-blip, .calib-phone, .step-count, .dots, .art),'
    + ' .hud:not([hidden]) :is(.score, .icon-btn), .prompt:not([hidden]) :is(p, .pad, .bonk-btn, .tiltmeter, .btn), .placehint:not([hidden]) :is(p, .back-mini), #goal:not([hidden]), .steer-hint:not([hidden]) .hint-label'
    + (document.querySelector('.screen:not([hidden])') ? '' : ', #toast.show');
  const scrollBox = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') return p; } return null; };
  const els = [...document.querySelectorAll(sel)].filter(shown).filter((el) => {
    const card = el.closest('.tut-card');
    if (!card) return true;
    const r = card.getBoundingClientRect();
    return r.left >= app.left - 2 && r.right <= app.right + 2;
  }).filter((el) => !el.closest('.dots') || el.classList.contains('dots'));
  const visibleRect = (el) => {
    const r = el.getBoundingClientRect();
    const box = scrollBox(el);
    if (!box || box.scrollHeight <= box.clientHeight + 1) return r;
    const b = box.getBoundingClientRect();
    const sticky = box.querySelector('.settings-actions');
    const stickyBox = sticky && !sticky.contains(el) ? sticky.getBoundingClientRect() : null;
    const bottom = stickyBox && stickyBox.height > 0 ? stickyBox.top : b.bottom;
    return r.top >= b.top - 1 && r.bottom <= bottom + 1 ? r : null;
  };
  const rects = els.map((el) => ({ el, r: visibleRect(el) })).filter((x) => x.r);
  for (const { el, r } of rects) {
    if (r.left < app.left - 1 || r.right > app.right + 1 || r.top < app.top - 1 || r.bottom > app.bottom + 1) issues.push('outside app: ' + name(el));
    if (el.matches('button, .toggle, .field > span, legend, .step-count, .seg') && el.scrollWidth > el.clientWidth + 1) issues.push('clipped text: ' + name(el));
    if (el.matches('button') && getComputedStyle(el).whiteSpace === 'nowrap' && el.scrollHeight > el.clientHeight + 2) issues.push('clipped text: ' + name(el));
  }
  const hit = (a, b, pad = 1) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > pad && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > pad;
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (hit(a.r, b.r)) issues.push('overlap: ' + name(a.el) + ' x ' + name(b.el));
  }
  const popup = document.querySelector('#toast.show');
  if (popup && shown(popup)) {
    const p = popup.getBoundingClientRect();
    for (const el of document.querySelectorAll('.hud:not([hidden]) :is(.score, .icon-btn), #goal:not([hidden])')) if (shown(el) && hit(p, el.getBoundingClientRect())) issues.push('pop-up covers the HUD or guide: ' + name(el));
    if (Math.abs((p.top + p.bottom) / 2 - (app.top + app.bottom) / 2) > 24) issues.push('pop-up is off centre: ' + name(popup));
  }
  const orphanSel = ':is(.screen:not([hidden]), .hud:not([hidden]), .prompt:not([hidden]), .placehint:not([hidden]), #goal:not([hidden])) :is(p, h1, h2, h3, li, legend, summary, button, .goal span, .chip-text, .toggle-text), #toast.show, #goal:not([hidden]) > span';
  for (const el of document.querySelectorAll(orphanSel)) {
    if (!shown(el) || !visibleRect(el)) continue;
    const words = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.parentElement || !shown(t.parentElement)) continue;
      for (const m of t.data.matchAll(/\\S+/g)) {
        const range = document.createRange();
        range.setStart(t, m.index);
        range.setEnd(t, m.index + m[0].length);
        const rs = range.getClientRects();
        if (rs.length) { const q = rs[rs.length - 1]; words.push({ mid: (q.top + q.bottom) / 2, h: q.height }); }
      }
    }
    if (words.length < 3) continue;
    const sameLine = (a, b) => Math.abs(a.mid - b.mid) < Math.min(a.h, b.h) / 2;
    const lines = words.reduce((n, w, i) => n + (i && !sameLine(w, words[i - 1]) ? 1 : 0), 1);
    const blocky = [...el.querySelectorAll('*')].some((k) => k.tagName === 'BR' || ['block', 'flex', 'grid'].includes(getComputedStyle(k).display));
    if (blocky) continue;
    if (lines > 1 && !sameLine(words[words.length - 2], words[words.length - 1])) issues.push('orphan word: ' + name(el));
    if (lines > 1 && el.parentElement && !el.matches('#toast')) {
      const cs = getComputedStyle(el), ps = getComputedStyle(el.parentElement);
      const extra = ['marginLeft', 'marginRight', 'paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((a, k) => a + parseFloat(cs[k]), 0);
      const row = ps.display.includes('flex') && !ps.flexDirection.startsWith('column');
      const siblings = row ? [...el.parentElement.children].filter((k) => k !== el && getComputedStyle(k).position !== 'absolute') : [];
      const taken = siblings.reduce((a, k) => a + k.getBoundingClientRect().width, 0) + (row ? (parseFloat(ps.columnGap) || 0) * siblings.length : 0);
      const pseudo = row ? ['::before', '::after'].reduce((a, p) => { const q = getComputedStyle(el.parentElement, p); return a + (q.content !== 'none' && q.display !== 'none' ? parseFloat(q.width) + (parseFloat(ps.columnGap) || 0) : 0); }, 0) : 0;
      const room = Math.min(el.parentElement.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight) - extra - taken - pseudo, cs.maxWidth.endsWith('px') ? parseFloat(cs.maxWidth) - extra : Infinity);
      const range = document.createRange();
      range.selectNodeContents(el);
      const saved = el.style.whiteSpace;
      el.style.whiteSpace = 'nowrap';
      const natural = range.getBoundingClientRect().width;
      el.style.whiteSpace = saved;
      if (natural <= room - 2) issues.push('wraps though it fits on one line: ' + name(el));
    }
  }
  for (const icon of document.querySelectorAll(':is(.btn-icon, .icon-btn) > svg')) {
    const btn = icon.parentElement;
    if (!shown(btn)) continue;
    const ir = icon.getBoundingClientRect(), br = btn.getBoundingClientRect();
    const ratio = ir.width / br.width;
    if (ir.width < 23.5 || Math.abs(ir.width - ir.height) > 0.5 || ratio < 0.4 || ratio > 0.6) issues.push('icon out of proportion (' + ir.width.toFixed(1) + ' in ' + br.width.toFixed(1) + '): ' + name(btn));
  }
  for (const head of document.querySelectorAll('.screen:not([hidden]) .screen-head')) {
    const back = head.querySelector('.back-btn');
    const title = head.querySelector('h2');
    if (back && title && shown(title) && title.getBoundingClientRect().left - back.getBoundingClientRect().right < 12) issues.push('title crowds the Back pill: ' + name(title));
  }
  const s = window.wiggleBonk.snapshot();
  const playing = ['place', 'select', 'aim', 'ai', 'resolve'].includes(s.state);
  if (playing && s.world) {
    const ui = [...document.querySelectorAll('.hud:not([hidden]) :is(.score, .icon-btn), .prompt:not([hidden]) :is(p, .pad, .bonk-btn, .tiltmeter, .btn), .placehint:not([hidden]) :is(p, .back-mini), .steer-hint:not([hidden]) .hint-label')].filter(shown);
    const groups = [['enemy', s.world.bases.enemy], ['player', s.world.bases.player]];
    if (s.place) groups.push([s.place.side, s.place.bases]);
    const zones = { enemy: { top: 100, bottom: 250 }, player: { top: 510, bottom: 660 } };
    for (const [side, bases] of groups) {
      const r = s.world.baseR;
      const extent = [];
      for (const b of bases) extent.push({ x: b.x, y: b.y });
      if (s.state === 'place' || bases.length === 0) {
        const z = zones[side];
        for (let x = 8 + r; x <= 352 - r; x += 8) { extent.push({ x, y: z.top + r }); extent.push({ x, y: z.bottom - r }); }
      }
      for (const p of extent) {
        const a = window.wiggleBonk.toScreen(p.x, p.y - r * 1.55);
        const b = window.wiggleBonk.toScreen(p.x, p.y + r * 1.17);
        const c = window.wiggleBonk.toScreen(p.x - r, p.y);
        const d = window.wiggleBonk.toScreen(p.x + r, p.y);
        const box = { left: Math.min(c.x, d.x), right: Math.max(c.x, d.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
        for (const el of ui) if (hit(box, el.getBoundingClientRect())) { issues.push('covers a ' + side + ' blip spot: ' + name(el)); break; }
      }
    }
  }
  if (s.state === 'aim' && s.turn) {
    const overlays = [...document.querySelectorAll('.hud:not([hidden]) :is(.score, .icon-btn), .prompt:not([hidden]) :is(p, .pad, .bonk-btn, .tiltmeter), #toast.show')].filter(shown);
    const marks = window.wiggleBonk.drawn().holePositions.map((h) => ({ what: 'gobbler', p: h, r: h.r })).concat(s.world.powers.map((p) => ({ what: 'power-up', p, r: 15 }))).concat([{ what: 'tracer tip', p: s.turn.tip, r: 6 }]);
    for (const m of marks) {
      const a = window.wiggleBonk.toScreen(m.p.x - m.r, m.p.y - m.r);
      const b = window.wiggleBonk.toScreen(m.p.x + m.r, m.p.y + m.r);
      const box = { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
      for (const el of overlays) if (hit(box, el.getBoundingClientRect())) issues.push('covers a ' + m.what + ': ' + name(el));
    }
    for (const lb of window.wiggleBonk.drawn().labelBoxes) {
      const box = { left: lb.x - lb.w / 2, right: lb.x + lb.w / 2, top: lb.y - lb.h / 2, bottom: lb.y + lb.h / 2 };
      for (const h of s.world.holes) {
        const nx = Math.max(box.left, Math.min(h.x, box.right)), ny = Math.max(box.top, Math.min(h.y, box.bottom));
        if (Math.hypot(nx - h.x, ny - h.y) < h.r) issues.push('TAP! sticker covers a gobbler');
      }
      const t = s.turn.tip;
      if (t.x > box.left - 4 && t.x < box.right + 4 && t.y > box.top - 4 && t.y < box.bottom + 4) issues.push('TAP! sticker covers the tracer tip');
      if (box.left < 0 || box.right > 360 || box.top < 0 || box.bottom > 760) issues.push('TAP! sticker leaves the field');
      const near = (p, r) => Math.hypot(p.x - Math.max(box.left, Math.min(p.x, box.right)), p.y - Math.max(box.top, Math.min(p.y, box.bottom))) < r;
      for (const sd of ['enemy', 'player']) for (const b of s.world.bases[sd]) if (b.alive && near(b, b.r)) issues.push('TAP! sticker covers a live blip');
      for (let d = 10; d <= 60; d += 5) if (near({ x: lb.tip.x + Math.cos(lb.heading) * d, y: lb.tip.y + Math.sin(lb.heading) * d }, 4)) { issues.push('TAP! sticker covers the path ahead'); break; }
    }
  }
  return [...new Set(issues)];
})()`;

/** Layout problems in the current screen: overlaps, overflow, clipped text, and UI covering blip spots. */
export const layoutIssues = (c) => c.evaluate(AUDIT);
