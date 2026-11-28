/** Browser shell for Wiggle Bonk: screens, input, storage, best-of-five matches, game loop and juice. */
import * as L from './logic.js';
import { createRenderer, PALETTE } from './render.js';
import { createJuice } from './audio.js';
import * as T from './tilt.js';

const STORE_KEY = 'wiggle-bonk.settings.v1';
const LEGACY_STORE_KEY = 'tracer.settings.v2';
const GAME_STATES = new Set(['place', 'select', 'aim', 'ai', 'resolve']);
const BOARD_STATES = new Set([...GAME_STATES, 'paused', 'over', 'round']);
const SCREENS = { menu: 'menu', tutorial: 'tutorial', settings: 'settings', calibrate: 'calibrate', handoff: 'handoff', paused: 'pause', round: 'round', over: 'over' };
const RESOLVE_TIME = 1.35;
const AI_THINK = 0.75;
const DEMO_ROUND_PAUSE = 1.2;
const CONFETTI_PIECES = 36;
const DAILY_KEY = 'wiggle-bonk.daily.v1';
const FLASH_TIME = 1.1;

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const speed = demo ? clamp(Math.round(Number(params.get('speed')) || 1), 1, 500) : 1;
const seedParam = params.has('seed') && Number.isFinite(Number(params.get('seed'))) ? Number(params.get('seed')) >>> 0 : null;
const body = document.body;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function readStored() {
  try { return localStorage.getItem(STORE_KEY) ?? localStorage.getItem(LEGACY_STORE_KEY) ?? '{}'; } catch { return '{}'; }
}
function loadSettings() {
  try { return L.clampSettings(JSON.parse(readStored())); } catch { return L.clampSettings({}); }
}
function saveSettings() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch { }
}

let settings = loadSettings();
try { const stale = localStorage.getItem('wiggle-bonk.daily.v1'); if (stale) localStorage.setItem('wiggle-bonk.daily.v1', JSON.stringify(L.settleDaily(JSON.parse(stale)))); } catch { }
const juice = createJuice(() => settings);
const canvas = $('game');
const renderer = createRenderer(canvas);

