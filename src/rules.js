/** Central rules table: match setup options, what each option and feature depends on, friendly reasons, effective setups per mode, unlocks and Back navigation. */
import { DIFFICULTIES, THEMES, SPEEDS, MOVES, POWER_KINDS, BOARD_SPEC, ROUND_CHOICES, dailySeed } from './logic.js';

export const MODES = ['ai', 'pvp', 'daily', 'campaign', 'guided', 'demo'];
export const BOT_MODES = new Set(['ai', 'daily', 'demo']);
export const SETUP_MODES = ['ai', 'pvp', 'daily'];

export const CHOICES = Object.freeze({
  difficulty: DIFFICULTIES,
  theme: THEMES,
  rounds: ROUND_CHOICES,
  tracerSpeed: Object.keys(SPEEDS),
  gobblerMove: Object.keys(MOVES),
});
export const FLAGS = ['powerUps', ...POWER_KINDS];
export const NUMBERS = BOARD_SPEC;
export const SETUP_KEYS = [...Object.keys(CHOICES), ...FLAGS, ...Object.keys(NUMBERS)];

export const DEFAULT_SETUP = Object.freeze({
  difficulty: 'medium', theme: 'meadow', rounds: 5, tracerSpeed: 'normal', gobblerMove: 'off',
  powerUps: true, shield: true, split: true, freeze: true, dodge: true,
  ...Object.fromEntries(Object.entries(BOARD_SPEC).map(([k, s]) => [k, s.fallback])),
});
const OFF = Object.freeze({ gobblerMove: 'off', powerUps: false, shield: false, split: false, freeze: false, dodge: false });

const LOCKS = Object.freeze({
  daily: 'The Daily Board is the same for everyone today, so its setup is fixed.',
  campaign: 'Each puzzle brings its own setup.',
  guided: 'The warm-up brings its own setup.',
  demo: 'The demo picks its own setup.',
});

/** Every setup option with when it is offered at all and what it needs; needs returns a friendly reason when unmet. */
export const SETUP_RULES = Object.freeze({
  difficulty: { offered: (c) => BOT_MODES.has(c.mode), needs: () => null },
  theme: { offered: () => true, needs: () => null },
  rounds: { offered: (c) => c.mode !== 'campaign', needs: () => null },
  tracerSpeed: { offered: () => true, needs: () => null },
  gobblerMove: { offered: () => true, needs: (s) => (s.holeCount > 0 ? null : 'Add some gobblers to get them moving.') },
  holeCount: { offered: () => true, needs: () => null },
  holeSize: { offered: () => true, needs: (s) => (s.holeCount > 0 ? null : 'No gobblers to size. Add some first!') },
  baseCount: { offered: () => true, needs: () => null },
  baseSize: { offered: () => true, needs: () => null },
  powerUps: { offered: () => true, needs: () => null },
  shield: { offered: () => true, needs: (s) => (!s.powerUps ? 'Turn power-ups on first.' : s.holeCount > 0 ? null : 'Shields block gobblers, and there are none.') },
  split: { offered: () => true, needs: (s) => (!s.powerUps ? 'Turn power-ups on first.' : null) },
  freeze: { offered: () => true, needs: (s) => (!s.powerUps ? 'Turn power-ups on first.' : s.holeCount > 0 && s.gobblerMove !== 'off' ? null : 'Freeze needs moving gobblers.') },
  dodge: { offered: () => true, needs: (s) => (!s.powerUps ? 'Turn power-ups on first.' : null) },
});

/** Device settings and features with what they need. */
export const SETTING_RULES = Object.freeze({
  tiltSensitivity: { offered: () => true, needs: (s) => (s.tiltSteer ? null : 'Turn on Tilt to steer first.') },
  calibrate: { offered: (s) => s.tiltSteer, needs: (s) => (s.tiltSteer ? null : 'Calibration is only for Tilt to steer.') },
});

