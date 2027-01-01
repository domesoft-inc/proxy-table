// What a computer player is besides how it plays: how it talks, and the cosmetics it wears, drawn at
// random from everything the store has. Pure; the room does the drawing. It is all for show: none of
// it touches how the bot plays, and it has no player level, profile or belongings.
import { CARD_KINDS, ITEM_ENTRIES, type Category, type Look } from './catalog.js';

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

const drawFrom = <T>(list: readonly T[], random: () => number): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
const idsOf = (category: Category): string[] => ITEM_ENTRIES.filter((i) => i.category === category).map((i) => i.id);

/** A card back. */
export const pickBack = (random: () => number): string => drawFrom(idsOf('back'), random);

/** An emote to follow a remark with. */
export const pickEmote = (random: () => number): string => drawFrom(idsOf('emote'), random);

/** How often a card other than a commander wears something of one kind. */
const WEARS = 0.15;

/** What the cards of its deck wear: a commander something of every kind, the others now and then something. */
export function pickLooks(cards: readonly string[], commanders: readonly string[], random: () => number): Record<string, Look> {
  const out: [string, Look][] = [];
  const kinds = CARD_KINDS.map((kind) => ({ kind, ids: idsOf(kind) }));
  for (const name of new Set([...commanders, ...cards])) {
    const look: Look = {};
    for (const { kind, ids } of kinds) {
      if (commanders.includes(name) || random() < WEARS) look[kind] = drawFrom(ids, random);
    }
    if (Object.keys(look).length) out.push([name, look]);
  }
  return Object.fromEntries(out);
}
