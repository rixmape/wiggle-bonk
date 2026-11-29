/** Canvas renderer for Wiggle Bonk: themed terrain, blips and outfits, moving gobblers, power-ups, tracer branches, particles and labels. */
import { W, H, ZONES, tipOf, rng, holesAt, POWER, GOBBLER_RIM, LINE_HALF } from './logic.js';
import { THEME_TERRAIN, terrainFor, BANDS, terrainProps, bankWave, rippleAt, cloudX, streakX } from './terrain.js';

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
  sky: '#8fd8ff',
};
/** Team and gobbler colours for the standard look and a colour-blind-safe look (Okabe-Ito sky blue and orange). */
export const TEAM_COLORS = Object.freeze({
  standard: Object.freeze({ player: PALETTE.mint, enemy: PALETTE.melon, gobbler: PALETTE.grape }),
  safe: Object.freeze({ player: '#56b4e9', enemy: '#e69f00', gobbler: '#7a3fb0' }),
});
export const MAX_DPR = 2;
const pixelRatio = (cap = MAX_DPR) => Math.min(cap, globalThis.devicePixelRatio || 1);
export const TEAM_SHAPE = Object.freeze({ player: 'round', enemy: 'square' });
export const POWER_LOOK = Object.freeze({ shield: { fill: PALETTE.sun, shape: 'shield' }, split: { fill: PALETTE.lilac, shape: 'fork' }, freeze: { fill: PALETTE.sky, shape: 'flake' } });
const FONT = '"Baloo 2", "Nunito", ui-rounded, system-ui, sans-serif';
const TAU = Math.PI * 2;
const PROPS = terrainProps();
const EXT = 400;
const RAIL = 3;
/** Soft side-edge rails: a thin ink line at reduced opacity with faint paper ticks. */
export const EDGE = Object.freeze({ rail: 0.38, ticks: 0.55, width: RAIL });
const OVERSCAN = 14;
const HUD_TOP = 72;
const PROMPT_BOTTOM = H - 92;

/** World-space centre of the TAP! sticker: beside the line rather than on its path, clear of the tip's look-ahead cone, other live blips and gobblers, and inside the field. */
export function tapLabelSpot(b, tip, holes, size, { heading = null, blips = [] } = {}) {
  const toTip = { x: tip.x - b.x, y: tip.y - b.y };
  const len = Math.hypot(toTip.x, toTip.y) || 1;
  const dir = heading === null ? { x: -toTip.x / len, y: -toTip.y / len } : { x: Math.cos(heading), y: Math.sin(heading) };
  let best = null;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU;
    const u = { x: Math.cos(a), y: Math.sin(a) };
    const reach = b.r + 10 + Math.abs(u.x) * size.w / 2 + Math.abs(u.y) * size.h / 2;
    const c = { x: b.x + u.x * reach, y: b.y + u.y * reach };
    const box = { left: c.x - size.w / 2, right: c.x + size.w / 2, top: c.y - size.h / 2, bottom: c.y + size.h / 2 };
    let score = Math.abs(u.x * dir.x + u.y * dir.y) * 20 + ((u.x * toTip.x + u.y * toTip.y) / len) * 6;
    if (box.left < 2 || box.right > W - 2 || box.top < HUD_TOP || box.bottom > PROMPT_BOTTOM) score += 1000;
    const near = (p, r) => Math.hypot(p.x - Math.max(box.left, Math.min(p.x, box.right)), p.y - Math.max(box.top, Math.min(p.y, box.bottom))) < r;
    for (const h of holes) if (near(h, h.r + 6)) score += 100;
    for (const o of blips) if (near(o, o.r + 4)) score += 150;
    for (let d = 0; d <= LOOKAHEAD; d += 5) if (near({ x: tip.x + dir.x * d, y: tip.y + dir.y * d }, 6 + d * 0.3)) { score += 300; break; }
    if (!best || score < best.score) best = { score, ...c, w: size.w, h: size.h };
  }
  return best;
}

/** How far ahead of the tip the TAP! sticker keeps clear, in world units. */
export const LOOKAHEAD = 70;

/** Deterministic light screen shake offset in CSS pixels for a shake level in [0, 1]. */
export const shakeOffset = (shake, t) => (shake > 0 ? { x: Math.sin(t * 71) * shake * 5, y: Math.cos(t * 59) * shake * 4 } : { x: 0, y: 0 });

function makeCircle(ctx) {
  return (x, y, r, c = ctx) => {
    c.beginPath();
    c.arc(x, y, Math.max(0.1, r), 0, TAU);
  };
}

/** Fork strokes of the split badge as unit-radius polylines, kept well inside the hexagon. */
export const FORK = Object.freeze({ scale: 0.74, width: 6, lines: [[[0, 0.58], [0, 0], [-0.44, -0.52]], [[0, 0], [0.44, -0.52]]] });

