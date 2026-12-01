/** Browser shell for Wiggle Bonk: screens, Back and history, input, storage, setup, matches, puzzles, wardrobe, game loop and juice. */
import * as L from './logic.js';
import * as R from './rules.js';
import * as C from './campaign.js';
import * as Wd from './wardrobe.js';
import { createRenderer, PALETTE, drawBlipPreview, drawPowerPreview } from './render.js';
import { createJuice } from './audio.js';
import * as T from './tilt.js';

const STORE = {
  settings: 'wiggle-bonk.settings.v1', legacy: 'tracer.settings.v2', daily: 'wiggle-bonk.daily.v1',
  setup: 'wiggle-bonk.setup.v2', legacySetup: 'wiggle-bonk.setup.v1', campaign: 'wiggle-bonk.campaign.v1', stats: 'wiggle-bonk.stats.v1',
  run: 'wiggle-bonk.run.v1', legacyRun: 'wiggle-bonk.dailyrun.v1', session: 'wiggle-bonk.session',
};
const GAME_STATES = new Set(['place', 'arm', 'select', 'aim', 'ai', 'resolve']);
const PAUSABLE = new Set([...GAME_STATES, 'round', 'handoff']);
const MATCH_STATES = new Set([...PAUSABLE, 'paused']);
const BOARD_STATES = new Set([...GAME_STATES, 'paused', 'over', 'round', 'levelover']);
const SCREENS = {
  menu: 'menu', help: 'help', tutorial: 'tutorial', settings: 'settings', calibrate: 'calibrate', setup: 'setup', campaign: 'campaign', wardrobe: 'wardrobe',
  handoff: 'handoff', paused: 'pause', round: 'round', over: 'over', levelover: 'levelover',
};
const RESOLVE_TIME = 1.35;
const KO_FADE = 1.1;
const AI_THINK = 0.75;
const DEMO_ROUND_PAUSE = 1.2;
const CONFETTI_PIECES = 36;
const FLASH_TIME = 1.1;
const STEER_HINT = 4;
const NEAR_GOBBLER = 16;
const TAP_GUARD = 0.35;
const AI_STEP = 1 / 60;
const SETUP_TITLES = { ai: 'Play the Bots', pvp: 'Play with Friend', daily: 'Daily Board' };
const PRESET_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard', custom: 'Custom' };
const THEME_NOTES = {
  meadow: 'Classic grass. No surprises.',
  ice: 'Slippery! Turns keep going.',
  windy: 'A breeze pushes you sideways.',
};
const POWER_FLASH = { shield: 'Shield up!', split: 'Split shot!', freeze: 'Freeze!', dodge: 'Dodge! Hide it after this shot' };

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const params = new URLSearchParams(location.search);
const demo = params.has('demo');
const speed = demo ? clamp(Math.round(Number(params.get('speed')) || 1), 1, 500) : 1;
const seedParam = params.has('seed') && Number.isFinite(Number(params.get('seed'))) ? Number(params.get('seed')) >>> 0 : null;
const body = document.body;
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
const IDLE_HINT = 4;
const now = () => performance.now() / 1000;

