/** Browser shell for Tracer: screens, input, storage, game loop and juice. */
import * as L from './logic.js';
import { createRenderer, PALETTE } from './render.js';
import { createJuice } from './audio.js';
import * as T from './tilt.js';

const STORE_KEY = 'tracer.settings.v2';
const GAME_STATES = new Set(['place', 'select', 'aim', 'ai', 'resolve']);
const SCREENS = { menu: 'menu', tutorial: 'tutorial', settings: 'settings', calibrate: 'calibrate', handoff: 'handoff', paused: 'pause', over: 'over' };
const RESOLVE_TIME = 1.35;
const AI_THINK = 0.75;

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const speed = demo ? clamp(Math.round(Number(params.get('speed')) || 1), 1, 500) : 1;
const seedParam = params.has('seed') && Number.isFinite(Number(params.get('seed'))) ? Number(params.get('seed')) >>> 0 : null;
const body = document.body;

function loadSettings() {
  try { return L.clampSettings(JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}')); } catch { return L.clampSettings({}); }
}
function saveSettings() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch { }
}

let settings = loadSettings();
const juice = createJuice(() => settings);
const canvas = $('game');
const renderer = createRenderer(canvas);

const app = {
  state: 'boot', mode: 'ai', matches: 0, rand: L.rng(1), world: null, turn: null, plan: null, aiDelay: 0,
  turnSide: 'player', round: 1, place: null, select: null, timer: 0, flip: false, particles: [], shake: 0, t: 0,
  resumeState: null, keyboard: false, resolveText: '', handoffThen: null, calibReturn: 'menu', tutReturn: 'menu',
};
const keys = new Set();
const tilt = { motionUp: null, motionAt: 0, angleUp: null, gravitySign: typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function' ? -1 : 1, agreement: 0 };
const pads = { left: false, right: false };
const touchDevice = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
body.classList.toggle('touch', touchDevice);

const isHuman = (side) => app.mode === 'pvp' || (app.mode === 'ai' && side === 'player');
const NAMES = { pvp: ['Player 1', 'Player 2'], demo: ['Bot A', 'Bot B'], ai: ['You', 'Bots'] };
const sideName = (side) => NAMES[app.mode][side === 'player' ? 0 : 1];
const difficultyFor = () => (app.mode === 'demo' ? 'medium' : settings.difficulty);

function setState(state) {
  app.state = state;
  body.dataset.state = state;
  for (const [name, id] of Object.entries(SCREENS)) $(id).hidden = state !== name;
  const inGame = GAME_STATES.has(state) || state === 'paused' || state === 'over';
  $('hud').hidden = !inGame || !app.world || state === 'place';
  $('hud').classList.toggle('flipped', app.flip);
  $('prompt').hidden = !GAME_STATES.has(state);
  $('placebar').hidden = state !== 'place';
  refreshPrompt();
}

const TOAST_MS = { note: 2600, default: 1250 };
let toastTimer = 0;
function toast(text, kind = 'hit') {
  const el = $('toast');
  clearTimeout(toastTimer);
  el.className = 'toast';
  el.textContent = text;
  void el.offsetWidth;
  el.className = `toast show ${kind}`;
  toastTimer = setTimeout(() => el.classList.remove('show'), TOAST_MS[kind] ?? TOAST_MS.default);
}

function refreshScores() {
  if (!app.world) return;
  $('score-you').textContent = L.aliveIndices(app.world, 'player').length;
  $('score-them').textContent = L.aliveIndices(app.world, 'enemy').length;
  $('score-you-name').textContent = app.mode === 'pvp' ? 'P1' : sideName('player');
  $('score-them-name').textContent = app.mode === 'pvp' ? 'P2' : sideName('enemy');
}

const hasTilt = () => tilt.motionUp !== null || tilt.angleUp !== null;
const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
const usePads = () => touchDevice && !hasTilt();

function currentLean() {
  const fresh = tilt.motionUp && performance.now() - tilt.motionAt < 500;
  const raw = fresh ? tilt.motionUp : tilt.angleUp;
  if (!raw) return null;
  const up = fresh ? { x: raw.x * tilt.gravitySign, y: raw.y * tilt.gravitySign } : raw;
  return T.leanFromUp(up, screenAngle());
}

function refreshPrompt() {
  const prompt = $('prompt');
  const text = $('prompt-text');
  prompt.classList.remove('hot');
  $('tiltmeter').hidden = app.state !== 'aim';
  const padsOn = app.state === 'aim' && usePads();
  $('pad-left').hidden = !padsOn;
  $('pad-right').hidden = !padsOn;
  if (app.state === 'place') {
    const left = app.world.baseCount - app.place.bases.length;
    const who = app.mode === 'pvp' ? `${sideName(app.place.side)}: ` : '';
    text.textContent = left > 0 ? `${who}tap your patch: ${left} more blip${left === 1 ? '' : 's'}` : 'Ready when you are!';
    const ok = L.validatePlacement(app.place.bases, app.place.side, app.world.baseR, app.world.baseCount).ok;
    $('ready-btn').disabled = !ok;
  } else if (app.state === 'select') {
    const ask = app.mode === 'pvp' ? `${sideName(app.turnSide)}: tap a blip to launch` : 'Your turn! Tap a blip to launch';
    text.textContent = usePads() ? `${ask}. No tilt here, so hold the ◀ ▶ pads to steer` : ask;
  } else if (app.state === 'aim') {
    if (app.turn && app.turn.touching >= 0) { text.textContent = 'TAP NOW!'; prompt.classList.add('hot'); }
    else if (hasTilt()) text.textContent = 'Tilt to steer. Tap when a blip glows';
    else text.textContent = touchDevice ? 'Hold the arrows to steer. Tap the field when a blip glows' : '← → steer. Tap or Space when it glows';
  } else if (app.state === 'resolve') {
    text.textContent = app.resolveText;
  } else if (app.state === 'ai') {
    text.textContent = app.mode === 'demo' ? `${app.turnSide === 'player' ? 'Bot A' : 'Bot B'} is aiming…` : 'Bots are aiming… watch out!';
  }
}

function newSeed() {
  app.matches += 1;
  return seedParam !== null ? (seedParam + app.matches - 1) >>> 0 : (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;
}

function startMatch(mode) {
  app.mode = mode;
  body.dataset.mode = mode;
  delete body.dataset.result;
  delete body.dataset.outcome;
  const seed = newSeed();
  app.rand = L.rng(seed ^ 0x9e3779b9);
  const { world, notes } = L.createWorld(seed, settings);
  app.world = mode === 'pvp' ? L.withBases(world, 'enemy', []) : world;
  app.round = 1;
  app.turn = null;
  app.particles = [];
  refreshScores();
  if (mode === 'demo') {
    app.world = L.withBases(app.world, 'player', L.randomBases(app.rand, 'player', world.baseCount, world.baseR));
    beginSide('player');
  } else beginPlacement('player');
  if (notes.length) setTimeout(() => toast(`${notes.join(' ')} We adjusted it for you.`, 'note'), 200);
}

function beginPlacement(side) {
  app.place = { side, bases: [], drag: null };
  app.flip = app.mode === 'pvp' && side === 'enemy';
  setState('place');
}

function finishPlacement() {
  const { side, bases } = app.place;
  if (!L.validatePlacement(bases, side, app.world.baseR, app.world.baseCount).ok) { juice.sfx.bump(); return; }
  app.world = L.withBases(app.world, side, bases);
  app.place = null;
  refreshScores();
  if (app.mode === 'pvp' && side === 'player') handoff('enemy', 'Your turn to plant blips. No peeking, Player 1!', () => beginPlacement('enemy'));
  else if (app.mode === 'pvp') handoff('player', 'Blips are planted. Player 1 goes first!', () => beginSide('player'));
  else beginSide('player');
}

function beginSide(side) {
  app.turnSide = side;
  app.turn = null;
  app.flip = app.mode === 'pvp' && side === 'enemy';
  if (isHuman(side)) {
    app.select = { side, cursor: L.aliveIndices(app.world, side)[0], showCursor: app.keyboard };
    setState('select');
  } else {
    app.plan = L.planAi(app.world, side, app.rand, difficultyFor(side));
    app.aiDelay = AI_THINK;
    setState('ai');
  }
}

function launch(index) {
  app.turn = L.startTurn(app.world, app.turnSide, index);
  app.select = null;
  juice.sfx.launch();
  juice.humStart();
  setState(isHuman(app.turnSide) ? 'aim' : 'ai');
}

function steerInput() {
  const k = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  if (k) return k;
  const p = (pads.right ? 1 : 0) - (pads.left ? 1 : 0);
  if (p || usePads()) return p;
  const lean = currentLean();
  return lean === null ? 0 : T.steerFromLean(lean, settings.neutralTilt, settings.tiltSensitivity);
}

function advanceTrace(dt, steer) {
  const before = app.turn.touching;
  const slipsBefore = app.turn.slipped;
  app.turn = L.stepTrace(app.world, app.turn, dt, steer);
  if (app.turn.slipped > slipsBefore && app.turn.phase === 'trace' && isHuman(app.turn.side)) { juice.sfx.miss(); toast('Too slow!', 'miss'); }
  if (app.turn.touching >= 0 && app.turn.touching !== before) { juice.sfx.ping(); refreshPrompt(); }
  else if (app.turn.touching < 0 && before >= 0) refreshPrompt();
  juice.humSet(steer, app.turn.touching >= 0);
  if (app.turn.phase === 'done') resolve();
}

function doTap() {
  if (!app.turn || app.turn.phase !== 'trace') return;
  ({ world: app.world, turn: app.turn } = L.tap(app.world, app.turn));
  resolve();
}

function burst(at, colors, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = 80 + Math.random() * 260;
    app.particles.push({ kind: 'confetti', x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, rot: a, vr: (Math.random() - 0.5) * 14,
      size: 7 + Math.random() * 6, color: colors[i % colors.length], life: 1.2, max: 1.2 });
  }
}

function puff(at) {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    app.particles.push({ kind: 'puff', x: at.x, y: at.y, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40, rot: 0, vr: 0, size: 9, life: 0.6, max: 0.6, float: true });
  }
}

