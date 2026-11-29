/** Pure, seeded playfield scenery: theme colours, meadow tufts, flowers, pebbles, bog lily pads, ripples, drifting clouds and wind streaks. */
import { W, H, ZONES, rng } from './logic.js';

export const THEME_TERRAIN = Object.freeze({
  meadow: Object.freeze({
    shore: '#f7e7c4', shoreDeep: '#ecd3a2',
    meadowFoe: '#ffdde4', meadowFoeDeep: '#ffc4d1', meadowFoeBank: '#f2a3b6',
    meadowYou: '#cdf6e8', meadowYouDeep: '#a9ecd5', meadowYouBank: '#86d9bd',
    bog: '#dcd0ff', bogDeep: '#c9b8ff', bogBank: '#ab95f2',
  }),
  ice: Object.freeze({
    shore: '#eaf3fb', shoreDeep: '#cfe0ef',
    meadowFoe: '#fde6ee', meadowFoeDeep: '#f7cfdc', meadowFoeBank: '#e7a9bf',
    meadowYou: '#def7f2', meadowYouDeep: '#bdeee4', meadowYouBank: '#8fd6c7',
    bog: '#cfe5ff', bogDeep: '#b3d3fb', bogBank: '#86b3ea',
  }),
  windy: Object.freeze({
    shore: '#d6eeff', shoreDeep: '#b9dcf5',
    meadowFoe: '#ffe4d4', meadowFoeDeep: '#ffcfb5', meadowFoeBank: '#efa98a',
    meadowYou: '#dcf5dd', meadowYouDeep: '#bfeac2', meadowYouBank: '#8fd09a',
    bog: '#e4e1f5', bogDeep: '#d0cbee', bogBank: '#a9a2d9',
  }),
});

export const TERRAIN = THEME_TERRAIN.meadow;

/** Meadow tints for the colour-blind-safe look: warm orange for the opponent's band and cool sky blue for yours, matching the team colours. */
export const SAFE_MEADOWS = Object.freeze({
  meadowFoe: '#fde7c8', meadowFoeDeep: '#f8d5a6', meadowFoeBank: '#e2ac63',
  meadowYou: '#d9edfb', meadowYouDeep: '#bcdcf3', meadowYouBank: '#80bbe2',
});

/** Terrain colours of a theme for a team colour look. */
export const terrainFor = (theme, palette = 'standard') => {
  const T = THEME_TERRAIN[theme] ?? THEME_TERRAIN.meadow;
  return palette === 'safe' ? { ...T, ...SAFE_MEADOWS } : T;
};

export const BANDS = Object.freeze({
  enemy: { top: ZONES.enemy.top - 16, bottom: ZONES.enemy.bottom + 14 },
  holes: { top: ZONES.holes.top - 10, bottom: ZONES.holes.bottom + 10 },
  player: { top: ZONES.player.top - 14, bottom: ZONES.player.bottom + 16 },
});

const SCENERY_SEED = 20261128;

function sprinkle(rand, count, box, make) {
  return Array.from({ length: count }, () => make({ x: box.left + rand() * (box.right - box.left), y: box.top + rand() * (box.bottom - box.top) }));
}

/** Bank edge offset in world units at x for a band edge, deterministic and gently scalloped. */
export const bankWave = (x, phase) => Math.sin(x / 19 + phase) * 3.2 + Math.sin(x / 7.3 + phase * 2.1) * 1.1;

/** Scenery props for the playfield from a fixed seed; every prop stays inside the world bounds. */
export function terrainProps(seed = SCENERY_SEED) {
  const rand = rng(seed);
  const meadow = (band) => ({ left: 6, right: W - 6, top: band.top + 8, bottom: band.bottom - 8 });
  const shoreTop = { left: 6, right: W - 6, top: 6, bottom: BANDS.enemy.top - 6 };
  const shoreBottom = { left: 6, right: W - 6, top: BANDS.player.bottom + 6, bottom: H - 6 };
  const bog = { left: 10, right: W - 10, top: BANDS.holes.top + 12, bottom: BANDS.holes.bottom - 12 };
  const tuft = (side) => (p) => ({ ...p, side, s: 0.7 + rand() * 0.6, lean: (rand() - 0.5) * 0.6 });
  return {
    tufts: [...sprinkle(rand, 26, meadow(BANDS.enemy), tuft('enemy')), ...sprinkle(rand, 26, meadow(BANDS.player), tuft('player'))],
    flowers: [...sprinkle(rand, 9, meadow(BANDS.enemy), (p) => ({ ...p, side: 'enemy', s: 0.8 + rand() * 0.5, rot: rand() * Math.PI })),
      ...sprinkle(rand, 9, meadow(BANDS.player), (p) => ({ ...p, side: 'player', s: 0.8 + rand() * 0.5, rot: rand() * Math.PI }))],
    pebbles: [...sprinkle(rand, 16, shoreTop, (p) => ({ ...p, r: 1.6 + rand() * 2.6 })), ...sprinkle(rand, 16, shoreBottom, (p) => ({ ...p, r: 1.6 + rand() * 2.6 }))],
    pads: sprinkle(rand, 7, bog, (p) => ({ ...p, r: 7 + rand() * 6, notch: rand() * Math.PI * 2 })),
    ripples: sprinkle(rand, 8, bog, (p) => ({ ...p, phase: rand(), max: 22 + rand() * 18 })),
    clouds: Array.from({ length: 3 }, (_, i) => ({ y: 120 + i * 230 + rand() * 60, w: 120 + rand() * 70, h: 34 + rand() * 18, speed: 4 + rand() * 4, offset: rand() * (W + 300) })),
  };
}

/** Ripple radius and opacity at ambient time t, looping every 4.5 seconds. */
export function rippleAt(ripple, t) {
  const k = (((t / 4.5 + ripple.phase) % 1) + 1) % 1;
  return { r: 3 + k * ripple.max, alpha: 0.16 * (1 - k) };
}

/** Horizontal position of a drifting cloud shadow at ambient time t, wrapping across the field. */
export const cloudX = (cloud, t) => ((((cloud.offset + cloud.speed * t) % (W + 300)) + (W + 300)) % (W + 300)) - 150;

/** Horizontal offset of a wind streak at ambient time t, blowing in the wind's direction and wrapping across the field. */
export const streakX = (ripple, wind, t) => {
  const span = W + 120;
  const x = ripple.x + Math.sign(wind || 1) * t * 70 + ripple.phase * span;
  return (((x % span) + span) % span) - 60;
};
