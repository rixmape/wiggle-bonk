import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MODES, BOT_MODES, CHOICES, FLAGS, NUMBERS, SETUP_KEYS, SETUP_RULES, DEFAULT_SETUP, clampSetup, setupOption, setupAction, settingOption,
  applyNeeds, dailySetup, effectiveSetup, powerKindsFor, boardFor, surpriseSetup, outfitOption, levelOption, backTarget,
} from '../src/rules.js';
import { DIFFICULTIES, THEMES, POWER_KINDS, createWorld, placeGobblers, stockPowers, withBases, randomBases, rng, playAiTurn, clampSettings } from '../src/logic.js';
import { LEVELS, GUIDED, levelSetup } from '../src/campaign.js';
import { PRESETS, PRESET_NAMES, PRESET_NOTES, PRESET_CHOICES, presetOf, draftFor, migrateSetups } from '../src/rules.js';
import { OUTFITS } from '../src/wardrobe.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const DAY = new Date(Date.UTC(2026, 10, 28, 9));
const fixedFor = (mode, i = 0) => (mode === 'daily' ? dailySetup(DAY) : mode === 'campaign' ? levelSetup(LEVELS[i % LEVELS.length]) : mode === 'guided' ? levelSetup(GUIDED[i % GUIDED.length]) : null);
const OFFABLE = ['gobblerMove', 'powerUps', ...POWER_KINDS];

function* combos() {
  const axes = [
    ['difficulty', DIFFICULTIES], ['theme', THEMES], ['rounds', CHOICES.rounds], ['tracerSpeed', CHOICES.tracerSpeed], ['gobblerMove', CHOICES.gobblerMove],
    ['powerUps', [true, false]], ['shield', [true, false]], ['split', [true, false]], ['freeze', [true, false]], ['holeCount', [0, 1, 7, 14]],
  ];
  const walk = function* (i, acc) {
    if (i === axes.length) { yield { ...DEFAULT_SETUP, ...acc }; return; }
    for (const v of axes[i][1]) yield* walk(i + 1, { ...acc, [axes[i][0]]: v });
  };
  yield* walk(0, {});
}