/** Steering mode for copy: touch when tilt is off, tilt with a fallback note while no reading has arrived. */
export const copyMode = (tiltOn, hasReading) => (!tiltOn ? 'touch' : hasReading ? 'tilt' : 'auto');

/** Card tutorial steering and bonk copy per copy mode. */
export const TUTORIAL_COPY = Object.freeze({
  tilt: { steerTitle: 'Tilt to steer', steerText: 'Tilt your phone left or right to curve that way. Hold it level to fly straight.', bonkText: 'When your comet touches a square blip, the blip glows. Tap anywhere right then to BONK! A bonk at any other moment ends your turn.' },
  auto: { steerTitle: 'Tilt to steer', steerText: 'Tilt your phone left or right to curve that way. Hold it level to fly straight. No tilt sensor? Hold a side of the screen instead.', bonkText: 'When your comet touches a square blip, the blip glows. Tap anywhere right then to BONK! Steering by touch? Hit the BONK! button. A bonk at any other moment ends your turn.' },
  touch: { steerTitle: 'Hold a side to steer', steerText: 'Hold the left or right half of the screen to curve that way. Let go to fly straight. Prefer tilting? Turn on Tilt to steer in Settings.', bonkText: 'When your comet touches a square blip, the blip glows. Hit BONK! right then. A bonk at any other moment ends your turn.' },
});

/** Actions on the setup screen and what they need. */
export const ACTION_RULES = Object.freeze({
  surprise: { needs: (c) => LOCKS[c.mode] ?? null },
  start: { needs: () => null },
});

const pick = (list, v, fallback) => (list.includes(v) ? v : fallback);

/** Valid setup draft from any untrusted input; keeps choices even when unavailable so they come back when their needs are met. */
export function clampSetup(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k, list] of Object.entries(CHOICES)) out[k] = pick(list, k === 'rounds' ? Number(src[k]) : src[k], DEFAULT_SETUP[k]);
  for (const k of FLAGS) out[k] = typeof src[k] === 'boolean' ? src[k] : DEFAULT_SETUP[k];
  for (const [k, s] of Object.entries(NUMBERS)) {
    const n = typeof src[k] === 'string' && src[k].trim() === '' ? NaN : Number(src[k]);
    out[k] = Number.isFinite(n) ? Math.round(Math.min(s.max, Math.max(s.min, n))) : s.fallback;
  }
  return out;
}

/** Availability of one setup option for a mode and draft: offered (else hidden), enabled, locked, and a friendly reason when not enabled. */
export function setupOption(key, mode, draft) {
  const rule = SETUP_RULES[key];
  if (!rule) throw new Error(`unknown setup option ${key}`);
  const s = clampSetup(draft);
  const ctx = { mode, setup: s };
  if (!rule.offered(ctx)) return { offered: false, enabled: false, locked: false, reason: null };
  if (LOCKS[mode]) return { offered: true, enabled: false, locked: true, reason: LOCKS[mode] };
  const reason = rule.needs(s);
  return { offered: true, enabled: !reason, locked: false, reason };
}

/** Availability of a setup screen action such as Surprise me. */
export function setupAction(key, mode) {
  const reason = ACTION_RULES[key].needs({ mode });
  return { enabled: !reason, reason };
}

/** Availability of a device setting or feature such as calibration. */
export function settingOption(key, settings) {
  const rule = SETTING_RULES[key];
  if (!rule) throw new Error(`unknown setting ${key}`);
  if (!rule.offered(settings)) return { offered: false, enabled: false, reason: rule.needs(settings) };
  const reason = rule.needs(settings);
  return { offered: true, enabled: !reason, reason };
}