function resolveLine(outcome, side) {
  const who = sideName(side);
  if (outcome.kind === 'hit') return app.mode === 'ai' && side === 'enemy' ? 'The bots bonked one of yours!' : `${who} bonked a blip!`;
  if (outcome.cause === 'hole') return 'A gobbler ate the line';
  if (outcome.cause === 'edge' && app.turn.slipped > 0) return 'Too slow! Tap while the blip glows';
  if (outcome.cause === 'edge') return 'The line ran off the edge';
  return 'Tapped too soon. No blip under the tip';
}

function resolve() {
  const { outcome, side } = app.turn;
  juice.humStop();
  const slow = outcome.kind === 'miss' && outcome.cause === 'edge' && app.turn.slipped > 0;
  body.dataset.outcome = outcome.kind === 'hit' ? 'hit' : slow ? 'slow' : outcome.cause;
  body.dataset.turnSide = side;
  const victimIsViewer = app.mode === 'ai' && side === 'enemy';
  app.resolveText = resolveLine(outcome, side);
  if (outcome.kind === 'hit') {
    juice.sfx.hit();
    app.shake = 1;
    burst(outcome.at, [PALETTE.sun, side === 'player' ? PALETTE.melon : PALETTE.mint, PALETTE.paper, PALETTE.grape], 46);
    toast(victimIsViewer ? 'OUCH!' : 'BONK!', victimIsViewer ? 'ouch' : 'hit');
  } else {
    puff(outcome.at);
    if (outcome.cause === 'hole') { juice.sfx.gobble(); toast('Gobbled!', 'miss'); }
    else { juice.sfx.miss(); toast(slow ? 'Too slow!' : outcome.cause === 'edge' ? 'Off the edge!' : 'Whiff!', 'miss'); }
  }
  refreshScores();
  app.timer = RESOLVE_TIME;
  setState('resolve');
}