function painter(ctx, stats, colors = { team: TEAM_COLORS.standard }, sprite = null) {
  const circle = makeCircle(ctx);
  const gradients = new Map();
  const unitGlow = (key, inner, y0 = 0) => {
    if (!gradients.has(key)) {
      const [from, to] = UNIT_GRADIENTS[key];
      const g = ctx.createRadialGradient(0, y0, inner, 0, 0, 1);
      g.addColorStop(0, from);
      g.addColorStop(1, to);
      gradients.set(key, g);
    }
    return gradients.get(key);
  };

  function body(side, r) {
    ctx.beginPath();
    if (TEAM_SHAPE[side] === 'square') ctx.roundRect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84, r * 0.42);
    else ctx.arc(0, 0, r, 0, TAU);
  }

  function star(x, y, r, rot, fill = PALETTE.sun) {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = rot + (k * Math.PI) / 5;
      const rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  function outfit(id, r, eyeR) {
    if (!id || id === 'none') return;
    stats.outfits += 1;
    ctx.save();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ey = -r * 0.08;
    if (id === 'bowtie') {
      ctx.fillStyle = PALETTE.sun;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.66); ctx.lineTo(-r * 0.34, r * 0.5); ctx.lineTo(-r * 0.34, r * 0.82); ctx.closePath();
      ctx.moveTo(0, r * 0.66); ctx.lineTo(r * 0.34, r * 0.5); ctx.lineTo(r * 0.34, r * 0.82); ctx.closePath();
      ctx.fill(); ctx.stroke();
      circle(0, r * 0.66, r * 0.08);
      ctx.fill(); ctx.stroke();
    } else if (id === 'shades') {
      ctx.fillStyle = PALETTE.ink;
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.roundRect(sx * r * 0.34 - r * 0.27, ey - r * 0.16, r * 0.54, r * 0.34, r * 0.12); ctx.fill(); }
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(-r * 0.08, ey - r * 0.04); ctx.lineTo(r * 0.08, ey - r * 0.04); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.6;
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * r * 0.34 - r * 0.16, ey - r * 0.06); ctx.lineTo(sx * r * 0.34 - r * 0.04, ey - r * 0.12); ctx.stroke(); }
    } else if (id === 'moustache') {
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      for (const sx of [-1, 1]) {
        ctx.moveTo(0, r * 0.2);
        ctx.quadraticCurveTo(sx * r * 0.22, r * 0.08, sx * r * 0.46, r * 0.22);
        ctx.quadraticCurveTo(sx * r * 0.3, r * 0.34, 0, r * 0.26);
      }
      ctx.fill();
    } else if (id === 'starspecs') {
      ctx.globalAlpha = 0.9;
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5; const rr = k % 2 ? eyeR * 1.05 : eyeR * 1.75; ctx.lineTo(sx * r * 0.34 + Math.cos(a) * rr, ey + Math.sin(a) * rr); }
        ctx.closePath();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = PALETTE.grape;
        ctx.stroke();
      }
    } else if (id === 'monocle') {
      ctx.lineWidth = 2.4;
      circle(r * 0.34, ey, eyeR + r * 0.08);
      ctx.strokeStyle = PALETTE.sun;
      ctx.lineWidth = 3.4;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.34 + eyeR + r * 0.06, ey + r * 0.06);
      ctx.quadraticCurveTo(r * 0.7, r * 0.5, r * 0.5, r * 0.8);
      ctx.strokeStyle = PALETTE.sun;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();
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
    ctx.fillStyle = colors.team[side];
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
    const { look, glow, guide, selectable, cursor, lifted, invalid, flip, wear } = opts;
    if (!b.alive) { puddle(b, side, flip); return; }
    stats.shapes[side] = TEAM_SHAPE[side];
    ctx.save();
    const bob = Math.sin(ta * 3 + i * 1.3) * 1.6 - (selectable ? Math.abs(Math.sin(ta * 6 + i)) * 5 : 0) - (lifted ? 8 : 0);
    const pulse = glow ? 1.1 + Math.sin(t * 22) * 0.04 : 1;
    const squash = sprite ? 1 : 1 + Math.sin(ta * 3 + i * 1.3) * 0.035;
    ctx.translate(b.x, b.y);
    if (flip) ctx.rotate(Math.PI);
    ctx.translate(0, bob);
    if (glow) {
      ctx.save();
      ctx.scale(b.r * 2.3, b.r * 2.3);
      circle(0, 0, 1);
      ctx.fillStyle = unitGlow('glow', 0.6 / 2.3);
      ctx.fill();
      ctx.restore();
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
    const r = b.r;
    const eyeR = r * (glow ? 0.32 : 0.26);
    const pupilR = r * (glow ? 0.1 : 0.14);
    const dir = look ? Math.atan2(look.y - b.y, look.x - b.x) + (flip ? Math.PI : 0) : Math.PI / 2;
    const reach = look ? eyeR - pupilR - 0.5 : 0;
    const extent = r * 1.8;
    const team = colors.team[side];
    if (sprite) sprite(`base|${side}|${r}|${glow ? 1 : 0}|${invalid ? 1 : 0}|${team}`, extent, (p) => p.blipBase(side, r, glow, invalid));
    else blipBase(side, r, glow, invalid);
    ctx.fillStyle = PALETTE.ink;
    for (const sx of [-1, 1]) { circle(sx * r * 0.34 + Math.cos(dir) * reach, -r * 0.08 + Math.sin(dir) * reach, pupilR); ctx.fill(); }
    if (sprite) {
      sprite(`top|${r}|${glow ? 1 : 0}|${wear ?? 'none'}`, extent, (p) => p.blipTop(r, glow, wear));
      if (wear && wear !== 'none') stats.outfits += 1;
    } else blipTop(r, glow, wear);
    ctx.restore();
  }

  function blipBase(side, r, glow, invalid) {
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    if (side === 'player') {
      ctx.fillStyle = '#7be27b';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -r + 1);
        ctx.quadraticCurveTo(sx * r * 0.55, -r * 1.55, sx * r * 0.62, -r * 1.05);
        ctx.quadraticCurveTo(sx * r * 0.25, -r * 0.95, 0, -r + 1);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.92);
      ctx.lineTo(r * 0.2, -r * 1.45);
      ctx.stroke();
      circle(r * 0.2, -r * 1.5, Math.max(2.5, r * 0.16));
      ctx.fillStyle = PALETTE.sun;
      ctx.fill();
      ctx.stroke();
    }
    body(side, r);
    ctx.fillStyle = colors.team[side];
    ctx.fill();
    ctx.lineWidth = invalid ? 4 : 3;
    ctx.strokeStyle = invalid ? '#e0103a' : PALETTE.ink;
    ctx.stroke();
    if (side === 'enemy') {
      ctx.fillStyle = 'rgba(34,17,77,0.22)';
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.roundRect(sx * r * 0.62 - r * 0.09, r * 0.22, r * 0.18, r * 0.42, r * 0.09); ctx.fill(); }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      for (const [dx, dy] of [[-0.55, 0.42], [0.55, 0.42], [0, 0.72]]) { circle(dx * r, dy * r, r * 0.08); ctx.fill(); }
    }
    ctx.beginPath();
    ctx.ellipse(-r * 0.42, -r * 0.45, r * 0.26, r * 0.14, -0.6, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fill();
    const eyeR = r * (glow ? 0.32 : 0.26);
    for (const sx of [-1, 1]) {
      circle(sx * r * 0.34, -r * 0.08, eyeR);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
    }
  }

  function blipTop(r, glow, wear) {
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.ink;
    ctx.beginPath();
    if (glow) {
      ctx.ellipse(0, r * 0.45, r * 0.14, r * 0.18, 0, 0, TAU);
      ctx.fillStyle = PALETTE.ink;
      ctx.fill();
    } else {
      ctx.arc(0, r * 0.3, r * 0.2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    outfit(wear, r, r * (glow ? 0.32 : 0.26));
  }

  function powerIcon(kind, r) {
    const look = POWER_LOOK[kind];
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.4;
    ctx.fillStyle = PALETTE.paper;
    if (look.shape === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.6); ctx.lineTo(r * 0.48, -r * 0.4); ctx.quadraticCurveTo(r * 0.48, r * 0.28, 0, r * 0.62);
      ctx.quadraticCurveTo(-r * 0.48, r * 0.28, -r * 0.48, -r * 0.4); ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else if (look.shape === 'fork') {
      const k = r * FORK.scale;
      ctx.lineWidth = FORK.width;
      ctx.beginPath();
      for (const pts of FORK.lines) pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
      ctx.stroke();
      ctx.strokeStyle = PALETTE.paper;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else {
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI + Math.PI / 2; ctx.moveTo(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58); ctx.lineTo(-Math.cos(a) * r * 0.58, -Math.sin(a) * r * 0.58); }
      ctx.stroke();
      circle(0, 0, r * 0.17);
      ctx.fill(); ctx.stroke();
    }
  }

  function hexagon(r) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + Math.PI / 6; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath();
  }

  function power(p, t, ta) {
    const look = POWER_LOOK[p.kind];
    if (!look) return;
    const r = POWER.r * (1 + Math.sin(ta * 4 + p.x) * 0.05);
    ctx.save();
    ctx.translate(p.x, p.y);
    circle(0, 2, r + 6);
    ctx.fillStyle = 'rgba(255,246,227,0.9)';
    ctx.fill();
    ctx.translate(0, 3);
    hexagon(r);
    ctx.fillStyle = 'rgba(34,17,77,0.25)';
    ctx.fill();
    ctx.translate(0, -3);
    hexagon(r);
    ctx.fillStyle = look.fill;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    ctx.rotate(Math.sin(ta * 2 + p.y) * 0.12);
    powerIcon(p.kind, r);
    ctx.restore();
  }

  return { ctx, blip, blipBase, blipTop, puddle, body, star, power, powerIcon, outfit, circle, unitGlow };
}

