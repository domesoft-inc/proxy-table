// "Target player mills half their library, rounded down", "each player discards half the cards in their hand, rounded up",
// "target opponent loses half their life, rounded up" (CR 107.1a, 608.2h): each of them half of their own.
import type { Quantity, StepIR } from '../../ir.js';
import { player } from './player.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';

type Half = { op: 'mill' | 'draw' | 'discard' | 'loseLife'; of: 'library' | 'hand' | 'life'; third?: true };
const what: P<Half> = alt<P<Half>[]>(
  map(seq(word('mill', 'mills'), lit('half (their|your) library')), () => ({ op: 'mill', of: 'library' })),
  map(lit('(draw|draws) cards equal to half the number of cards in (their|your) library'), () => ({ op: 'draw', of: 'library' })),
  map(lit('(draw|draws) cards equal to half the number of cards in (their|your) hand'), () => ({ op: 'draw', of: 'hand' })),
  map(lit('(discard|discards) half the cards in (their|your) hand'), () => ({ op: 'discard', of: 'hand' })),
  map(lit('(lose|loses) half (their|your) life'), () => ({ op: 'loseLife', of: 'life' })),
  map(lit('(lose|loses) a third of (their|your) life'), () => ({ op: 'loseLife', of: 'life', third: true })),
  map(lit('(discard|discards) a third of the cards in (their|your) hand'), () => ({ op: 'discard', of: 'hand', third: true })),
);
const rounded: P<boolean> = map(seq(opt(punct(',')), word('rounded'), word('up', 'down')), ([, , way]) => way === 'up');

/** "~ deals damage to each player equal to half that player's life total, rounded down". */
const halfLifeDamage: P<StepIR[]> = map(seq(lit('~ deals damage to'), alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit("equal to half that player's life total"), rounded), ([, who, , up]): StepIR[] =>
  [{ op: 'eachDoes', who, body: { steps: [{ op: 'damage', n: { half: { lifeOf: 'thatPlayer' }, ...(up ? { up: true as const } : {}) }, to: { t: 'bound', name: 'player' } }] } }]);

export const halfOfTheirs: P<StepIR[]> = alt<P<StepIR[]>[]>(halfLifeDamage, map(seq(player, what, rounded), ([who, h, up]): StepIR[] | null => {
  const half = (of: 'thatPlayer' | 'targetPlayer' | 'targetOpponent' | 'you'): StepIR => {
    const q = (h.of === 'life' ? { lifeOf: of } : { cards: h.of, of }) as Quantity;
    return { op: h.op, who: of, n: { half: q, ...(up ? { up: true as const } : {}), ...(h.third ? { parts: 3 as const } : {}) } };
  };
  if (who === 'targetPlayer' || who === 'targetOpponent' || who === 'you' || who === 'thatPlayer') return [half(who)];
  return who === 'eachPlayer' || who === 'eachOpponent' ? [{ op: 'eachDoes', who, body: { steps: [half('thatPlayer')] } }] : null;
}));