function advance() {
  const lost = L.loser(app.world);
  if (lost) { finish(lost); return; }
  const next = L.opponent(app.turnSide);
  if (next === 'player') app.round += 1;
  app.turn = null;
  if (app.mode === 'pvp') handoff(next, `Your turn, ${sideName(next)}. Grab the phone!`, () => beginSide(next));
  else beginSide(next);
}

function finish(lost) {
  const winner = L.opponent(lost);
  app.turn = null;
  body.dataset.result = winner === 'player' ? 'win' : 'lose';
  body.dataset.rounds = String(app.round);
  const viewerWon = app.mode !== 'ai' || winner === 'player';
  const title = app.mode === 'ai' ? (winner === 'player' ? 'You win!' : 'Bots win!') : `${sideName(winner)} wins!`;
  const loserName = app.mode === 'ai' ? (winner === 'player' ? 'Every bot blip' : 'Every one of your blips') : `Every blip of ${sideName(lost)}`;
  $('over-title').textContent = title;
  $('over-text').textContent = `${loserName} got bonked in ${app.round} round${app.round === 1 ? '' : 's'}.`;
  $('over-blip').querySelector('use').setAttribute('href', winner === 'player' ? '#blip-mint' : '#blip-melon');
  if (viewerWon) { juice.sfx.win(); burst({ x: L.W / 2, y: L.H / 2 }, [PALETTE.sun, PALETTE.mint, PALETTE.melon, PALETTE.grape], 90); } else juice.sfx.lose();
  app.flip = false;
  setState('over');
}

