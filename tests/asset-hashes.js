/** SHA-256 of every file sw.js precaches, keyed by path, with the cache name they ship under. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);

export function assetHashes() {
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const cache = sw.match(/const CACHE = '([^']+)';/)[1];
  const assets = JSON.parse(sw.match(/const ASSETS = (\[[^\]]*\]);/)[1].replace(/'/g, '"')).filter((a) => a !== './');
  const files = Object.fromEntries(assets.map((a) => [a, createHash('sha256').update(readFileSync(new URL(a, root))).digest('hex')]));
  return { cache, files };
}
