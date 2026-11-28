/** Rewrites tests/asset-hashes.json from the files sw.js precaches; run after bumping CACHE. */
import { writeFileSync } from 'node:fs';
import { assetHashes } from './asset-hashes.js';

const record = assetHashes();
writeFileSync(new URL('./asset-hashes.json', import.meta.url), `${JSON.stringify(record, null, 2)}\n`);
console.log(`recorded ${Object.keys(record.files).length} files for ${record.cache}`);
