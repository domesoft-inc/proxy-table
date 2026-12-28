// What a computer player has to show for itself: a level, what someone of that level would have
// earned, and the cosmetics that would have bought. Pure; the room draws one for each bot it seats.
// It is all for show: none of it touches how the bot plays, and nobody's profile is changed.
import { CARD_KINDS, CHESTS, ITEM_ENTRIES, SLOTS, TIERS, itemEntry, rollChest, type Look } from './catalog.js';

export const PERSONAS = [
  { id: 'butler', label: 'Butler', line: 'Dry, polite and brief.' },
  { id: 'friendly', label: 'Friendly', line: 'Glad to be here.' },
  { id: 'saint', label: 'Saint', line: 'Wholesome to a fault.' },
  { id: 'coach', label: 'Coach', line: 'Cheers you on and gives notes.' },
  { id: 'rude', label: 'Rude', line: 'No manners at all. Swears.' },
  { id: 'mean', label: 'Mean', line: 'Goes for the throat. Swears.' },
  { id: 'evil', label: 'Evil', line: 'A villain who means every word.' },
  { id: 'salty', label: 'Sore loser', line: 'It is never their fault. Swears.' },
  { id: 'braggart', label: 'Show-off', line: 'The greatest of all time, ask them.' },
  { id: 'goblin', label: 'Goblin', line: 'UNHINGED.' },
] as const;
export type PersonaId = (typeof PERSONAS)[number]['id'];
export const isPersona = (v: unknown): v is PersonaId => PERSONAS.some((p) => p.id === v);

export const MAX_BOT_LEVEL = 1_000_000;

/**
 * Half the time the level is near what the people at the table average. Otherwise anything from 1
 * to a million, the higher the rarer: about one in ten is past 10,000 and one in twenty past 100,000.
 */
export function pickLevel(around: number | null, random: () => number): number {
  const clamp = (n: number): number => Math.min(MAX_BOT_LEVEL, Math.max(1, Math.round(n)));
  if (around !== null && random() < 0.5) return clamp(around + (random() * 2 - 1) * Math.max(2, around * 0.15));
  return clamp(10 ** (6 * random() ** 4));
}

export interface BotKit {
  level: number;
  /** Chests opened on the way there. */
  chests: number;
  /** Pizza Rolls still unspent. */
  rolls: number;
  /** Item ids owned. */
  items: string[];
}

/** Past this many chests the collection is complete. */
const EVERYTHING_AT = 5000;
const MOST_SPINS = 1500;
/** Over an average game, Pizza Rolls earned for each XP earned. */
const ROLLS_PER_XP = 0.9;

/** One chest at level 1 and one for every even level after it. */
export const chestsBy = (level: number): number => (level < 1 ? 0 : 1 + Math.floor(level / 2));
/** 50 XP for level 1, then 100, 200, 300 and so on. */
export const xpBy = (level: number): number => (level < 1 ? 0 : 50 + 50 * level * (level - 1));
export const rollsBy = (level: number): number => Math.floor(xpBy(level) * ROLLS_PER_XP);

export function kitFor(level: number, random: () => number): BotKit {
  const chests = chestsBy(level);
  let rolls = rollsBy(level);
  const owned = new Set<string>();
  if (chests >= EVERYTHING_AT) for (const item of ITEM_ENTRIES) owned.add(item.id);
  else {
    for (let i = 0; i < Math.min(chests, MOST_SPINS); i++) {
      const chest = CHESTS[Math.min(CHESTS.length - 1, Math.floor(random() * CHESTS.length))]!;
      owned.add(rollChest(chest, (id) => owned.has(id), random).id);
    }
  }
  // What is left to buy in the store, in no particular order, while the rolls last.
  const shelf = ITEM_ENTRIES.filter((i) => !owned.has(i.id)).map((item) => ({ item, at: random() })).sort((a, b) => a.at - b.at);
  for (const { item } of shelf) {
    const price = TIERS.find((t) => t.id === item.rarity)!.price;
    if (price === null || price > rolls) continue;
    rolls -= price;
    owned.add(item.id);
  }
  return { level, chests, rolls, items: [...owned] };
}

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
const ofKind = (items: readonly string[], category: string): string[] => items.filter((id) => itemEntry(id)?.category === category);
/** The rarest of a few draws, so that the good things get worn. */
function best(items: readonly string[], random: () => number): string {
  const rank = (id: string): number => TIERS.findIndex((t) => t.id === itemEntry(id)?.rarity);
  return [pick(items, random), pick(items, random), pick(items, random)].sort((a, b) => rank(b) - rank(a))[0]!;
}

export const backFor = (items: readonly string[], random: () => number): string | null => {
  const backs = ofKind(items, 'back');
  return backs.length ? best(backs, random) : null;
};

/** The emotes on its wheel. */
export const emotesFor = (items: readonly string[], random: () => number): string[] => {
  const left = ofKind(items, 'emote');
  return Array.from({ length: Math.min(SLOTS.emote, left.length) }, () => left.splice(Math.floor(random() * left.length), 1)[0]!);
};

/** What the cards of its deck wear: the more of a kind it owns, the more of its cards wear one. */
export function looksFor(items: readonly string[], cards: readonly string[], commanders: readonly string[], random: () => number): Record<string, Look> {
  const out: [string, Look][] = [];
  const kinds = CARD_KINDS.map((kind) => ({ kind, owned: ofKind(items, kind) })).filter((k) => k.owned.length > 0);
  for (const name of new Set([...commanders, ...cards])) {
    const look: Look = {};
    for (const { kind, owned } of kinds) {
      if (commanders.includes(name) || random() < Math.min(0.9, owned.length / 25)) look[kind] = best(owned, random);
    }
    if (Object.keys(look).length) out.push([name, look]);
  }
  return Object.fromEntries(out);
}
