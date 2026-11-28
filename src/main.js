/** Browser shell for Tracer: input, game loop, and rendering. */
import {
  W, H, ZONES, createWorld, startTurn, stepTrace, fire, stepShot, loser,
  aliveIndices, planAi, aiInput, rng, tipOf, pointAlong,
} from './logic.js';

const COLORS = { primary: '#213a5d', secondary: '#d4ba75', neutral: '#707987', bg: '#f5f5f0', hole: '#2b2f36', danger: '#b5483b' };
const PAUSE = 1.1;
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const speed = demo ? Math.max(1, Math.min(500, Number(params.get('speed')) || 1)) : 1;
const seed = Number(params.get('seed')) || (Date.now() % 2147483647);
const rand = rng(seed ^ 0x9e3779b9);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('start');
const sensInput = document.getElementById('sens');
const sensValue = document.getElementById('sens-value');
const rotateNote = document.getElementById('rotate');

const store = {
  get(k, fallback) { try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

const input = { tilt: 0, keys: new Set(), sensitivity: Number(store.get('tracer.sens', '1')) };
sensInput.value = input.sensitivity;
sensValue.textContent = `${input.sensitivity.toFixed(1)}×`;
sensInput.addEventListener('input', () => {
  input.sensitivity = Number(sensInput.value);
  sensValue.textContent = `${input.sensitivity.toFixed(1)}×`;
  store.set('tracer.sens', String(input.sensitivity));
});

let game = newGame();

function newGame() {
  return { world: createWorld(Math.floor(rand() * 2 ** 31)), state: 'select', turn: null, plan: null, timer: 0, message: '', round: 1, flash: null };
}

window.addEventListener('deviceorientation', (e) => {
  if (e.gamma == null) return;
  const angle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  const raw = angle === 90 ? e.beta : angle === -90 || angle === 270 ? -e.beta : e.gamma;
  input.tilt = Math.max(-1, Math.min(1, (raw / 30) * input.sensitivity));
});
window.addEventListener('keydown', (e) => {
  input.keys.add(e.key);
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onTap(null); }
});
window.addEventListener('keyup', (e) => input.keys.delete(e.key));

function steerInput() {
  const k = (input.keys.has('ArrowRight') ? 1 : 0) - (input.keys.has('ArrowLeft') ? 1 : 0);
  return k !== 0 ? k : Math.abs(input.tilt) < 0.05 ? 0 : input.tilt;
}

startBtn.addEventListener('click', async () => {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission();
    }
  } catch {}
  try { await document.documentElement.requestFullscreen?.(); await screen.orientation?.lock?.('portrait'); } catch {}
  overlay.hidden = true;
  if (game.state === 'over') game = newGame();
});

const view = { scale: 1, ox: 0, oy: 0 };
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const cw = window.innerWidth;
  const ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  view.scale = Math.min(cw / W, ch / H);
  view.ox = (cw - W * view.scale) / 2;
  view.oy = (ch - H * view.scale) / 2;
  view.dpr = dpr;
  rotateNote.hidden = !(cw > ch * 1.1 && 'ontouchstart' in window);
}
window.addEventListener('resize', resize);
resize();

function toWorld(clientX, clientY) {
  return { x: (clientX - view.ox) / view.scale, y: (clientY - view.oy) / view.scale };
}

canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); onTap(toWorld(e.clientX, e.clientY)); });

function onTap(p) {
  if (!overlay.hidden || demo) return;
  if (game.state === 'select') {
    const alive = aliveIndices(game.world, 'player');
    const pick = p
      ? alive.find((i) => { const b = game.world.bases.player[i]; return Math.hypot(b.x - p.x, b.y - p.y) <= b.r + 16; })
      : alive[0];
    if (pick !== undefined) { game.turn = startTurn(game.world, 'player', pick); game.state = 'player'; }
  } else if (game.state === 'player' && game.turn.phase === 'trace') {
    game.turn = fire(game.turn);
  }
}

function describe(outcome, side) {
  if (outcome.kind === 'hit') return side === 'player' ? 'Direct hit!' : 'Your base was hit!';
  const who = side === 'player' ? 'Your' : 'Enemy';
  const what = outcome.by === 'tracer' ? 'tracer' : 'shot';
  return outcome.cause === 'hole' ? `${who} ${what} fell into a hole` : `${who} ${what} went off the edge`;
}

function update(dt) {
  if (!overlay.hidden) return;
  if (game.flash) game.flash.t += dt;
  if (game.state === 'player' || game.state === 'enemy') {
    const side = game.state;
    const ai = side === 'enemy' || demo;
    if (ai && game.turn.phase === 'trace') {
      const cmd = aiInput(game.world, game.turn, game.plan);
      game.turn = cmd.fire ? fire(game.turn) : stepTrace(game.world, game.turn, dt, cmd.steer);
    } else if (game.turn.phase === 'trace') {
      game.turn = stepTrace(game.world, game.turn, dt, steerInput());
    } else if (game.turn.phase === 'shot') {
      ({ world: game.world, turn: game.turn } = stepShot(game.world, game.turn, dt));
    }
    if (game.turn.phase === 'done') {
      game.message = describe(game.turn.outcome, side);
      game.flash = { at: game.turn.outcome.at, kind: game.turn.outcome.kind, t: 0 };
      game.state = 'pause';
      game.timer = PAUSE;
      game.next = side === 'player' ? 'enemy' : 'player';
    }
  } else if (game.state === 'pause') {
    game.timer -= dt;
    if (game.timer <= 0) advance();
  }
}

function beginAi(side) {
  game.plan = planAi(game.world, side, rand, side === 'player' ? 0.1 : undefined);
  game.turn = startTurn(game.world, side, game.plan.baseIndex);
  game.state = side;
}

