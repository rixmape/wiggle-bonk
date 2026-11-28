/** Cosmetic blip outfits: face and chest accessories that never change a team's body shape or topper, plus saved stats that unlock them. */
export const OUTFITS = Object.freeze([
  { id: 'none', name: 'Just me', unlock: {} },
  { id: 'bowtie', name: 'Bow tie', unlock: { wins: 1 } },
  { id: 'shades', name: 'Cool shades', unlock: { stars: 3 } },
  { id: 'moustache', name: 'Moustache', unlock: { stars: 9 } },
  { id: 'starspecs', name: 'Star specs', unlock: { wins: 3 } },
  { id: 'monocle', name: 'Monocle', unlock: { stars: 24 } },
].map((o) => Object.freeze({ ...o, layer: 'face' })));

export const outfitById = (id) => OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];

/** Valid saved stats from any untrusted input: matches won against bots or friends. */
export function clampStats(raw) {
  const n = Math.round(Number(raw && typeof raw === 'object' ? raw.wins : 0));
  return { wins: Number.isFinite(n) ? Math.max(0, n) : 0 };
}

/** Stats after a match: a viewer win adds one. */
export const recordWin = (stats, won) => ({ wins: clampStats(stats).wins + (won ? 1 : 0) });
