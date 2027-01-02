// Conditions a triggered ability asks with "if" right after its event (CR 603.4): of the object the event was about ("it"),
// of the turn, of who is attacked, and of the cards the source has exiled.
import { RING_BEARER_YOURS } from './tempting.js';
import type { ConditionIR, ObjectFilter, Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, number, seq, tok, word } from './kit.js';
import { quantityPhrase } from './quantity.js';
import { keywordName } from './vocab.js';

const SELF: Ref = { t: 'self' };
const IT: Ref = { t: 'it' };
const it: P<Ref> = map(alt(word('it', 'he', 'she'), lit('that (creature|permanent|spell|artifact|land)')), () => IT);
const not = (cond: ConditionIR): ConditionIR => ({ c: 'not', cond });
const isIt = (filter: ObjectFilter): ConditionIR => ({ c: 'is', what: IT, filter });
const more = (stat: 'power' | 'toughness'): ConditionIR => ({ c: 'compare', a: { stat, of: IT }, cmp: '>', b: { stat, of: SELF } });

/** "1/1" of "that creature is 1/1". */
const size: P<[number, number]> = tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] : null));

/** "If its power is greater than ~'s power or its toughness is greater than ~'s toughness": read whole before the half of it that is a condition too. */
export const largerThanSource: P<ConditionIR> = map(seq(alt<P<unknown>[]>(word('its'), lit("that creature's")), lit("power is greater than ~ 's power or"), alt<P<unknown>[]>(word('its'), lit("that creature's")), lit("toughness is greater than ~ 's toughness")), () => ({ c: 'any', conds: [more('power'), more('toughness')] }));

export const askedConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(alt(lit("it's an opponent's turn"), lit("it is an opponent's turn")), () => not({ c: 'yourTurn' })),
  // "Whenever a creature an opponent controls attacks, if you're the defending player" (CR 506.2, 508.5).
  map(alt(lit("you're the defending player"), lit('you are the defending player')), () => ({ c: 'forPlayer', who: 'defendingPlayer', cond: not({ c: 'opponentOfYou' }) })),
  map(alt(lit("it's not that player's turn"), lit("it isn't that player's turn")), () => ({ c: 'forPlayer', who: 'thatPlayer', cond: not({ c: 'theirTurn' }) })),
  // "Whenever you cast a spell, if that spell was kicked" (CR 702.33d).
  map(alt(lit('that spell was kicked'), lit('that creature was kicked')), () => isIt({ trait: { kicked: true } })),
  map(seq(it, word('is', 'was'), size), ([, , [p, n]]) => isIt({ power: ['=', p], toughness: ['=', n] })),
  // "Target creature an opponent controls gets -2/-2 until end of turn if that opponent controls no other creatures" (CR 608.2c).
  map(alt(lit('that opponent controls no other creatures'), lit('its controller controls no other creatures')), () => isIt({ trait: { only: { types: ['creature'] } } })),
  // "If it's attacking a battle" (CR 310.5), "if you or a player you're attacking has the initiative" (CR 508.1b, 727.1).
  map(seq(alt(lit("it's"), lit('that creature is')), lit('attacking a'), word('battle', 'planeswalker')), ([, , a]) => isIt({ trait: { attackingA: a as 'battle' | 'planeswalker' } })),
  map(lit("you or a player you're attacking has the initiative"), () => ({ c: 'any', conds: [{ c: 'designated', as: 'initiative' }, { c: 'compare', a: { count: { types: ['creature'], controller: 'you', trait: { attackingWho: 'initiative' } } }, cmp: '>=', b: 1 }] })),
  // "If its mana value is equal to 1 plus the number of soul counters on ~" (CR 202.3).
  map(seq(alt(lit('its mana value is'), lit("that spell's mana value is")), lit('equal to'), lazy(() => quantityPhrase)), ([, , b]) => ({ c: 'compare' as const, a: { stat: 'manaValue' as const, of: IT }, cmp: '=' as const, b })),
  // "If it has greater power or toughness than ~" (CR 107.1, 208.1).
  map(seq(it, word('has', 'had'), lit('greater power or toughness than ~')), () => ({ c: 'any', conds: [more('power'), more('toughness')] })),
  map(seq(it, word('has', 'had'), alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const)), lit('greater than'), lazy(() => quantityPhrase)), ([, , stat, , b]) =>
    (JSON.stringify(b).includes('"t":"it"') ? null : { c: 'compare', a: { stat, of: IT }, cmp: '>', b })),
  // CR 701.54c: counted by the game.
  map(seq(opt(lit('~ is your ring-bearer and')), lit('the ring has tempted you'), number, lit('or more times this game')), ([bearer, , n]): ConditionIR => {
    const often: ConditionIR = { c: 'compare', a: { yours: 'ringTimes' }, cmp: '>=', b: n };
    return bearer ? { c: 'all', conds: [{ c: 'is', what: { t: 'self' }, filter: RING_BEARER_YOURS }, often] } : often;
  }),
  // "Unless ~ is your Ring-bearer" (CR 701.54a).
  map(lit('~ is your ring-bearer'), () => ({ c: 'is' as const, what: { t: 'self' as const }, filter: RING_BEARER_YOURS })),
  // "If it entered under your control" (CR 110.2a): what happened then, whoever controls it by the time this is asked.
  map(lit('it entered under your control'), () => isIt({ trait: { enteredYours: true } })),
  // ("If it doesn't have suspend, it gains suspend" is read whole: suspend.ts.)
  map(seq(it, alt(lit("doesn't have"), lit("didn't have")), keywordName), ([, , kw]) => (kw === 'suspend' ? null : not(isIt({ keyword: kw })))),
  map(seq(alt<P<unknown>[]>(word("it's", "he's", "she's"), lit('it is'), lit('that creature is')), word('modified')), () =>
    isIt({ anyOf: [{ counters: { kind: '*' } }, { attached: 'equipped' }, { attached: 'enchanted', attachedBy: 'itsController' }] })),
  map(seq(alt(lit('that creature'), word('it')), lit("didn't attack this turn")), () => not(isIt({ attackedThisTurn: true }))),
  // "If that creature is equipped", "if it's enchanted" (CR 301.5, 303.4), "if that spell was all colors" (CR 105.2).
  map(seq(lit('that (creature|permanent|artifact|land) is'), word('equipped', 'enchanted')), ([, w]) => isIt({ attached: w as 'equipped' | 'enchanted' })),
  map(seq(alt(lit('that (creature|permanent|spell|card)'), word('it')), lit('(is|was) all colors')), () => isIt({ colorCount: ['>=', 5] })),
  // "If that creature was dealt excess damage this turn" (CR 120.10).
  map(seq(alt(lit('that (creature|permanent)'), word('it')), lit('was dealt excess damage this turn')), () => ({ c: 'turnFact', fact: { k: 'excessDamage', of: IT } })),
  map(seq(word('it', 'he', 'she'), lit('was blocked this turn')), () => ({ c: 'turnFact', fact: { k: 'inCombat', what: IT, as: 'blocked' } })),
  map(lit('~ attacked this combat'), () => ({ c: 'turnFact', fact: { k: 'fought', what: SELF, as: 'attacker' } })),
  map(seq(lazy(() => quantityPhrase), word('is'), number, lit('or greater')), ([q, , n]) => (typeof q === 'object' && 'devotion' in q ? { c: 'compare', a: q, cmp: '>=', b: n } : null)),
);