const UNIT_GRADIENTS = Object.freeze({
  glow: ['rgba(255,210,63,0.95)', 'rgba(255,210,63,0)'],
  gobbler: ['#0d0524', PALETTE.ink],
  tip: ['rgba(255,210,63,0.9)', 'rgba(255,210,63,0)'],
});

/** Paints one blip of a team, optionally wearing an outfit, centred in a small preview canvas for the wardrobe. */
export function drawBlipPreview(canvas, side, outfit, palette = 'standard') {
  const ctx = canvas.getContext('2d');
  const dpr = pixelRatio();
  const size = canvas.clientWidth || canvas.width;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const stats = { outfits: 0, rings: 0, puddles: [], shapes: {} };
  const r = size * 0.4;
  painter(ctx, stats, { team: TEAM_COLORS[palette] ?? TEAM_COLORS.standard }).blip({ x: size / 2, y: size * 0.6, r, alive: true }, 0, side, 0, 0, { wear: outfit });
  return stats;
}

/** Paints a power-up badge into a small canvas for help text. */
export function drawPowerPreview(canvas, kind) {
  const ctx = canvas.getContext('2d');
  const dpr = pixelRatio();
  const size = canvas.clientWidth || canvas.width;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr * size / (POWER.r * 2 + 16), 0, 0, dpr * size / (POWER.r * 2 + 16), 0, 0);
  painter(ctx, { outfits: 0 }).power({ x: POWER.r + 8, y: POWER.r + 8, kind }, 0, 0);
}

