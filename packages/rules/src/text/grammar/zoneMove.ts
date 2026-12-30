// Zone changes an effect makes (CR 400.7, 110.2): back to a hand, onto the battlefield from a
// graveyard, exile or a hand, and onto or under a library. How a permanent arrives is said after
// "the battlefield", in any order: tapped, transformed, attacking, and under whose control.
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { count } from './quantity.js';
import { counterKind } from './counterWords.js';
import { objectRef } from './target.js';

type Steps = StepIR[];
type Move = Extract<StepIR, { op: 'move' }>;
type How = Pick<Move, 'tapped' | 'transformed' | 'attacking' | 'under' | 'counters'>;

const howPart: P<How> = alt<P<How>[]>(
  // CR 508.4: put onto the battlefield attacking, it was never declared as an attacker.
  map(lit('tapped and attacking'), () => ({ tapped: true as const, attacking: true as const })),
  map(lit('tapped and transformed'), () => ({ tapped: true as const, transformed: true as const })),
  map(word('tapped'), () => ({ tapped: true as const })),
  map(word('transformed'), () => ({ transformed: true as const })),
  map(word('attacking'), () => ({ attacking: true as const })),
  map(lit('under your control'), () => ({ under: 'you' as const })),
  map(alt(lit("under its owner's control"), lit("under their owner's control"), lit("under their owners' control")), () => ({ under: 'owner' as const })),
  // After "choose an opponent": the player chosen (CR 110.2a; settle keeps "that player" to effects that name one).
  map(alt(lit('under their control'), lit("under that player's control"), lit("under that opponent's control")), () => ({ under: 'thatPlayer' as const })),
  // "with a +1/+1 counter on it", "with two charge counters on it" (CR 122.6).
  map(seq(word('with'), count, opt(word('additional')), counterKind, word('counter', 'counters'), lit('on (it|them)'), opt(lit("if it's a creature"))), ([, n, , kind, , , only]) => (typeof n === 'number' ? { counters: { kind, n, ...(only !== undefined ? { ifCreature: true as const } : {}) } } : null)),
);

/** Everything said about the arrival; saying one thing twice is not read. */
export const how: P<How> = map(many(howPart), (parts) => {
  const out: How = {};
  for (const p of parts) {
    for (const key of Object.keys(p) as (keyof How)[]) {
      if (out[key] !== undefined) return null;
      (out as Record<string, unknown>)[key] = p[key];
    }
  }
  return out;
});

/** The fields in one fixed order, so the same words give the same IR. */
export const arrive = (what: Move['what'], h: How): Move => ({
  op: 'move', what, to: 'battlefield',
  ...(h.tapped ? { tapped: true as const } : {}), ...(h.transformed ? { transformed: true as const } : {}),
  ...(h.under ? { under: h.under } : {}), ...(h.counters ? { counters: h.counters } : {}), ...(h.attacking ? { attacking: true as const } : {}),
});

const ownersHand = alt(lit("to its owner's hand"), lit("to their owner's hand"), lit("to their owners' hands"), lit('to its owners hand'), lit("to their owner's hands"), lit('to your hand'));

/** "target player's graveyard": every card that player has there, the player being the target (CR 115.1). */
const theirGraveyard: P<Move['what']> = map(alt(
  map(lit("target player's graveyard"), () => ({ players: 'any' as const, text: 'target player' })),
  map(lit("target opponent's graveyard"), () => ({ players: 'opponent' as const, text: 'target opponent' })),
), (who) => ({ t: 'each' as const, filter: { zone: 'graveyard' as const }, of: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: who.players, min: 1, max: 1, text: who.text } } }));

/** The chooser's own is what "chooses" means: the words "you control" are not said twice. */
const theirOwn = ({ controller: _c, ...f }: Extract<Move['what'], { t: 'each' }>['filter']) => f;

