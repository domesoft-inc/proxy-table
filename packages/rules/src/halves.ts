// Cards whose text is written in two parts, a line of "---" between them: split cards (CR 709),
// adventurer cards (CR 716), Rooms (CR 709.5), omen cards (CR 721) and preparation cards (CR 723). The card database
// writes the name, the mana cost and the type line of both with " // " between them. They become
// the two faces of one card definition (library.makeDef): the first is the left half or the card's
// normal characteristics, the second the other half or the characteristics of the inset spell.
import type { Card } from '@proxytable/shared';

/** What the second part of a two-part card is. */
export type TwoPart = 'split' | 'room' | 'adventure' | 'omen' | 'prepare';

type Printed = Pick<Card, 'name' | 'text' | 'typeLine' | 'mainType' | 'manaCost' | 'colors' | 'layout' | 'pt' | 'loyalty'>;

const SPELL = /\b(?:instant|sorcery)\b/i;
const ROOM = /\broom\b/i;
const RULE = /^\s*-{3,}\s*$/;

const inTwo = (s: string): [string, string] | null => {
  const parts = s.split('//').map((x) => x.trim());
  return parts.length === 2 ? [parts[0] as string, parts[1] as string] : null;
};

/**
 * The two parts of such a card, each as a card of its own, or null for any other card. Each keeps
 * the lines of the other empty, so that a line has the number it has on the card (the override file
 * and the notes speak of lines by it). A split card with fuse is read as one spell with two modes
 * instead (compile.ts, CR 702.102), and a card with aftermath is not read here. A Room's halves are the
 * doors of a permanent (CR 709.5).
 */
export function halvesOf<C extends Printed>(card: C): { kind: TwoPart; halves: [C, C] } | null {
  const lines = card.text.split(/\r?\n/);
  const at = lines.findIndex((l) => RULE.test(l));
  if (lines.some((l, i) => i > at && at >= 0 && RULE.test(l)) || /^\s*(?:fuse|aftermath)\b/im.test(card.text)) return null;
  const written = inTwo(card.typeLine);
  const types = written ?? [card.typeLine, card.typeLine];
  // The second part of all of them but a Room is an instant or sorcery; so is the first of a split card.
  const room = card.mainType === 'Enchantment' && ROOM.test(types[0]) && ROOM.test(types[1]);
  if (!room && !SPELL.test(types[1])) return null;
  const layout = card.layout.trim().toLowerCase();
  const kind: TwoPart | null = room ? 'room' : /\badventure\b/i.test(types[1]) ? 'adventure' : /\bomen\b/i.test(types[1]) ? 'omen'
    : layout === 'prepare' ? 'prepare' : SPELL.test(types[0]) && layout === 'split' ? 'split' : null;
  if (kind === null) return null;
  // No line between them: a creature with no abilities of its own, and all the text is the spell's (CR 716.2; at is -1, so every line comes after it).
  if (at < 0 && (written === null || inTwo(card.name) === null || (kind !== 'adventure' && kind !== 'omen') || card.text.trim() === '')) return null;
  // Two parts of one cost have it written once in the database, on a card whose layout says it is such a card.
  const costs = inTwo(card.manaCost) ?? (layout !== 'normal' && layout !== '' && card.manaCost.trim() !== '' ? [card.manaCost, card.manaCost] : null);
  if (!costs) return null;
  const names = inTwo(card.name) ?? [card.name, card.name];
  // Neither half of a split card or a Room is the card's normal characteristics.
  const main = kind !== 'split' && kind !== 'room';
  const part = (h: 0 | 1): C => {
    const { pt: _pt, loyalty: _loyalty, ...rest } = card;
    return {
      ...rest, ...(h === 0 && main ? { ...(card.pt !== undefined ? { pt: card.pt } : {}), ...(card.loyalty !== undefined ? { loyalty: card.loyalty } : {}) } : {}),
      name: names[h], manaCost: costs[h], typeLine: types[h],
      mainType: room || (h === 0 && main) ? card.mainType : /\binstant\b/i.test(types[h]) ? 'Instant' : 'Sorcery',
      // The database's colors are the normal characteristics' (of a split card, both halves'): a spell part has those of its own cost.
      colors: h === 0 && main ? card.colors : [],
      text: lines.map((l, i) => ((h === 0 ? i < at : i > at) ? l : '')).join('\n'),
      layout: 'normal',
    } as unknown as C;
  };
  return { kind, halves: [part(0), part(1)] };
}

/** CR 710.1: a flip card has both its halves on one side. The card database links the lower half as it does a back face. */
export const isFlipCard = (card: { layout?: string }): boolean => (card.layout ?? '').trim().toLowerCase() === 'flip';