const app = {
  state: 'boot', mode: 'ai', matches: 0, rand: L.rng(1), world: null, turn: null, plan: null, aiDelay: 0,
  turnSide: 'player', turnCount: 1, place: null, select: null, timer: 0, flip: false, particles: [], shake: 0, shakePeak: 0, t: 0,
  resumeState: null, keyboard: false, resolveText: '', handoffThen: null, calibReturn: 'menu', tutReturn: 'menu',
  match: L.newMatch(), matchSeed: 0, daily: null, ghosts: { player: null, enemy: null }, bonks: 0, flash: null, starting: false,
};
const keys = new Set();
const tilt = { motionUp: null, motionAt: 0, angleUp: null, gravitySign: typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function' ? -1 : 1, agreement: 0 };
const pads = { left: false, right: false };
const touchDevice = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
body.classList.toggle('touch', touchDevice);

const vsBots = () => app.mode === 'ai' || app.mode === 'daily';
const isHuman = (side) => app.mode === 'pvp' || (vsBots() && side === 'player');
const NAMES = { pvp: ['Player 1', 'Player 2'], demo: ['Bot A', 'Bot B'], ai: ['You', 'Bots'], daily: ['You', 'Bots'] };
const sideName = (side) => NAMES[app.mode][side === 'player' ? 0 : 1];
const difficultyFor = () => (app.mode === 'demo' ? 'medium' : app.mode === 'daily' ? L.DAILY.difficulty : settings.difficulty);
const boardSettings = () => (app.mode === 'daily' ? L.DAILY.board : settings);
const blipSymbol = (side) => (side === 'player' ? '#blip-mint' : '#blip-melon');

function setState(state) {
  app.state = state;
  body.dataset.state = state;
  for (const [name, id] of Object.entries(SCREENS)) $(id).hidden = state !== name;
  const inGame = BOARD_STATES.has(state);
  $('hud').hidden = !inGame || !app.world || ['place', 'round', 'over'].includes(state);
  $('hud').classList.toggle('flipped', app.flip);
  $('prompt').hidden = !GAME_STATES.has(state);
  $('placebar').hidden = state !== 'place';
  $('placehint').hidden = state !== 'place';
  $('prompt').querySelector('.promptrow').hidden = state === 'place';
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

function paintPips(id, wins) {
  [...$(id).children].forEach((pip, i) => pip.classList.toggle('won', i < wins));
}

function refreshScores() {
  if (!app.world) return;
  $('score-you').textContent = L.aliveIndices(app.world, 'player').length;
  $('score-them').textContent = L.aliveIndices(app.world, 'enemy').length;
  $('score-you-name').textContent = app.mode === 'pvp' ? 'P1' : sideName('player');
  $('score-them-name').textContent = app.mode === 'pvp' ? 'P2' : sideName('enemy');
  paintPips('pips-you', app.match.wins.player);
  paintPips('pips-them', app.match.wins.enemy);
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

function setPill(el, line) {
  if (!app.daily) { el.textContent = line; return; }
  const tag = document.createElement('b');
  tag.className = 'daily-tag';
  tag.textContent = shortDate(app.daily);
  el.replaceChildren(tag, document.createTextNode(` ${line}`));
}

function refreshPrompt() {
  const prompt = $('prompt');
  const text = $('prompt-text');
  prompt.classList.remove('hot', 'slow');
  const padsOn = app.state === 'aim' && usePads();
  $('tiltmeter').hidden = app.state !== 'aim' || padsOn;
  $('pad-left').hidden = !padsOn;
  $('pad-right').hidden = !padsOn;
  if (app.state === 'place') {
    const left = app.world.baseCount - app.place.bases.length;
    const who = app.mode === 'pvp' ? `${sideName(app.place.side)}, ` : '';
    const plant = app.daily ? `Plant ${left} more blip${left === 1 ? '' : 's'}` : `${who}${who ? 'tap' : 'Tap'} your patch: ${left} more blip${left === 1 ? '' : 's'}`;
    const line = left > 0 ? plant : `${who}${who ? 'ready' : 'Ready'} when you are!`;
    setPill($('place-text'), line);
    $('ready-btn').disabled = !L.validatePlacement(app.place.bases, app.place.side, app.world.baseR, app.world.baseCount).ok;
  } else if (app.state === 'select') {
    const ask = app.mode === 'pvp' ? `${sideName(app.turnSide)}: tap a blip to launch` : app.daily ? 'Your turn! Tap a blip' : 'Your turn! Tap a blip to launch';
    setPill(text, usePads() ? `${ask}. Steer with the ◀ ▶ pads` : ask);
  } else if (app.state === 'aim') {
    if (app.flash && app.flash.until > app.t) { text.textContent = app.flash.text; prompt.classList.add('slow'); }
    else if (app.turn && app.turn.touching >= 0 && settings.tapGuide) { text.textContent = 'TAP NOW!'; prompt.classList.add('hot'); }
    else if (hasTilt()) text.textContent = 'Tilt to steer. Tap the glow!';
    else if (usePads()) text.textContent = 'Tap when it glows!';
    else text.textContent = touchDevice ? 'Hold arrows. Tap the glow!' : '← → steer. Space taps!';
  } else if (app.state === 'resolve') {
    text.textContent = app.resolveText;
  } else if (app.state === 'ai') {
    text.textContent = app.mode === 'demo' ? `${sideName(app.turnSide)} is aiming…` : 'Bots are aiming… watch out!';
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
  delete body.dataset.score;
  app.match = L.newMatch();
  app.bonks = 0;
  closeDailyIfOpen();
  app.daily = mode === 'daily' ? L.dateKey(new Date()) : null;
  app.dailyScored = false;
  if (app.daily) {
    const begun = L.beginDaily(loadDaily(), app.daily);
    saveDaily(begun.store);
    app.dailyScored = begun.scored;
  }
  $('restart-btn').hidden = mode === 'daily';
  app.matchSeed = mode === 'daily' ? L.dailySeed(new Date()) : newSeed();
  startRound();
}

function startRound() {
  delete body.dataset.outcome;
  delete body.dataset.roundWinner;
  const round = L.roundNumber(app.match);
  const seed = L.roundSeed(app.matchSeed, round);
  app.rand = L.rng(seed ^ 0x9e3779b9);
  const { world, notes } = L.createWorld(seed, boardSettings());
  app.roundSeedValue = seed;
  app.pendingNotes = notes.filter((n) => !n.includes('gobblers'));
  const bare = { ...world, holes: [] };
  app.world = app.mode === 'pvp' ? L.withBases(bare, 'enemy', []) : bare;
  app.turnCount = 1;
  app.turn = null;
  app.particles = [];
  app.ghosts = { player: null, enemy: null };
  body.dataset.round = String(round);
  refreshScores();
  if (app.mode === 'demo') {
    app.world = L.withBases(app.world, 'player', L.randomBases(app.rand, 'player', world.baseCount, world.baseR));
    plantGobblers();
    beginSide(L.firstSide(round));
  } else beginPlacement('player');
}

function plantGobblers() {
  const { world, notes } = L.placeGobblers(app.world, app.roundSeedValue, boardSettings());
  app.world = world;
  const all = [...app.pendingNotes, ...notes];
  app.pendingNotes = [];
  if (all.length) setTimeout(() => toast(`${all.join(' ')} We adjusted it for you.`, 'note'), 200);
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
  const first = L.firstSide(L.roundNumber(app.match));
  if (app.mode !== 'pvp' || side === 'enemy') plantGobblers();
  if (app.mode === 'pvp' && side === 'player') handoff('enemy', 'Your turn to plant blips. No peeking, Player 1!', () => beginPlacement('enemy'));
  else if (app.mode === 'pvp') handoff(first, `Blips are planted. ${sideName(first)} goes first!`, () => beginSide(first));
  else beginSide(first);
}

function beginSide(side) {
  app.turnSide = side;
  app.turn = null;
  app.flip = app.mode === 'pvp' && side === 'enemy';
  if (isHuman(side)) {
    app.select = { side, cursor: L.aliveIndices(app.world, side)[0], showCursor: app.keyboard };
    setState('select');
  } else {
    app.plan = L.planAi(app.world, side, app.rand, difficultyFor());
    app.aiDelay = AI_THINK;
    setState('ai');
  }
}

function launch(index) {
  app.turn = L.startTurn(app.world, app.turnSide, index);
  app.flash = null;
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
  if (app.turn.slipped > slipsBefore && app.turn.phase === 'trace' && isHuman(app.turn.side)) { juice.sfx.miss(); app.flash = { text: 'Too slow!', until: app.t + FLASH_TIME }; refreshPrompt(); }
  if (app.turn.touching >= 0 && app.turn.touching !== before) { juice.sfx.ping(); refreshPrompt(); }
  else if (app.turn.touching < 0 && before >= 0) refreshPrompt();
  if (app.flash && app.flash.until <= app.t) { app.flash = null; refreshPrompt(); }
  juice.humSet(steer, app.turn.touching >= 0);
  if (app.turn.phase === 'done') resolve();
}

function humanTap() {
  if (L.tapArmed(app.turn)) doTap();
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
  if (outcome.kind === 'hit') return vsBots() && side === 'enemy' ? 'The bots bonked one of yours!' : `${who} bonked a blip!`;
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
  app.ghosts[side] = app.turn.points.map((p) => ({ x: p.x, y: p.y }));
  const victimIsViewer = vsBots() && side === 'enemy';
  app.resolveText = resolveLine(outcome, side);
  if (outcome.kind === 'hit') {
    if (side === 'player') app.bonks += 1;
    juice.sfx.hit();
    app.shake = reducedMotion() ? 0 : 1;
    app.shakePeak = app.shake;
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
  if (lost) { finishRound(lost); return; }
  const next = L.opponent(app.turnSide);
  app.turnCount += 1;
  app.turn = null;
  if (app.mode === 'pvp') handoff(next, `Your turn, ${sideName(next)}. Grab the phone!`, () => beginSide(next));
  else beginSide(next);
}

function paintTally(prefix) {
  $(`${prefix}-you-name`).textContent = sideName('player');
  $(`${prefix}-them-name`).textContent = sideName('enemy');
  $(`${prefix}-you`).textContent = String(app.match.wins.player);
  $(`${prefix}-them`).textContent = String(app.match.wins.enemy);
}

const matchLabel = () => (app.daily ? `Daily Board ${app.daily}` : 'Best of five');

function finishRound(lost) {
  const winner = L.opponent(lost);
  const round = L.roundNumber(app.match);
  app.match = L.recordRound(app.match, winner);
  app.turn = null;
  app.flip = false;
  body.dataset.roundWinner = winner;
  body.dataset.score = `${app.match.wins.player}-${app.match.wins.enemy}`;
  refreshScores();
  if (app.daily && app.dailyScored) saveDaily(L.updateDaily(loadDaily(), app.daily, { score: `${app.match.wins.player}-${app.match.wins.enemy}`, rounds: app.match.history.length, bonks: app.bonks }));
  if (app.match.winner) { finishMatch(); return; }
  const viewerWon = !vsBots() || winner === 'player';
  $('round-kicker').textContent = `Round ${round} of ${L.MATCH.rounds}`;
  $('round-title').textContent = vsBots() ? (winner === 'player' ? 'Round to you!' : 'Bots take this one!') : `Round to ${sideName(winner)}!`;
  $('round-text').textContent = `Bonked in ${app.turnCount} turn${app.turnCount === 1 ? '' : 's'}. First to ${L.MATCH.toWin} rounds wins!`;
  $('round-blip').querySelector('use').setAttribute('href', blipSymbol(winner));
  paintTally('round');
  if (viewerWon) juice.sfx.win(); else juice.sfx.lose();
  app.timer = DEMO_ROUND_PAUSE;
  setState('round');
}

function buildRain() {
  const rand = L.rng(2026);
  const colors = [PALETTE.sun, PALETTE.mint, PALETTE.melon, PALETTE.lilac, PALETTE.paper];
  $('rain').replaceChildren(...Array.from({ length: CONFETTI_PIECES }, (_, i) => {
    const piece = document.createElement('i');
    piece.style.cssText = `--x:${(rand() * 100).toFixed(1)}%;--y:${(4 + rand() * 88).toFixed(1)}%;--c:${colors[i % colors.length]};--d:${(2.4 + rand() * 2.2).toFixed(2)}s;--delay:${(-rand() * 4).toFixed(2)}s;--spin:${Math.round(360 + rand() * 540)}deg`;
    return piece;
  }));
}

function finishMatch() {
  const winner = app.match.winner;
  body.dataset.result = winner === 'player' ? 'win' : 'lose';
  const viewerWon = !vsBots() || winner === 'player';
  $('over-kicker').textContent = matchLabel();
  $('over-title').textContent = vsBots() ? (winner === 'player' ? 'You win the match!' : 'Bots win the match!') : `${sideName(winner)} wins the match!`;
  $('over-text').textContent = viewerWon ? 'What a bonkfest! One more?' : 'So close! Shake it off and go again.';
  $('over-blip').querySelector('use').setAttribute('href', blipSymbol(winner));
  paintTally('over');
  $('rain').hidden = !viewerWon;
  $('share-btn').hidden = !app.daily;
  $('share-text').hidden = true;
  if (app.daily) {
    const entry = { result: winner === 'player' ? 'win' : 'lose', score: `${app.match.wins.player}-${app.match.wins.enemy}`, rounds: app.match.history.length, bonks: app.bonks };
    if (app.dailyScored) saveDaily(L.closeDaily(loadDaily(), app.daily, entry));
    $('over-text').textContent = app.dailyScored ? `Scored! ${$('over-text').textContent}` : 'Practice round! Your first try today is the one that counts.';
    app.dailyScored = false;
  }
  if (viewerWon) juice.sfx.win(); else juice.sfx.lose();
  setState('over');
}

function handoff(side, text, then) {
  app.handoffThen = then;
  $('handoff-title').textContent = `Pass to ${sideName(side)}`;
  $('handoff-text').textContent = text;
  $('handoff-go').textContent = `I'm ${sideName(side)}, let's go`;
  $('handoff').classList.toggle('to-mint', side === 'player');
  $('handoff-blip').querySelector('use').setAttribute('href', blipSymbol(side));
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
  } else if (app.state === 'round' && app.mode === 'demo') {
    app.timer -= dt;
    if (app.timer <= 0) startRound();
  }
  if (app.state === 'calibrate') refreshLevel();
}

function currentGhost() {
  if (!['select', 'aim', 'ai'].includes(app.state)) return null;
  const points = app.ghosts[app.turnSide];
  if (!points) return null;
  return { points, side: app.turnSide, until: app.turn ? app.turn.travelled : null };
}

function render() {
  const showWorld = app.world && BOARD_STATES.has(app.state);
  renderer.draw({
    world: showWorld ? app.world : null,
    turn: showWorld ? app.turn : null,
    flip: app.flip,
    t: app.t,
    shake: app.shake,
    calm: reducedMotion(),
    particles: app.particles,
    place: app.state === 'place' ? app.place : null,
    select: app.state === 'select' ? app.select : null,
    ghost: showWorld ? currentGhost() : null,
    hideSide: app.mode === 'pvp' && app.place ? L.opponent(app.place.side) : null,
    tapLabel: app.state === 'aim',
    tapGuide: settings.tapGuide,
  });
  if (app.state === 'aim') $('tiltknob').style.transform = `translateX(${steerInput() * 62}px)`;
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
  } else if (app.state === 'aim') humanTap();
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

const canvasPointers = new Set();
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const extra = app.state === 'aim' && canvasPointers.size > 0;
  canvasPointers.add(e.pointerId);
  if (extra) return;
  onPress(renderer.toWorld(e.clientX, e.clientY, app.flip), e.pointerId);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => canvasPointers.delete(e.pointerId));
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
    else if (app.state === 'aim') humanTap();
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
  try { await screen.orientation?.lock?.('portrait'); } catch { }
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
$('again-btn').addEventListener('click', () => startMatch(app.mode));
$('menu-btn').addEventListener('click', toMenu);
$('next-round').addEventListener('click', startRound);
$('round-menu').addEventListener('click', toMenu);
$('handoff-go').addEventListener('click', () => { const then = app.handoffThen; app.handoffThen = null; then?.(); });
$('shuffle-btn').addEventListener('click', () => {
  app.place.bases = L.randomBases(L.rng((Date.now() ^ (app.t * 1e6)) >>> 0), app.place.side, app.world.baseCount, app.world.baseR);
  juice.sfx.place();
  refreshPrompt();
});
$('clear-btn').addEventListener('click', () => { app.place.bases = []; refreshPrompt(); });
$('ready-btn').addEventListener('click', finishPlacement);

function loadDaily() {
  try { const v = JSON.parse(localStorage.getItem(DAILY_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function saveDaily(store) {
  try { localStorage.setItem(DAILY_KEY, JSON.stringify(store)); } catch { }
}

async function shareDaily() {
  const entry = loadDaily()[app.daily];
  if (!entry || entry.status === 'playing') return;
  const line = L.dailyShare(app.daily, entry);
  let copied = false;
  try { await navigator.clipboard.writeText(line); copied = true; } catch { }
  if (!copied) {
    const area = document.createElement('textarea');
    area.value = line;
    document.body.append(area);
    area.select();
    try { copied = document.execCommand('copy'); } catch { }
    area.remove();
  }
  $('share-text').textContent = line;
  $('share-text').hidden = false;
  toast(copied ? 'Copied! Go brag.' : 'Here it is to copy!', 'note');
}
$('share-btn').addEventListener('click', shareDaily);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(key) {
  const [, m, d] = key.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

function closeDailyIfOpen() {
  if (!app.daily || !app.dailyScored) return;
  saveDaily(L.closeDaily(loadDaily(), app.daily));
  app.dailyScored = false;
}

function toMenu() {
  closeDailyIfOpen();
  juice.humStop();
  app.world = null;
  app.turn = null;
  app.flip = false;
  $('diff-chip').textContent = settings.difficulty[0].toUpperCase() + settings.difficulty.slice(1);
  const today = L.dateKey(new Date());
  const done = loadDaily()[today];
  $('daily-chip').textContent = !done ? shortDate(today) : done.status === 'playing' ? 'In play' : `${done.result === 'win' ? 'Won' : 'Lost'} ${done.score}`;
  setState('menu');
}

async function play(mode) {
  if (app.starting || app.state !== 'menu') return;
  app.starting = true;
  try {
    await ensureMotion();
    if (app.state === 'menu') startMatch(mode);
  } finally {
    app.starting = false;
  }
}
for (const [id, mode] of [['play-ai', 'ai'], ['play-pvp', 'pvp'], ['play-daily', 'daily']]) $(id).addEventListener('click', () => play(mode));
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
const TOGGLES = ['tapGuide', 'sound', 'vibration'];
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
  for (const name of TOGGLES) form.elements[name].checked = settings[name];
  const { notes } = L.createWorld(20261128, settings);
  $('fit-note').hidden = notes.length === 0;
  $('fit-note').textContent = `Heads up: ${notes.join(' ')} We'll adjust automatically.`;
}

function readSettingsForm() {
  const raw = { ...settings };
  for (const name of Object.keys(L.SETTINGS_SPEC)) raw[name] = form.elements[name].value;
  raw.difficulty = form.elements.difficulty.value;
  for (const name of TOGGLES) raw[name] = form.elements[name].checked;
  settings = L.clampSettings(raw);
  saveSettings();
  paintSettings();
}

form.addEventListener('input', readSettingsForm);
form.addEventListener('change', readSettingsForm);
form.addEventListener('submit', (e) => e.preventDefault());

function settingsScrolled() {
  const el = $('settings');
  el.classList.toggle('at-end', el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
}
$('settings').addEventListener('scroll', settingsScrolled, { passive: true });

function openSettings() {
  paintSettings();
  setState('settings');
  $('settings').scrollTop = 0;
  settingsScrolled();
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
  if (app.state !== 'calibrate') return;
  if (!hasTilt()) { leaveCalibrate(); return; }
  const samples = [];
  const take = () => { const lean = currentLean(); if (lean !== null) samples.push(lean); };
  const timer = setInterval(take, 40);
  $('calib-set').disabled = true;
  $('calib-skip').disabled = true;
  await new Promise((r) => setTimeout(r, 600));
  clearInterval(timer);
  $('calib-set').disabled = false;
  $('calib-skip').disabled = false;
  if (app.state !== 'calibrate') return;
  const avg = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : currentLean() ?? 0;
  settings = L.clampSettings({ ...settings, neutralTilt: avg });
  saveSettings();
  toast('Locked in!', 'hit');
  leaveCalibrate();
});

function resize() {
  renderer.resize();
  if (app.state === 'settings') settingsScrolled();
  $('rotate').hidden = !(window.innerWidth > window.innerHeight * 1.1 && 'ontouchstart' in window);
}
window.addEventListener('resize', resize);
resize();
buildRain();

window.wiggleBonk = Object.freeze({
  snapshot: () => JSON.parse(JSON.stringify({
    state: app.state, mode: app.mode, flip: app.flip, turnSide: app.turnSide, world: app.world, place: app.place,
    match: app.match, daily: app.daily, ghost: currentGhost() && { side: app.turnSide, length: L.pathLength(app.ghosts[app.turnSide]) },
    shake: app.shake, shakePeak: app.shakePeak, matches: app.matches, bonks: app.bonks, armed: L.tapArmed(app.turn),
    turn: app.turn && { side: app.turn.side, tip: L.tipOf(app.turn), heading: app.turn.heading, touching: app.turn.touching, phase: app.turn.phase, travelled: app.turn.travelled },
  })),
  drawn: () => JSON.parse(JSON.stringify(renderer.stats)),
  toScreen: (x, y) => renderer.toScreen({ x, y }, app.flip),
  toWorld: (x, y) => renderer.toWorld(x, y, app.flip),
  view: () => ({ ox: renderer.view.ox, oy: renderer.view.oy, scale: renderer.view.scale, cw: renderer.view.cw, ch: renderer.view.ch }),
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

const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && secure) navigator.serviceWorker.register('./sw.js').catch(() => { });