test('every setup option, flag and number is declared in the one rules table and appears on the setup screen', () => {
  assert.deepEqual(Object.keys(SETUP_RULES).sort(), [...SETUP_KEYS].sort());
  const onScreen = [...html.matchAll(/data-opt="([a-zA-Z]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(onScreen)].sort(), [...SETUP_KEYS].sort(), 'no option escapes the rules table');
  for (const key of SETUP_KEYS) assert.match(html, new RegExp(`name="${key}"`), `${key} has a control`);
  for (const k of FLAGS) assert.equal(typeof DEFAULT_SETUP[k], 'boolean');
  for (const k of Object.keys(NUMBERS)) assert.equal(typeof DEFAULT_SETUP[k], 'number');
});

test('exhaustive mode x setup combinations never offer or apply an unavailable option', () => {
  let checked = 0;
  let sampled = 0;
  for (const mode of MODES) {
    let n = 0;
    for (const draft of combos()) {
      n++;
      const fixed = fixedFor(mode, n);
      const eff = effectiveSetup(mode, draft, fixed);
      const offered = [];
      for (const key of SETUP_KEYS) {
        const a = setupOption(key, mode, draft);
        if (a.offered && a.enabled) offered.push(key);
        if (a.offered && !a.enabled) assert.ok(typeof a.reason === 'string' && a.reason.length > 8 && a.reason.length < 100 && !/—/.test(a.reason), `${mode} ${key} needs a friendly reason`);
        if (a.enabled) assert.equal(SETUP_RULES[key].needs(clampSetup(draft)), null, `${mode} offers ${key} with unmet needs`);
      }
      if (mode === 'pvp') assert.ok(!setupOption('difficulty', mode, draft).offered, 'no bot brains with two humans');
      if (BOT_MODES.has(mode) && mode === 'ai') assert.ok(offered.includes('difficulty'));
      if (['daily', 'campaign', 'guided', 'demo'].includes(mode)) {
        assert.deepEqual(offered, [], `${mode} locks its setup`);
        assert.deepEqual(eff, effectiveSetup(mode, DEFAULT_SETUP, fixed), `${mode} ignores the personal draft`);
        assert.equal(setupAction('surprise', mode).enabled, false);
      } else assert.equal(setupAction('surprise', mode).enabled, true);
      for (const key of OFFABLE) if (eff[key] && eff[key] !== 'off') assert.equal(SETUP_RULES[key].needs(eff), null, `${mode} applies ${key} although unavailable`);
      const kinds = powerKindsFor(eff);
      assert.deepEqual(boardFor(eff).powerKinds, kinds);
      for (const k of kinds) assert.ok(eff.powerUps && eff[k] && !SETUP_RULES[k].needs(eff), `${mode} drops ${k} although unavailable`);
      if (eff.gobblerMove === 'off' || eff.holeCount === 0) assert.ok(!kinds.includes('freeze'), 'no freeze without moving gobblers');
      if (eff.holeCount === 0) assert.ok(!kinds.includes('shield') && eff.gobblerMove === 'off', 'no shield or movement without gobblers');
      if (!eff.powerUps) assert.deepEqual(kinds, []);
      if (mode === 'pvp') assert.equal(eff.difficulty, DEFAULT_SETUP.difficulty);
      checked++;
      if (n % 211 === 0) {
        sampled++;
        const seed = n * 31 + mode.length;
        const { world: w0 } = createWorld(seed, boardFor(eff));
        let world = withBases(w0, 'player', randomBases(rng(seed), 'player', w0.baseCount, w0.baseR));
        world = stockPowers(placeGobblers(world, seed, boardFor(eff)).world, seed);
        for (const p of world.powers) assert.ok(kinds.includes(p.kind), `${mode} spawned ${p.kind}`);
        assert.equal(world.move, eff.gobblerMove);
        if (BOT_MODES.has(mode)) {
          const { turn } = playAiTurn(world, 'enemy', rng(seed), eff.difficulty);
          for (const i of turn.taken) assert.ok(kinds.includes(world.powers[i].kind), 'the AI only ever collects allowed power-ups');
          if (eff.gobblerMove === 'off') assert.equal(turn.frozenAt, null);
        }
      }
    }
  }
  assert.equal(checked, MODES.length * 15552);
  assert.ok(sampled > 300, `sampled ${sampled} played boards`);
});

test('applyNeeds switches off every unmet dependency and keeps everything else', () => {
  const s = applyNeeds({ ...DEFAULT_SETUP, holeCount: 0, gobblerMove: 'fast', freeze: true, shield: true, split: true });
  assert.deepEqual([s.gobblerMove, s.freeze, s.shield, s.split, s.powerUps], ['off', false, false, true, true]);
  const off = applyNeeds({ ...DEFAULT_SETUP, powerUps: false });
  assert.deepEqual([off.shield, off.split, off.freeze], [false, false, false]);
  assert.equal(applyNeeds({ ...DEFAULT_SETUP, gobblerMove: 'slow' }).freeze, true);
  const draft = clampSetup({ ...DEFAULT_SETUP, gobblerMove: 'off', freeze: true });
  assert.equal(draft.freeze, true, 'the draft remembers the choice for when moving gobblers come back');
  assert.equal(setupOption('freeze', 'ai', draft).reason, 'Freeze needs moving gobblers.');
});

test('setup drafts survive garbage and remember choices', () => {
  assert.deepEqual(clampSetup(null), { ...DEFAULT_SETUP });
  const s = clampSetup({ theme: 'lava', rounds: '7', holeCount: 99, baseSize: 'x', shield: 'yes', difficulty: 'hard' });
  assert.deepEqual([s.theme, s.rounds, s.holeCount, s.baseSize, s.shield, s.difficulty], ['meadow', 7, 14, 24, true, 'hard']);
  assert.throws(() => setupOption('laser', 'ai', {}));
});

test('surprise me only ever produces available, valid mixes', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 600; seed++) {
    const s = surpriseSetup(rng(seed), { ...DEFAULT_SETUP, difficulty: 'hard' });
    assert.deepEqual(s, clampSetup(s));
    assert.equal(s.difficulty, 'hard', 'bot brains stay as chosen');
    for (const key of OFFABLE) if (s[key] && s[key] !== 'off') assert.equal(SETUP_RULES[key].needs(s), null, `seed ${seed} ${key}`);
    seen.add(`${s.theme}-${s.gobblerMove}`);
  }
  assert.equal(seen.size, 9, 'every theme and movement mix shows up');
});