/** Renderer with one on-screen canvas and an offscreen back layer holding the terrain and finished line segments. Each frame restores only the boxes sprites covered last frame, then draws the sprites. */
export function createRenderer(canvas, { maxDpr = MAX_DPR } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const backCanvas = document.createElement('canvas');
  const bctx = backCanvas.getContext('2d', { alpha: false });
  const view = { scale: 1, ox: 0, oy: 0, dpr: 1, cw: 1, ch: 1, left: 0, top: 0 };
  const stats = {
    overscan: 0, faceOnTop: false, labelBoxes: [], holes: 0, holePositions: [], labels: 0, rings: 0, shake: { x: 0, y: 0 }, bases: { player: 0, enemy: 0 }, puddles: [],
    powers: [], shields: 0, branches: 0, frozen: false, theme: 'meadow', streaks: 0, outfits: 0, shapes: {},
    frames: 0, backPaints: 0, lineSegments: 0, dpr: 1, palette: 'standard', idlePulse: false,
  };
  const look = { team: TEAM_COLORS.standard };
  const spriteStats = { outfits: 0, rings: 0, puddles: [], shapes: {} };
  let sprites = new Map();

  /** Draws a cached bitmap of a static sprite part centred on the origin, building it once per size, look and pixel density. */
  function sprite(baseKey, extent, build) {
    const m = ctx.getTransform();
    const px = view.dpr * view.scale;
    const exact = Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6 && Math.abs(Math.abs(m.a) - px) < 1e-3 && Math.abs(m.d - m.a) < 1e-6;
    const turned = m.a < 0;
    const key = `${baseKey}|${turned ? 1 : 0}`;
    let s = sprites.get(key);
    if (!s) {
      const size = Math.max(2, 2 * Math.ceil(extent * px));
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const cx = c.getContext('2d');
      cx.setTransform(px, 0, 0, px, size / 2, size / 2);
      if (turned) cx.rotate(Math.PI);
      build(painter(cx, spriteStats, look));
      s = { c, extent, size };
      sprites.set(key, s);
      stats.sprites = sprites.size;
    }
    if (exact) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, Math.round(m.e - s.size / 2), Math.round(m.f - s.size / 2));
      ctx.drawImage(s.c, 0, 0);
      ctx.restore();
    } else {
      if (turned) { ctx.save(); ctx.rotate(Math.PI); }
      ctx.drawImage(s.c, -s.extent, -s.extent, 2 * s.extent, 2 * s.extent);
      if (turned) ctx.restore();
    }
  }
  const paint = painter(ctx, stats, look, sprite);
  const backPaint = painter(bctx, stats, look);
  const circle = paint.circle;
  let terrain = null;
  let back = { key: null, branches: new Map(), stubs: 0, shake: '' };
  let dirty = [];
  let painted = null;
  let fresh = [];
  let full = true;
  let lastShake = '';

  /** Records a device-pixel box the front canvas paints this frame, from a world-space centre and radius under the current transform. */
  function mark(x, y, rx, ry = rx) {
    const m = ctx.getTransform();
    const k = Math.hypot(m.a, m.b);
    const cx = m.a * x + m.c * y + m.e;
    const cy = m.b * x + m.d * y + m.f;
    dirty.push([cx - rx * k - 2, cy - ry * k - 2, 2 * rx * k + 4, 2 * ry * k + 4]);
  }

  function resize() {
    painted = null;
    full = true;
    sprites = new Map();
    const host = canvas.parentElement ?? document.body;
    const box = host.getBoundingClientRect();
    view.dpr = pixelRatio(maxDpr);
    stats.dpr = view.dpr;
    view.cw = Math.max(1, host.clientWidth);
    view.ch = Math.max(1, host.clientHeight);
    view.left = box.left + host.clientLeft;
    view.top = box.top + host.clientTop;
    canvas.width = Math.round(view.cw * view.dpr);
    canvas.height = Math.round(view.ch * view.dpr);
    canvas.style.width = `${view.cw}px`;
    canvas.style.height = `${view.ch}px`;
    backCanvas.width = Math.round((view.cw + 2 * OVERSCAN) * view.dpr);
    backCanvas.height = Math.round((view.ch + 2 * OVERSCAN) * view.dpr);
    view.scale = Math.min(view.cw / W, view.ch / H);
    view.ox = (view.cw - W * view.scale) / 2;
    view.oy = (view.ch - H * view.scale) / 2;
    terrain = null;
    back = { key: null, branches: new Map(), stubs: 0, shake: '' };
  }

  /** Switches the team and gobbler colours between the standard and colour-blind-safe looks. */
  function setPalette(name) {
    const next = TEAM_COLORS[name] ?? TEAM_COLORS.standard;
    if (look.team === next) return;
    look.team = next;
    sprites = new Map();
    stats.palette = TEAM_COLORS[name] ? name : 'standard';
    back.key = null;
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

  function paintTuft(c, p, T, theme) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.lean);
    c.scale(p.s, p.s);
    c.strokeStyle = p.side === 'enemy' ? T.meadowFoeBank : T.meadowYouBank;
    c.globalAlpha = 0.55;
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.beginPath();
    if (theme === 'ice') {
      c.moveTo(-6, 0); c.lineTo(-1, -3); c.lineTo(2, 2); c.lineTo(7, -1);
    } else {
      c.moveTo(-4, 0); c.quadraticCurveTo(-5, -5, -7, -8);
      c.moveTo(0, 0); c.lineTo(0, -9);
      c.moveTo(4, 0); c.quadraticCurveTo(5, -5, 7, -8);
    }
    c.stroke();
    c.restore();
  }

  function paintFlower(c, p, T, theme) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.rot);
    c.scale(p.s, p.s);
    c.globalAlpha = theme === 'ice' ? 0.85 : 0.6;
    if (theme === 'ice') {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1.6;
      c.lineCap = 'round';
      c.beginPath();
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI; c.moveTo(Math.cos(a) * 5, Math.sin(a) * 5); c.lineTo(-Math.cos(a) * 5, -Math.sin(a) * 5); }
      c.stroke();
    } else if (theme === 'windy') {
      c.fillStyle = '#ffffff';
      for (const [dx, dy, r] of [[-3, 0, 3.2], [1, -2, 3.8], [4.5, 0.5, 2.8]]) { circle(dx, dy, r, c); c.fill(); }
    } else {
      c.fillStyle = PALETTE.paper;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; circle(Math.cos(a) * 3.4, Math.sin(a) * 3.4, 2.6, c); c.fill(); }
      circle(0, 0, 2, c);
      c.fillStyle = p.side === 'enemy' ? T.meadowFoeBank : T.meadowYouBank;
      c.fill();
    }
    c.restore();
  }

  function paintPad(c, p, T, theme) {
    c.save();
    c.translate(p.x, p.y);
    if (theme === 'windy') {
      c.globalAlpha = 0.75;
      c.fillStyle = '#ffffff';
      c.beginPath();
      for (const [dx, dy, r] of [[-0.6, 0.2, 0.55], [0, -0.2, 0.7], [0.65, 0.2, 0.5]]) { c.moveTo(dx * p.r + r * p.r, dy * p.r); c.arc(dx * p.r, dy * p.r, r * p.r, 0, TAU); }
      c.fill();
      c.globalAlpha = 0.35;
      c.strokeStyle = T.bogBank;
      c.lineWidth = 1.4;
      c.stroke();
      c.restore();
      return;
    }
    c.scale(1, 0.62);
    c.beginPath();
    if (theme === 'ice') {
      for (let k = 0; k < 6; k++) { const a = p.notch + (k / 6) * TAU; c.lineTo(Math.cos(a) * p.r * 1.1, Math.sin(a) * p.r * 1.1); }
      c.closePath();
      c.fillStyle = '#f4faff';
      c.fill();
      c.strokeStyle = T.bogBank;
      c.globalAlpha = 0.7;
      c.lineWidth = 1.4;
      c.stroke();
      c.restore();
      return;
    }
    c.moveTo(0, 0);
    c.arc(0, 0, p.r, p.notch + 0.28, p.notch + TAU - 0.28);
    c.closePath();
    c.fillStyle = T.bogDeep;
    c.fill();
    c.strokeStyle = T.bogBank;
    c.globalAlpha = 0.55;
    c.lineWidth = 1.4;
    c.stroke();
    c.beginPath();
    for (let k = 1; k < 5; k++) { const a = p.notch + (k / 5) * TAU; c.moveTo(0, 0); c.lineTo(Math.cos(a) * p.r * 0.75, Math.sin(a) * p.r * 0.75); }
    c.globalAlpha = 0.35;
    c.stroke();
    c.restore();
  }

  function paintTerrain(c, theme) {
    const T = terrainFor(theme, stats.palette);
    const shore = c.createLinearGradient(0, 0, 0, H);
    shore.addColorStop(0, T.shore);
    shore.addColorStop(0.5, theme === 'meadow' ? PALETTE.paper : '#ffffff');
    shore.addColorStop(1, T.shore);
    c.fillStyle = shore;
    c.fillRect(-400, -400, W + 800, H + 800);
    c.fillStyle = T.shoreDeep;
    c.globalAlpha = 0.55;
    const grain = rng(4242);
    for (let i = 0; i < 420; i++) { circle(grain() * W, grain() * H, 0.6 + grain() * 0.7, c); c.fill(); }
    c.globalAlpha = 1;
    for (const p of PROPS.pebbles) {
      circle(p.x, p.y + 1.5, p.r, c);
      c.fillStyle = 'rgba(34,17,77,0.12)';
      c.fill();
      circle(p.x, p.y, p.r, c);
      c.fillStyle = T.shoreDeep;
      c.fill();
    }
    paintBand(c, BANDS.enemy, T.meadowFoe, T.meadowFoeDeep, T.meadowFoeBank, 0.4, 'meadow');
    paintBand(c, BANDS.player, T.meadowYou, T.meadowYouDeep, T.meadowYouBank, 2.2, 'meadow');
    paintBand(c, BANDS.holes, T.bog, T.bogDeep, T.bogBank, 1.1, 'bog');
    for (const p of PROPS.tufts) paintTuft(c, p, T, theme);
    for (const p of PROPS.flowers) paintFlower(c, p, T, theme);
    for (const p of PROPS.pads) paintPad(c, p, T, theme);
    c.fillStyle = 'rgba(34,17,77,0.035)';
    for (const cl of PROPS.clouds) {
      const x = cloudX(cl, 0);
      c.beginPath();
      for (const [dx, dy, rx, ry] of [[0, 0, 0.3, 0.5], [-0.26, 0.12, 0.24, 0.38], [0.27, 0.1, 0.26, 0.4], [-0.08, -0.22, 0.2, 0.36], [0.14, -0.16, 0.18, 0.34]]) {
        c.moveTo(x + dx * cl.w + rx * cl.w, cl.y + dy * cl.h);
        c.ellipse(x + dx * cl.w, cl.y + dy * cl.h, rx * cl.w, ry * cl.h, 0, 0, TAU);
      }
      c.fill();
    }
    c.fillStyle = 'rgba(34,17,77,0.10)';
    c.fillRect(-EXT, -EXT, EXT, H + 2 * EXT);
    c.fillRect(W, -EXT, EXT, H + 2 * EXT);
    for (const x0 of [-RAIL, W]) {
      c.globalAlpha = EDGE.rail;
      c.fillStyle = PALETTE.ink;
      c.fillRect(x0, -EXT, RAIL, H + 2 * EXT);
      c.globalAlpha = EDGE.ticks;
      c.fillStyle = PALETTE.paper;
      c.beginPath();
      for (let y = -EXT; y < H + EXT; y += 18) c.rect(x0 + 1, y, RAIL - 2, 9);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  function terrainLayer(theme) {
    if (terrain && terrain.theme === theme && terrain.palette === stats.palette) return terrain;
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
    paintTerrain(c, theme);
    terrain = { layer, mx, my, theme, palette: stats.palette };
    return terrain;
  }

  function backTransform(flip) {
    const { dpr, scale, ox, oy } = view;
    bctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + OVERSCAN), dpr * (oy + OVERSCAN));
    if (flip) { bctx.translate(W, H); bctx.rotate(Math.PI); }
  }

  function repaintBack(theme, flip) {
    const { layer, mx, my } = terrainLayer(theme);
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.fillStyle = PALETTE.paper;
    bctx.fillRect(0, 0, backCanvas.width, backCanvas.height);
    backTransform(flip);
    bctx.drawImage(layer, -mx, -my, W + 2 * mx, H + 2 * my);
    stats.backPaints += 1;
    full = true;
  }

  const DASH = [2, 12];
  /** True when a round colour cap restarted at this arc length covers no dash, so dashes restroked from it are never drawn twice. */
  const inDashGap = (arc) => { const phase = arc % (DASH[0] + DASH[1]); return phase >= 7 && phase <= 11.5; };
  const branchKey = (pts) => `${pts[0].x.toFixed(3)},${pts[0].y.toFixed(3)}`;

  /** Strokes points[from..] of one branch onto the back canvas, re-stroking the colour a little behind so the new ink cap never shows through. */
  function strokeBranch(pts, side, entry, alpha) {
    const from = Math.max(0, entry.drawn - 1);
    if (pts.length < 2 || from >= pts.length - 1) return;
    for (let i = entry.arc.length; i < pts.length; i++) entry.arc.push(i ? entry.arc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) : 0);
    let redo = from;
    while (redo > 0 && entry.arc[from] - entry.arc[redo] < LINE_HALF * 2 + 2) redo -= 1;
    let gap = redo;
    while (gap > 0 && !inDashGap(entry.arc[gap])) gap -= 1;
    if (inDashGap(entry.arc[gap])) redo = gap;
    let dash = redo;
    while (dash > 0 && entry.arc[redo] - entry.arc[dash] < 4 && !inDashGap(entry.arc[redo])) dash -= 1;
    const path = (start) => {
      bctx.beginPath();
      bctx.moveTo(pts[start].x, pts[start].y);
      for (let i = start + 1; i < pts.length; i++) bctx.lineTo(pts[i].x, pts[i].y);
    };
    bctx.save();
    bctx.globalAlpha = alpha;
    bctx.lineCap = 'round';
    bctx.lineJoin = 'round';
    path(from);
    bctx.strokeStyle = PALETTE.ink;
    bctx.lineWidth = LINE_HALF * 2;
    bctx.stroke();
    path(redo);
    bctx.strokeStyle = look.team[side];
    bctx.lineWidth = 5.5;
    bctx.stroke();
    path(dash);
    bctx.setLineDash(DASH);
    bctx.lineDashOffset = entry.arc[dash];
    bctx.strokeStyle = 'rgba(255,255,255,0.9)';
    bctx.lineWidth = 2.5;
    bctx.stroke();
    bctx.restore();
    const m = bctx.getTransform();
    const k = Math.hypot(m.a, m.b);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = redo; i < pts.length; i++) {
      const px = m.a * pts[i].x + m.c * pts[i].y + m.e;
      const py = m.b * pts[i].x + m.d * pts[i].y + m.f;
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    const pad = (LINE_HALF + 2) * k;
    fresh.push([x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad]);
    stats.lineSegments += pts.length - 1 - from;
    entry.drawn = pts.length;
  }

  /** Brings the back canvas up to date: terrain once per theme, flip, palette and turn, then only the newest line segments each frame. */
  function syncBack(scene, theme) {
    const { turn, flip } = scene;
    const stubs = turn?.stubs ?? [];
    const live = turn ? [turn.points, ...(turn.twin ? [turn.twin.points] : [])] : [];
    const key = `${theme}|${flip ? 1 : 0}|${look.team.player}|${turn && turn.points.length ? `${scene.turnId ?? ''}:${turn.side}:${branchKey(stubs[0] ?? turn.points)}` : '-'}`;
    const stale = key !== back.key || stubs.length !== back.stubs || live.some((pts) => (back.branches.get(branchKey(pts))?.drawn ?? 0) > pts.length);
    if (stale) {
      repaintBack(theme, flip);
      back = { key, branches: new Map(), stubs: stubs.length, shake: back.shake };
      backTransform(flip);
      for (const pts of stubs) strokeBranch(pts, turn.side, { drawn: 0, arc: [] }, 0.45);
    } else backTransform(flip);
    for (const pts of live) {
      if (!pts.length) continue;
      const k = branchKey(pts);
      if (!back.branches.has(k)) back.branches.set(k, { drawn: 0, arc: [] });
      strokeBranch(pts, turn.side, back.branches.get(k), 1);
    }
    stats.branches = live.length;
  }

  /** Copies a device-pixel box of the back layer onto the screen canvas at the current shake offset; with no box it copies the whole view. */
  function restore(box = null) {
    const o = OVERSCAN * view.dpr;
    const sx = stats.shake.x * view.dpr;
    const sy = stats.shake.y * view.dpr;
    if (!box) { ctx.drawImage(backCanvas, o - sx, o - sy, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height); return; }
    const x = Math.max(0, Math.floor(box[0]));
    const y = Math.max(0, Math.floor(box[1]));
    const w = Math.min(canvas.width, Math.ceil(box[0] + box[2])) - x;
    const h = Math.min(canvas.height, Math.ceil(box[1] + box[3])) - y;
    if (w > 0 && h > 0) ctx.drawImage(backCanvas, x + o - sx, y + o - sy, w, h, x, y, w, h);
  }

  function ambience(ambient, theme, wind) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, BANDS.holes.top, W, BANDS.holes.bottom - BANDS.holes.top);
    ctx.clip();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.5;
    for (const rp of PROPS.ripples) {
      const { r, alpha } = rippleAt(rp, ambient);
      mark(rp.x, rp.y, r + 4);
      ctx.globalAlpha = alpha;
      if (theme === 'ice') {
        ctx.save();
        ctx.translate(rp.x, rp.y);
        ctx.rotate(rp.phase * 3);
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = Math.min(1, alpha * 5);
        ctx.lineWidth = 2;
        const s = 3 + r * 0.12;
        ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s, 0); ctx.moveTo(0, -s); ctx.lineTo(0, s); ctx.stroke();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, r, r * 0.45, 0, 0, TAU);
        ctx.stroke();
      }
    }
    ctx.restore();
    if (theme === 'windy') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();
      ctx.strokeStyle = PALETTE.ink;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      const dir = Math.sign(wind || 1);
      for (const [k, rp] of PROPS.ripples.entries()) {
        const x = streakX(rp, wind, ambient);
        const y = 120 + ((k * 83) % 520);
        mark(x, y, 26, 8);
        ctx.beginPath();
        ctx.moveTo(x - dir * 22, y);
        ctx.lineTo(x + dir * 10, y);
        ctx.moveTo(x + dir * 4, y - 5);
        ctx.lineTo(x + dir * 12, y);
        ctx.lineTo(x + dir * 4, y + 5);
        ctx.stroke();
        stats.streaks += 1;
      }
      ctx.restore();
    }
  }

  function gobbler(h, i, t, flip, frozen) {
    const rim = Math.max(4, h.r + GOBBLER_RIM);
    const blink = !frozen && Math.sin(t * 1.3 + i * 2.9) > 0.97 ? 0.2 : 1;
    ctx.save();
    ctx.translate(h.x, h.y);
    if (flip) ctx.rotate(Math.PI);
    sprite(`gob|${rim.toFixed(1)}|${blink}|${frozen ? 1 : 0}|${look.team.gobbler}`, rim + 14, (p) => gobblerBody(p.ctx, p.unitGlow, rim, rim - 3, blink, frozen));
    ctx.restore();
  }

  function gobblerBody(c, glowOf, rim, r, blink, frozen) {
    circle(0, 4, rim + 4, c);
    c.fillStyle = 'rgba(34,17,77,0.14)';
    c.fill();
    circle(0, 3, rim, c);
    c.fillStyle = 'rgba(34,17,77,0.22)';
    c.fill();
    circle(0, 0, rim, c);
    c.fillStyle = look.team.gobbler;
    c.fill();
    c.save();
    c.scale(r, r);
    circle(0, 0, 1, c);
    c.fillStyle = glowOf('gobbler', 0.1, 0.3);
    c.fill();
    c.restore();
    c.fillStyle = PALETTE.paper;
    const teeth = r > 13 ? 5 : 3;
    for (let k = 0; k < teeth; k++) {
      const a = -Math.PI / 2 + (k - (teeth - 1) / 2) * (0.95 / teeth) * 1.6;
      const bx = Math.cos(a) * r;
      const by = Math.sin(a) * r;
      const s = Math.max(2.2, r * 0.17);
      c.beginPath();
      c.moveTo(bx - Math.sin(a) * s, by + Math.cos(a) * s);
      c.lineTo(bx + Math.sin(a) * s, by - Math.cos(a) * s);
      c.lineTo(bx * 0.72, by * 0.72);
      c.closePath();
      c.fill();
    }
    c.fillStyle = PALETTE.sun;
    for (const sx of [-1, 1]) {
      c.beginPath();
      c.ellipse(sx * r * 0.32, r * 0.18, Math.max(1.2, r * 0.12), Math.max(1.2, r * 0.12) * blink, 0, 0, TAU);
      c.fill();
    }
    if (frozen) {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 3;
      c.setLineDash([5, 4]);
      circle(0, 0, r + 7, c);
      c.stroke();
      c.setLineDash([]);
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + 0.4;
        c.moveTo(Math.cos(a) * (r + 1), Math.sin(a) * (r + 1));
        c.lineTo(Math.cos(a + 0.12) * (r + 5), Math.sin(a + 0.12) * (r + 5));
        c.lineTo(Math.cos(a - 0.05) * (r + 9), Math.sin(a - 0.05) * (r + 9));
      }
      c.stroke();
    }
  }


  function tipMarks(branch, t, shield) {
    const tip = tipOf(branch);
    mark(tip.x, tip.y, 46);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([3, 7]);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x + Math.cos(branch.heading) * 40, tip.y + Math.sin(branch.heading) * 40);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(tip.x, tip.y);
    ctx.scale(20, 20);
    circle(0, 0, 1);
    ctx.fillStyle = paint.unitGlow('tip', 0.05);
    ctx.fill();
    ctx.restore();
    if (shield) {
      stats.shields += 1;
      circle(tip.x, tip.y, 16 + Math.sin(t * 8) * 1.5);
      ctx.fillStyle = 'rgba(255,246,227,0.45)';
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.sun;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    paint.star(tip.x, tip.y, 9 + Math.sin(t * 25) * 1.2, t * 4);
    ctx.restore();
  }

  function tracer(turn, t) {
    if (turn.phase !== 'trace') return;
    tipMarks(turn, t, turn.shield);
    if (turn.twin) tipMarks(turn.twin, t, turn.shield);
  }

  function particles(list) {
    for (const p of list) {
      mark(p.x, p.y, p.size * 1.7 + 2);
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
    mark(s.x, s.y, w / 2 + 8, h / 2 + 10);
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

  function idleRing(b, t) {
    mark(b.x, b.y, b.r + 32);
    const k = (t % 1.6) / 1.6;
    ctx.save();
    ctx.globalAlpha = 0.5 * (1 - k);
    ctx.strokeStyle = PALETTE.paper;
    ctx.lineWidth = 4;
    circle(b.x, b.y, b.r + 6 + k * 22);
    ctx.stroke();
    ctx.globalAlpha = 0.35 * (1 - k);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    stats.idlePulse = true;
  }

  /** Draws one frame of the given scene and records what it drew in stats. */
  function draw(scene) {
    const { world, turn, flip, t, shake = 0, calm = false } = scene;
    const ta = calm ? 0 : t;
    const { dpr, scale, ox, oy } = view;
    Object.assign(stats, { holes: 0, holePositions: [], labels: 0, rings: 0, bases: { player: 0, enemy: 0 }, puddles: [], labelBoxes: [], faceOnTop: false, powers: [], shields: 0, branches: 0, frozen: false, streaks: 0, outfits: 0, shapes: {}, lineSegments: 0, idlePulse: false });
    stats.frames += 1;
    stats.shake = shakeOffset(calm ? 0 : shake, t);
    const theme = world?.theme ?? scene.theme ?? 'meadow';
    stats.theme = theme;
    fresh = [];
    syncBack(scene, theme);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const shakeKey = `${stats.shake.x},${stats.shake.y}`;
    const o = OVERSCAN * view.dpr;
    if (full || painted === null || shakeKey !== lastShake) { restore(); stats.fullRestores = (stats.fullRestores ?? 0) + 1; }
    else {
      for (const box of painted) restore(box);
      for (const [x, y, w, h] of fresh) restore([x - o + stats.shake.x * view.dpr, y - o + stats.shake.y * view.dpr, w, h]);
    }
    full = false;
    lastShake = shakeKey;
    dirty = [];
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + stats.shake.x), dpr * (oy + stats.shake.y));
    if (flip) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    ambience(ta, theme, world?.wind ?? 0);
    painted = dirty;
    stats.dirtyArea = 0;
    if (!world) return;
    const holes = holesAt(world, turn);
    const frozen = Boolean(turn && turn.frozenAt !== null && turn.frozenAt !== undefined);
    stats.frozen = frozen;
    if (scene.place) {
      const z = ZONES[scene.place.side];
      mark((z.left + z.right) / 2, (z.top + z.bottom) / 2, (z.right - z.left) / 2 + 6, (z.bottom - z.top) / 2 + 6);
      zoneGuide(scene.place.side, ta);
    } else {
      (world.powers ?? []).forEach((p, i) => { if (!turn || !turn.taken.includes(i)) { mark(p.x, p.y + 2, POWER.r * 1.6 + 10); paint.power(p, t, ta); stats.powers.push(p.kind); } });
      holes.forEach((h, i) => { mark(h.x, h.y + 2, Math.max(4, h.r + GOBBLER_RIM) + 16); gobbler(h, i, ta, flip, frozen); stats.holes += 1; stats.holePositions.push({ x: h.x, y: h.y, r: h.r }); });
    }
    const tips = turn && turn.phase === 'trace' ? [tipOf(turn), ...(turn.twin ? [tipOf(turn.twin)] : [])] : [];
    const labels = [];
    const top = [];
    for (const side of ['enemy', 'player']) {
      const placing = scene.place && scene.place.side === side;
      if (scene.hideSide === side) continue;
      const bases = placing ? scene.place.bases : world.bases[side];
      stats.bases[side] = bases.length;
      bases.forEach((b, i) => {
        const touchedBy = turn && turn.side !== side && turn.phase === 'trace' ? (turn.touching === i ? tipOf(turn) : turn.twin?.touching === i ? tipOf(turn.twin) : null) : null;
        const glow = Boolean(touchedBy);
        if (glow && scene.tapLabel && scene.tapGuide) {
          const heading = turn.touching === i ? turn.heading : turn.twin.heading;
          const blips = ['enemy', 'player'].flatMap((sd) => world.bases[sd].filter((o, k) => o.alive && !(sd === side && k === i)));
          const spot = tapLabelSpot(b, touchedBy, holes, { w: 76 / scale, h: 36 / scale }, { heading, blips });
          labels.push({ text: 'TAP!', p: spot });
          stats.labelBoxes.push({ x: spot.x, y: spot.y, w: spot.w, h: spot.h, tip: touchedBy, heading });
        }
        const dragging = placing && scene.place.drag && scene.place.drag.index === i;
        const opts = {
          look: tips[0] ?? scene.look ?? null,
          glow,
          guide: scene.tapGuide,
          selectable: scene.select && scene.select.side === side && b.alive,
          cursor: scene.select && scene.select.side === side && scene.select.showCursor && scene.select.cursor === i && b.alive,
          lifted: dragging,
          invalid: dragging && scene.place.drag.invalid,
          flip,
          wear: scene.outfit && scene.outfit.side === side ? scene.outfit.id : null,
        };
        const drawn = dragging ? { ...b, x: scene.place.drag.x, y: scene.place.drag.y } : b;
        mark(drawn.x, drawn.y - 4, b.r * 2.45 + 14);
        if (scene.idle && scene.idle.side === side && scene.idle.index === i && b.alive) idleRing(drawn, t - scene.idle.since);
        if (glow) top.push([drawn, i, side, opts]);
        else paint.blip(drawn, i, side, t, ta, opts);
      });
    }
    if (turn) tracer(turn, t);
    for (const [b, i, side, opts] of top) { paint.blip(b, i, side, t, ta, opts); stats.faceOnTop = true; }
    particles(scene.particles ?? []);
    for (const l of labels) { label(l.text, l.p, flip); stats.labels += 1; }
    stats.dirtyArea = Math.round(dirty.reduce((a, [, , w, h]) => a + w * h, 0) / (canvas.width * canvas.height) * 100);
  }

  /** Pixels of the back layer that differ from a full repaint of the same scene, for checking the incremental line strokes. */
  function backDiff(scene) {
    const theme = scene.world?.theme ?? 'meadow';
    stats.shake = { x: 0, y: 0 };
    syncBack(scene, theme);
    const before = bctx.getImageData(0, 0, backCanvas.width, backCanvas.height).data;
    back.key = null;
    syncBack(scene, theme);
    const after = bctx.getImageData(0, 0, backCanvas.width, backCanvas.height).data;
    const white = (d, i) => d[i] > 230 && d[i + 1] > 230 && d[i + 2] > 230;
    let off = 0;
    let dashes = 0;
    let dashOff = 0;
    for (let i = 0; i < before.length; i += 4) {
      if (Math.max(Math.abs(before[i] - after[i]), Math.abs(before[i + 1] - after[i + 1]), Math.abs(before[i + 2] - after[i + 2])) > 48) off++;
      if (white(after, i)) dashes++;
      if (white(after, i) !== white(before, i)) dashOff++;
    }
    painted = null;
    return { off, total: before.length / 4, dashes, dashOff };
  }

  return { resize, toWorld, toScreen, draw, setPalette, backDiff, view, stats };
}
