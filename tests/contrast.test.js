import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PALETTE, TEAM_COLORS } from '../src/render.js';
import { THEME_TERRAIN, SAFE_MEADOWS, terrainFor } from '../src/terrain.js';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const token = (name) => {
  const m = root.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!m) throw new Error(`missing token --${name}`);
  return m[1];
};
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const BODY = 4.5;
const LARGE = 3;
const pairs = [
  ['ink', 'paper', BODY, 'body text, cards, buttons'],
  ['ink', 'sun', BODY, 'primary buttons, toasts, TAP labels'],
  ['ink', 'mint', BODY, 'Play with Friend button, player 1 handoff'],
  ['ink', 'melon', BODY, 'player 2 handoff, OUCH toast'],
  ['ink', 'lilac', BODY, 'miss toast'],
  ['ink', 'mint-soft', BODY, 'player zone'],
  ['ink', 'melon-soft', BODY, 'fit note, enemy zone'],
  ['paper', 'ink', BODY, 'prompt bar'],
  ['sun', 'ink', BODY, 'value chips'],
  ['paper', 'grape', BODY, 'menu tagline and keyboard hint'],
  ['sun', 'grape', LARGE, 'screen titles and calibration step counter, bold 20px and up'],
  ['ink', 'sky', BODY, 'Daily Board button'],
  ['grape-deep', 'paper', BODY, 'round and match kicker'],
  ['ink', 'lilac', BODY, 'Puzzles and Wardrobe buttons, locked tiles, reasons'],
  ['ink', 'mint-soft', BODY, 'chosen power-up chips'],
];

test('every text and background pair meets WCAG AA', () => {
  for (const [fg, bg, min, use] of pairs) {
    const r = ratio(token(fg), token(bg));
    assert.ok(r >= min, `${fg} on ${bg} (${use}) is ${r.toFixed(2)}:1, needs ${min}:1`);
  }
});

test('canvas palette matches the CSS tokens', () => {
  const map = { ink: 'ink', paper: 'paper', grape: 'grape', mint: 'mint', melon: 'melon', sun: 'sun', lilac: 'lilac', mintSoft: 'mint-soft', melonSoft: 'melon-soft', sky: 'sky' };
  for (const [js, cssName] of Object.entries(map)) assert.equal(PALETTE[js].toLowerCase(), token(cssName).toLowerCase(), js);
});

test('blip and gobbler outlines stand out on every terrain colour of every theme', () => {
  for (const [theme, TERRAIN] of Object.entries(THEME_TERRAIN)) {
    for (const [name, hex] of Object.entries(TERRAIN)) {
      const r = ratio(token('ink'), hex);
      assert.ok(r >= 4.5, `${theme}: ink outline on ${name} is ${r.toFixed(2)}:1`);
    }
    for (const bg of [TERRAIN.bog, TERRAIN.bogDeep]) assert.ok(ratio(token('ink'), bg) >= 7, `${theme}: gobbler mouths pop on the bog`);
    for (const bg of [TERRAIN.meadowFoe, TERRAIN.meadowYou, TERRAIN.bog, TERRAIN.shore]) assert.ok(ratio(token('ink'), bg) >= 10, `${theme}: tracer ink casing reads on every band`);
  }
});

test('power-up badges and frozen gobbler rims keep ink icons readable', () => {
  for (const fill of [PALETTE.sun, PALETTE.mint, PALETTE.sky]) assert.ok(ratio(token('ink'), fill) >= 4.5, `ink on ${fill}`);
});

const CVD = {
  none: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const simulate = (hex, m) => { const c = linear(hex); return m.map((r) => Math.min(1, Math.max(0, r[0] * c[0] + r[1] * c[1] + r[2] * c[2]))); };
const lab = ([r, g, b]) => {
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const deltaE = (a, b, m) => { const p = lab(simulate(a, m)), q = lab(simulate(b, m)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('the colour-blind-safe look keeps teams and gobblers apart under protan, deutan and tritan vision (Machado 2009, full severity)', () => {
  const safe = TEAM_COLORS.safe;
  const std = TEAM_COLORS.standard;
  for (const [kind, m] of Object.entries(CVD)) {
    const teams = deltaE(safe.player, safe.enemy, m);
    assert.ok(teams >= 60, `${kind}: safe teams differ by ${teams.toFixed(1)} ΔE`);
    if (kind === 'protan' || kind === 'deutan') assert.ok(teams > deltaE(std.player, std.enemy, m) * 2, `${kind}: safe teams beat the standard look`);
    for (const side of ['player', 'enemy']) assert.ok(deltaE(safe.gobbler, safe[side], m) >= 25, `${kind}: gobbler rim stands apart from ${side} blips`);
  }
  for (const side of ['player', 'enemy']) assert.ok(ratio(token('ink'), safe[side]) >= 4.5, `ink outline on safe ${side}`);
  assert.ok(ratio(safe.gobbler, token('ink')) >= 2.4, 'safe gobbler rim rings the ink mouth');
  for (const T of Object.values(THEME_TERRAIN)) for (const bg of [T.bog, T.bogDeep]) assert.ok(ratio(safe.gobbler, bg) >= 3, `safe gobbler rim on ${bg}`);
});

test('the CSS team tokens match the canvas looks', () => {
  const block = css.slice(css.indexOf('body[data-palette="safe"]'), css.indexOf('}', css.indexOf('body[data-palette="safe"]')));
  const value = (name) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1].toLowerCase();
  assert.equal(value('team-you'), TEAM_COLORS.safe.player);
  assert.equal(value('team-foe'), TEAM_COLORS.safe.enemy);
  assert.equal(value('gobbler-rim'), TEAM_COLORS.safe.gobbler);
  assert.equal(TEAM_COLORS.standard.player, PALETTE.mint);
  assert.equal(TEAM_COLORS.standard.enemy, PALETTE.melon);
});

test('the colour-blind look also retints the meadows so the two home bands stay apart under every simulation', () => {
  for (const theme of Object.keys(THEME_TERRAIN)) {
    const safe = terrainFor(theme, 'safe');
    for (const key of Object.keys(SAFE_MEADOWS)) assert.ok(ratio(token('ink'), safe[key]) >= 4.5, `${theme}: ink on safe ${key}`);
    for (const key of ['meadowFoe', 'meadowYou']) assert.ok(ratio(token('ink'), safe[key]) >= 10, `${theme}: tracer casing on safe ${key}`);
    assert.equal(terrainFor(theme, 'standard'), THEME_TERRAIN[theme]);
  }
  for (const [kind, m] of Object.entries(CVD)) {
    const safe = deltaE(SAFE_MEADOWS.meadowFoe, SAFE_MEADOWS.meadowYou, m);
    const std = deltaE(THEME_TERRAIN.meadow.meadowFoe, THEME_TERRAIN.meadow.meadowYou, m);
    assert.ok(safe >= 20, `${kind}: safe meadows differ by ${safe.toFixed(1)} ΔE`);
    if (kind === 'protan' || kind === 'deutan') assert.ok(safe > std * 3, `${kind}: safe meadows beat the standard tints`);
  }
});
