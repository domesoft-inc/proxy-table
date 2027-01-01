// "Target player mills half their library, rounded down", "each player discards half the cards in their hand, rounded up",
// "target opponent loses half their life, rounded up" (CR 107.1a, 608.2h): each of them half of their own.
import type { PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import { player } from './player.js';
import { target } from './target.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';

/** mine: it is half of "your" library, hand or life that is said, whoever does it. */
type Half = { op: 'mill' | 'draw' | 'discard' | 'loseLife'; of: 'library' | 'hand' | 'life'; third?: true; mine: boolean };
/** Words with "their" or "your" in them, and which it was. */
const whose = (before: string, after: string, half: Omit<Half, 'mine'>): P<Half> =>
  map(seq(lit(before), word('their', 'your'), lit(after)), ([, w]) => ({ ...half, mine: w === 'your' }));
const what: P<Half> = alt<P<Half>[]>(
  whose('(mill|mills) half', 'library', { op: 'mill', of: 'library' }),
  whose('(draw|draws) cards equal to half the number of cards in', 'library', { op: 'draw', of: 'library' }),
  whose('(draw|draws) cards equal to half the number of cards in', 'hand', { op: 'draw', of: 'hand' }),
  whose('(discard|discards) half the cards in', 'hand', { op: 'discard', of: 'hand' }),
  whose('(lose|loses) half', 'life', { op: 'loseLife', of: 'life' }),
  whose('(lose|loses) a third of', 'life', { op: 'loseLife', of: 'life', third: true }),
  whose('(discard|discards) a third of the cards in', 'hand', { op: 'discard', of: 'hand', third: true }),
  whose('(lose|loses) life equal to half', 'life total', { op: 'loseLife', of: 'life' }),
  map(lit("loses life equal to half that player's life total"), () => ({ op: 'loseLife', of: 'life', mine: false })),
);
const rounded: P<boolean> = map(seq(opt(punct(',')), word('rounded'), word('up', 'down')), ([, , way]) => way === 'up');

/** "~ deals damage to each player equal to half that player's life total, rounded down". */
const halfLifeDamage: P<StepIR[]> = map(seq(lit('~ deals damage to'), alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), lit("equal to half that player's life total"), rounded), ([, who, , up]): StepIR[] =>
  [{ op: 'eachDoes', who, body: { steps: [{ op: 'damage', n: { half: { lifeOf: 'thatPlayer' }, ...(up ? { up: true as const } : {}) }, to: { t: 'bound', name: 'player' } }] } }]);

const amountOf = (h: Half, up: boolean, who: PlayerRef, of: 'thatPlayer' | 'targetPlayer' | 'targetOpponent' | 'you'): StepIR =>
  ({ op: h.op, who, n: { half: (h.of === 'life' ? { lifeOf: of } : { cards: h.of, of }) as Quantity, ...(up ? { up: true as const } : {}), ...(h.third ? { parts: 3 as const } : {}) } }) as StepIR;

/** "Any number of target players each mill half their library": each of the targets half of their own (CR 601.2c). */
const theTargets: P<Ref> = map(seq(target, word('each')), ([r]) => (r.t === 'target' && r.req.what === 'player' && r.req.max > 1 ? r : null));

export const halfOfTheirs: P<StepIR[]> = alt<P<StepIR[]>[]>(
  halfLifeDamage,
  map(seq(theTargets, what, rounded), ([whoRef, h, up]): StepIR[] | null =>
    h.mine ? null : [{ op: 'eachDoes', who: whoRef.t === 'target' && whoRef.req.players === 'opponent' ? 'targetOpponent' : 'targetPlayer', whoRef, body: { steps: [amountOf(h, up, 'thatPlayer', 'thatPlayer')] } }]),
  map(seq(player, what, rounded), ([who, h, up]): StepIR[] | null => {
    // "Your" is yours whoever does it, and worked out once for all of them (CR 608.2h); "you ... their" says nobody.
    if (h.mine) return [amountOf(h, up, who, 'you')];
    if (who === 'you') return null;
    if (who === 'targetPlayer' || who === 'targetOpponent' || who === 'thatPlayer') return [amountOf(h, up, who, who)];
    // One player said by what they are to the event ("defending player", "its controller") as a group of one: "their" is that player's.
    return who === 'eachPlayer' || who === 'eachOpponent' || who === 'opponentsWhoCouldNot' || who === 'defendingPlayer' || who === 'controllerOfIt' || who === 'ownerOfIt' ? [{ op: 'eachDoes', who, body: { steps: [amountOf(h, up, 'thatPlayer', 'thatPlayer')] } }] : null;
  }),
  // "Draw half X cards, rounded down" (CR 107.1a).
  map(seq(opt(word('you')), lit('draw half x cards'), rounded), ([, , up]): StepIR[] => [{ op: 'draw', who: 'you', n: { half: { x: true }, ...(up ? { up: true as const } : {}) } }]),
);