function readJSON(key) {
  try { const raw = localStorage.getItem(key); return raw === null ? null : JSON.parse(raw); } catch { return null; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { }
}

const storedSettings = readJSON(STORE.settings) ?? readJSON(STORE.legacy) ?? {};
let settings = L.clampSettings(L.migrateSettings(storedSettings));
const motionCalm = () => settings.reduceMotion ?? systemMotion.matches;
function saveSettings() {
  writeJSON(STORE.settings, settings);
  applyLook();
}
const setupStore = R.migrateSetups(readJSON(STORE.setup), readJSON(STORE.legacySetup), storedSettings);
const setups = { ai: R.draftFor(setupStore.ai), pvp: R.draftFor(setupStore.pvp) };
const saveSetups = () => writeJSON(STORE.setup, setupStore);
const loadProgress = () => C.clampProgress(readJSON(STORE.campaign));
const loadStats = () => ({ ...Wd.clampStats(readJSON(STORE.stats)), stars: C.totalStars(loadProgress()) });
const loadDaily = () => { const v = readJSON(STORE.daily); return v && typeof v === 'object' ? v : {}; };
const saveDaily = (store) => writeJSON(STORE.daily, store);
const sessionId = `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
function migrateRun() {
  const legacy = readJSON(STORE.legacyRun);
  if (readJSON(STORE.run) || !legacy) return;
  writeJSON(STORE.run, { mode: 'daily', ...legacy });
  try { localStorage.removeItem(STORE.legacyRun); } catch { }
}
if (!demo) migrateRun();
const bootRun = readJSON(STORE.run);
const bootAction = demo ? 'none' : L.runAction(bootRun, { now: Date.now(), me: sessionId, today: L.dateKey(new Date()) });
const bootDaily = bootRun && (bootRun.mode ?? 'daily') === 'daily';
if (bootAction === 'invalid') { try { localStorage.removeItem(STORE.run); } catch { } }
if (bootAction === 'expire') { saveDaily(L.closeDaily(loadDaily(), bootRun.date)); try { localStorage.removeItem(STORE.run); } catch { } }
saveDaily(L.settleDailyExcept(loadDaily(), bootDaily && (bootAction === 'resume' || bootAction === 'busy') ? bootRun.date : null));

const juice = createJuice(() => settings);
const canvas = $('game');
const renderer = createRenderer(canvas, params.has('dpr') ? { maxDpr: clamp(Number(params.get('dpr')) || 2, 1, 3) } : {});

/** Applies the motion and colour settings to the page and the renderer. */
function applyLook() {
  body.dataset.motion = motionCalm() ? 'reduce' : 'full';
  body.dataset.palette = settings.palette;
  renderer.setPalette(settings.palette);
  outfitCache = null;
  app.drawn = null;
  wake();
}
systemMotion.addEventListener?.('change', applyLook);

const app = {
  state: 'boot', mode: 'ai', matches: 0, rand: L.rng(1), world: null, turn: null, plan: null, aiDelay: 0, setup: R.DEFAULT_SETUP,
  turnSide: 'player', turnCount: 1, place: null, select: null, timer: 0, flip: false, particles: [], shake: 0, shakePeak: 0, t: 0,
  resumeState: null, keyboard: false, resolveText: '', handoffThen: null, calibReturn: 'menu', freshMatch: false,
  match: L.newMatch(), matchSeed: 0, daily: null, dailyScored: false, dailyBegun: false, bonks: 0, flash: null, starting: false,
  runId: null, runClaimed: false, claimedAt: 0, runDetached: false, turnId: 0, vt: 0, drawn: null, lastInput: 0, warned: new Set(), nearCues: 0, runLost: false, bonkLog: [], roundBonks: 0, guidedThen: null,
  setupMode: 'ai', setupDraft: R.DEFAULT_SETUP, setupDate: new Date(), level: 0, shots: 0, ramp: { dir: 0, held: 0, steer: 0 }, steerHintUntil: 0, guideSteered: false, placedRound: false,
};
const keys = new Set();
let last = performance.now();
let running = false;
const tilt = { motionUp: null, motionAt: 0, angleUp: null, gravitySign: typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function' ? -1 : 1, agreement: 0 };
const fieldTouches = new Map();
const touchDevice = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
body.classList.toggle('touch', touchDevice);

const vsBots = () => R.BOT_MODES.has(app.mode) && app.mode !== 'demo';
const puzzleMode = () => app.mode === 'campaign' || app.mode === 'guided';
const levelList = () => (app.mode === 'guided' ? C.GUIDED : C.LEVELS);
const isHuman = (side) => app.mode === 'pvp' || ((vsBots() || puzzleMode()) && side === 'player');
const NAMES = { pvp: ['Player 1', 'Player 2'], demo: ['Bot A', 'Bot B'], ai: ['You', 'Bots'], daily: ['You', 'Bots'], campaign: ['You', 'Blips'], guided: ['You', 'Blips'] };
const sideName = (side) => NAMES[app.mode][side === 'player' ? 0 : 1];
const today = () => L.dateKey(new Date());

let historyArmed = false;
function syncHistory() {
  if (demo) return;
  const want = !R.NO_BACK.has(app.state);
  if (want && !historyArmed) { history.pushState({ wiggleBonk: true }, ''); historyArmed = true; }
}
window.addEventListener('popstate', () => {
  historyArmed = false;
  if (R.NO_BACK.has(app.state)) { history.back(); return; }
  goBack();
  syncHistory();
});

function setState(state) {
  app.state = state;
  app.lastInput = now();
  syncBoard();
  wake();
  body.dataset.state = state;
  for (const [name, id] of Object.entries(SCREENS)) $(id).hidden = state !== name;
  const inGame = BOARD_STATES.has(state);
  $('hud').hidden = !inGame || !app.world || ['place', 'paused', 'round', 'over', 'levelover'].includes(state);
  $('hud').classList.toggle('flipped', app.flip);
  $('prompt').hidden = !GAME_STATES.has(state);
  $('placebar').hidden = state !== 'place';
  $('armbar').hidden = state !== 'arm';
  $('placehint').hidden = state !== 'place';
  $('prompt').querySelector('.promptrow').hidden = state === 'place';
  if (state !== 'aim') fieldTouches.clear();
  if (state === 'aim') dismissNote();
  if (state === 'menu') paintAvatars($('menu'));
  refreshPrompt();
  syncHistory();
}

const TOAST_MS = { note: 2200, default: 900 };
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

/** Hides a lingering note once the player launches, so it never sits over the field during a shot. */
function dismissNote() {
  const el = $('toast');
  if (el.classList.contains('note')) { clearTimeout(toastTimer); el.classList.remove('show'); }
}

function paintPips(id, wins, total) {
  const el = $(id);
  if (el.children.length !== total) el.replaceChildren(...Array.from({ length: total }, () => document.createElement('i')));
  [...el.children].forEach((pip, i) => pip.classList.toggle('won', i < wins));
}

function refreshScores() {
  if (!app.world) return;
  if (puzzleMode()) {
    const level = levelList()[app.level];
    $('score-you').textContent = String(level.shots - app.shots);
    $('score-them').textContent = L.aliveIndices(app.world, 'enemy').length;
    $('score-you-name').textContent = 'Shots left';
    $('score-them-name').textContent = 'Blips left';
    paintPips('pips-you', 0, 0);
    paintPips('pips-them', 0, 0);
    return;
  }
  $('score-you').textContent = L.aliveIndices(app.world, 'player').length;
  $('score-them').textContent = L.aliveIndices(app.world, 'enemy').length;
  $('score-you-name').textContent = app.mode === 'pvp' ? 'P1' : sideName('player');
  $('score-them-name').textContent = app.mode === 'pvp' ? 'P2' : sideName('enemy');
  paintPips('pips-you', app.match.wins.player, app.match.toWin);
  paintPips('pips-them', app.match.wins.enemy, app.match.toWin);
}

const hasTilt = () => tilt.motionUp !== null || tilt.angleUp !== null;
const tiltSteering = () => settings.tiltSteer && hasTilt();
const playMode = () => (tiltSteering() ? 'tilt' : 'touch');
const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;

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

function bonkLabel() {
  const armed = L.tapArmed(app.turn);
  if (app.flash && app.flash.until > app.t && !(app.turn && L.tapTarget(app.turn) >= 0)) return { text: app.flash.text, cls: 'slow', armed };
  if (!armed) return tiltSteering() ? { text: 'Tilt to steer', cls: '', armed } : { text: touchDevice ? 'Hold a side to steer' : 'Steer', keys: !touchDevice, cls: '', armed };
  if (tiltSteering() && !(L.tapTarget(app.turn) >= 0 && settings.tapGuide)) return { text: 'Tap anywhere!', cls: '', armed };
  if (L.tapTarget(app.turn) >= 0 && settings.tapGuide) return { text: 'BONK NOW!', cls: 'hot', armed };
  return { text: 'BONK!', cls: '', armed };
}

function refreshBonk() {
  const btn = $('bonk-btn');
  const { text, keys, cls, armed } = bonkLabel();
  const label = `${keys ? 'keys:' : ''}${text}`;
  if (btn.dataset.label !== label) {
    btn.dataset.label = label;
    if (keys) btn.innerHTML = `<svg class="glyph" aria-hidden="true"><use href="#i-left"/></svg><svg class="glyph" aria-hidden="true"><use href="#i-right"/></svg>${text}`;
    else btn.textContent = text;
  }
  const className = `bonk-btn${cls ? ` ${cls}` : ''}`;
  if (btn.className !== className) btn.className = className;
  if (btn.getAttribute('aria-disabled') !== String(!armed)) btn.setAttribute('aria-disabled', String(!armed));
}

/** The warm-up's step counter and the goal for the current moment of the step. */
function refreshGoal() {
  const show = app.mode === 'guided' && ['select', 'aim', 'resolve'].includes(app.state);
  $('goal').hidden = !show;
  if (!show) return;
  const level = C.GUIDED[app.level];
  $('goal-step').textContent = `Step ${app.level + 1} of ${C.GUIDED.length}`;
  const moment = { launched: app.state !== 'select', steered: app.guideSteered, glowing: app.turn ? L.tapTarget(app.turn) >= 0 : false };
  $('goal-text').textContent = C.guidedPrompt(level, playMode(), moment);
  $('goal-calib').hidden = !(app.level === 0 && app.state === 'select' && tiltSteering() && R.settingOption('calibrate', settings).enabled);
}

function refreshPrompt() {
  refreshGoal();
  const text = $('prompt-text');
  const aiming = app.state === 'aim';
  $('prompt').classList.remove('hot', 'slow');
  $('tiltmeter').hidden = !aiming || !tiltSteering();
  $('bonk-btn').hidden = !aiming;
  text.hidden = aiming;
  if (aiming) refreshBonk();
  if (app.state === 'place') {
    const left = app.world.baseCount - app.place.bases.length;
    const who = app.mode === 'pvp' ? `${sideName(app.place.side)}, ` : '';
    const plant = app.daily ? `Plant ${left} more blip${left === 1 ? '' : 's'}` : `${who}${who ? 'tap' : 'Tap'} your patch for ${left} more blip${left === 1 ? '' : 's'}`;
    const line = left > 0 ? plant : `${who}${who ? 'ready' : 'Ready'} when you are!`;
    setPill($('place-text'), line);
    $('ready-btn').disabled = !L.validatePlacement(app.place.bases, app.place.side, app.world.baseR, app.world.baseCount).ok;
  } else if (app.state === 'select') {
    const ask = app.mode === 'pvp' ? `${sideName(app.turnSide)}, tap a blip to launch` : app.daily ? 'Your turn! Tap a blip' : 'Your turn! Tap a blip to launch';
    setPill(text, ask);
  } else if (app.state === 'arm') {
    const who = app.mode === 'pvp' ? `${sideName(app.arm.side)}, ` : '';
    setPill(text, app.arm.index === null ? `${who}pick a blip to hide your Dodge` : !app.arm.dir ? `${who}choose which way it hops` : 'Press Confirm to hide it');
  } else if (app.state === 'resolve') {
    text.textContent = app.resolveText;
  } else if (app.state === 'ai') {
    if (app.flash && app.flash.until > app.t) text.textContent = app.flash.text;
    else text.textContent = app.mode === 'demo' ? `${sideName(app.turnSide)} is aiming…` : 'Bots are aiming… watch out!';
  }
}

function newSeed() {
  app.matches += 1;
  return seedParam !== null ? (seedParam + app.matches - 1) >>> 0 : (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;
}

function resetMatchView() {
  delete body.dataset.result;
  delete body.dataset.score;
  delete body.dataset.outcome;
  delete body.dataset.roundWinner;
  app.particles = [];
  app.flash = null;
}

const QUIT = { menu: ['#i-home', 'Back to menu'], puzzles: ['#i-back', 'Back to puzzles'] };
function setQuit(kind) {
  const [icon, label] = QUIT[kind];
  const btn = $('quit-btn');
  btn.setAttribute('aria-label', label);
  btn.title = label;
  btn.querySelector('use').setAttribute('href', icon);
}

function startMatch(mode, dailyDate = new Date()) {
  closeRunIfOpen();
  app.runLost = false;
  app.runDetached = false;
  app.runClaimed = false;
  app.runId = `${sessionId}-${Date.now().toString(36)}`;
  app.bonkLog = [];
  app.roundBonks = 0;
  app.mode = mode;
  body.dataset.mode = mode;
  resetMatchView();
  app.setup = R.effectiveSetup(mode, mode === 'pvp' || mode === 'ai' ? setups[mode] : null, mode === 'daily' ? R.dailySetup(dailyDate) : null);
  app.match = L.newMatch(app.setup.rounds);
  app.bonks = 0;
  app.daily = mode === 'daily' ? L.dateKey(dailyDate) : null;
  app.dailyScored = false;
  app.dailyBegun = false;
  $('restart-btn').hidden = mode === 'daily';
  setQuit('menu');
  app.matchSeed = mode === 'daily' ? L.dailySeed(dailyDate) : newSeed();
  startRound();
}

const boardNow = () => R.boardFor(app.setup);

function startRound() {
  delete body.dataset.outcome;
  delete body.dataset.roundWinner;
  const round = L.roundNumber(app.match);
  const seed = L.roundSeed(app.matchSeed, round);
  app.rand = L.rng(seed ^ 0x9e3779b9);
  const { world, notes } = L.createWorld(seed, boardNow());
  app.roundSeedValue = seed;
  app.pendingNotes = notes.filter((n) => !n.includes('gobblers'));
  const bare = { ...world, holes: [] };
  app.world = app.mode === 'pvp' ? L.withBases(bare, 'enemy', []) : bare;
  app.turnCount = 1;
  app.turn = null;
  app.particles = [];
  app.placedRound = false;
  body.dataset.round = String(round);
  refreshScores();
  if (app.mode === 'demo') {
    app.freshMatch = false;
    app.world = L.withBases(app.world, 'player', L.randomBases(app.rand, 'player', world.baseCount, world.baseR));
    plantGobblers();
    beginSide(L.openerFor(app.match, app.matchSeed));
  } else {
    app.freshMatch = round === 1;
    beginPlacement('player');
  }
}

function themeNote(world) {
  if (world.theme === 'ice') return 'Ice board! Your comet slides.';
  if (world.theme === 'windy') return `Windy! The breeze blows ${world.wind > 0 ? 'right' : 'left'}.`;
  return null;
}

function plantGobblers() {
  const { world, notes } = L.placeGobblers(app.world, app.roundSeedValue, boardNow());
  app.world = L.stockPowers(world, app.roundSeedValue);
  const all = [...app.pendingNotes, ...notes];
  app.pendingNotes = [];
  const theme = themeNote(app.world);
  const line = [all.length ? `${all.join(' ')} We adjusted it for you.` : '', theme ?? ''].filter(Boolean).join(' ');
  if (line && app.mode !== 'demo') setTimeout(() => toast(line, 'note'), 200);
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
  app.freshMatch = false;
  if (app.daily && !app.dailyBegun) {
    const begun = L.beginDaily(loadDaily(), app.daily);
    saveDaily(begun.store);
    app.dailyScored = begun.scored;
    app.dailyBegun = true;
  }
  if (app.mode !== 'pvp' || side === 'enemy') app.placedRound = true;
  refreshScores();
  const first = L.openerFor(app.match, app.matchSeed);
  if (app.mode !== 'pvp' || side === 'enemy') plantGobblers();
  if (app.mode === 'pvp' && side === 'player') handoff('enemy', 'Plant your blips. No peeking!', () => beginPlacement('enemy'));
  else if (app.mode === 'pvp') handoff(first, 'All planted. You go first!', () => beginSide(first));
  else beginSide(first);
  saveRun();
}

/** True when side has a dodge to arm; bots arm theirs at once and report false. */
function needsArming(side) {
  if (!app.world.dodgeOwed?.[side] || !L.aliveIndices(app.world, side).length) return false;
  if (isHuman(side)) return true;
  const pick = L.botDodge(app.world, side);
  app.world = L.armDodge(app.world, side, pick.index, pick.dir);
  return false;
}

/** Lets a human hide their dodge on one of their blips, then continues. */
function beginArm(side, then) {
  app.arm = { side, then, index: null, dir: 0 };
  app.select = { side, cursor: L.aliveIndices(app.world, side)[0], showCursor: app.keyboard };
  setState('arm');
  paintArm();
}

/** World hop direction for a direction on screen, which a flipped board mirrors. */
const worldDir = (screenDir) => (app.flip ? -screenDir : screenDir);

function paintArm() {
  if (!app.arm) return;
  const screenDir = worldDir(app.arm.dir);
  $('arm-left').setAttribute('aria-pressed', String(app.arm.index !== null && screenDir === -1));
  $('arm-right').setAttribute('aria-pressed', String(app.arm.index !== null && screenDir === 1));
  for (const id of ['arm-left', 'arm-right']) $(id).disabled = app.arm.index === null;
  $('arm-confirm').disabled = app.arm.index === null || !app.arm.dir;
  refreshPrompt();
  wake();
}

function pickArmBlip(index) {
  app.arm.index = index;
  app.select.cursor = index;
  app.select.showCursor = true;
  juice.sfx.click();
  paintArm();
}

function pickArmDir(screenDir) {
  if (!app.arm || app.arm.index === null) return;
  app.arm.dir = worldDir(screenDir);
  paintArm();
}

function confirmArm() {
  if (!app.arm || app.arm.index === null || !app.arm.dir) return;
  const { side, then, index, dir } = app.arm;
  app.world = L.armDodge(app.world, side, index, dir);
  app.arm = null;
  app.select = null;
  juice.sfx.place();
  toast('Dodge hidden!', 'nope');
  then();
}

/** Sides whose armed dodge the board may show: only the player holding the screen sees their own. */
function dodgeSides() {
  if (app.mode === 'demo') return [];
  if (puzzleMode()) return ['player', 'enemy'];
  if (app.mode !== 'pvp') return ['player'];
  return ['arm', 'select', 'aim', 'resolve'].includes(app.state) ? [app.turnSide] : [];
}

function beginSide(side) {
  app.turnSide = side;
  app.turn = null;
  app.flip = app.mode === 'pvp' && side === 'enemy';
  if (needsArming(side)) { beginArm(side, () => beginSide(side)); return; }
  if (isHuman(side)) {
    app.select = { side, cursor: L.aliveIndices(app.world, side)[0], showCursor: app.keyboard };
    setState('select');
  } else {
    app.plan = L.planAi(app.world, side, L.rng(L.turnSeed(app.roundSeedValue, app.turnCount)), app.setup.difficulty);
    app.aiAcc = 0;
    app.aiDelay = AI_THINK;
    setState('ai');
  }
}

function launch(index) {
  app.turn = L.startTurn(app.world, app.turnSide, index);
  app.turnId += 1;
  app.flash = null;
  app.select = null;
  juice.sfx.launch();
  juice.humStart();
  setState(isHuman(app.turnSide) ? 'aim' : 'ai');
  app.steerHintUntil = isHuman(app.turnSide) && app.mode === 'guided' ? app.t + STEER_HINT : 0;
  app.guideSteered = false;
  app.warned = new Set();
  if (isHuman(app.turnSide)) saveRun(true);
}

function touchSteer() {
  let left = false;
  let right = false;
  for (const side of fieldTouches.values()) { if (side < 0) left = true; else right = true; }
  return (right ? 1 : 0) - (left ? 1 : 0);
}

function steerInput() {
  const k = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  if (k) return k;
  if (fieldTouches.size) return app.ramp.steer;
  if (!settings.tiltSteer) return 0;
  const lean = currentLean();
  return lean === null ? 0 : T.steerFromLean(lean, settings.neutralTilt, settings.tiltSensitivity);
}

function flash(text) {
  app.flash = { text, until: app.t + FLASH_TIME };
  refreshPrompt();
}

function advanceTrace(dt, steer) {
  const before = { touching: L.tapTarget(app.turn), slipped: app.turn.slipped, taken: app.turn.taken.length, pops: app.turn.pops, dodged: app.turn.dodged };
  app.turn = L.stepTrace(app.world, app.turn, dt, steer);
  const human = isHuman(app.turn.side);
  if (app.turn.dodged && !before.dodged) {
    app.world = L.liveWorld(app.world, app.turn);
    puff(app.turn.dodged.from);
    juice.sfx.pop();
    toast('Nope!', 'nope');
    flash(human ? 'It dodged you!' : 'Your blip dodged!');
  }
  if (app.turn.taken.length > before.taken) {
    const kind = app.world.powers[app.turn.taken.at(-1)].kind;
    juice.sfx.power();
    flash(human ? POWER_FLASH[kind] : `${sideName(app.turn.side)} grabbed a ${kind}!`);
  }
  if (app.turn.pops > before.pops) { juice.sfx.pop(); flash(human ? 'Shield saved you!' : 'A shield saved them!'); }
  if (app.turn.slipped > before.slipped && app.turn.phase === 'trace' && human) { juice.sfx.miss(); flash('Too slow!'); }
  if (human && app.turn.phase === 'trace') warnNearGobblers();
  if (human && steer !== 0 && app.mode === 'guided') {
    app.steerHintUntil = Math.min(app.steerHintUntil, app.t + 0.4);
    if (!app.guideSteered) { app.guideSteered = true; refreshGoal(); }
  }
  const touching = L.tapTarget(app.turn);
  if (touching >= 0 && touching !== before.touching) { juice.sfx.ping(); refreshPrompt(); }
  else if (touching < 0 && before.touching >= 0) refreshPrompt();
  if (app.flash && app.flash.until <= app.t) { app.flash = null; refreshPrompt(); }
  juice.humSet(steer, touching >= 0);
  if (app.turn.phase === 'done') resolve();
}

/** A gentle sound and buzz the first time a human comet comes close to each gobbler in a shot. */
function warnNearGobblers() {
  for (const i of L.nearGobblers(app.world, app.turn, NEAR_GOBBLER)) {
    if (app.warned.has(i)) continue;
    app.warned.add(i);
    juice.sfx.near();
    app.nearCues = (app.nearCues ?? 0) + 1;
  }
}

function humanTap() {
  if (app.state === 'aim' && L.tapArmed(app.turn)) doTap();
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

function knockOut(side, indices) {
  for (const i of indices) {
    const b = app.world.bases[side][i];
    app.particles.push({ kind: 'ko', side, x: b.x, y: b.y, r: b.r, vx: 0, vy: 0, rot: 0, vr: 0, size: b.r, life: KO_FADE, max: KO_FADE, float: true });
  }
}

function resolveLine(outcome, side) {
  const who = sideName(side);
  if (outcome.kind === 'hit') return vsBots() && side === 'enemy' ? 'The bots bonked one of yours!' : puzzleMode() ? 'Bonked a blip!' : `${who} bonked a blip!`;
  if (outcome.cause === 'hole') return 'A gobbler ate the comet';
  if (outcome.cause === 'edge' && app.turn.slipped > 0) return 'Too slow! Bonk while the blip glows';
  if (outcome.cause === 'edge') return 'The comet flew off the edge';
  return 'Bonked too soon. No blip under the comet';
}

function resolve() {
  const { outcome, side } = app.turn;
  juice.humStop();
  app.world = L.settleTurn(app.world, app.turn);
  if (puzzleMode()) app.shots += 1;
  const slow = outcome.kind === 'miss' && outcome.cause === 'edge' && app.turn.slipped > 0;
  body.dataset.outcome = outcome.kind === 'hit' ? 'hit' : slow ? 'slow' : outcome.cause;
  body.dataset.turnSide = side;
  const victimIsViewer = vsBots() && side === 'enemy';
  app.resolveText = resolveLine(outcome, side);
  if (outcome.kind === 'hit') {
    if (side === 'player') { app.bonks += outcome.indices.length; app.roundBonks += outcome.indices.length; }
    juice.sfx.hit();
    app.shake = motionCalm() ? 0 : 1;
    app.shakePeak = app.shake;
    knockOut(L.opponent(side), outcome.indices);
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
  saveRun(false, true);
}

function advance() {
  app.turn = null;
  if (puzzleMode()) {
    const level = levelList()[app.level];
    if (L.aliveIndices(app.world, 'enemy').length === 0) finishLevel(true);
    else if (app.shots >= level.shots) finishLevel(false);
    else { app.world = C.restockLevel(app.world, level); beginSide('player'); }
    return;
  }
  const lost = L.loser(app.world);
  if (lost) { finishRound(lost); return; }
  if (needsArming(app.turnSide)) { beginArm(app.turnSide, advance); return; }
  const next = L.opponent(app.turnSide);
  if (!app.world.powers.length) app.world = L.stockPowers(app.world, (app.roundSeedValue + Math.imul(app.turnCount, 7919)) >>> 0, next);
  app.turnCount += 1;
  if (app.mode === 'pvp') handoff(next, 'Your turn. Grab the phone!', () => beginSide(next));
  else beginSide(next);
  saveRun();
}

function paintTally(prefix) {
  $(`${prefix}-you-name`).textContent = sideName('player');
  $(`${prefix}-them-name`).textContent = sideName('enemy');
  $(`${prefix}-you`).textContent = String(app.match.wins.player);
  $(`${prefix}-them`).textContent = String(app.match.wins.enemy);
}

const matchLabel = () => (app.daily ? `Daily Board ${app.daily}` : `Best of ${app.match.rounds}`);

function finishRound(lost) {
  const winner = L.opponent(lost);
  const round = L.roundNumber(app.match);
  app.match = L.recordRound(app.match, winner);
  app.bonkLog = [...(app.bonkLog ?? []), { won: winner === 'player', bonks: app.roundBonks }];
  app.roundBonks = 0;
  app.turn = null;
  app.flip = false;
  body.dataset.roundWinner = winner;
  body.dataset.score = `${app.match.wins.player}-${app.match.wins.enemy}`;
  refreshScores();
  if (app.daily && app.dailyScored) saveDaily(L.updateDaily(loadDaily(), app.daily, { score: `${app.match.wins.player}-${app.match.wins.enemy}`, rounds: app.match.history.length, bonks: app.bonks, log: app.bonkLog, blips: app.world.baseCount }));
  if (app.match.winner) { finishMatch(); return; }
  const viewerWon = !vsBots() || winner === 'player';
  $('round-kicker').textContent = `Round ${round} of ${app.match.rounds}`;
  $('round-title').textContent = vsBots() ? (winner === 'player' ? 'Round to you!' : 'Bots take this one!') : `Round to ${sideName(winner)}!`;
  $('round-text').textContent = `First to ${app.match.toWin} wins`;
  $('round-go').textContent = app.mode === 'demo' ? `Round ${round + 1} coming up` : `Tap for round ${round + 1}`;
  $('round-blip').dataset.side = winner;
  paintTally('round');
  if (viewerWon) juice.sfx.win(); else juice.sfx.lose();
  app.timer = DEMO_ROUND_PAUSE;
  app.placedRound = false;
  saveRun();
  shownAt = now();
  setState('round');
  paintAvatars($('round'));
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
  dropRun();
  body.dataset.result = winner === 'player' ? 'win' : 'lose';
  const viewerWon = !vsBots() || winner === 'player';
  if (vsBots() && winner === 'player') writeJSON(STORE.stats, Wd.recordWin(readJSON(STORE.stats), true));
  $('over-kicker').textContent = matchLabel();
  $('over-title').textContent = vsBots() ? (winner === 'player' ? 'You win the match!' : 'Bots win the match!') : `${sideName(winner)} wins the match!`;
  $('over-text').textContent = viewerWon ? 'What a bonkfest! One more?' : 'So close! Shake it off and go again.';
  $('over-blip').dataset.side = winner;
  paintTally('over');
  $('rain').hidden = !viewerWon;
  $('share-btn').hidden = !app.daily;
  $('share-text').hidden = true;
  if (app.daily) {
    const entry = { result: winner === 'player' ? 'win' : 'lose', score: `${app.match.wins.player}-${app.match.wins.enemy}`, rounds: app.match.history.length, bonks: app.bonks, log: app.bonkLog, blips: app.world.baseCount };
    if (app.dailyScored) saveDaily(L.closeDaily(loadDaily(), app.daily, entry));
    $('over-text').textContent = app.dailyScored ? `Scored! ${$('over-text').textContent}` : 'Practice match! Your first try today is the one that counts.';
    app.dailyScored = false;
  }
  if (viewerWon) juice.sfx.win(); else juice.sfx.lose();
  setState('over');
  paintAvatars($('over'));
}

function handoff(side, text, then) {
  app.handoffThen = then;
  $('handoff-title').textContent = `Pass to ${sideName(side)}`;
  $('handoff-text').textContent = text;
  $('handoff-go').textContent = 'Tap to start';
  $('handoff').classList.toggle('to-mint', side === 'player');
  $('handoff-blip').dataset.side = side;
  shownAt = now();
  setState('handoff');
  paintAvatars($('handoff'));
}

let shownAt = 0;

/** Paints every blip avatar in a screen with the in-game blip drawing, outfit and palette. */
function paintAvatars(root) {
  const worn = wornCached();
  for (const c of root.querySelectorAll('canvas[data-side]')) drawBlipPreview(c, c.dataset.side, worn && worn.side === c.dataset.side ? worn.id : null, settings.palette);
}

/** Continues from a tap-anywhere scene: the next round, or the next player after a handoff. */
function continueScene() {
  if (app.state === 'round' && app.mode !== 'demo') startRound();
  else if (app.state === 'handoff') { const then = app.handoffThen; app.handoffThen = null; then?.(); }
}
for (const id of ['round', 'handoff']) {
  $(id).addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    if (e.detail > 0 && now() - shownAt < TAP_GUARD) return;
    continueScene();
  });
}

function startLevel(index, mode = 'campaign') {
  const level = (mode === 'guided' ? C.GUIDED : C.LEVELS)[index];
  closeRunIfOpen();
  app.runLost = false;
  app.mode = mode;
  body.dataset.mode = mode;
  resetMatchView();
  app.level = index;
  app.shots = 0;
  app.daily = null;
  app.freshMatch = false;
  app.setup = R.effectiveSetup(mode, null, C.levelSetup(level));
  app.match = L.newMatch();
  app.world = C.levelWorld(level);
  app.rand = L.rng(index + 1);
  app.turnCount = 1;
  $('restart-btn').hidden = false;
  setQuit(mode === 'guided' ? 'menu' : 'puzzles');
  body.dataset.level = String(index);
  refreshScores();
  beginSide('player');
  if (mode !== 'guided') toast(level.hint, 'note');
}

/** Starts the guided warm-up, then opens the setup for the mode the player picked. */
function startGuided(index, then) {
  app.guidedThen = then ?? app.guidedThen ?? 'ai';
  startLevel(index, 'guided');
}

function finishLevel(cleared) {
  if (app.mode === 'guided') { finishGuided(cleared); return; }
  const level = C.LEVELS[app.level];
  const stars = cleared ? C.starsFor(level, app.shots) : 0;
  if (cleared) writeJSON(STORE.campaign, C.recordLevel(loadProgress(), app.level, stars));
  body.dataset.result = cleared ? 'win' : 'lose';
  $('level-stars').hidden = false;
  [...$('level-stars').children].forEach((s, i) => s.classList.toggle('on', i < stars));
  $('level-stars').setAttribute('aria-label', `${stars} of 3 stars`);
  $('level-kicker').textContent = `Puzzle ${app.level + 1}, ${level.name}`;
  $('level-title').textContent = cleared ? (stars === 3 ? 'Perfect bonk!' : 'Puzzle cleared!') : 'Out of shots!';
  $('level-text').textContent = cleared ? `Bonked them all in ${app.shots} shot${app.shots === 1 ? '' : 's'}. Par is ${level.par}.` : `${level.hint} Have another go!`;
  const next = app.level + 1 < C.LEVELS.length && R.levelOption(app.level + 1, loadProgress()).enabled;
  $('level-next').hidden = !next;
  $('level-next').textContent = 'Next puzzle';
  $('level-list').hidden = false;
  if (cleared) juice.sfx.win(); else juice.sfx.lose();
  setState('levelover');
}

function finishGuided(cleared) {
  const last = app.level === C.GUIDED.length - 1;
  if (cleared && last) { settings = { ...settings, guided: true }; saveSettings(); }
  body.dataset.result = cleared ? 'win' : 'lose';
  $('level-stars').hidden = true;
  $('level-kicker').textContent = `Warm-up ${app.level + 1} of ${C.GUIDED.length}`;
  $('level-title').textContent = !cleared ? 'Out of shots!' : last ? 'You are ready!' : 'Nice one!';
  $('level-text').textContent = !cleared ? `${C.guidedCopy(C.GUIDED[app.level], playMode()).hint} Have another go!` : last ? 'Time for a real game!' : 'On to the next step.';
  $('level-next').hidden = !cleared;
  $('level-next').textContent = last ? "Let's play!" : 'Next step';
  $('level-list').hidden = true;
  if (cleared) juice.sfx.win(); else juice.sfx.lose();
  setState('levelover');
}

function nextLevel() {
  if (app.mode !== 'guided') { startLevel(app.level + 1); return; }
  if (app.level + 1 < C.GUIDED.length) { startGuided(app.level + 1); return; }
  const then = app.guidedThen ?? 'ai';
  leaveMatch();
  if (then === 'menu') toMenu(); else openSetup(then);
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
  app.ramp = L.rampSteer(app.ramp, app.state === 'aim' ? touchSteer() : 0, dt);
  if (app.state === 'aim') advanceTrace(dt, steerInput());
  else if (app.state === 'ai') {
    app.aiAcc = (app.aiAcc ?? 0) + dt;
    while (app.aiAcc >= AI_STEP && app.state === 'ai') {
      app.aiAcc -= AI_STEP;
      if (!app.turn) {
        app.aiDelay -= AI_STEP;
        if (app.aiDelay <= 0) launch(app.plan.baseIndex);
      } else if (app.turn.phase === 'trace') {
        const cmd = L.aiInput(app.world, app.turn, app.plan);
        if (cmd.tap) doTap(); else advanceTrace(AI_STEP, cmd.steer);
      }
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

function wornOutfit() {
  if (app.mode === 'demo') return null;
  const outfit = Wd.outfitById(settings.outfit);
  return R.outfitOption(outfit, loadStatsCached()).enabled ? { side: 'player', id: outfit.id } : null;
}
let statsCache = null;

/** The quiet pulse on the player's launcher after a few idle seconds of choosing, or null. */
function idleHint() {
  if (app.state !== 'select' || motionCalm() || !isHuman(app.turnSide) || app.vt - app.lastInput < IDLE_HINT) return null;
  const index = app.select.cursor ?? L.aliveIndices(app.world, app.turnSide)[0];
  return index === undefined ? null : { side: app.turnSide, index, since: app.lastInput + IDLE_HINT };
}
const loadStatsCached = () => (statsCache ??= loadStats());

let outfitCache = null;
const wornCached = () => (outfitCache ??= { value: wornOutfit() }).value;
const STATIC_STATES = new Set(['paused', 'round', 'over', 'levelover']);
const setHidden = (el, value) => { if (el.hidden !== value) el.hidden = value; };

/** What the board shows when nothing on it animates; null while something moves and every frame must be drawn. */
function stillFrame(showWorld) {
  if (!showWorld) return ['off'];
  if (STATIC_STATES.has(app.state) && !app.particles.length) return [app.state, app.world, app.turn, app.flip, settings.palette, renderer.view.cw, renderer.view.ch];
  const moving = app.particles.length > 0 || app.shake > 0 || (app.turn && app.turn.phase === 'trace');
  if (moving || !motionCalm()) return null;
  const drag = app.place?.drag;
  return [app.state, app.world, app.turn, app.flip, app.place?.bases, drag?.x, drag?.y, drag?.invalid, app.select?.cursor, app.select?.showCursor, app.arm?.index, app.arm?.dir, settings.palette, renderer.view.cw, renderer.view.ch];
}
const sameFrame = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);

/** Shows the playfield canvases only while a board is on screen, and says whether it is. */
function syncBoard() {
  const showWorld = Boolean(app.world && BOARD_STATES.has(app.state));
  const board = showWorld ? 'on' : 'off';
  if (body.dataset.board !== board) body.dataset.board = board;
  return showWorld;
}

/** The scene the renderer draws for the current app state. */
function sceneNow() {
  return {
    world: app.world,
    turn: app.turn,
    turnId: app.turnId,
    flip: app.flip,
    t: app.vt,
    shake: app.shake,
    calm: motionCalm(),
    particles: app.particles,
    place: app.state === 'place' ? app.place : null,
    select: app.state === 'select' || app.state === 'arm' ? app.select : null,
    dodgeSides: dodgeSides(),
    armPreview: app.state === 'arm' && app.arm.index !== null && app.arm.dir ? { side: app.arm.side, index: app.arm.index, dir: app.arm.dir } : null,
    hideSide: app.place && (app.mode === 'pvp' || app.state === 'place') ? L.opponent(app.place.side) : null,
    tapLabel: app.state === 'aim',
    tapGuide: settings.tapGuide,
    outfit: wornCached(),
    idle: idleHint(),
  };
}

function render() {
  const showWorld = syncBoard();
  const still = stillFrame(showWorld);
  if (!(still && sameFrame(still, app.drawn))) {
    app.drawn = still;
    if (showWorld) {
      renderer.draw(sceneNow());
    }
  }
  const hint = app.state === 'aim' && app.t < app.steerHintUntil && !tiltSteering();
  setHidden($('steer-hint'), !hint);
  if (hint) {
    const box = $('app').getBoundingClientRect();
    const y = renderer.toScreen({ x: 0, y: (L.ZONES.holes.top + L.ZONES.holes.bottom) / 2 }, false).y - box.top - $('app').clientTop;
    for (const [id, f] of [['hint-left', 0.25], ['hint-right', 0.75]]) Object.assign($(id).style, { left: `${f * 100}%`, top: `${y}px` });
  }
  if (app.state === 'aim') {
    setHidden($('tiltmeter'), !tiltSteering());
    if (tiltSteering()) $('tiltknob').style.transform = `translateX(${steerInput() * 62}px)`;
    refreshBonk();
  }
}

function onPress(p, pointerId, clientX) {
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
  } else if (app.state === 'arm') {
    const own = app.world.bases[app.arm.side];
    const i = L.baseAt(own.map((b) => (b.alive ? b : { ...b, r: -999 })), p, 22);
    if (i >= 0) pickArmBlip(i);
  } else if (app.state === 'aim' && !tiltSteering()) {
    fieldTouches.set(pointerId, fieldHalf(clientX));
    canvas.setPointerCapture?.(pointerId);
  }
}

function fieldHalf(clientX) {
  const box = $('app').getBoundingClientRect();
  return clientX < box.left + box.width / 2 ? -1 : 1;
}

function onDrag(p, pointerId, clientX) {
  if (app.state === 'aim' && fieldTouches.has(pointerId)) { fieldTouches.set(pointerId, fieldHalf(clientX)); return; }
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

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  onPress(renderer.toWorld(e.clientX, e.clientY, app.flip), e.pointerId, e.clientX);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => fieldTouches.delete(e.pointerId));
canvas.addEventListener('pointermove', (e) => onDrag(renderer.toWorld(e.clientX, e.clientY, app.flip), e.pointerId, e.clientX));
canvas.addEventListener('pointerup', onRelease);
canvas.addEventListener('pointercancel', onRelease);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerdown', () => { juice.unlock(); app.lastInput = now(); wake(); }, { capture: true });
window.addEventListener('keydown', () => { app.lastInput = now(); wake(); }, { capture: true });
for (const type of ['input', 'change', 'click']) document.addEventListener(type, wake, { capture: true });
document.addEventListener('click', (e) => { if (e.target.closest('.btn, .icon-btn')) juice.sfx.click(); });

$('bonk-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); humanTap(); });
document.addEventListener('pointerdown', (e) => {
  if (app.state !== 'aim' || !tiltSteering() || e.target.closest?.('button, a, input, label')) return;
  e.preventDefault();
  humanTap();
});
$('bonk-btn').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); humanTap(); } });
$('bonk-btn').addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (R.backTarget(app.state, backContext())) { e.preventDefault(); goBack(); } return; }
  if ((app.state === 'round' || app.state === 'handoff') && (e.key === 'Enter' || e.key === ' ') && !document.activeElement?.closest?.('button')) { e.preventDefault(); continueScene(); return; }
  if (!GAME_STATES.has(app.state)) return;
  if (app.state === 'arm' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && document.activeElement?.closest?.('#armbar')) {
    e.preventDefault();
    const screenDir = e.key === 'ArrowLeft' ? -1 : 1;
    pickArmDir(screenDir);
    $(screenDir < 0 ? 'arm-left' : 'arm-right').focus();
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    keys.add(e.key);
    app.keyboard = true;
    if (app.state === 'select' || app.state === 'arm') {
      app.select.showCursor = true;
      const alive = L.aliveIndices(app.world, app.turnSide);
      const step = (e.key === 'ArrowRight') !== app.flip ? 1 : -1;
      const sorted = [...alive].sort((a, b) => app.world.bases[app.turnSide][a].x - app.world.bases[app.turnSide][b].x);
      const at = sorted.indexOf(app.select.cursor);
      app.select.cursor = sorted[(at + step + sorted.length) % sorted.length];
      if (app.state === 'arm') pickArmBlip(app.select.cursor);
    }
  }
  if (e.key === ' ' || e.key === 'Enter') {
    if (document.activeElement?.closest?.('button')) return;
    e.preventDefault();
    if (app.state === 'select' && app.select.cursor !== undefined) launch(app.select.cursor);
    else if (app.state === 'arm') {
      if (app.arm.index === null && app.select.cursor !== undefined) pickArmBlip(app.select.cursor);
      if (app.arm.dir) confirmArm(); else $('arm-left').focus();
    }
    else if (app.state === 'aim') humanTap();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key));
window.addEventListener('blur', () => keys.clear());
/** Repaints control-mode copy and art the moment the first tilt reading arrives. */
function onFirstTilt() {
  if (app.state === 'tutorial') paintTut();
  if (GAME_STATES.has(app.state)) refreshPrompt();
  wake();
}
window.addEventListener('deviceorientation', (e) => {
  if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
  const first = !hasTilt();
  tilt.angleUp = T.upFromAngles(e.beta, e.gamma);
  if (tilt.motionUp && Math.abs(tilt.angleUp.x) > 0.2 && Math.abs(tilt.motionUp.x) > 0.2) {
    tilt.agreement = clamp(tilt.agreement + Math.sign(tilt.angleUp.x * tilt.motionUp.x), -20, 20);
    tilt.gravitySign = tilt.agreement >= 0 ? 1 : -1;
  }
  if (first) onFirstTilt();
});
window.addEventListener('devicemotion', (e) => {
  const acc = e.accelerationIncludingGravity;
  if (!acc || typeof acc.x !== 'number' || typeof acc.y !== 'number') return;
  const first = !hasTilt();
  tilt.motionUp = T.upFromGravity(acc);
  tilt.motionAt = performance.now();
  if (first) onFirstTilt();
});

async function requestMotion() {
  for (const Api of [globalThis.DeviceOrientationEvent, globalThis.DeviceMotionEvent]) {
    try { if (typeof Api?.requestPermission === 'function') await Api.requestPermission(); } catch { }
  }
}

async function prepareToPlay() {
  if (settings.tiltSteer) await requestMotion();
  try { await screen.orientation?.lock?.('portrait'); } catch { }
}

document.addEventListener('visibilitychange', () => {
  body.classList.toggle('page-hidden', document.hidden);
  if (!document.hidden) return;
  keys.clear();
  fieldTouches.clear();
  if (GAME_STATES.has(app.state)) openPause();
  juice.suspend();
});

function openPause() {
  if (!PAUSABLE.has(app.state)) return;
  app.resumeState = app.state;
  juice.humStop();
  keys.clear();
  setState('paused');
}

function resume() {
  if (app.state !== 'paused') return;
  setState(app.resumeState);
  if (app.turn && app.turn.phase === 'trace') juice.humStart();
}

function leaveMatch() {
  closeRunIfOpen();
  juice.humStop();
  app.world = null;
  app.turn = null;
  app.place = null;
  app.flip = false;
}

const backContext = () => ({ calibReturn: app.calibReturn, freshMatch: app.freshMatch, mode: app.mode });

/** Performs the Back rule for the current state, from a Back button, Escape or the browser back gesture. */
function goBack() {
  const target = R.backTarget(app.state, backContext());
  if (!target) return;
  if (app.state === 'calibrate') { leaveCalibrate(); return; }
  if (target === 'menu') toMenu();
  else if (target === 'help') openHelp();
  else if (target === 'settings') openSettings();
  else if (target === 'setup') { leaveMatch(); openSetup(puzzleMode() || app.mode === 'demo' ? 'ai' : app.mode); }
  else if (target === 'campaign') { leaveMatch(); openCampaign(); }
  else if (target === 'paused') openPause();
  else if (target === 'resume') resume();
}
for (const btn of document.querySelectorAll('[data-back]')) btn.addEventListener('click', goBack);
$('place-back').addEventListener('click', goBack);
$('arm-left').addEventListener('click', () => pickArmDir(-1));
$('arm-right').addEventListener('click', () => pickArmDir(1));
$('arm-confirm').addEventListener('click', confirmArm);

$('pause-btn').addEventListener('click', openPause);
$('resume-btn').addEventListener('click', resume);
$('restart-btn').addEventListener('click', () => (puzzleMode() ? startLevel(app.level, app.mode) : startMatch(app.mode)));
$('quit-btn').addEventListener('click', () => (app.mode === 'campaign' ? (leaveMatch(), openCampaign()) : toMenu()));
$('again-btn').addEventListener('click', () => startMatch(app.mode));
$('menu-btn').addEventListener('click', toMenu);
$('shuffle-btn').addEventListener('click', () => {
  app.place.bases = L.randomBases(L.rng((Date.now() ^ (app.t * 1e6)) >>> 0), app.place.side, app.world.baseCount, app.world.baseR);
  juice.sfx.place();
  refreshPrompt();
});
$('clear-btn').addEventListener('click', () => { app.place.bases = []; refreshPrompt(); });
$('ready-btn').addEventListener('click', finishPlacement);
$('level-next').addEventListener('click', nextLevel);
$('level-retry').addEventListener('click', () => startLevel(app.level, app.mode));
$('level-list').addEventListener('click', () => { leaveMatch(); openCampaign(); });

async function shareDaily() {
  const entry = loadDaily()[app.daily];
  if (!entry || entry.status === 'playing') return;
  const line = L.dailyShare(app.daily, entry);
  $('share-text').textContent = line;
  $('share-text').hidden = false;
  if (touchDevice && typeof navigator.share === 'function') {
    try { await navigator.share({ text: line }); toast('Shared! Go brag.', 'note'); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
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

/** True while this page plays a match that a reload or a closed app should pick back up. */
const runnable = () => !app.runLost && !app.runDetached && Boolean(app.world) && MATCH_STATES.has(app.state) && L.RUN_MODES.includes(app.mode) && (app.mode !== 'daily' || (Boolean(app.daily) && app.dailyScored));

/** Saves the match in progress so a reload or a killed app resumes it; midTurn marks a launched shot. */
function saveRun(midTurn = false, finished = false) {
  if (!runnable()) return;
  if (!checkSlot(readJSON(STORE.run), true)) return;
  const turnSide = finished ? L.opponent(app.turnSide) : app.turnSide;
  const turnCount = finished ? app.turnCount + 1 : app.turnCount;
  if (!app.runClaimed) app.claimedAt = Date.now();
  app.runClaimed = true;
  writeJSON(STORE.run, {
    mode: app.mode, runId: app.runId, claimed: app.claimedAt, date: app.daily, owner: sessionId, beat: Date.now(), scored: app.mode === 'daily', match: app.match, bonks: app.bonks, bonkLog: app.bonkLog,
    roundBonks: app.roundBonks, matchSeed: app.matchSeed, setup: app.setup,
    round: { seed: app.roundSeedValue, world: app.placedRound ? app.world : null, turnSide, turnCount }, midTurn,
  });
}

/** Compares the saved slot with this tab's match: another tab on the same run takes it over, another run in the slot detaches this match from resume. True while this tab may write. */
function checkSlot(run, claiming = false) {
  if (!run || (run.runId === app.runId && run.owner === sessionId)) return true;
  if (run.runId === app.runId) { lostRun(); return false; }
  if ((claiming && !app.runClaimed) || (Number(run.claimed) || 0) < app.claimedAt) return true;
  app.runDetached = true;
  return false;
}

/** Another tab took the match over: this tab steps back to the menu without touching the saved match or the scored entry. */
function lostRun() {
  if (!runnable()) return;
  app.runLost = true;
  app.dailyScored = false;
  toMenu();
  toast('Continued in another tab. This tab is back at the menu.', 'note');
}

function dropRun() {
  try { if (readJSON(STORE.run)?.owner === sessionId) localStorage.removeItem(STORE.run); } catch { }
}

function heartbeat(beat = Date.now()) {
  if (!runnable()) return;
  const run = readJSON(STORE.run);
  if (!checkSlot(run)) return;
  if (run && run.runId === app.runId) writeJSON(STORE.run, { ...run, beat });
  else if (run) saveRun();
}
setInterval(() => heartbeat(), L.DAILY_RUN.beatMs);
window.addEventListener('pagehide', () => heartbeat(0));
window.addEventListener('pageshow', (e) => { if (e.persisted) heartbeat(); });
window.addEventListener('storage', (e) => {
  if (e.key !== STORE.run || !runnable()) return;
  let run = null;
  try { run = JSON.parse(e.newValue ?? 'null'); } catch { }
  checkSlot(run);
});

const WELCOME = { daily: 'Welcome back! Your Daily run continues.', ai: 'Welcome back! Your match continues.', pvp: 'Welcome back! Your match continues.' };

/** Picks a saved match back up: the same match, board and turn. A shot that was in flight counts as a miss. */
function resumeRun(run) {
  const mode = run.mode ?? 'daily';
  app.mode = mode;
  body.dataset.mode = mode;
  resetMatchView();
  app.runLost = false;
  app.setup = run.setup;
  app.match = run.match;
  app.bonks = run.bonks ?? 0;
  app.bonkLog = Array.isArray(run.bonkLog) ? run.bonkLog : [];
  app.roundBonks = run.roundBonks ?? 0;
  app.daily = mode === 'daily' ? run.date : null;
  app.dailyScored = mode === 'daily';
  app.dailyBegun = mode === 'daily';
  app.matchSeed = run.matchSeed;
  $('restart-btn').hidden = mode === 'daily';
  setQuit('menu');
  app.runDetached = false;
  app.runId = run.runId ?? `resumed-${run.matchSeed}`;
  app.runClaimed = true;
  app.claimedAt = Date.now();
  writeJSON(STORE.run, { ...run, mode, runId: app.runId, claimed: app.claimedAt, owner: sessionId, beat: Date.now() });
  if (!run.round.world) { startRound(); toast(WELCOME[mode], 'note'); return; }
  app.world = run.round.world;
  app.roundSeedValue = run.round.seed;
  app.turnCount = run.round.turnCount;
  app.placedRound = true;
  app.freshMatch = false;
  app.rand = L.rng((run.round.seed ^ 0x9e3779b9 ^ Math.imul(run.round.turnCount, 2654435761)) >>> 0);
  body.dataset.round = String(L.roundNumber(app.match));
  refreshScores();
  const lost = L.loser(app.world);
  if (lost) { app.turnSide = L.opponent(run.round.turnSide); finishRound(lost); return; }
  const side = run.midTurn ? L.opponent(run.round.turnSide) : run.round.turnSide;
  if (!run.midTurn && !app.world.powers.length) app.world = L.stockPowers(app.world, (app.roundSeedValue + Math.imul(app.turnCount - 1, 7919)) >>> 0, side);
  if (run.midTurn) app.turnCount += 1;
  const note = run.midTurn ? 'Welcome back! The shot in flight counted as a miss.' : WELCOME[mode];
  if (mode === 'pvp') { handoff(side, note, () => beginSide(side)); saveRun(); return; }
  beginSide(side);
  saveRun();
  toast(note, 'note');
}

/** Leaving a match on purpose: a scored daily run counts as abandoned, any other saved match is dropped. */
function closeRunIfOpen() {
  if (!runnable()) return;
  dropRun();
  if (app.mode === 'daily') saveDaily(L.closeDaily(loadDaily(), app.daily));
  app.dailyScored = false;
  app.runLost = true;
}

function toMenu() {
  leaveMatch();
  statsCache = null;
  outfitCache = null;
  $('diff-chip').textContent = PRESET_LABELS[setupStore.ai.preset];
  const done = loadDaily()[today()];
  $('daily-chip').textContent = !done ? shortDate(today()) : done.status === 'playing' ? 'In play' : `${done.result === 'win' ? 'Won' : 'Lost'} ${done.score}`;
  setState('menu');
}

async function play(mode) {
  if (app.starting || app.state !== 'setup' || app.setupMode !== mode) return;
  app.starting = true;
  try {
    await prepareToPlay();
    if (app.state !== 'setup' || app.setupMode !== mode) return;
    if (mode === 'daily' && L.dateKey(new Date()) !== L.dateKey(app.setupDate)) {
      app.setupDate = new Date();
      app.setupDraft = R.dailySetup(app.setupDate);
      paintSetup();
      setTimeout(() => toast('A new Daily Board just arrived! You are playing today\'s.', 'note'), 300);
    }
    startMatch(mode, app.setupDate);
  } finally {
    app.starting = false;
  }
}
for (const [id, mode] of [['play-ai', 'ai'], ['play-pvp', 'pvp'], ['play-daily', 'daily']]) $(id).addEventListener('click', () => openSetup(mode));
$('open-help').addEventListener('click', openHelp);
$('help-cards').addEventListener('click', openTutorial);
$('help-warmup').addEventListener('click', () => startGuided(0, 'menu'));
$('open-settings').addEventListener('click', openSettings);
$('open-campaign').addEventListener('click', openCampaign);
$('open-wardrobe').addEventListener('click', openWardrobe);

const setupForm = $('setup-form');
const setupFormat = {
  holeSize: (v) => ['tiny', 'small', 'medium', 'big', 'huge'][Math.min(4, Math.floor((v - 8) / 4))] + ` ${v}`,
  holeCount: (v) => (v === 0 ? 'none' : String(v)),
  baseSize: (v) => ['tiny', 'small', 'medium', 'chunky', 'chonky'][Math.min(4, Math.floor((v - 16) / 4))] + ` ${v}`,
  baseCount: (v) => String(v),
};
for (const [name, spec] of Object.entries(R.NUMBERS)) Object.assign(setupForm.elements[name], { min: spec.min, max: spec.max, step: spec.step });
for (const c of document.querySelectorAll('canvas[data-power]')) drawPowerPreview(c, c.dataset.power);

function openSetup(mode) {
  if (!settings.guided) { toast('Quick warm-up first! Three tiny shots and you are ready.', 'note'); startGuided(0, mode); return; }
  app.setupMode = mode;
  app.setupDate = new Date();
  app.setupDraft = mode === 'daily' ? R.dailySetup(app.setupDate) : setups[mode];
  app.mode = mode;
  paintSetup();
  setState('setup');
  $('setup').scrollTop = 0;
  scrolled($('setup'));
}

function paintSetup() {
  const mode = app.setupMode;
  const draft = app.setupDraft;
  $('setup-title').textContent = SETUP_TITLES[mode];
  const lock = R.setupOption('theme', mode, draft);
  $('setup-lock').hidden = !lock.locked;
  $('setup-lock').textContent = lock.reason ?? '';
  for (const el of setupForm.querySelectorAll('[data-opt]')) {
    const key = el.dataset.opt;
    const a = R.setupOption(key, mode, draft);
    el.hidden = !a.offered;
    el.classList.toggle('is-off', !a.enabled);
    el.dataset.enabled = String(a.enabled);
    for (const input of el.querySelectorAll('input')) {
      input.disabled = !a.enabled;
      if (input.type === 'radio') input.checked = String(draft[key]) === input.value;
      else if (input.type === 'checkbox') input.checked = Boolean(draft[key]) && a.enabled;
      else input.value = draft[key];
    }
    const why = setupForm.querySelector(`[data-why="${key}"]`);
    if (why) { why.hidden = !a.offered || a.enabled || a.locked; why.textContent = a.reason ?? ''; }
  }
  for (const [k, f] of Object.entries(setupFormat)) $(`out-${k}`).textContent = f(draft[k]);
  $('theme-note').textContent = THEME_NOTES[draft.theme];
  const { notes } = L.createWorld(20261128, R.boardFor(draft));
  $('fit-note').hidden = notes.length === 0;
  $('fit-note').textContent = `Heads up! ${notes.join(' ')} We'll adjust automatically.`;
  const entry = setupStore[mode];
  if (entry) {
    for (const input of setupForm.querySelectorAll('input[name=preset]')) input.checked = input.value === entry.preset;
    $('preset-note').textContent = R.PRESET_NOTES[entry.preset];
    $('custom-state').textContent = entry.preset === 'custom' ? 'In use' : 'Tweak';
  }
  const surprise = R.setupAction('surprise', mode);
  $('surprise-btn').disabled = !surprise.enabled;
  $('surprise-btn').hidden = !surprise.enabled;
  const summary = mode === 'daily';
  setupForm.hidden = summary;
  $('daily-summary').hidden = !summary;
  if (summary) {
    const label = (list, v) => list.find(([k]) => String(k) === String(v))?.[1] ?? String(v);
    const rows = [
      ['Bot brains', label([['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], draft.difficulty)],
      ['Board theme', label([['meadow', 'Meadow'], ['ice', 'Ice'], ['windy', 'Windy']], draft.theme)],
      ['Rounds', `Best of ${draft.rounds}`],
      ['Line speed', label([['slow', 'Chill'], ['normal', 'Normal'], ['fast', 'Zoom']], draft.tracerSpeed)],
      ['Gobblers', `${draft.holeCount}, ${draft.gobblerMove === 'off' ? 'standing still' : `moving ${draft.gobblerMove}`}`],
      ['Blips per team', String(draft.baseCount)],
      ['Power-ups', R.powerKindsFor(draft).map((k) => k[0].toUpperCase() + k.slice(1)).join(', ') || 'Off'],
    ];
    $('daily-summary').replaceChildren(...rows.flatMap(([k, v]) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; return [dt, dd]; }));
  }
}

/** Stores a mode's setup entry and the draft it plays with. */
function keepSetup(mode, entry) {
  setupStore[mode] = R.clampSetupEntry(entry, mode);
  setups[mode] = R.draftFor(setupStore[mode]);
  app.setupDraft = setups[mode];
  saveSetups();
}

function readSetupForm(e) {
  const mode = app.setupMode;
  if (R.setupAction('surprise', mode).reason) { paintSetup(); return; }
  const entry = setupStore[mode];
  const name = e?.target?.name;
  if (name === 'preset') {
    const preset = setupForm.elements.preset.value;
    keepSetup(mode, { ...entry, preset });
    if (preset === 'custom') $('custom').open = true;
  } else if (name === 'theme') {
    keepSetup(mode, { ...entry, theme: setupForm.elements.theme.value, custom: { ...entry.custom, theme: setupForm.elements.theme.value } });
  } else {
    const raw = { ...app.setupDraft };
    for (const key of R.SETUP_KEYS) {
      const el = setupForm.elements[key];
      if (!el || key === 'theme' || !R.setupOption(key, mode, app.setupDraft).enabled) continue;
      raw[key] = el.type === 'checkbox' ? el.checked : el.value;
    }
    const custom = R.clampSetup(raw);
    if (JSON.stringify(custom) !== JSON.stringify(app.setupDraft)) keepSetup(mode, { preset: 'custom', custom, theme: entry.theme });
  }
  paintSetup();
}
setupForm.addEventListener('input', readSetupForm);
setupForm.addEventListener('change', readSetupForm);
setupForm.addEventListener('submit', (e) => e.preventDefault());
$('surprise-btn').addEventListener('click', () => {
  const mode = app.setupMode;
  if (!R.setupAction('surprise', mode).enabled) return;
  const mix = R.surpriseSetup(L.rng((Date.now() ^ (app.t * 1e6)) >>> 0), app.setupDraft);
  keepSetup(mode, { preset: 'custom', custom: mix, theme: mix.theme });
  $('custom').open = true;
  paintSetup();
  toast('Surprise! Fresh mix ready.', 'note');
});
$('start-btn').addEventListener('click', () => play(app.setupMode));

function scrolled(el) {
  el.classList.toggle('at-end', el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
}
for (const id of ['settings', 'setup']) $(id).addEventListener('scroll', () => scrolled($(id)), { passive: true });

function openCampaign() {
  const progress = loadProgress();
  $('campaign-stars').textContent = `${C.totalStars(progress)} of ${C.MAX_STARS} stars`;
  $('levels').replaceChildren(...C.LEVELS.map((level, i) => {
    const open = R.levelOption(i, progress);
    const tile = document.createElement('button');
    tile.className = 'level-tile';
    tile.dataset.level = String(i);
    tile.setAttribute('aria-disabled', String(!open.enabled));
    tile.setAttribute('aria-label', open.enabled ? `Puzzle ${i + 1}, ${level.name}, ${progress.stars[i]} of 3 stars` : `Puzzle ${i + 1} locked. ${open.reason}`);
    const num = document.createElement('b');
    num.textContent = String(i + 1);
    const stars = document.createElement('span');
    stars.className = 'tile-stars';
    if (open.enabled) stars.innerHTML = [0, 1, 2].map((k) => `<i class="${k < progress.stars[i] ? 'on' : ''}"></i>`).join('');
    else stars.textContent = 'Locked';
    tile.append(num, stars);
    tile.addEventListener('click', () => {
      const now = R.levelOption(i, loadProgress());
      if (!now.enabled) { toast(now.reason, 'note'); return; }
      prepareToPlay().then(() => { if (app.state === 'campaign') startLevel(i); });
    });
    return tile;
  }));
  setState('campaign');
  $('campaign').scrollTop = 0;
}

function openWardrobe() {
  statsCache = null;
  outfitCache = null;
  const stats = loadStatsCached();
  $('wardrobe-sub').textContent = `${stats.stars} star${stats.stars === 1 ? '' : 's'}, ${stats.wins} win${stats.wins === 1 ? '' : 's'}`;
  $('outfits').replaceChildren(...Wd.OUTFITS.map((outfit) => {
    const open = R.outfitOption(outfit, stats);
    const card = document.createElement('button');
    card.className = 'outfit-card';
    card.dataset.outfit = outfit.id;
    const worn = settings.outfit === outfit.id || (outfit.id === 'none' && !wornOutfitId());
    card.setAttribute('aria-pressed', String(open.enabled && worn));
    card.setAttribute('aria-disabled', String(!open.enabled));
    const preview = document.createElement('canvas');
    preview.width = 96;
    preview.height = 96;
    preview.setAttribute('aria-hidden', 'true');
    const name = document.createElement('b');
    name.textContent = outfit.name;
    const status = document.createElement('span');
    status.className = 'outfit-status';
    status.textContent = !open.enabled ? open.short : worn ? 'Wearing it!' : 'Tap to wear';
    card.append(preview, name, status);
    if (!open.enabled) {
      const pill = document.createElement('span');
      pill.className = 'outfit-progress';
      pill.textContent = open.progress;
      card.append(pill);
    }
    card.addEventListener('click', () => {
      if (!open.enabled) { toast(open.reason, 'note'); return; }
      settings = { ...settings, outfit: outfit.id };
      saveSettings();
      openWardrobe();
    });
    return card;
  }));
  setState('wardrobe');
  for (const card of $('outfits').children) drawBlipPreview(card.querySelector('canvas'), 'player', card.dataset.outfit);
}
const wornOutfitId = () => { const o = Wd.outfitById(settings.outfit); return R.outfitOption(o, loadStatsCached()).enabled && o.id !== 'none' ? o.id : null; };

const carousel = $('carousel');
const cards = [...carousel.children];
let tutIndex = 0;
let tutSteered = 0;
cards.forEach((_, i) => {
  const dot = document.createElement('button');
  dot.setAttribute('aria-label', `Card ${i + 1}`);
  dot.addEventListener('click', () => goTut(i));
  $('dots').append(dot);
});

function openHelp() {
  setState('help');
}

function paintTut() {
  $('tut-count').textContent = `${tutIndex + 1} / ${cards.length}`;
  [...$('dots').children].forEach((d, i) => d.setAttribute('aria-current', String(i === tutIndex)));
  $('tut-prev').disabled = tutIndex === 0;
  $('tut-next').textContent = tutIndex === cards.length - 1 ? 'Done' : 'Next';
  body.dataset.tutorialStep = String(tutIndex);
  const mode = R.copyMode(settings.tiltSteer, hasTilt());
  const copy = R.TUTORIAL_COPY[mode];
  body.dataset.steerCopy = mode;
  $('tut-steer-title').textContent = copy.steerTitle;
  $('tut-steer-text').textContent = copy.steerText;
  $('tut-bonk-text').textContent = copy.bonkText;
}

function goTut(i) {
  tutIndex = clamp(i, 0, cards.length - 1);
  tutSteered = performance.now();
  carousel.scrollTo({ left: cards[tutIndex].offsetLeft - cards[0].offsetLeft, behavior: motionCalm() ? 'instant' : 'smooth' });
  paintTut();
}

carousel.addEventListener('scroll', () => {
  if (carousel.clientWidth === 0 || app.state !== 'tutorial' || performance.now() - tutSteered < 700) return;
  const i = clamp(Math.round(carousel.scrollLeft / carousel.clientWidth), 0, cards.length - 1);
  if (i !== tutIndex && Math.abs(carousel.scrollLeft - (cards[i].offsetLeft - cards[0].offsetLeft)) < 4) { tutIndex = i; paintTut(); }
}, { passive: true });

function openTutorial() {
  setState('tutorial');
  tutIndex = 0;
  carousel.scrollLeft = 0;
  paintTut();
}

$('tut-next').addEventListener('click', () => (tutIndex === cards.length - 1 ? openHelp() : goTut(tutIndex + 1)));
$('tut-prev').addEventListener('click', () => goTut(tutIndex - 1));

const form = $('settings-form');
const TOGGLES = ['tiltSteer', 'tapGuide', 'sound', 'vibration'];
Object.assign(form.elements.tiltSensitivity, { min: L.SETTINGS_SPEC.tiltSensitivity.min, max: L.SETTINGS_SPEC.tiltSensitivity.max, step: L.SETTINGS_SPEC.tiltSensitivity.step });

function paintSettings() {
  form.elements.tiltSensitivity.value = settings.tiltSensitivity;
  $('out-tiltSensitivity').textContent = `${settings.tiltSensitivity.toFixed(1)}×`;
  for (const name of TOGGLES) form.elements[name].checked = settings[name];
  form.elements.reduceMotion.checked = motionCalm();
  form.elements.palette.checked = settings.palette === 'safe';
  const sens = R.settingOption('tiltSensitivity', settings);
  const field = form.querySelector('[data-setting="tiltSensitivity"]');
  field.classList.toggle('is-off', !sens.enabled);
  field.dataset.enabled = String(sens.enabled);
  form.elements.tiltSensitivity.disabled = !sens.enabled;
  const why = form.querySelector('[data-why-setting="tiltSensitivity"]');
  why.hidden = sens.enabled;
  why.textContent = sens.reason ?? '';
  $('open-calibrate').hidden = !R.settingOption('calibrate', settings).offered;
}

function readSettingsForm() {
  const wasTilt = settings.tiltSteer;
  const raw = { ...settings };
  if (R.settingOption('tiltSensitivity', settings).enabled) raw.tiltSensitivity = form.elements.tiltSensitivity.value;
  for (const name of TOGGLES) raw[name] = form.elements[name].checked;
  if (raw.tiltSteer !== settings.tiltSteer) raw.tiltChosen = true;
  if (form.elements.reduceMotion.checked !== motionCalm()) raw.reduceMotion = form.elements.reduceMotion.checked;
  raw.palette = form.elements.palette.checked ? 'safe' : 'standard';
  settings = L.clampSettings(raw);
  saveSettings();
  paintSettings();
  if (settings.tiltSteer && !wasTilt) { requestMotion(); toast('Tilt is on! Calibrate for comfy steering.', 'note'); }
}

form.addEventListener('change', readSettingsForm);
form.elements.tiltSensitivity.addEventListener('input', readSettingsForm);
form.addEventListener('submit', (e) => e.preventDefault());

function openSettings() {
  paintSettings();
  setState('settings');
  $('settings').scrollTop = 0;
  scrolled($('settings'));
}

$('close-settings').addEventListener('click', toMenu);
$('reset-settings').addEventListener('click', () => {
  settings = L.clampSettings({ guided: settings.guided, calibrated: settings.calibrated, neutralTilt: settings.neutralTilt, outfit: settings.outfit });
  saveSettings();
  paintSettings();
});
$('goal-calib').addEventListener('click', async () => {
  if (!R.settingOption('calibrate', settings).enabled) return;
  await requestMotion();
  leaveMatch();
  openCalibrate('guided');
});
$('open-calibrate').addEventListener('click', async () => {
  if (!R.settingOption('calibrate', settings).enabled) return;
  await requestMotion();
  openCalibrate('settings');
});

const CALIB_STEPS = {
  neutral: { title: 'Comfy hold', text: 'Hold your phone the way you like to play.', go: 'Set' },
  right: { title: 'Tilt right', text: 'Tilt right as far as feels easy and hold.', go: 'Set' },
  left: { title: 'Tilt left', text: 'Now tilt left as far as feels easy and hold.', go: 'Set' },
  test: { title: 'Try it', text: 'Full tilt steers fully.', go: 'Save' },
};
const CALIB_ORDER = Object.keys(CALIB_STEPS);
const CALIB_SAMPLE_MS = 600;
let calibOpenedAt = 0;
let calib = null;

function openCalibrate(returnTo) {
  app.calibReturn = returnTo;
  calibOpenedAt = performance.now();
  calib = { step: 'neutral', neutral: settings.neutralTilt, right: 0, left: 0, sensitivity: settings.tiltSensitivity, noTilt: false };
  paintCalibrate();
  setState('calibrate');
}

function paintCalibrate() {
  const step = CALIB_STEPS[calib.step];
  $('calib-count').textContent = `${CALIB_ORDER.indexOf(calib.step) + 1} / ${CALIB_ORDER.length}`;
  $('calib-title').textContent = step.title;
  $('calib-text').textContent = calib.step === 'test' ? `${step.text} Sensitivity ${calib.sensitivity.toFixed(1)}×` : step.text;
  $('calib-set').textContent = step.go;
  $('calib-skip').textContent = calib.step === 'test' ? 'Redo' : 'Skip';
  $('calibrate').dataset.step = calib.step;
}

function calibOffset(lean) {
  if (lean === null) return 0;
  if (calib.step === 'test') return T.steerFromLean(lean, calib.neutral, calib.sensitivity);
  const from = calib.step === 'neutral' ? settings.neutralTilt : calib.neutral;
  return clamp((lean - from) / 30, -1, 1);
}

function refreshLevel() {
  if (!calib) return;
  const width = $('level').clientWidth;
  $('level-bubble').style.transform = `translateX(${calibOffset(currentLean()) * (width / 2 - 30)}px)`;
  if (!hasTilt() && !calib.noTilt && performance.now() - calibOpenedAt > 1500) {
    calib.noTilt = true;
    $('calib-text').textContent = touchDevice
      ? 'No tilt reaching us. Motion access may be off or the page is not https. Hold a side of the field to steer.'
      : 'No tilt sensor here. Steer with the arrow keys or hold a side of the field.';
    $('calib-set').textContent = 'Got it';
  }
}

function leaveCalibrate() {
  calib = null;
  settings = { ...settings, calibrated: true };
  saveSettings();
  if (app.calibReturn === 'settings') openSettings();
  else if (app.calibReturn === 'guided') startGuided(0);
  else toMenu();
}

function lockCalibrate(locked) {
  for (const b of [$('calib-set'), $('calib-skip'), ...$('calibrate').querySelectorAll('[data-back]')]) b.disabled = locked;
}

async function sampleLean() {
  const samples = [];
  const take = () => { const lean = currentLean(); if (lean !== null) samples.push(lean); };
  const timer = setInterval(take, 40);
  lockCalibrate(true);
  await new Promise((r) => setTimeout(r, CALIB_SAMPLE_MS));
  clearInterval(timer);
  lockCalibrate(false);
  return samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : currentLean() ?? 0;
}

function saveCalibration() {
  settings = L.clampSettings({ ...settings, neutralTilt: calib.neutral, tiltSensitivity: calib.sensitivity });
  saveSettings();
  toast('Locked in!', 'hit');
  leaveCalibrate();
}

$('calib-skip').addEventListener('click', () => {
  if (calib?.step !== 'test') { leaveCalibrate(); return; }
  calib.step = 'neutral';
  paintCalibrate();
});
$('calib-set').addEventListener('click', async () => {
  await requestMotion();
  if (app.state !== 'calibrate' || !calib) return;
  if (!hasTilt()) { leaveCalibrate(); return; }
  if (calib.step === 'test') { saveCalibration(); return; }
  const step = calib.step;
  const lean = await sampleLean();
  if (app.state !== 'calibrate' || !calib) return;
  if (step === 'neutral') calib.neutral = lean;
  else {
    const reach = (lean - calib.neutral) * (step === 'right' ? 1 : -1);
    if (reach < T.MIN_RANGE_DEG) { toast(`Tilt ${step} a bit more`, 'note'); return; }
    calib[step] = reach;
  }
  if (step === 'left') calib.sensitivity = T.sensitivityFromRange(calib.right, calib.left, L.SETTINGS_SPEC.tiltSensitivity);
  calib.step = CALIB_ORDER[CALIB_ORDER.indexOf(step) + 1];
  paintCalibrate();
});

function resize() {
  renderer.resize();
  app.drawn = null;
  wake();
  for (const id of ['settings', 'setup']) if (app.state === id) scrolled($(id));
  $('rotate').hidden = !(window.innerWidth > window.innerHeight * 1.1 && 'ontouchstart' in window);
}
let resizeFrame = 0;
let sizeKey = '';
/** Coalesces size signals into at most one resize per frame, skipping frames where nothing changed. */
function scheduleResize() {
  if (resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    const host = $('app');
    const box = host.getBoundingClientRect();
    const key = [host.clientWidth, host.clientHeight, box.left, box.top, globalThis.devicePixelRatio || 1, window.innerWidth > window.innerHeight].join();
    if (key === sizeKey) return;
    sizeKey = key;
    resize();
  });
}
window.addEventListener('resize', scheduleResize);
window.addEventListener('orientationchange', scheduleResize);
window.addEventListener('pageshow', scheduleResize);
window.visualViewport?.addEventListener('resize', scheduleResize);
if (typeof ResizeObserver === 'function') new ResizeObserver(scheduleResize).observe($('app'));
let densityQuery = null;
/** Re-renders when the device pixel ratio changes without a resize, such as moving to another screen or zooming. */
function watchDensity() {
  densityQuery?.removeEventListener?.('change', onDensity);
  densityQuery = matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`);
  densityQuery.addEventListener?.('change', onDensity);
}
function onDensity() { resize(); watchDensity(); }
watchDensity();
resize();
applyLook();
buildRain();

window.wiggleBonk = Object.freeze({
  snapshot: () => JSON.parse(JSON.stringify({
    state: app.state, mode: app.mode, flip: app.flip, turnSide: app.turnSide, world: app.world, place: app.place, setup: app.setup, setupDraft: app.setupDraft,
    sessionId, match: app.match, daily: app.daily, level: app.level, shots: app.shots, freshMatch: app.freshMatch, history: historyArmed,
    nearCues: app.nearCues, bonkLog: app.bonkLog, setupStore, settings, motion: body.dataset.motion, running, ticks: app.ticks, steerHint: app.steerHintUntil > app.t,
    shake: app.shake, shakePeak: app.shakePeak, matches: app.matches, bonks: app.bonks, armed: L.tapArmed(app.turn), steer: app.state === 'aim' ? steerInput() : 0,
    turn: app.turn && { side: app.turn.side, tip: L.tipOf(app.turn), heading: app.turn.heading, touching: L.tapTarget(app.turn), phase: app.turn.phase, travelled: app.turn.travelled,
      time: app.turn.time, shield: app.turn.shield, taken: app.turn.taken, twin: Boolean(app.turn.twin), frozen: app.turn.frozenAt !== null, dodge: app.turn.dodge, dodged: app.turn.dodged },
  })),
  drawn: () => JSON.parse(JSON.stringify(renderer.stats)),
  toScreen: (x, y) => renderer.toScreen({ x, y }, app.flip),
  toWorld: (x, y) => renderer.toWorld(x, y, app.flip),
  view: () => ({ ox: renderer.view.ox, oy: renderer.view.oy, scale: renderer.view.scale, cw: renderer.view.cw, ch: renderer.view.ch }),
});

const MAX_STEP = 0.1;
const RESTING = new Set(['menu', 'help', 'tutorial', 'settings', 'setup', 'campaign', 'wardrobe', 'paused', 'over', 'levelover', 'handoff']);
/** True when nothing on screen changes until the next input, so the frame loop can stop. */
const resting = () => app.mode !== 'demo' && (RESTING.has(app.state) || app.state === 'round') && app.drawn !== null && !app.particles.length;

function frame(stamp) {
  app.ticks = (app.ticks ?? 0) + 1;
  const dt = Math.min(MAX_STEP, Math.max(0, (stamp - last) / 1000));
  last = stamp;
  app.vt = stamp / 1000;
  for (let i = 0; i < speed; i++) update(speed > 1 ? 1 / 60 : dt);
  render();
  if (resting()) { running = false; return; }
  requestAnimationFrame(frame);
}

/** Restarts the frame loop after it rested. */
function wake() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

if (demo) startMatch('demo');
else if (bootAction === 'resume') resumeRun(bootRun);
else toMenu();
wake();

const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && secure) navigator.serviceWorker.register('./sw.js').catch(() => { });
