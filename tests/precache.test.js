import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const sw = read('sw.js');
const assets = JSON.parse(sw.match(/const ASSETS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
const fontCss = sw.match(/const FONT_CSS = '([^']+)'/)[1];
const isLocal = (u) => !/^(https?:|data:|#|mailto:)/.test(u);

function referenced() {
  const refs = new Set(['./', 'index.html']);
  const html = read('index.html');
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) refs.add(m[1]);
  for (const file of readdirSync(new URL('src/', root))) {
    const text = read(`src/${file}`);
    if (file.endsWith('.js')) for (const m of text.matchAll(/(?:import|from)\s*['"](\.\/[^'"]+)['"]/g)) refs.add(`src/${m[1].slice(2)}`);
    if (file.endsWith('.css')) for (const m of text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) if (!m[1].startsWith('data:')) refs.add(`src/${m[1]}`);
  }
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const icon of manifest.icons) refs.add(icon.src);
  return [...refs];
}

test('service worker precaches every local file the page needs', () => {
  for (const ref of referenced().filter(isLocal)) assert.ok(assets.includes(ref), `${ref} missing from sw.js ASSETS`);
  for (const a of assets.filter((x) => x !== './')) assert.ok(existsSync(new URL(a, root)), `${a} listed but missing`);
  for (const file of readdirSync(new URL('src/', root))) assert.ok(assets.includes(`src/${file}`), `src/${file} not precached`);
});

test('service worker precaches the web font stylesheet the page links', () => {
  const remote = referenced().filter((u) => u.startsWith('https://fonts.googleapis.com/css'));
  assert.ok(remote.length > 0);
  for (const u of remote) assert.equal(u.replace(/&amp;/g, '&'), fontCss);
});

test('precached files never change without a CACHE bump', async () => {
  const { assetHashes } = await import('./asset-hashes.js');
  const recorded = JSON.parse(read('tests/asset-hashes.json'));
  const now = assetHashes();
  const changed = Object.keys(now.files).filter((f) => recorded.files[f] !== now.files[f]);
  if (now.cache === recorded.cache) assert.deepEqual(changed, [], `${changed.join(', ')} changed while CACHE is still ${now.cache}: bump CACHE in sw.js, then run node tests/hash-assets.mjs`);
  else assert.fail(`CACHE is ${now.cache} but tests/asset-hashes.json records ${recorded.cache}: run node tests/hash-assets.mjs`);
});
