// The card backs: a pattern, a frame and an emblem, drawn as SVG.
import type { Flavour } from '../../cosmetics/packs/themes.js';
import { retier } from '../../cosmetics/rarity.js';
import type { Rarity } from '../types.js';
import { border, grain, medallion, metal, radial, rect, shade, svg, vignette, type Style, type Texture } from './backArt.js';
import { drawnLater, PATTERNS, type CardBack } from './backKit.js';
import { PACK_BACKS } from './backPack.js';

export type { CardBack };

const W = 200;
const H = 280;
const each = (n: number, make: (i: number) => string): string => Array.from({ length: n }, (_, i) => make(i)).join('');
const poly = (points: readonly number[], fill: string, extra = ''): string => `<polygon points="${points.join(' ')}" fill="${fill}" ${extra}/>`;
const circle = (x: number, y: number, r: number, fill: string, extra = ''): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const path = (d: string, stroke: string, width: number, fill = 'none'): string =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const star = (x: number, y: number, outer: number, inner: number, points: number, fill: string, extra = ''): string =>
  poly(
    Array.from({ length: points * 2 }, (_, i) => {
      const a = (i * Math.PI) / points - Math.PI / 2;
      const d = i % 2 ? inner : outer;
      return [+(x + Math.cos(a) * d).toFixed(1), +(y + Math.sin(a) * d).toFixed(1)];
    }).flat(),
    fill,
    extra,
  );

/** Emblems are drawn round (0, 0) in a box about 100 across; `a` is the bright colour, `b` the dark. */
type Emblem = (a: string, b: string) => string;