test('tilt sensitivity and calibration need Tilt to steer', () => {
  assert.equal(clampSettings({}).tiltSteer, true);
  const off = clampSettings({ tiltSteer: false, tiltChosen: true });
  assert.deepEqual(settingOption('tiltSensitivity', off), { offered: true, enabled: false, reason: 'Turn on Tilt to steer first.' });
  assert.equal(settingOption('calibrate', off).offered, false);
  const on = clampSettings({ tiltSteer: true });
  assert.equal(settingOption('tiltSensitivity', on).enabled, true);
  assert.deepEqual([settingOption('calibrate', on).offered, settingOption('calibrate', on).enabled], [true, true]);
  assert.throws(() => settingOption('warp', on));
});

test('puzzles unlock strictly in order', () => {
  for (let trial = 0; trial < 200; trial++) {
    const rand = rng(trial);
    const stars = LEVELS.map(() => Math.floor(rand() * 4) * (rand() < 0.7 ? 1 : 0));
    for (let i = 0; i < LEVELS.length; i++) {
      const open = levelOption(i, { stars });
      assert.equal(open.enabled, i === 0 || stars[i - 1] > 0);
      if (!open.enabled) assert.equal(open.reason, `Clear puzzle ${i} first to unlock this one.`);
    }
  }
});

test('outfits unlock from stars and wins with a friendly reason', () => {
  for (const o of OUTFITS) {
    assert.equal(outfitOption(o, { stars: 99, wins: 99 }).enabled, true);
    const locked = outfitOption(o, { stars: 0, wins: 0 });
    if (o.id === 'none') assert.equal(locked.enabled, true);
    else assert.ok(!locked.enabled && /unlock/.test(locked.reason) && locked.short.length <= 18 && /\d+ \/ \d+/.test(locked.progress), o.id);
  }
});

test('Back always leads somewhere sensible: screens go where they came from, play pauses, pause resumes', () => {
  const states = ['tutorial', 'settings', 'calibrate', 'setup', 'campaign', 'wardrobe', 'place', 'select', 'aim', 'ai', 'resolve', 'handoff', 'round', 'paused', 'over', 'levelover'];
  const targets = new Set(['menu', 'settings', 'setup', 'campaign', 'paused', 'resume']);
  for (const state of states) for (const mode of MODES) for (const freshMatch of [true, false]) for (const from of ['menu', 'settings']) {
    const t = backTarget(state, { mode, freshMatch, tutReturn: from, calibReturn: from });
    assert.ok(targets.has(t), `${state} -> ${t}`);
    assert.notEqual(t, state);
    if (['select', 'aim', 'ai', 'resolve', 'handoff', 'round'].includes(state)) assert.equal(t, 'paused');
  }
  assert.equal(backTarget('menu'), null);
  assert.equal(backTarget('boot'), null);
  assert.equal(backTarget('paused'), 'resume');
  assert.equal(backTarget('place', { freshMatch: true, mode: 'ai' }), 'setup');
  assert.equal(backTarget('place', { freshMatch: false, mode: 'pvp' }), 'paused', 'player 2 never backs into player 1\'s secret placement');
  assert.equal(backTarget('tutorial', { tutReturn: 'settings' }), 'settings');
  assert.equal(backTarget('calibrate', { calibReturn: 'settings' }), 'settings');
  assert.equal(backTarget('over', { mode: 'ai' }), 'menu', 'the match sheet Back matches its Menu button');
  assert.equal(backTarget('levelover', { mode: 'campaign' }), 'campaign');
  assert.throws(() => backTarget('nowhere'));
});