function handoff(side, text, then) {
  app.handoffThen = then;
  $('handoff-title').textContent = `Pass to ${sideName(side)}`;
  $('handoff-text').textContent = text;
  $('handoff-go').textContent = `I'm ${sideName(side)}, let's go`;
  $('handoff').classList.toggle('to-mint', side === 'player');
  $('handoff-blip').querySelector('use').setAttribute('href', side === 'player' ? '#blip-mint' : '#blip-melon');
  setState('handoff');
}

function update(dt) {
  app.t += dt;
  app.shake = Math.max(0, app.shake - dt * 2.5);
  app.particles = app.particles.filter((p) => (p.life -= dt) > 0);
  for (const p of app.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (!p.float) p.vy += 520 * dt;
    p.rot += p.vr * dt;
  }
  if (app.state === 'aim') advanceTrace(dt, steerInput());
  else if (app.state === 'ai') {
    if (!app.turn) {
      app.aiDelay -= dt;
      if (app.aiDelay <= 0) launch(app.plan.baseIndex);
    } else if (app.turn.phase === 'trace') {
      const cmd = L.aiInput(app.world, app.turn, app.plan);
      if (cmd.tap) doTap(); else advanceTrace(dt, cmd.steer);
    }
  } else if (app.state === 'resolve') {
    app.timer -= dt;
    if (app.timer <= 0) advance();
  }
  if (app.state === 'calibrate') refreshLevel();
}

function render() {
  const showWorld = app.world && (GAME_STATES.has(app.state) || app.state === 'paused' || app.state === 'over');
  const humanAim = app.state === 'aim';
  renderer.draw({
    world: showWorld ? app.world : null,
    turn: showWorld ? app.turn : null,
    flip: app.flip,
    t: app.t,
    shake: app.shake,
    particles: app.particles,
    place: app.state === 'place' ? app.place : null,
    select: app.state === 'select' ? app.select : null,
    tapLabel: humanAim,
  });
  if (app.state === 'aim') $('tiltknob').style.transform = `translateX(${steerInput() * 68}px)`;
}

function onPress(p, pointerId) {
  if (app.state === 'place') {
    const { bases, side } = app.place;
    const i = L.baseAt(bases, p, 10);
    if (i >= 0) {
      app.place.drag = { index: i, x: bases[i].x, y: bases[i].y, dx: bases[i].x - p.x, dy: bases[i].y - p.y, sx: p.x, sy: p.y, moved: false, invalid: false };
      canvas.setPointerCapture?.(pointerId);
      return;
    }
    const res = L.addBase(bases, p, side, app.world.baseR, app.world.baseCount);
    if (res.ok) { app.place.bases = res.bases; juice.sfx.place(); }
    else { juice.sfx.bump(); toast(res.reason === 'full' ? 'All planted! Drag to move' : 'Too squished!', 'note'); }
    refreshPrompt();
  } else if (app.state === 'select') {
    const own = app.world.bases[app.turnSide];
    const i = L.baseAt(own.map((b) => (b.alive ? b : { ...b, r: -999 })), p, 22);
    if (i >= 0) launch(i);
  } else if (app.state === 'aim') doTap();
}

function onDrag(p) {
  const drag = app.place?.drag;
  if (app.state !== 'place' || !drag) return;
  const c = L.clampToZone({ x: p.x + drag.dx, y: p.y + drag.dy }, app.place.side, app.world.baseR);
  drag.x = c.x;
  drag.y = c.y;
  drag.moved ||= Math.hypot(p.x - drag.sx, p.y - drag.sy) > 6;
  drag.invalid = L.overlaps(app.place.bases, c, app.world.baseR, drag.index);
}

