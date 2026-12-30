// Scratch cards: dropped by finished games, in thirty rarities, some of them themed. Pure; profile.ts
// keeps the cards and pays what they win.

const NAMED: readonly (readonly [string, string])[] = [
  ['Paper', '#c9c2b0'], ['Cardboard', '#a9805a'], ['Tin', '#9aa4ad'], ['Copper', '#c4713f'], ['Bronze', '#b08237'],
  ['Iron', '#6f7682'], ['Steel', '#8fa3b8'], ['Silver', '#cfd8e3'], ['Gold', '#f2c230'], ['Platinum', '#dfe9ef'],
  ['Palladium', '#b9c6d6'], ['Cobalt', '#2f62d9'], ['Jade', '#2fae7a'], ['Pearl', '#efe4ee'], ['Amber', '#f2a01e'],
  ['Topaz', '#ffcf5c'], ['Garnet', '#a3213c'], ['Amethyst', '#9b59d0'], ['Sapphire', '#1d4ed8'], ['Emerald', '#0f9d58'],
  ['Ruby', '#e11d48'], ['Diamond', '#9fe8ff'], ['Obsidian', '#2b2438'], ['Opal', '#8ef0d8'], ['Mithril', '#a8c8ff'],
  ['Adamant', '#5b2a86'], ['Celestial', '#6fb6ff'], ['Mythic', '#ff6a1f'], ['Ancient', '#8a6a12'], ['Divine', '#fff3a6'],
];

/** How much rarer each rarity is than the one before it. */
const STEP = 0.85;
const weights = NAMED.map((_, i) => STEP ** i);
const TOTAL = weights.reduce((a, b) => a + b, 0);

/** Lowest first. `rolls`: what a money win pays; `chance`: of a dropped card being this one. */
export const SCRATCH_TIERS = NAMED.map(([name, color], i) => ({ name, color, rolls: Math.round((10 * 1.18 ** i) / 5) * 5, chance: weights[i]! / TOTAL }));

export const SCRATCH_THEMES = {
  magic: { label: 'Magic: The Gathering', icons: ['🧙', '💧', '🌳', '☀️', '💀', '🔮'] },
  scrolls: { label: 'Skyrim', icons: ['🐉', '⚔️', '🛡️', '🏹', '📜', '🗡️'] },
  hoops: { label: 'NBA', icons: ['🏀', '🏆', '👟', '🥇', '🔔', '📣'] },
  usa: { label: 'America', icons: ['🦅', '🗽', '🎆', '⭐', '🍔', '🤠'] },
} as const;
export type ScratchTheme = keyof typeof SCRATCH_THEMES;
const THEMES = Object.keys(SCRATCH_THEMES) as ScratchTheme[];
const PLAIN = ['🍕', '👑', '🔥', '🧀', '🌶️', '🃏'];
export const MONEY_ICON = '💰';
export const PRIZE_ICON = '🎁';

/** Of any card: how often it wins Pizza Rolls. */
export const MONEY_CHANCE = 0.2;
/** Of the cards dropped: how many are themed. */
export const THEMED_CHANCE = 0.2;
/** Of a themed card: how often it wins something out of its chest. One card in a hundred over all. */
export const ITEM_CHANCE = 0.01 / THEMED_CHANCE;

export interface ScratchCard {
  id: string;
  /** An index of SCRATCH_TIERS. */
  tier: number;
  theme?: ScratchTheme;
}

export const SCORE_PER_CARD = 30;
export const MAX_DROPS = 6;
/** The most cards kept unscratched; the oldest go first. */
export const CARDS_KEPT = 200;

/** One for winning and one for every thirty points of performance score; playing alone drops nothing. */
export const cardsFor = (score: number, won: boolean): number => Math.min(MAX_DROPS, (won ? 1 : 0) + Math.floor(Math.max(0, score) / SCORE_PER_CARD));

export function dropCard(id: string, random: () => number): ScratchCard {
  let at = random();
  const found = SCRATCH_TIERS.findIndex((t) => (at -= t.chance) < 0);
  const card: ScratchCard = { id, tier: found < 0 ? 0 : found };
  if (random() < THEMED_CHANCE) card.theme = THEMES[Math.floor(random() * THEMES.length)]!;
  return card;
}

export type Prize = 'money' | 'item' | 'none';

export function prizeOf(card: ScratchCard, random: () => number): Prize {
  const at = random();
  if (at < MONEY_CHANCE) return 'money';
  return card.theme && at < MONEY_CHANCE + ITEM_CHANCE ? 'item' : 'none';
}

function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const at = Math.floor(random() * (i + 1));
    [list[i], list[at]] = [list[at]!, list[i]!];
  }
  return list;
}

/** The nine places: three of the prize's icon for a win, and never three of anything else. */
export function cellsFor(card: ScratchCard, prize: Prize, random: () => number): string[] {
  const winning = prize === 'none' ? [] : Array<string>(3).fill(prize === 'money' ? MONEY_ICON : PRIZE_ICON);
  const icons: readonly string[] = card.theme ? SCRATCH_THEMES[card.theme].icons : PLAIN;
  // Two of the money bag may show on a card that does not win it: so near.
  const spare = [...icons, ...(prize === 'none' ? [MONEY_ICON] : [])].flatMap((icon) => [icon, icon]);
  return shuffle([...winning, ...shuffle(spare, random).slice(0, 9 - winning.length)], random);
}

/** A card as stored, or null for anything else. */
export function cardOf(raw: unknown): ScratchCard | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !Number.isInteger(r.tier) || !SCRATCH_TIERS[r.tier as number]) return null;
  const card: ScratchCard = { id: r.id, tier: r.tier as number };
  if (typeof r.theme === 'string' && Object.hasOwn(SCRATCH_THEMES, r.theme)) card.theme = r.theme as ScratchTheme;
  return card;
}