/** One-tap setups shown first on the setup screen. They leave the board theme alone. */
export const PRESETS = Object.freeze({
  easy: Object.freeze({ difficulty: 'easy', rounds: 3, tracerSpeed: 'slow', gobblerMove: 'off', holeCount: 4, holeSize: 12, baseCount: 4, baseSize: 28, powerUps: true, shield: true, split: true, freeze: true, dodge: true }),
  medium: Object.freeze({ difficulty: 'medium', rounds: 5, tracerSpeed: 'normal', gobblerMove: 'off', holeCount: 7, holeSize: 14, baseCount: 4, baseSize: 24, powerUps: true, shield: true, split: true, freeze: true, dodge: true }),
  hard: Object.freeze({ difficulty: 'hard', rounds: 5, tracerSpeed: 'fast', gobblerMove: 'slow', holeCount: 10, holeSize: 16, baseCount: 4, baseSize: 20, powerUps: true, shield: true, split: true, freeze: true, dodge: true }),
});
export const PRESET_NAMES = Object.freeze(Object.keys(PRESETS));
export const PRESET_CHOICES = Object.freeze([...PRESET_NAMES, 'custom']);
export const PRESET_NOTES = Object.freeze({
  easy: 'Slow comet, few gobblers, chunky blips and sleepy bots. Best of 3.',
  medium: 'The classic mix. Best of 5.',
  hard: 'Zoomy comet, lots of wandering gobblers, small blips and sharp bots.',
  custom: 'Your own mix. Change anything below.',
});

const presetKeys = (mode) => Object.keys(PRESETS.medium).filter((k) => k !== 'difficulty' || BOT_MODES.has(mode));

/** The preset a draft matches for a mode, or custom. Bot brains only count against bots, and the theme never counts. */
export function presetOf(draft, mode = 'ai') {
  const s = clampSetup(draft);
  return PRESET_NAMES.find((name) => presetKeys(mode).every((k) => s[k] === PRESETS[name][k])) ?? 'custom';
}

/** One mode's saved setup choice: a preset or custom, the custom mix, and the board theme. */
export function clampSetupEntry(raw, mode) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const custom = clampSetup(src.custom);
  return { preset: PRESET_CHOICES.includes(src.preset) ? src.preset : presetOf(custom, mode), custom, theme: clampSetup({ theme: src.theme ?? src.custom?.theme }).theme };
}

/** Saved setups for every setup mode from the current store, else migrated from the older per-mode drafts or legacy settings; never throws. */
export function migrateSetups(stored, legacyDrafts = null, legacySettings = null) {
  const out = {};
  for (const mode of ['ai', 'pvp']) {
    if (stored && typeof stored === 'object' && stored.version === 2) { out[mode] = clampSetupEntry(stored[mode], mode); continue; }
    const old = clampSetup(legacyDrafts?.[mode] ?? legacySettings ?? DEFAULT_SETUP);
    out[mode] = { preset: presetOf(old, mode), custom: old, theme: old.theme };
  }
  return { version: 2, ...out };
}

/** The draft a saved setup entry plays with. */
export const draftFor = (entry) => clampSetup({ ...(entry.preset === 'custom' ? entry.custom : PRESETS[entry.preset] ?? PRESETS.medium), theme: entry.theme });

/** Setup with every unmet dependency switched off, so nothing unavailable can take effect. */
export function applyNeeds(draft) {
  let s = clampSetup(draft);
  for (let pass = 0; pass < 3; pass++) {
    for (const [k, rule] of Object.entries(SETUP_RULES)) if (Object.hasOwn(OFF, k) && rule.needs(s)) s = { ...s, [k]: OFF[k] };
  }
  return s;
}

/** The fixed Daily Board setup for a UTC date: the same for everyone, varied from day to day. */
export function dailySetup(date) {
  const seed = dailySeed(date);
  return applyNeeds({ ...DEFAULT_SETUP, theme: THEMES[seed % THEMES.length], gobblerMove: (seed >>> 4) & 1 ? 'slow' : 'off', rounds: 5, difficulty: 'medium' });
}

/** Setup a match really plays with: daily and campaign bring their own, bot brains only count against bots, and unmet needs are switched off. */
export function effectiveSetup(mode, draft, fixed = null) {
  if (mode === 'daily' || mode === 'campaign' || mode === 'guided' || mode === 'demo') return applyNeeds({ ...DEFAULT_SETUP, ...(fixed ?? {}) });
  const s = applyNeeds(draft);
  return BOT_MODES.has(mode) ? s : { ...s, difficulty: DEFAULT_SETUP.difficulty };
}