const EMBLEMS = {
  ball: (a, b) => circle(0, 0, 44, a) + path('M-44 0 H44 M0 -44 V44 M-31 -31 C-8 -12 -8 12 -31 31 M31 -31 C8 -12 8 12 31 31', b, 4) + circle(0, 0, 44, 'none', `stroke="${b}" stroke-width="4"`),
  hoop: (a, b) => path('M-40 -10 L-22 42 H22 L40 -10 M-26 -10 L12 42 M26 -10 L-12 42 M0 -10 L24 24 M0 -10 L-24 24', a, 4) + `<ellipse cy="-10" rx="44" ry="11" fill="none" stroke="${b}" stroke-width="9"/>` + `<ellipse cy="-10" rx="44" ry="11" fill="none" stroke="#ff6a1a" stroke-width="5"/>`,
  crown: (a, b) => poly([-48, 30, -52, -28, -24, -4, 0, -44, 24, -4, 52, -28, 48, 30], a, `stroke="${b}" stroke-width="5"`) + circle(0, 12, 7, b) + circle(-26, 14, 5, b) + circle(26, 14, 5, b),
  star: (a, b) => star(0, 2, 52, 22, 5, a, `stroke="${b}" stroke-width="5"`),
  sun: (a, b) => star(0, 0, 52, 34, 14, a) + circle(0, 0, 26, b) + circle(0, 0, 17, a),
  moon: (a) => path('M14 -44 A46 46 0 1 0 14 44 A36 36 0 1 1 14 -44z', 'none', 0, a) + star(30, -8, 13, 4, 4, a),
  eye: (a, b) => path('M-52 0 Q0 -44 52 0 Q0 44 -52 0z', a, 6, b) + circle(0, 0, 18, a) + circle(0, 0, 8, b) + circle(-5, -5, 3, '#fff'),
  skull: (a, b) => path('M0 -46 C34 -46 46 -22 42 2 C40 16 28 16 28 28 V40 H-28 V28 C-28 16 -40 16 -42 2 C-46 -22 -34 -46 0 -46z', b, 4, a) + circle(-17, -6, 11, b) + circle(17, -6, 11, b) + poly([-6, 14, 6, 14, 0, 2], b) + path('M-13 40 V28 M0 40 V28 M13 40 V28', b, 4),
  flame: (a, b) => path('M0 -52 C10 -24 40 -14 38 16 C37 40 20 50 0 50 C-20 50 -38 38 -38 16 C-38 0 -28 -8 -22 -20 C-18 -8 -12 -6 -8 -4 C-14 -26 -6 -40 0 -52z', 'none', 0, a) + path('M2 4 C12 18 20 22 18 34 C16 46 -14 46 -16 32 C-17 20 -4 18 2 4z', 'none', 0, b),
  bolt: (a, b) => poly([8, -52, -30, 8, -4, 8, -12, 52, 32, -12, 4, -12, 20, -52], a, `stroke="${b}" stroke-width="5"`),
  gem: (a, b) => poly([-44, -16, -22, -40, 22, -40, 44, -16, 0, 46], a, `stroke="${b}" stroke-width="5"`) + path('M-44 -16 H44 M-22 -40 L-12 -16 L0 46 L12 -16 L22 -40 M-12 -16 L0 -40 L12 -16', b, 3),
  shield: (a, b) => path('M0 -48 L40 -34 V4 C40 26 20 42 0 50 C-20 42 -40 26 -40 4 V-34z', b, 6, a) + path('M0 -32 V32 M-24 -8 H24', b, 8),
  swords: (a, b) => path('M-36 36 L34 -40 M36 36 L-34 -40', a, 11) + path('M-44 20 L-18 46 M44 20 L18 46', a, 8) + circle(-41, 42, 7, b, `stroke="${a}" stroke-width="4"`) + circle(41, 42, 7, b, `stroke="${a}" stroke-width="4"`),
  paw: (a) => `<ellipse cy="18" rx="28" ry="24" fill="${a}"/>` + circle(-32, -10, 12, a) + circle(-12, -30, 13, a) + circle(14, -30, 13, a) + circle(34, -10, 12, a),
  heart: (a, b) => path('M0 42 C-64 0 -40 -50 0 -20 C40 -50 64 0 0 42z', b, 5, a),
  yinyang: (a, b) => circle(0, 0, 46, a) + path('M0 -46 A46 46 0 0 1 0 46 A23 23 0 0 1 0 0 A23 23 0 0 0 0 -46z', 'none', 0, b) + circle(0, -23, 7, b) + circle(0, 23, 7, a) + circle(0, 0, 46, 'none', `stroke="${a}" stroke-width="4"`),
  leaf: (a, b) => path('M0 -50 C38 -28 40 16 0 46 C-40 16 -38 -28 0 -50z', 'none', 0, a) + path('M0 -36 V52 M0 -6 L18 -22 M0 10 L-20 -8 M0 24 L18 8', b, 4),
  snow: (a) => each(6, (i) => `<g transform="rotate(${i * 60})">${path('M0 0 V-48 M0 -30 L-13 -43 M0 -30 L13 -43 M0 -15 L-9 -23 M0 -15 L9 -23', a, 5)}</g>`),
  spiral: (a) => path(Array.from({ length: 90 }, (_, i) => `${i ? 'L' : 'M'}${(Math.cos(i * 0.22) * i * 0.56).toFixed(1)} ${(Math.sin(i * 0.22) * i * 0.56).toFixed(1)}`).join(' '), a, 6),
  anchor: (a) => circle(0, -36, 10, 'none', `stroke="${a}" stroke-width="7"`) + path('M0 -26 V46 M-22 -12 H22 M-42 14 Q-34 46 0 46 Q34 46 42 14 M-48 22 L-42 12 L-32 20 M48 22 L42 12 L32 20', a, 8),
  atom: (a, b) => each(3, (i) => `<ellipse rx="50" ry="18" transform="rotate(${i * 60})" fill="none" stroke="${a}" stroke-width="4"/>`) + circle(0, 0, 11, b, `stroke="${a}" stroke-width="4"`),
  trophy: (a, b) => path('M-28 -40 H28 V-12 C28 8 14 18 0 18 C-14 18 -28 8 -28 -12z', b, 4, a) + path('M-28 -30 H-44 C-44 -8 -34 -2 -24 -2 M28 -30 H44 C44 -8 34 -2 24 -2', a, 7) + poly([-6, 16, 6, 16, 10, 34, -10, 34], a) + `<rect x="-24" y="34" width="48" height="13" fill="${a}" stroke="${b}" stroke-width="3"/>`,
  mask: (a, b) => path('M-48 -18 Q0 -36 48 -18 Q50 18 26 24 Q10 26 0 8 Q-10 26 -26 24 Q-50 18 -48 -18z', b, 5, a) + `<ellipse cx="-23" cy="-2" rx="12" ry="7" fill="${b}"/><ellipse cx="23" cy="-2" rx="12" ry="7" fill="${b}"/>`,
  peace: (a) => circle(0, 0, 44, 'none', `stroke="${a}" stroke-width="9"`) + path('M0 -44 V44 M0 4 L-31 31 M0 4 L31 31', a, 9),
  mark: (a, b) => circle(0, 0, 44, b, `stroke="${a}" stroke-width="6"`) + `<text y="16" font-family="Arial Black, sans-serif" font-size="46" text-anchor="middle" fill="${a}">PT</text>`,
} satisfies Record<string, Emblem>;