export const zoneMoves: P<Steps> = alt<P<Steps>[]>(
  map(lit('exile all graveyards'), (): Steps => [{ op: 'exile', what: { t: 'each', filter: { zone: 'graveyard' } } }]),
  map(seq(word('exile'), opt(lit('all cards from')), theirGraveyard), ([, , what]): Steps => [{ op: 'exile', what }]),
  map(seq(word('put'), objectRef, lit("into its owner's library third from the top")), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 2 }]),
  // A card that calls its creature "she" or "he" reads as "into ~ owner's library" (normalize.ts).
  map(seq(word('put'), objectRef, lit("into ~ owner's library third from the top")), ([, what]): Steps => [{ op: 'move', what: what.t === 'self' ? { t: 'it' } : what, to: 'library', pos: 2 }]),
  map(seq(word('put'), objectRef, lit("into its owner's library beneath the rolled number of cards")), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 'rolled' }]),
  map(lit('x is the mana value of that card'), (): Steps => [{ op: 'xOfExiled' }]),
  map(lit("exile the top card of each player's library with a collection counter on it"), (): Steps => [{ op: 'collectTops', counter: 'collection' }]),
  map(seq(lit('otherwise'), punct(','), lit('you may put a face-up exiled card they own into their graveyard')), (): Steps => [{ op: 'exiledToGrave' }]),
  map(seq(word('shuffle'), objectRef, lit("into its owner's library")), ([, what]): Steps => [{ op: 'shuffleInto', what }]),
  map(lit('shuffle your graveyard into your library'), (): Steps => [{ op: 'shuffleInto', what: { t: 'each', filter: { zone: 'graveyard', controller: 'you' } } }]),
  map(seq(word('return'), objectRef, ownersHand), ([, what]): Steps => [{ op: 'returnToHand', what }]),
  // "return a land you control to its owner's hand": your own, chosen as it resolves, not a target (CR 608.2d, 115.1).
  map(seq(word('return'), alt(count, map(word('another'), () => 'another' as const)), filterPhrase, alt(lit("to its owner's hand"), lit("to their owner's hand"), lit("to their owners' hands"))), ([, n, f]): Steps | null =>
    (f.f.controller === 'you' && f.f.zone === undefined && !f.f.linkedTo ? [{ op: 'chooses', who: 'you', filter: theirOwn(n === 'another' ? sortFilter({ ...f.f, other: true }) : f.f), n: n === 'another' ? 1 : n }, { op: 'returnToHand', what: { t: 'it' } }] : null)),
  // "Put the exiled card into its owner's hand" (CR 607.2a).
  map(seq(word('put'), objectRef, alt(lit("into its owner's hand"), lit("into their owner's hand"), lit('into your hand'))), ([, what]): Steps | null => (what.t === 'linked' ? [{ op: 'returnToHand', what }] : null)),
  // "return it to the battlefield transformed under its owner's control" (CR 712.14a).
  map(seq(word('return'), objectRef, lit('to the battlefield'), how), ([, what, , h]): Steps => [arrive(what, h)]),
  map(seq(word('put'), objectRef, lit('onto the battlefield'), how), ([, what, , h]): Steps => [arrive(what, h)]),
  // "put any number of creature cards from your hand onto the battlefield": as many as there are (99).
  map(seq(word('put'), lit('any number of'), filterPhrase, lit('onto the battlefield'), how), ([, , f, , h]): Steps | null => {
    if (f.f.zone !== 'hand' || f.f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n: 99, upTo: true }, arrive({ t: 'it' }, h)];
  }),
  // "put a land card from your hand onto the battlefield": chosen as the effect resolves, not a
  // target (CR 608.2d, 115.1). Only from the zones of the player the effect speaks to.
  map(seq(word('put'), count, filterPhrase, lit('onto the battlefield'), how), ([, n, f, , h]): Steps | null => {
    // From your graveyard, or your cards in exile: out in the open, chosen the same way.
    if ((f.f.zone === 'graveyard' || f.f.zone === 'exile') && f.f.controller === 'you' && !f.f.linkedTo) return [{ op: 'chooses', who: 'you', filter: f.f, n, any: true }, arrive({ t: 'it' }, h)];
    if (f.f.zone !== 'hand' || f.f.controller !== 'you') return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter, n }, arrive({ t: 'it' }, h)];
  }),
  // "Put your commander into your hand from the command zone" (CR 903.6): which one is chosen when there are two.
  map(lit('put your commander into your hand from the command zone'), (): Steps => [{ op: 'chooses', who: 'you', filter: { commander: true, owner: 'you', zone: 'command' }, n: 1, any: true }, { op: 'move', what: { t: 'it' }, to: 'hand' }]),
  map(seq(word('put'), objectRef, lit('into your hand')), ([, what]): Steps => [{ op: 'returnToHand', what }]),
  map(seq(word('put'), objectRef, lit("on top of its owner's library")), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 'top' }]),
  map(seq(word('put'), objectRef, lit('on top of your library')), ([, what]): Steps | null => (what.t === 'target' && what.req.what === 'object' && what.req.filter?.zone === 'graveyard' && what.req.filter.controller === 'you' ? [{ op: 'move', what, to: 'library', pos: 'top' }] : null)),
  map(seq(word('put'), objectRef, lit("on the bottom of its owner's library")), ([, what]): Steps => [{ op: 'move', what, to: 'library', pos: 'bottom' }]),
);
