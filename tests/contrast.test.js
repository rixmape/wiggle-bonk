import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PALETTE } from '../src/render.js';
import { THEME_TERRAIN } from '../src/terrain.js';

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
  ['sun', 'grape', LARGE, 'screen titles and tutorial counter, bold 20px and up'],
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