test('presets: Easy, Medium and Hard are distinct, legal and recognised, and theme never breaks a preset', () => {
  assert.deepEqual(PRESET_NAMES, ['easy', 'medium', 'hard']);
  for (const name of PRESET_NAMES) {
    const draft = draftFor({ preset: name, custom: DEFAULT_SETUP, theme: 'ice' });
    const eff = effectiveSetup('ai', draft);
    for (const k of powerKindsFor(eff)) assert.equal(SETUP_RULES[k].needs(eff), null, `${name} never drops an unavailable ${k}`);
    assert.equal(presetOf(draft, 'ai'), name);
    assert.equal(draft.theme, 'ice');
    assert.ok(PRESET_NOTES[name].length > 10 && !/[—;]/.test(PRESET_NOTES[name]));
  }
  assert.equal(presetOf(DEFAULT_SETUP, 'ai'), 'medium', 'the old default is Medium');
  assert.equal(presetOf({ ...PRESETS.hard, difficulty: 'easy' }, 'ai'), 'custom');
  assert.equal(presetOf({ ...PRESETS.hard, difficulty: 'easy' }, 'pvp'), 'hard', 'bot brains do not count with two humans');
  const pull = (name) => effectiveSetup('ai', draftFor({ preset: name, custom: DEFAULT_SETUP, theme: 'meadow' }));
  assert.ok(pull('easy').holeCount < pull('medium').holeCount && pull('medium').holeCount < pull('hard').holeCount);
  assert.ok(pull('easy').baseSize > pull('hard').baseSize);
});

test('stored setups migrate safely from the v1 per-mode drafts and from junk', () => {
  const v1 = { ai: { ...DEFAULT_SETUP, difficulty: 'hard', holeCount: 3, theme: 'windy' }, pvp: { ...DEFAULT_SETUP } };
  const m = migrateSetups(null, v1);
  assert.equal(m.version, 2);
  assert.equal(m.ai.preset, 'custom', 'a hand-tuned v1 setup stays exactly as it was');
  assert.deepEqual(draftFor(m.ai), clampSetup(v1.ai));
  assert.equal(m.pvp.preset, 'medium', 'an untouched v1 setup becomes Medium');
  assert.deepEqual(migrateSetups(m, { ai: { holeCount: 1 } }), m, 'an existing v2 store wins over v1');
  for (const junk of [undefined, 'x', 7, { version: 2, ai: 'nope', pvp: { preset: 'mega' } }, { ai: null }]) {
    const out = migrateSetups(junk, junk);
    for (const mode of ['ai', 'pvp']) {
      assert.ok(PRESET_CHOICES.includes(out[mode].preset));
      assert.deepEqual(draftFor(out[mode]), clampSetup(draftFor(out[mode])));
    }
  }
  assert.equal(migrateSetups(null, null, { difficulty: 'hard', holeCount: 3 }).ai.custom.holeCount, 3, 'legacy settings still seed the bot setup');
});

test('tutorial copy follows the control mode', async () => {
  const { copyMode, TUTORIAL_COPY } = await import('../src/rules.js');
  assert.equal(copyMode(false, true), 'touch');
  assert.equal(copyMode(true, true), 'tilt');
  assert.equal(copyMode(true, false), 'auto');
  const touchWords = /hold (a|the left)|half|button/i;
  assert.ok(!touchWords.test(Object.values(TUTORIAL_COPY.tilt).join(' ')), 'tilt mode shows no touch-steering copy');
  assert.match(TUTORIAL_COPY.auto.steerTitle, /Tilt/);
  assert.match(TUTORIAL_COPY.auto.steerText, /No tilt sensor\? Hold a side/);
  assert.match(TUTORIAL_COPY.touch.steerTitle, /Hold a side/);
  for (const t of Object.values(TUTORIAL_COPY).flatMap(Object.values)) assert.ok(!/[—;]/.test(t), t);
});