function onRelease() {
  const drag = app.place?.drag;
  if (app.state !== 'place' || !drag) return;
  app.place.drag = null;
  if (!drag.moved) { app.place.bases = L.removeBase(app.place.bases, drag.index); juice.sfx.click(); }
  else {
    const res = L.moveBase(app.place.bases, drag.index, { x: drag.x, y: drag.y }, app.place.side);
    if (res.ok) { app.place.bases = res.bases; juice.sfx.place(); } else juice.sfx.bump();
  }
  refreshPrompt();
}

canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); onPress(renderer.toWorld(e.clientX, e.clientY, app.flip), e.pointerId); });
canvas.addEventListener('pointermove', (e) => onDrag(renderer.toWorld(e.clientX, e.clientY, app.flip)));
canvas.addEventListener('pointerup', onRelease);
canvas.addEventListener('pointercancel', onRelease);
document.addEventListener('pointerdown', () => juice.unlock(), { capture: true });
document.addEventListener('click', (e) => { if (e.target.closest('.btn, .icon-btn')) juice.sfx.click(); });

window.addEventListener('keydown', (e) => {
  if (!GAME_STATES.has(app.state)) return;
  if (e.key === 'Escape') { openPause(); return; }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    keys.add(e.key);
    app.keyboard = true;
    if (app.state === 'select') {
      app.select.showCursor = true;
      const alive = L.aliveIndices(app.world, app.turnSide);
      const step = (e.key === 'ArrowRight') !== app.flip ? 1 : -1;
      const sorted = [...alive].sort((a, b) => app.world.bases[app.turnSide][a].x - app.world.bases[app.turnSide][b].x);
      const at = sorted.indexOf(app.select.cursor);
      app.select.cursor = sorted[(at + step + sorted.length) % sorted.length];
    }
  }
  if (e.key === ' ' || e.key === 'Enter') {
    if (document.activeElement?.closest?.('button')) return;
    e.preventDefault();
    if (app.state === 'select' && app.select.cursor !== undefined) launch(app.select.cursor);
    else if (app.state === 'aim') doTap();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('deviceorientation', (e) => {
  if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
  tilt.angleUp = T.upFromAngles(e.beta, e.gamma);
  if (tilt.motionUp && Math.abs(tilt.angleUp.x) > 0.2 && Math.abs(tilt.motionUp.x) > 0.2) {
    tilt.agreement = clamp(tilt.agreement + Math.sign(tilt.angleUp.x * tilt.motionUp.x), -20, 20);
    tilt.gravitySign = tilt.agreement >= 0 ? 1 : -1;
  }
});
window.addEventListener('devicemotion', (e) => {
  const acc = e.accelerationIncludingGravity;
  if (!acc || typeof acc.x !== 'number' || typeof acc.y !== 'number') return;
  tilt.motionUp = T.upFromGravity(acc);
  tilt.motionAt = performance.now();
});

for (const side of ['left', 'right']) {
  const pad = $(`pad-${side}`);
  const release = () => { pads[side] = false; pad.classList.remove('held'); };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture?.(e.pointerId); pads[side] = true; pad.classList.add('held'); });
  pad.addEventListener('pointerup', release);
  pad.addEventListener('pointercancel', release);
  pad.addEventListener('lostpointercapture', release);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
}

async function ensureMotion() {
  for (const Api of [globalThis.DeviceOrientationEvent, globalThis.DeviceMotionEvent]) {
    try { if (typeof Api?.requestPermission === 'function') await Api.requestPermission(); } catch { }
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  keys.clear();
  pads.left = false;
  pads.right = false;
  openPause();
  juice.suspend();
});

function openPause() {
  if (!GAME_STATES.has(app.state)) return;
  app.resumeState = app.state;
  juice.humStop();
  keys.clear();
  setState('paused');
}