/** Power-up kinds that may drop on the board for an effective setup. */
export const powerKindsFor = (setup) => POWER_KINDS.filter((k) => setup.powerUps && setup[k] && !SETUP_RULES[k].needs(setup));

/** World board for an effective setup. */
export function boardFor(setup) {
  const s = applyNeeds(setup);
  return { holeSize: s.holeSize, holeCount: s.holeCount, baseSize: s.baseSize, baseCount: s.baseCount, theme: s.theme, tracerSpeed: s.tracerSpeed, gobblerMove: s.gobblerMove, powerKinds: powerKindsFor(s) };
}

/** Random fun setup from a seeded generator, keeping bot brains; never offers anything unavailable. */
export function surpriseSetup(rand, base = DEFAULT_SETUP) {
  const any = (list) => list[Math.floor(rand() * list.length)];
  const span = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  return applyNeeds({
    ...clampSetup(base),
    theme: any(CHOICES.theme), rounds: any(CHOICES.rounds), tracerSpeed: any(CHOICES.tracerSpeed), gobblerMove: any(CHOICES.gobblerMove),
    powerUps: rand() < 0.8, shield: rand() < 0.75, split: rand() < 0.75, freeze: rand() < 0.75,
    holeCount: span(3, 11), holeSize: span(10, 20), baseCount: span(2, 6), baseSize: span(18, 30), dodge: rand() < 0.75,
  });
}

/** Stars needed and wins needed to unlock a cosmetic, checked against saved progress. */
export function outfitOption(outfit, stats) {
  const stars = stats?.stars ?? 0;
  const wins = stats?.wins ?? 0;
  const need = outfit.unlock ?? {};
  if ((need.stars ?? 0) > stars) return { enabled: false, reason: `Earn ${need.stars} puzzle stars to unlock. You have ${stars}.`, short: `Earn ${need.stars} stars`, progress: `${stars} / ${need.stars} stars` };
  if ((need.wins ?? 0) > wins) return { enabled: false, reason: `Win ${need.wins} match${need.wins === 1 ? '' : 'es'} against the bots to unlock. You have ${wins}.`, short: `Win ${need.wins} vs bots`, progress: `${wins} / ${need.wins} wins` };
  return { enabled: true, reason: null, short: null, progress: null };
}

/** A puzzle level is open once the one before it has at least one star. */
export function levelOption(index, progress) {
  if (index === 0) return { enabled: true, reason: null };
  const prev = progress?.stars?.[index - 1] ?? 0;
  return prev > 0 ? { enabled: true, reason: null } : { enabled: false, reason: `Clear puzzle ${index} first to unlock this one.` };
}

export const IN_MATCH = new Set(['arm', 'select', 'aim', 'ai', 'resolve', 'handoff', 'round']);
export const NO_BACK = new Set(['menu', 'boot']);

/** Where Back goes from a state: screens return to the page they came from, play opens Pause, Pause resumes. */
export function backTarget(state, ctx = {}) {
  if (NO_BACK.has(state)) return null;
  if (IN_MATCH.has(state)) return 'paused';
  switch (state) {
    case 'calibrate': return ctx.calibReturn === 'settings' || ctx.calibReturn === 'guided' ? ctx.calibReturn : 'menu';
    case 'tutorial': return 'help';
    case 'help': case 'settings': case 'setup': case 'campaign': case 'wardrobe': return 'menu';
    case 'place': return ctx.freshMatch ? (ctx.mode === 'campaign' ? 'campaign' : ctx.mode === 'guided' ? 'menu' : 'setup') : 'paused';
    case 'paused': return 'resume';
    case 'over': return 'menu';
    case 'levelover': return ctx.mode === 'guided' ? 'menu' : 'campaign';
    default: throw new Error(`no back rule for ${state}`);
  }
}