function advance() {
  const lost = loser(game.world);
  game.turn = null;
  game.flash = null;
  if (lost) {
    game.state = 'over';
    game.message = lost === 'enemy' ? 'You win!' : 'You lose';
    document.body.dataset.result = lost === 'enemy' ? 'win' : 'lose';
    document.body.dataset.rounds = String(game.round);
    overlay.querySelector('h1').textContent = game.message;
    overlay.querySelector('p').textContent = `Rounds played: ${game.round}`;
    startBtn.textContent = 'Play again';
    overlay.hidden = demo;
    return;
  }
  if (game.next === 'enemy') beginAi('enemy');
  else {
    game.round += 1;
    if (demo) beginAi('player'); else game.state = 'select';
  }
}


function circle(c, fill, stroke, width = 2) {
  ctx.beginPath();
  ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function drawBase(b, side, highlight) {
  const color = side === 'player' ? COLORS.primary : COLORS.secondary;
  if (!b.alive) {
    circle(b, null, COLORS.neutral, 1.5);
    ctx.strokeStyle = COLORS.neutral;
    ctx.beginPath();
    ctx.moveTo(b.x - 9, b.y - 9); ctx.lineTo(b.x + 9, b.y + 9);
    ctx.moveTo(b.x + 9, b.y - 9); ctx.lineTo(b.x - 9, b.y + 9);
    ctx.stroke();
    return;
  }
  circle(b, color, highlight ? COLORS.secondary : null, 3);
  circle({ x: b.x, y: b.y, r: b.r * 0.45 }, COLORS.bg);
  if (highlight) {
    const pulse = 4 + 3 * Math.sin(performance.now() / 180);
    circle({ x: b.x, y: b.y, r: b.r + pulse }, null, COLORS.secondary, 2);
  }
}

function drawTurn(turn) {
  const color = turn.side === 'player' ? COLORS.primary : COLORS.secondary;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.globalAlpha = turn.phase === 'trace' ? 1 : 0.45;
  ctx.beginPath();
  turn.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  ctx.globalAlpha = 1;
  const tip = tipOf(turn);
  if (turn.phase === 'trace') {
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x + Math.cos(turn.heading) * 40, tip.y + Math.sin(turn.heading) * 40);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    circle({ x: tip.x, y: tip.y, r: 4.5 }, color);
  }
  if (turn.phase === 'shot' || (turn.phase === 'done' && turn.shotDist > 0)) {
    for (let k = 6; k >= 0; k--) {
      const p = pointAlong(turn, Math.max(0, turn.shotDist - k * 7));
      ctx.globalAlpha = 1 - k / 7;
      circle({ x: p.x, y: p.y, r: 5 - k * 0.5 }, COLORS.danger);
    }
    ctx.globalAlpha = 1;
  }
}

function drawFlash(f) {
  if (!f) return;
  const r = 8 + f.t * 60;
  ctx.globalAlpha = Math.max(0, 1 - f.t / 0.8);
  circle({ x: f.at.x, y: f.at.y, r }, null, f.kind === 'hit' ? COLORS.danger : COLORS.neutral, 3);
  ctx.globalAlpha = 1;
}

function hudText() {
  if (game.state === 'select') return 'Tap one of your bases to launch';
  if (game.state === 'player') return game.turn.phase === 'trace' ? (demo ? 'Demo: player AI aiming' : 'Tilt to steer · tap to fire') : 'Shot away!';
  if (game.state === 'enemy') return 'Enemy is aiming…';
  return game.message;
}

function render() {
  const { scale, ox, oy, dpr } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.primary;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(212,186,117,0.12)';
  ctx.fillRect(0, ZONES.enemy.top - 20, W, ZONES.enemy.bottom - ZONES.enemy.top + 40);
  ctx.fillStyle = 'rgba(112,121,135,0.10)';
  ctx.fillRect(0, ZONES.holes.top, W, ZONES.holes.bottom - ZONES.holes.top);
  ctx.fillStyle = 'rgba(33,58,93,0.07)';
  ctx.fillRect(0, ZONES.playerY - 50, W, 100);

  for (const h of game.world.holes) {
    circle(h, COLORS.hole);
    circle({ x: h.x, y: h.y, r: h.r + 2 }, null, 'rgba(43,47,54,0.25)', 2);
  }
  game.world.bases.enemy.forEach((b) => drawBase(b, 'enemy', false));
  game.world.bases.player.forEach((b) => drawBase(b, 'player', game.state === 'select' && b.alive));
  if (game.turn) drawTurn(game.turn);
  drawFlash(game.flash);

  ctx.fillStyle = COLORS.primary;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(hudText(), W / 2, 26);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = COLORS.neutral;
  ctx.textAlign = 'left';
  ctx.fillText(`Enemy ${aliveIndices(game.world, 'enemy').length}/4`, 10, H - 12);
  ctx.textAlign = 'right';
  ctx.fillText(`You ${aliveIndices(game.world, 'player').length}/4 · Round ${game.round}`, W - 10, H - 12);
  if (game.state === 'player' && !demo) {
    const t = steerInput();
    ctx.fillStyle = 'rgba(33,58,93,0.15)';
    ctx.fillRect(W / 2 - 60, 36, 120, 4);
    ctx.fillStyle = COLORS.secondary;
    ctx.fillRect(W / 2 + t * 60 - 3, 33, 6, 10);
  }
  document.body.dataset.state = game.state;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  for (let i = 0; i < speed; i++) update(speed > 1 ? 1 / 60 : dt);
  render();
  requestAnimationFrame(frame);
}

if (demo) { overlay.hidden = true; beginAi('player'); }
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