$('pause-btn').addEventListener('click', openPause);
$('resume-btn').addEventListener('click', () => {
  setState(app.resumeState);
  if (app.turn && app.turn.phase === 'trace') juice.humStart();
});
$('restart-btn').addEventListener('click', () => startMatch(app.mode));
$('quit-btn').addEventListener('click', toMenu);
$('again-btn').addEventListener('click', () => startMatch(app.mode === 'demo' ? 'demo' : app.mode));
$('menu-btn').addEventListener('click', toMenu);
$('handoff-go').addEventListener('click', () => { const then = app.handoffThen; app.handoffThen = null; then?.(); });
$('shuffle-btn').addEventListener('click', () => {
  app.place.bases = L.randomBases(L.rng((Date.now() ^ (app.t * 1e6)) >>> 0), app.place.side, app.world.baseCount, app.world.baseR);
  juice.sfx.place();
  refreshPrompt();
});
$('clear-btn').addEventListener('click', () => { app.place.bases = []; refreshPrompt(); });
$('ready-btn').addEventListener('click', finishPlacement);

function toMenu() {
  juice.humStop();
  app.world = null;
  app.turn = null;
  app.flip = false;
  $('diff-chip').textContent = settings.difficulty[0].toUpperCase() + settings.difficulty.slice(1);
  setState('menu');
}

$('play-ai').addEventListener('click', async () => { await ensureMotion(); startMatch('ai'); });
$('play-pvp').addEventListener('click', async () => { await ensureMotion(); startMatch('pvp'); });
$('open-tutorial').addEventListener('click', () => openTutorial('menu'));
$('open-settings').addEventListener('click', openSettings);

const carousel = $('carousel');
const cards = [...carousel.children];
let tutIndex = 0;
cards.forEach((_, i) => {
  const dot = document.createElement('button');
  dot.setAttribute('aria-label', `Step ${i + 1}`);
  dot.addEventListener('click', () => goTut(i));
  $('dots').append(dot);
});

function paintTut() {
  $('tut-count').textContent = `${tutIndex + 1} / ${cards.length}`;
  [...$('dots').children].forEach((d, i) => d.setAttribute('aria-current', String(i === tutIndex)));
  $('tut-prev').disabled = tutIndex === 0;
  $('tut-next').textContent = tutIndex === cards.length - 1 ? "Let's play!" : 'Next';
  body.dataset.tutorialStep = String(tutIndex);
}

function goTut(i) {
  tutIndex = clamp(i, 0, cards.length - 1);
  carousel.scrollTo({ left: cards[tutIndex].offsetLeft - cards[0].offsetLeft, behavior: 'smooth' });
  paintTut();
}

carousel.addEventListener('scroll', () => {
  if (carousel.clientWidth === 0 || app.state !== 'tutorial') return;
  const i = clamp(Math.round(carousel.scrollLeft / carousel.clientWidth), 0, cards.length - 1);
  if (i !== tutIndex && Math.abs(carousel.scrollLeft - (cards[i].offsetLeft - cards[0].offsetLeft)) < 4) { tutIndex = i; paintTut(); }
}, { passive: true });

function openTutorial(returnTo) {
  app.tutReturn = returnTo;
  setState('tutorial');
  tutIndex = 0;
  carousel.scrollLeft = 0;
  paintTut();
}

function finishTutorial() {
  settings = { ...settings, tutorialSeen: true };
  saveSettings();
  if (!settings.calibrated) openCalibrate(app.tutReturn); else if (app.tutReturn === 'settings') openSettings(); else toMenu();
}

$('tut-next').addEventListener('click', () => (tutIndex === cards.length - 1 ? finishTutorial() : goTut(tutIndex + 1)));
$('tut-prev').addEventListener('click', () => goTut(tutIndex - 1));
$('tut-skip').addEventListener('click', finishTutorial);

const form = $('settings-form');
const formatters = {
  holeSize: (v) => ['tiny', 'small', 'medium', 'big', 'huge'][Math.min(4, Math.floor((v - 8) / 4))] + ` ${v}`,
  holeCount: (v) => String(v),
  baseSize: (v) => ['tiny', 'small', 'medium', 'chunky', 'chonky'][Math.min(4, Math.floor((v - 16) / 4))] + ` ${v}`,
  baseCount: (v) => String(v),
  tiltSensitivity: (v) => `${v.toFixed(1)}×`,
};

for (const [name, spec] of Object.entries(L.SETTINGS_SPEC)) Object.assign(form.elements[name], { min: spec.min, max: spec.max, step: spec.step });