/** Which of the first backs are about the game on the hardwood; they are bound like a ball. */
const HARDWOOD = new Set<keyof typeof PATTERNS>(['court']);
const BALL_EMBLEMS = new Set<keyof typeof EMBLEMS>(['ball', 'hoop', 'trophy']);
const PRICE_TIER: Record<string, number> = { common: 2, rare: 4, epic: 6, legendary: 8 };

/** A back before it has its picture: `draw` makes it when the back is first shown. */
type Sketch = Omit<CardBack, 'svg'> & { draw: () => string };

function back(name: string, rarity: Rarity, blurb: string, pattern: keyof typeof PATTERNS, emblem: keyof typeof EMBLEMS, ground: string, ink: string, bright: string): Sketch {
  const style: Style = HARDWOOD.has(pattern) || BALL_EMBLEMS.has(emblem) ? 'court' : 'arcane';
  const surface: Texture = style === 'court' ? 'leather' : pattern === 'waves' || pattern === 'rings' ? 'velvet' : pattern === 'checks' || pattern === 'grid' ? 'steel' : 'cloth';
  const tier = PRICE_TIER[rarity] ?? 3;
  const body = (): string =>
    `<defs>${radial('bg', 100, 130, 190, [[0, shade(ground, 0.18)], [0.7, ground], [1, shade(ground, -0.6)]])}${metal('em', bright, 46)}</defs>` +
    rect(0, 0, W, H, 'url(#bg)') + `<g opacity="0.3">${PATTERNS[pattern](ink)}</g>` + grain(surface) + vignette(0.7) +
    medallion(style, EMBLEMS[emblem]('url(#em)', shade(ground, -0.3)), ground, bright, ink, tier) + border(style, bright, ink, tier);
  return { id: `back-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, rarity, blurb, edge: bright, draw: () => svg(body()) };
}

const BASE: readonly Sketch[] = [
  back('Game Ball', 'common', 'Leather on hardwood.', 'court', 'ball', '#3a2210', '#c98a45', '#ff9a3c'),
  back('Nothing But Net', 'rare', 'Swish.', 'grid', 'hoop', '#10203a', '#4a74b8', '#f2f6ff'),
  back('Dynasty', 'legendary', 'Five rings and counting.', 'rays', 'crown', '#2a0f45', '#7a3fb0', '#ffd24a'),
  back('All-Star', 'epic', 'Selected.', 'burst', 'star', '#0d1b4c', '#d62f4a', '#ffffff'),
  back('The Larry', 'legendary', 'The big gold one.', 'sparkles', 'trophy', '#141414', '#e8c15a', '#ffd86b'),
  back('Hustle Card', 'common', 'First one to the floor.', 'chevrons', 'bolt', '#12161f', '#3a4a6a', '#ffd23f'),
  back('Buckets', 'common', 'You know what this is for.', 'dots', 'ball', '#2b0d12', '#8a2638', '#ff8a2a'),
  back('Iced Veins', 'rare', 'Never rattled.', 'hexes', 'snow', '#08283a', '#2d7ea6', '#d8f6ff'),
  back('Heat Check', 'rare', 'Three in a row and still shooting.', 'waves', 'flame', '#2a0a05', '#a8340f', '#ffb22e'),
  back('Lockdown', 'common', 'Nobody gets by.', 'scales', 'shield', '#10241a', '#2f6b4a', '#e6f2ea'),
  back('Midnight Sun', 'rare', 'Gold on black.', 'rings', 'sun', '#0b0b12', '#4a3a10', '#ffcf3d'),
  back('Crescent', 'common', 'A quiet night.', 'sparkles', 'moon', '#141a3a', '#aab6ff', '#e8ecff'),
  back('The Watcher', 'epic', 'It sees your hand.', 'rays', 'eye', '#14051f', '#5b1f7a', '#ff5fd2'),
  back('Jolly Roger', 'rare', 'No quarter.', 'diagonal', 'skull', '#101010', '#3a3a3a', '#f0ead8'),
  back('Inferno Seal', 'epic', 'Handle with tongs.', 'burst', 'flame', '#1a0500', '#ff5a1f', '#ffd35a'),
  back('High Voltage', 'common', 'Do not touch.', 'chevrons', 'bolt', '#1c1a00', '#8a7a00', '#ffee33'),
  back('Flawless', 'legendary', 'Not a scratch.', 'diamonds', 'gem', '#062b33', '#1c7f8f', '#bafaff'),
  back('Steel Guard', 'common', 'Solid.', 'checks', 'shield', '#1b2028', '#3a4453', '#c9d3e2'),
  back('En Garde', 'rare', 'Crossed and ready.', 'diamonds', 'swords', '#22140c', '#6a4228', '#e8d2a8'),
  back('Good Dog', 'common', 'The best one.', 'dots', 'paw', '#2a1c10', '#7a5534', '#ffd9a0'),
  back('Sweetheart', 'common', 'For your favourite opponent.', 'dots', 'heart', '#3a0f26', '#a8336a', '#ff9ac4'),
  back('Balance', 'rare', 'Offence and defence.', 'waves', 'yinyang', '#15161c', '#4a4d5e', '#f4f4f6'),
  back('Evergreen', 'common', 'Fresh legs.', 'scales', 'leaf', '#0c2415', '#2c6b3a', '#a6e87a'),
  back('Cold Snap', 'common', 'Brick city.', 'sparkles', 'snow', '#132a44', '#9fd0ff', '#ffffff'),
  back('Vertigo', 'epic', 'Do not stare.', 'rings', 'spiral', '#0a0a0a', '#6a2cff', '#2ee6ff'),
  back('Set Sail', 'common', 'Deep waters.', 'waves', 'anchor', '#0b1f3a', '#1f4f86', '#e8d9a0'),
  back('Big Brain', 'rare', 'Film study.', 'grid', 'atom', '#08121f', '#1e5a7a', '#6ff0d0'),
  back('Phantom', 'epic', 'Who was that?', 'hexes', 'mask', '#100820', '#46307a', '#d8c8ff'),
  back('Good Vibes', 'common', 'No trash talk.', 'rays', 'peace', '#123a3a', '#e0a020', '#fff6d8'),
  back('House Original', 'common', 'The classic violet.', 'diagonal', 'mark', '#241d49', '#4a3d88', '#b9aefc'),
  back('Banner Night', 'epic', 'Hung from the rafters.', 'chevrons', 'trophy', '#3a0a14', '#8a1a2a', '#ffd86b'),
  back('Purple Reign', 'rare', 'Royalty.', 'diamonds', 'crown', '#26084a', '#6a2aa8', '#ffc93c'),
  back('Thunderclap', 'epic', 'Loud city.', 'burst', 'bolt', '#04213f', '#ff6a2a', '#4ab8ff'),
  back('Mamba', 'legendary', 'Scales and a stare.', 'scales', 'eye', '#14120a', '#5a4a12', '#ffd21f'),
  back('Bone Zone', 'rare', 'Spooky buckets.', 'checks', 'skull', '#1a1424', '#3c2d55', '#b8ffcf'),
  back('Synth Sunset', 'epic', 'Drive all night.', 'grid', 'sun', '#1c0630', '#ff2d95', '#ffe45e'),
  back('Champion Seal', 'legendary', 'Proof you did it.', 'rays', 'star', '#2a1c00', '#b8860b', '#fff2b8'),
  back('Koi Pond', 'rare', 'Still water.', 'waves', 'yinyang', '#0a3340', '#1f8a8a', '#ff9a6a'),
  back('Nightshade', 'rare', 'Something in the garden.', 'sparkles', 'leaf', '#1a0830', '#9a5aff', '#e0b8ff'),
  back('Wolfpack', 'rare', 'Run together.', 'chevrons', 'paw', '#14181f', '#46526a', '#dfe8f5'),
  back('Blood Oath', 'epic', 'Signed.', 'diagonal', 'swords', '#24030a', '#6a0a1a', '#ff5a6a'),
  back('Galaxy Brain', 'epic', 'Seven moves ahead.', 'sparkles', 'atom', '#090420', '#8a7aff', '#ff8ad8'),
  back('Green Light', 'common', 'Shoot it.', 'burst', 'ball', '#062a18', '#1f8a4a', '#8affb0'),
  back('Rim Rocker', 'rare', 'Still shaking.', 'burst', 'hoop', '#1f0d05', '#c2410c', '#ffffff'),
  back('Gold Standard', 'legendary', 'Pure.', 'diamonds', 'gem', '#3a2a00', '#d9a32b', '#fff6cc'),
  back('Guardian', 'rare', 'Paint protector.', 'hexes', 'shield', '#0a1a3a', '#2a4aa0', '#ffd86b'),
  back('Carnival', 'common', 'Step right up.', 'rays', 'star', '#7a0f1f', '#f2e6c8', '#ffd23f'),
  back('Hypnotic', 'rare', 'You are getting sleepy.', 'rings', 'eye', '#001a1a', '#00a88a', '#baffee'),
  back('Love of the Game', 'epic', 'All heart.', 'court', 'heart', '#2a1408', '#c98a45', '#ff4d5e'),
  back('Founders Edition', 'legendary', 'You were here first.', 'burst', 'mark', '#0c0c10', '#c9a227', '#ffe48a'),
];

/** The theme each of the first backs belongs to; the later ones carry their own. */
const THEMED: Record<Flavour, readonly string[]> = {
  magic: ['Crescent', 'The Watcher', 'Inferno Seal', 'Flawless', 'Phantom', 'Vertigo', 'Koi Pond', 'Nightshade', 'Hypnotic', 'House Original', 'Founders Edition', 'Galaxy Brain', 'Evergreen'],
  scrolls: ['Jolly Roger', 'Steel Guard', 'En Garde', 'Wolfpack', 'Blood Oath', 'Bone Zone', 'Set Sail', 'Gold Standard', 'Good Dog', 'Midnight Sun'],
  hoops: ['Game Ball', 'Nothing But Net', 'Dynasty', 'The Larry', 'Hustle Card', 'Buckets', 'Iced Veins', 'Heat Check', 'Lockdown', 'Balance', 'Cold Snap', 'Big Brain', 'Banner Night', 'Purple Reign', 'Thunderclap', 'Mamba', 'Green Light', 'Rim Rocker', 'Guardian', 'Love of the Game', 'Champion Seal'],
  usa: ['All-Star', 'High Voltage', 'Sweetheart', 'Good Vibes', 'Synth Sunset', 'Carnival'],
};
/** The two that top their theme, so that every theme has a back of the highest rarity. */
const TOP = new Set(['Founders Edition', 'The Larry']);
const themeOf = new Map(Object.entries(THEMED).flatMap(([flavour, names]) => names.map((name) => [name, flavour as Flavour] as const)));

export const BACKS: readonly CardBack[] = [
  ...retier(BASE).map(({ draw, ...b }) => drawnLater({ ...b, flavour: themeOf.get(b.name)!, ...(TOP.has(b.name) ? { rarity: 'super-epic-legendary' as const } : {}) }, draw)),
  ...PACK_BACKS,
];
