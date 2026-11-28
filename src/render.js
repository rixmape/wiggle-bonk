/** Canvas renderer for Tracer: paper field, blips, gobblers, tracer, particles and labels. */
import { W, H, ZONES, tipOf } from './logic.js';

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
const FONT = '"Baloo 2", "Nunito", ui-rounded, system-ui, sans-serif';
const TAU = Math.PI * 2;

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, ox: 0, oy: 0, dpr: 1, cw: 1, ch: 1 };

  function resize() {
    view.dpr = Math.min(3, window.devicePixelRatio || 1);
    view.cw = window.innerWidth;
    view.ch = window.innerHeight;
    canvas.width = Math.round(view.cw * view.dpr);
    canvas.height = Math.round(view.ch * view.dpr);
    canvas.style.width = `${view.cw}px`;
    canvas.style.height = `${view.ch}px`;
    view.scale = Math.min(view.cw / W, view.ch / H);
    view.ox = (view.cw - W * view.scale) / 2;
    view.oy = (view.ch - H * view.scale) / 2;
  }

  function toWorld(clientX, clientY, flip) {
    const x = (clientX - view.ox) / view.scale;
    const y = (clientY - view.oy) / view.scale;
    return flip ? { x: W - x, y: H - y } : { x, y };
  }

  function toScreen(p, flip) {
    const q = flip ? { x: W - p.x, y: H - p.y } : p;
    return { x: view.ox + q.x * view.scale, y: view.oy + q.y * view.scale };
  }

  function circle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
  }

  function band(top, bottom, fill, waveTop, waveBottom, t) {
    ctx.beginPath();
    const left = -400;
    const right = W + 400;
    ctx.moveTo(left, top);
    for (let x = left; x <= right; x += 6) ctx.lineTo(x, top + (waveTop ? Math.sin(x / 22 + t * 0.8) * 4 : 0));
    for (let x = right; x >= left; x -= 6) ctx.lineTo(x, bottom + (waveBottom ? Math.sin(x / 22 - t * 0.8) * 4 : 0));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = 'rgba(34,17,77,0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function field(t) {
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(-400, -400, W + 800, H + 800);
    ctx.fillStyle = 'rgba(34,17,77,0.07)';
    for (let y = 10; y < H; y += 22) for (let x = 10; x < W; x += 22) { circle(x, y, 1.4); ctx.fill(); }
    band(ZONES.enemy.top - 14, ZONES.enemy.bottom + 12, PALETTE.melonSoft, false, true, t);
    band(ZONES.holes.top - 6, ZONES.holes.bottom + 6, PALETTE.lilac, true, true, t);
    band(ZONES.player.top - 12, ZONES.player.bottom + 14, PALETTE.mintSoft, true, false, t);
    ctx.save();
    for (const x0 of [-400, W]) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(x0, -400, 400, H + 800);
      ctx.fillStyle = PALETTE.sun;
      ctx.beginPath();
      for (let y = -400; y < H + 400; y += 28) { ctx.rect(x0, y, 400, 12); }
      ctx.globalAlpha = 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function gobbler(h, i, t, flip) {
    const r = h.r * (1 + Math.sin(t * 2.2 + i * 1.7) * 0.04);
    ctx.save();
    ctx.translate(h.x, h.y);
    if (flip) ctx.rotate(Math.PI);
    circle(0, 3, r + 3);
    ctx.fillStyle = 'rgba(34,17,77,0.18)';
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

  function blip(b, i, side, t, opts) {
    const { look, glow, selectable, cursor, lifted, invalid, flip } = opts;
    ctx.save();
    if (!b.alive) {
      ctx.translate(b.x, b.y);
      if (flip) ctx.rotate(Math.PI);
      ctx.translate(0, b.r * 0.35);
      ctx.beginPath();
      ctx.ellipse(0, 0, b.r * 1.05, b.r * 0.42, 0, 0, TAU);
      ctx.fillStyle = PALETTE.dust;
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.lineWidth = 2.2;
      for (const sx of [-1, 1]) {
        const ex = sx * b.r * 0.35;
        ctx.beginPath();
        ctx.moveTo(ex - 3.5, -3.5); ctx.lineTo(ex + 3.5, 3.5);
        ctx.moveTo(ex + 3.5, -3.5); ctx.lineTo(ex - 3.5, 3.5);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    const bob = Math.sin(t * 3 + i * 1.3) * 1.6 - (selectable ? Math.abs(Math.sin(t * 6 + i)) * 5 : 0) - (lifted ? 8 : 0);
    const pulse = glow ? 1.1 + Math.sin(t * 22) * 0.04 : 1;
    const squash = 1 + Math.sin(t * 3 + i * 1.3) * 0.035;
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
      ctx.save();
      ctx.rotate(t * 3);
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      circle(0, 0, b.r * 1.45 + Math.sin(t * 16) * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (selectable || cursor) {
      ctx.save();
      ctx.rotate(-t * 1.5);
      ctx.setLineDash(cursor ? [] : [6, 6]);
      ctx.strokeStyle = cursor ? PALETTE.ink : PALETTE.grape;
      ctx.lineWidth = cursor ? 4 : 3;
      circle(0, -bob * 0.4, b.r + 9);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.ellipse(0, b.r * 0.95 - bob, b.r * 0.85, b.r * 0.22, 0, 0, TAU);
    ctx.fillStyle = 'rgba(34,17,77,0.16)';
    ctx.fill();
    ctx.scale(pulse * squash, pulse / squash);
    if (side === 'player') {
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.5;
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
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -b.r);
      ctx.lineTo(b.r * 0.2, -b.r * 1.45);
      ctx.stroke();
      circle(b.r * 0.2, -b.r * 1.5, Math.max(2.5, b.r * 0.16));
      ctx.fillStyle = PALETTE.sun;
      ctx.fill();
      ctx.stroke();
    }
    circle(0, 0, b.r);
    ctx.fillStyle = TEAM[side];
    ctx.fill();
    ctx.lineWidth = invalid ? 4 : 3;
    ctx.strokeStyle = invalid ? '#e0103a' : PALETTE.ink;
    ctx.stroke();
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
    const s = toScreen(p, flip);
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

  /** Draws one frame of the given scene. */
  function draw(scene) {
    const { world, turn, flip, t, shake = 0 } = scene;
    const { dpr, scale, ox, oy } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, view.cw, view.ch);
    const jx = shake ? (Math.random() - 0.5) * shake * 10 : 0;
    const jy = shake ? (Math.random() - 0.5) * shake * 10 : 0;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + jx), dpr * (oy + jy));
    if (flip) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    field(t);
    if (!world) return;
    if (scene.place) zoneGuide(scene.place.side, t);
    world.holes.forEach((h, i) => gobbler(h, i, t, flip));
    const tip = turn && turn.phase === 'trace' ? tipOf(turn) : null;
    const labels = [];
    for (const side of ['enemy', 'player']) {
      const placing = scene.place && scene.place.side === side;
      const bases = placing ? scene.place.bases : world.bases[side];
      const hidden = scene.hideSide === side;
      if (hidden) continue;
      bases.forEach((b, i) => {
        const glow = tip && turn.side !== side && turn.touching === i;
        if (glow && scene.tapLabel) labels.push({ text: 'TAP!', p: { x: b.x, y: b.y + (side === 'enemy' ? b.r + 26 : -b.r - 26) } });
        const dragging = placing && scene.place.drag && scene.place.drag.index === i;
        blip(dragging ? { ...b, x: scene.place.drag.x, y: scene.place.drag.y } : b, i, side, t, {
          look: tip ?? scene.look ?? null,
          glow,
          selectable: scene.select && scene.select.side === side && b.alive,
          cursor: scene.select && scene.select.side === side && scene.select.showCursor && scene.select.cursor === i && b.alive,
          lifted: dragging,
          invalid: dragging && scene.place.drag.invalid,
          flip,
        });
      });
    }
    if (turn) tracer(turn, t);
    particles(scene.particles ?? []);
    for (const l of labels) label(l.text, l.p, flip);
  }

  return { resize, toWorld, toScreen, draw, view };
}