function paintSettings() {
  for (const name of Object.keys(L.SETTINGS_SPEC)) {
    form.elements[name].value = settings[name];
    $(`out-${name}`).textContent = formatters[name](settings[name]);
  }
  form.elements.difficulty.value = settings.difficulty;
  form.elements.sound.checked = settings.sound;
  form.elements.vibration.checked = settings.vibration;
  const { notes } = L.createWorld(20261128, settings);
  $('fit-note').hidden = notes.length === 0;
  $('fit-note').textContent = `Heads up: ${notes.join(' ')} We'll adjust automatically.`;
}

function readSettingsForm() {
  const raw = { ...settings };
  for (const name of Object.keys(L.SETTINGS_SPEC)) raw[name] = form.elements[name].value;
  raw.difficulty = form.elements.difficulty.value;
  raw.sound = form.elements.sound.checked;
  raw.vibration = form.elements.vibration.checked;
  settings = L.clampSettings(raw);
  saveSettings();
  paintSettings();
}

form.addEventListener('input', readSettingsForm);
form.addEventListener('change', readSettingsForm);
form.addEventListener('submit', (e) => e.preventDefault());

function openSettings() {
  paintSettings();
  setState('settings');
}

$('close-settings').addEventListener('click', toMenu);
$('reset-settings').addEventListener('click', () => {
  settings = L.clampSettings({ tutorialSeen: true, calibrated: settings.calibrated, neutralTilt: settings.neutralTilt });
  saveSettings();
  paintSettings();
});
$('open-calibrate').addEventListener('click', async () => { await ensureMotion(); openCalibrate('settings'); });

let calibOpenedAt = 0;
function openCalibrate(returnTo) {
  app.calibReturn = returnTo;
  calibOpenedAt = performance.now();
  $('calib-set').textContent = 'Set neutral';
  $('calib-text').innerHTML = 'Hold your phone the way you like to play. Then tap <b>Set neutral</b>, and that angle means "straight ahead".';
  setState('calibrate');
}

function refreshLevel() {
  const lean = currentLean();
  const offset = lean === null ? 0 : clamp((lean - settings.neutralTilt) / 30, -1, 1);
  const width = $('level').clientWidth;
  $('level-bubble').style.transform = `translateX(${offset * (width / 2 - 30)}px)`;
  if (!hasTilt() && performance.now() - calibOpenedAt > 1500 && $('calib-set').textContent !== 'Got it') {
    $('calib-text').textContent = touchDevice
      ? 'No tilt reaching us. That happens without https or when motion access is off. No worries: hold the on-screen arrows to steer.'
      : 'No tilt sensor found here. Steer with the ← and → keys.';
    $('calib-set').textContent = 'Got it';
  }
}

function leaveCalibrate() {
  settings = { ...settings, calibrated: true };
  saveSettings();
  if (app.calibReturn === 'settings') openSettings(); else toMenu();
}

$('calib-skip').addEventListener('click', leaveCalibrate);
$('calib-set').addEventListener('click', async () => {
  await ensureMotion();
  if (!hasTilt()) { leaveCalibrate(); return; }
  const samples = [];
  const take = () => { const lean = currentLean(); if (lean !== null) samples.push(lean); };
  const timer = setInterval(take, 40);
  $('calib-set').disabled = true;
  await new Promise((r) => setTimeout(r, 600));
  clearInterval(timer);
  $('calib-set').disabled = false;
  const avg = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : currentLean() ?? 0;
  settings = L.clampSettings({ ...settings, neutralTilt: avg });
  saveSettings();
  toast('Locked in!', 'hit');
  leaveCalibrate();
});

function resize() {
  renderer.resize();
  $('rotate').hidden = !(window.innerWidth > window.innerHeight * 1.1 && 'ontouchstart' in window);
}
window.addEventListener('resize', resize);
resize();

window.tracer = Object.freeze({
  snapshot: () => JSON.parse(JSON.stringify({
    state: app.state, mode: app.mode, flip: app.flip, turnSide: app.turnSide, world: app.world, place: app.place,
    turn: app.turn && { side: app.turn.side, tip: L.tipOf(app.turn), heading: app.turn.heading, touching: app.turn.touching, phase: app.turn.phase },
  })),
  toScreen: (x, y) => renderer.toScreen({ x, y }, app.flip),
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (let i = 0; i < speed; i++) update(speed > 1 ? 1 / 60 : dt);
  render();
  requestAnimationFrame(frame);
}

if (demo) startMatch('demo');
else if (!settings.tutorialSeen) openTutorial('menu');
else toMenu();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => { });
