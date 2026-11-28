/** Canvas renderer for Wiggle Bonk: layered terrain, blips, gobblers, tracer, ghost replay, particles and labels. */
import { W, H, ZONES, tipOf, pathUntil, pathLength, rng, TRACER } from './logic.js';
import { TERRAIN, BANDS, terrainProps, bankWave, rippleAt, cloudX } from './terrain.js';

export const PALETTE = {
  ink: '#22114d',
  paper: '#fff6e3',
  grape: '#6c3cf0',
  mint: '#1fd6a8',
  melon: '#ff5d7d',
  sun: '#ffd23f',
  lilac: '#dcd0ff',
  mintSoft: '#cdf6e8',
  melonSoft: '#ffdde4',
  dust: '#b8adc9',
};
const TEAM = { player: PALETTE.mint, enemy: PALETTE.melon };
export const TEAM_SHAPE = Object.freeze({ player: 'round', enemy: 'square' });
const FONT = '"Baloo 2", "Nunito", ui-rounded, system-ui, sans-serif';
const TAU = Math.PI * 2;
const PROPS = terrainProps();
const EXT = 400;
const RAIL = 5;
const OVERSCAN = 14;
const HUD_TOP = 72;
const PROMPT_BOTTOM = H - 92;

/** World-space centre of the TAP! sticker: away from the tip's approach, clear of gobblers and inside the field. */
export function tapLabelSpot(b, tip, holes, size) {
  const toTip = { x: tip.x - b.x, y: tip.y - b.y };
  const len = Math.hypot(toTip.x, toTip.y) || 1;
  let best = null;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    const u = { x: Math.cos(a), y: Math.sin(a) };
    const reach = b.r + 10 + Math.abs(u.x) * size.w / 2 + Math.abs(u.y) * size.h / 2;
    const c = { x: b.x + u.x * reach, y: b.y + u.y * reach };
    const box = { left: c.x - size.w / 2, right: c.x + size.w / 2, top: c.y - size.h / 2, bottom: c.y + size.h / 2 };
    let score = ((u.x * toTip.x + u.y * toTip.y) / len) * 10;
    if (box.left < 2 || box.right > W - 2 || box.top < HUD_TOP || box.bottom > PROMPT_BOTTOM) score += 1000;
    for (const h of holes) {
      const nx = Math.max(box.left, Math.min(h.x, box.right));
      const ny = Math.max(box.top, Math.min(h.y, box.bottom));
      if (Math.hypot(nx - h.x, ny - h.y) < h.r + 6) score += 100;
    }
    if (!best || score < best.score) best = { score, ...c, w: size.w, h: size.h };
  }
  return best;
}

/** Deterministic light screen shake offset in CSS pixels for a shake level in [0, 1]. */
export const shakeOffset = (shake, t) => (shake > 0 ? { x: Math.sin(t * 71) * shake * 5, y: Math.cos(t * 59) * shake * 4 } : { x: 0, y: 0 });

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, ox: 0, oy: 0, dpr: 1, cw: 1, ch: 1, left: 0, top: 0 };
  const stats = { overscan: 0, faceOnTop: false, labelBoxes: [], holes: 0, labels: 0, ghost: false, rings: 0, shake: { x: 0, y: 0 }, bases: { player: 0, enemy: 0 }, puddles: [] };
  let terrain = null;

  function resize() {
    const host = canvas.parentElement ?? document.body;
    const box = host.getBoundingClientRect();
    view.dpr = Math.min(3, window.devicePixelRatio || 1);
    view.cw = Math.max(1, host.clientWidth);
    view.ch = Math.max(1, host.clientHeight);
    view.left = box.left + host.clientLeft;
    view.top = box.top + host.clientTop;
    canvas.width = Math.round(view.cw * view.dpr);
    canvas.height = Math.round(view.ch * view.dpr);
    canvas.style.width = `${view.cw}px`;
    canvas.style.height = `${view.ch}px`;
    view.scale = Math.min(view.cw / W, view.ch / H);
    view.ox = (view.cw - W * view.scale) / 2;
    view.oy = (view.ch - H * view.scale) / 2;
    terrain = null;
  }

  function toWorld(clientX, clientY, flip) {
    const x = (clientX - view.left - view.ox) / view.scale;
    const y = (clientY - view.top - view.oy) / view.scale;
    return flip ? { x: W - x, y: H - y } : { x, y };
  }

  function toScreen(p, flip) {
    const q = flip ? { x: W - p.x, y: H - p.y } : p;
    return { x: view.left + view.ox + q.x * view.scale, y: view.top + view.oy + q.y * view.scale };
  }

  function circle(x, y, r, c = ctx) {
    c.beginPath();
    c.arc(x, y, Math.max(0.1, r), 0, TAU);
  }

  function bandPath(c, band, phase) {
    c.beginPath();
    c.moveTo(-EXT, band.top + bankWave(-EXT, phase));
    for (let x = -EXT; x <= W + EXT; x += 3) c.lineTo(x, band.top + bankWave(x, phase));
    for (let x = W + EXT; x >= -EXT; x -= 3) c.lineTo(x, band.bottom + bankWave(x, phase + 1.7));
    c.closePath();
  }

  function paintBand(c, band, fill, deep, bank, phase, texture) {
    c.save();
    c.translate(0, 8);
    bandPath(c, band, phase);
    c.fillStyle = 'rgba(34,17,77,0.10)';
    c.fill();
    c.restore();
    c.save();
    c.translate(0, 5);
    bandPath(c, band, phase);
    c.fillStyle = bank;
    c.fill();
    c.restore();
    bandPath(c, band, phase);
    const g = c.createLinearGradient(0, band.top, 0, band.bottom);
    g.addColorStop(0, fill);
    g.addColorStop(0.5, texture === 'bog' ? deep : fill);
    g.addColorStop(1, texture === 'bog' ? fill : deep);
    c.fillStyle = g;
    c.fill();
    c.save();
    c.clip();
    c.globalAlpha = 0.5;
    c.strokeStyle = deep;
    c.fillStyle = deep;
    c.lineWidth = 1.5;
    if (texture === 'bog') {
      for (let y = band.top + 14; y < band.bottom; y += 16) {
        c.beginPath();
        for (let x = -EXT; x <= W + EXT; x += 4) c.lineTo(x, y + Math.sin(x / 14 + y) * 2.2);
        c.stroke();
      }
    } else {
      for (let y = band.top + 6; y < band.bottom; y += 13) for (let x = ((y / 13) % 2) * 8 - EXT; x < W + EXT; x += 16) { circle(x, y, 1.1, c); c.fill(); }
    }
    if (texture === 'bog') {
      c.globalAlpha = 1;
      const shade = (y0, y1) => {
        const g2 = c.createLinearGradient(0, y0, 0, y1);
        g2.addColorStop(0, 'rgba(34,17,77,0.16)');
        g2.addColorStop(1, 'rgba(34,17,77,0)');
        c.fillStyle = g2;
        c.fillRect(-EXT, Math.min(y0, y1), W + 2 * EXT, Math.abs(y1 - y0));
      };
      shade(band.top - 4, band.top + 18);
      shade(band.bottom + 4, band.bottom - 12);
    }
    c.restore();
    c.save();
    c.translate(0, 1.5);
    c.beginPath();
    for (let x = -EXT; x <= W + EXT; x += 3) c.lineTo(x, band.top + bankWave(x, phase));
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = 2.5;
    c.stroke();
    c.restore();
    bandPath(c, band, phase);
    c.strokeStyle = 'rgba(34,17,77,0.22)';
    c.lineWidth = 2;
    c.stroke();
  }

  function paintTuft(c, p) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.lean);
    c.scale(p.s, p.s);
    c.strokeStyle = p.side === 'enemy' ? TERRAIN.meadowFoeBank : TERRAIN.meadowYouBank;
    c.globalAlpha = 0.55;
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4, 0); c.quadraticCurveTo(-5, -5, -7, -8);
    c.moveTo(0, 0); c.lineTo(0, -9);
    c.moveTo(4, 0); c.quadraticCurveTo(5, -5, 7, -8);
    c.stroke();
    c.restore();
  }

  function paintFlower(c, p) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.rot);
    c.scale(p.s, p.s);
    c.globalAlpha = 0.6;
    c.fillStyle = PALETTE.paper;
    for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; circle(Math.cos(a) * 3.4, Math.sin(a) * 3.4, 2.6, c); c.fill(); }
    circle(0, 0, 2, c);
    c.fillStyle = p.side === 'enemy' ? TERRAIN.meadowFoeBank : TERRAIN.meadowYouBank;
    c.fill();
    c.restore();
  }

  function paintPad(c, p) {
    c.save();
    c.translate(p.x, p.y);
    c.scale(1, 0.62);
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, p.r, p.notch + 0.28, p.notch + TAU - 0.28);
    c.closePath();
    c.fillStyle = TERRAIN.bogDeep;
    c.fill();
    c.strokeStyle = TERRAIN.bogBank;
    c.globalAlpha = 0.55;
    c.lineWidth = 1.4;
    c.stroke();
    c.beginPath();
    for (let k = 1; k < 5; k++) { const a = p.notch + (k / 5) * TAU; c.moveTo(0, 0); c.lineTo(Math.cos(a) * p.r * 0.75, Math.sin(a) * p.r * 0.75); }
    c.globalAlpha = 0.35;
    c.stroke();
    c.restore();
  }

  function paintTerrain(c) {
    const shore = c.createLinearGradient(0, 0, 0, H);
    shore.addColorStop(0, TERRAIN.shore);
    shore.addColorStop(0.5, PALETTE.paper);
    shore.addColorStop(1, TERRAIN.shore);
    c.fillStyle = shore;
    c.fillRect(-400, -400, W + 800, H + 800);
    c.fillStyle = TERRAIN.shoreDeep;
    c.globalAlpha = 0.55;
    const grain = rng(4242);
    for (let i = 0; i < 420; i++) { circle(grain() * W, grain() * H, 0.6 + grain() * 0.7, c); c.fill(); }
    c.globalAlpha = 1;
    for (const p of PROPS.pebbles) {
      circle(p.x, p.y + 1.5, p.r, c);
      c.fillStyle = 'rgba(34,17,77,0.12)';
      c.fill();
      circle(p.x, p.y, p.r, c);
      c.fillStyle = TERRAIN.shoreDeep;
      c.fill();
    }
    paintBand(c, BANDS.enemy, TERRAIN.meadowFoe, TERRAIN.meadowFoeDeep, TERRAIN.meadowFoeBank, 0.4, 'meadow');
    paintBand(c, BANDS.player, TERRAIN.meadowYou, TERRAIN.meadowYouDeep, TERRAIN.meadowYouBank, 2.2, 'meadow');
    paintBand(c, BANDS.holes, TERRAIN.bog, TERRAIN.bogDeep, TERRAIN.bogBank, 1.1, 'bog');
    for (const p of PROPS.tufts) paintTuft(c, p);
    for (const p of PROPS.flowers) paintFlower(c, p);
    for (const p of PROPS.pads) paintPad(c, p);
    c.fillStyle = 'rgba(34,17,77,0.16)';
    c.fillRect(-EXT, -EXT, EXT, H + 2 * EXT);
    c.fillRect(W, -EXT, EXT, H + 2 * EXT);
    for (const x0 of [-RAIL, W]) {
      c.fillStyle = PALETTE.ink;
      c.fillRect(x0, -EXT, RAIL, H + 2 * EXT);
      c.fillStyle = PALETTE.sun;
      c.beginPath();
      for (let y = -EXT; y < H + EXT; y += 18) c.rect(x0 + 1, y, RAIL - 2, 9);
      c.fill();
    }
  }

  function terrainLayer() {
    if (terrain) return terrain;
    const { scale, dpr, ox, oy } = view;
    const mx = (ox + OVERSCAN) / scale;
    const my = (oy + OVERSCAN) / scale;
    stats.overscan = OVERSCAN;
    const px = scale * dpr;
    const layer = document.createElement('canvas');
    layer.width = Math.max(1, Math.ceil((W + 2 * mx) * px));
    layer.height = Math.max(1, Math.ceil((H + 2 * my) * px));
    const c = layer.getContext('2d');
    c.setTransform(px, 0, 0, px, mx * px, my * px);
    paintTerrain(c);
    terrain = { layer, mx, my };
    return terrain;
  }

  function field(ambient) {
    const { layer, mx, my } = terrainLayer();
    ctx.drawImage(layer, -mx, -my, W + 2 * mx, H + 2 * my);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, BANDS.holes.top, W, BANDS.holes.bottom - BANDS.holes.top);
    ctx.clip();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.5;
    for (const rp of PROPS.ripples) {
      const { r, alpha } = rippleAt(rp, ambient);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, r, r * 0.45, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    ctx.fillStyle = 'rgba(34,17,77,0.035)';
    for (const cl of PROPS.clouds) {
      const x = cloudX(cl, ambient);
      ctx.beginPath();
      for (const [dx, dy, rx, ry] of [[0, 0, 0.3, 0.5], [-0.26, 0.12, 0.24, 0.38], [0.27, 0.1, 0.26, 0.4], [-0.08, -0.22, 0.2, 0.36], [0.14, -0.16, 0.18, 0.34]]) {
        ctx.moveTo(x + dx * cl.w + rx * cl.w, cl.y + dy * cl.h);
        ctx.ellipse(x + dx * cl.w, cl.y + dy * cl.h, rx * cl.w, ry * cl.h, 0, 0, TAU);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  function gobbler(h, i, t, flip) {
    const r = h.r * (1 + Math.sin(t * 2.2 + i * 1.7) * 0.04);
    ctx.save();
    ctx.translate(h.x, h.y);
    if (flip) ctx.rotate(Math.PI);
    circle(0, 4, r + 7);
    ctx.fillStyle = 'rgba(34,17,77,0.14)';
    ctx.fill();
    circle(0, 3, r + 3);
    ctx.fillStyle = 'rgba(34,17,77,0.22)';
    ctx.fill();
    circle(0, 0, r + 3);
    ctx.fillStyle = PALETTE.grape;
    ctx.fill();
    const g = ctx.createRadialGradient(0, r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#0d0524');
    g.addColorStop(1, PALETTE.ink);
    circle(0, 0, r);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = PALETTE.paper;
    const teeth = r > 13 ? 5 : 3;
    for (let k = 0; k < teeth; k++) {
      const a = -Math.PI / 2 + (k - (teeth - 1) / 2) * (0.95 / teeth) * 1.6;
      const bx = Math.cos(a) * r;
      const by = Math.sin(a) * r;
      const s = Math.max(2.2, r * 0.17);
      ctx.beginPath();
      ctx.moveTo(bx - Math.sin(a) * s, by + Math.cos(a) * s);
      ctx.lineTo(bx + Math.sin(a) * s, by - Math.cos(a) * s);
      ctx.lineTo(bx * 0.72, by * 0.72);
      ctx.closePath();
      ctx.fill();
    }
    const blink = Math.sin(t * 1.3 + i * 2.9) > 0.97 ? 0.2 : 1;
    ctx.fillStyle = PALETTE.sun;
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(sx * r * 0.32, r * 0.18, Math.max(1.2, r * 0.12), Math.max(1.2, r * 0.12) * blink, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function body(side, r) {
    ctx.beginPath();
    if (TEAM_SHAPE[side] === 'square') ctx.roundRect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84, r * 0.42);
    else ctx.arc(0, 0, r, 0, TAU);
  }

  function puddle(b, side, flip) {
    stats.puddles.push(TEAM_SHAPE[side]);
    ctx.save();
    ctx.translate(b.x, b.y);
    if (flip) ctx.rotate(Math.PI);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    if (side === 'enemy') {
      ctx.beginPath();
      ctx.moveTo(0, -b.r * 0.5); ctx.lineTo(b.r * 0.45, -b.r * 0.95);
      ctx.stroke();
      circle(b.r * 0.45, -b.r * 0.98, Math.max(2, b.r * 0.12));
      ctx.fillStyle = PALETTE.dust;
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(-b.r * 0.25, -b.r * 0.62, b.r * 0.3, b.r * 0.13, -0.5, 0, TAU);
      ctx.fillStyle = PALETTE.dust;
      ctx.fill();
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(0, b.r * 0.2);
    ctx.scale(1.08, 0.62);
    body(side, b.r);
    ctx.restore();
    ctx.fillStyle = PALETTE.dust;
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = TEAM[side];
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 2.2;
    for (const sx of [-1, 1]) {
      const ex = sx * b.r * 0.36;
      const ey = b.r * 0.12;
      ctx.beginPath();
      ctx.moveTo(ex - 3.5, ey - 3.5); ctx.lineTo(ex + 3.5, ey + 3.5);
      ctx.moveTo(ex + 3.5, ey - 3.5); ctx.lineTo(ex - 3.5, ey + 3.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  function blip(b, i, side, t, ta, opts) {
    const { look, glow, guide, selectable, cursor, lifted, invalid, flip } = opts;
    if (!b.alive) { puddle(b, side, flip); return; }
    ctx.save();
    const bob = Math.sin(ta * 3 + i * 1.3) * 1.6 - (selectable ? Math.abs(Math.sin(ta * 6 + i)) * 5 : 0) - (lifted ? 8 : 0);
    const pulse = glow ? 1.1 + Math.sin(t * 22) * 0.04 : 1;
    const squash = 1 + Math.sin(ta * 3 + i * 1.3) * 0.035;
    ctx.translate(b.x, b.y);
    if (flip) ctx.rotate(Math.PI);
    ctx.translate(0, bob);
    if (glow) {
      const g = ctx.createRadialGradient(0, 0, b.r * 0.6, 0, 0, b.r * 2.3);
      g.addColorStop(0, 'rgba(255,210,63,0.95)');
      g.addColorStop(1, 'rgba(255,210,63,0)');
      circle(0, 0, b.r * 2.3);
      ctx.fillStyle = g;
      ctx.fill();
      if (guide) {
        stats.rings += 1;
        ctx.save();
        ctx.rotate(t * 3);
        ctx.setLineDash([7, 6]);
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 3;
        circle(0, 0, b.r * 1.45 + Math.sin(t * 16) * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (selectable || cursor) {
      ctx.save();
      ctx.rotate(-ta * 1.5);
      ctx.setLineDash(cursor ? [] : [6, 6]);
      ctx.strokeStyle = cursor ? PALETTE.ink : PALETTE.grape;
      ctx.lineWidth = cursor ? 4 : 3;
      circle(0, -bob * 0.4, b.r + 9);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.ellipse(0, b.r * 0.95 - bob, b.r * 0.85, b.r * 0.22, 0, 0, TAU);
    ctx.fillStyle = 'rgba(34,17,77,0.18)';
    ctx.fill();
    ctx.scale(pulse * squash, pulse / squash);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    if (side === 'player') {
      ctx.fillStyle = '#7be27b';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -b.r + 1);
        ctx.quadraticCurveTo(sx * b.r * 0.55, -b.r * 1.55, sx * b.r * 0.62, -b.r * 1.05);
        ctx.quadraticCurveTo(sx * b.r * 0.25, -b.r * 0.95, 0, -b.r + 1);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -b.r * 0.92);
      ctx.lineTo(b.r * 0.2, -b.r * 1.45);
      ctx.stroke();
      circle(b.r * 0.2, -b.r * 1.5, Math.max(2.5, b.r * 0.16));
      ctx.fillStyle = PALETTE.sun;
      ctx.fill();
      ctx.stroke();
    }
    body(side, b.r);
    ctx.fillStyle = TEAM[side];
    ctx.fill();
    ctx.lineWidth = invalid ? 4 : 3;
    ctx.strokeStyle = invalid ? '#e0103a' : PALETTE.ink;
    ctx.stroke();
    if (side === 'enemy') {
      ctx.fillStyle = 'rgba(34,17,77,0.22)';
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.roundRect(sx * b.r * 0.62 - b.r * 0.09, b.r * 0.22, b.r * 0.18, b.r * 0.42, b.r * 0.09); ctx.fill(); }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      for (const [dx, dy] of [[-0.55, 0.42], [0.55, 0.42], [0, 0.72]]) { circle(dx * b.r, dy * b.r, b.r * 0.08); ctx.fill(); }
    }
    ctx.beginPath();
    ctx.ellipse(-b.r * 0.42, -b.r * 0.45, b.r * 0.26, b.r * 0.14, -0.6, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fill();
    const eyeR = b.r * (glow ? 0.32 : 0.26);
    const pupilR = b.r * (glow ? 0.1 : 0.14);
    const dir = look ? Math.atan2(look.y - b.y, look.x - b.x) + (flip ? Math.PI : 0) : Math.PI / 2;
    const reach = look ? eyeR - pupilR - 0.5 : 0;
    for (const sx of [-1, 1]) {
      const ex = sx * b.r * 0.34;
      const ey = -b.r * 0.08;
      circle(ex, ey, eyeR);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
      circle(ex + Math.cos(dir) * reach, ey + Math.sin(dir) * reach, pupilR);
      ctx.fillStyle = PALETTE.ink;
      ctx.fill();
    }
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.ink;
    ctx.beginPath();
    if (glow) {
      ctx.ellipse(0, b.r * 0.45, b.r * 0.14, b.r * 0.18, 0, 0, TAU);
      ctx.fillStyle = PALETTE.ink;
      ctx.fill();
    } else {
      ctx.arc(0, b.r * 0.3, b.r * 0.2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  function ghost(g, t) {
    const length = pathLength(g.points);
    if (length < 1) return;
    stats.ghost = true;
    const until = g.until ?? ((t * TRACER.speed) % (length + 90));
    const stroke = (points, alpha, width, color, dash) => {
      ctx.globalAlpha = alpha;
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    stroke(g.points, 0.18, 6, PALETTE.ink, [2, 9]);
    const part = pathUntil(g.points, Math.min(until, length));
    stroke(part, 0.32, 7, PALETTE.ink, []);
    stroke(part, 0.45, 3.5, TEAM[g.side], []);
    ctx.setLineDash([]);
    if (until <= length) {
      const tip = part[part.length - 1];
      ctx.globalAlpha = 0.5;
      circle(tip.x, tip.y, 6);
      ctx.fillStyle = PALETTE.paper;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
    }
    ctx.restore();
  }

  function tracer(turn, t) {
    const pts = turn.points;
    if (pts.length < 1) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const path = () => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    };
    path();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 10;
    ctx.stroke();
    path();
    ctx.strokeStyle = TEAM[turn.side];
    ctx.lineWidth = 5.5;
    ctx.stroke();
    path();
    ctx.setLineDash([2, 12]);
    ctx.lineDashOffset = -t * 60;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.setLineDash([]);
    const tip = tipOf(turn);
    if (turn.phase === 'trace') {
      ctx.globalAlpha = 0.35;
      ctx.setLineDash([3, 7]);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(tip.x + Math.cos(turn.heading) * 40, tip.y + Math.sin(turn.heading) * 40);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      const g = ctx.createRadialGradient(tip.x, tip.y, 1, tip.x, tip.y, 20);
      g.addColorStop(0, 'rgba(255,210,63,0.9)');
      g.addColorStop(1, 'rgba(255,210,63,0)');
      circle(tip.x, tip.y, 20);
      ctx.fillStyle = g;
      ctx.fill();
      star(tip.x, tip.y, 9 + Math.sin(t * 25) * 1.2, t * 4);
    }
    ctx.restore();
  }

  function star(x, y, r, rot) {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = rot + (k * Math.PI) / 5;
      const rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = PALETTE.sun;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  function particles(list) {
    for (const p of list) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 1.5));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.kind === 'puff') {
        circle(0, 0, p.size * (1.6 - p.life / p.max));
        ctx.fillStyle = 'rgba(184,173,201,0.8)';
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 1;
        ctx.strokeRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      ctx.restore();
    }
  }

  function zoneGuide(side, t) {
    const z = ZONES[side];
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -t * 20;
    ctx.strokeStyle = PALETTE.ink;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(z.left, z.top, z.right - z.left, z.bottom - z.top, 22);
    ctx.stroke();
    ctx.restore();
  }

  function label(text, p, flip, color = PALETTE.sun, size = 22) {
    const c = toScreen(p, flip);
    const s = { x: c.x - view.left + stats.shake.x, y: c.y - view.top + stats.shake.y };
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 22;
    const h = size + 12;
    ctx.translate(s.x, s.y);
    ctx.rotate(-0.06);
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 3, -h / 2 + 4, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.fillText(text, 0, 2);
    ctx.restore();
  }

  /** Draws one frame of the given scene and records what it drew in stats. */
  function draw(scene) {
    const { world, turn, flip, t, shake = 0, calm = false } = scene;
    const ta = calm ? 0 : t;
    const { dpr, scale, ox, oy } = view;
    stats.holes = 0;
    stats.labels = 0;
    stats.ghost = false;
    stats.rings = 0;
    stats.bases = { player: 0, enemy: 0 };
    stats.puddles = [];
    stats.labelBoxes = [];
    stats.faceOnTop = false;
    stats.shake = shakeOffset(calm ? 0 : shake, t);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, view.cw, view.ch);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + stats.shake.x), dpr * (oy + stats.shake.y));
    if (flip) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    field(ta);
    if (!world) return;
    if (scene.place) zoneGuide(scene.place.side, ta);
    else world.holes.forEach((h, i) => { gobbler(h, i, ta, flip); stats.holes += 1; });
    if (scene.ghost) ghost(scene.ghost, t);
    const tip = turn && turn.phase === 'trace' ? tipOf(turn) : null;
    const labels = [];
    const top = [];
    for (const side of ['enemy', 'player']) {
      const placing = scene.place && scene.place.side === side;
      if (scene.hideSide === side) continue;
      const bases = placing ? scene.place.bases : world.bases[side];
      stats.bases[side] = bases.length;
      bases.forEach((b, i) => {
        const glow = Boolean(tip && turn.side !== side && turn.touching === i);
        if (glow && scene.tapLabel && scene.tapGuide) {
          const spot = tapLabelSpot(b, tip, world.holes, { w: 76 / scale, h: 36 / scale });
          labels.push({ text: 'TAP!', p: spot });
          stats.labelBoxes.push({ x: spot.x, y: spot.y, w: spot.w, h: spot.h });
        }
        const dragging = placing && scene.place.drag && scene.place.drag.index === i;
        const opts = {
          look: tip ?? scene.look ?? null,
          glow,
          guide: scene.tapGuide,
          selectable: scene.select && scene.select.side === side && b.alive,
          cursor: scene.select && scene.select.side === side && scene.select.showCursor && scene.select.cursor === i && b.alive,
          lifted: dragging,
          invalid: dragging && scene.place.drag.invalid,
          flip,
        };
        const drawn = dragging ? { ...b, x: scene.place.drag.x, y: scene.place.drag.y } : b;
        if (glow) top.push([drawn, i, side, opts]);
        else blip(drawn, i, side, t, ta, opts);
      });
    }
    if (turn) tracer(turn, t);
    for (const [b, i, side, opts] of top) { blip(b, i, side, t, ta, opts); stats.faceOnTop = true; }
    particles(scene.particles ?? []);
    for (const l of labels) { label(l.text, l.p, flip); stats.labels += 1; }
  }

  return { resize, toWorld, toScreen, draw, view, stats };
}
