// Instructions few cards print but much-played ones do: whole libraries but for the bottom card, everything on the stack
// countered, permanents each player picks, the other cards a permanent has exiled, each of a group attached elsewhere.
import type { ObjectFilter, Quantity, Ref, StepIR, TriggerIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { ahead, alt, end, lit, map, not, number, opt, punct, seq, word } from './kit.js';
import { cardOnly } from './library.js';
import { manaRun } from './cost.js';
import { HEADS_UP } from './chanceWords.js';
import { count } from './quantity.js';
import { thatRef } from './referents.js';
import { withTogether } from './together.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
type Group = 'eachPlayer' | 'eachOpponent';

const aPlayer = (players: 'any' | 'opponent'): Ref => ({ t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text: players === 'any' ? 'target player' : 'target opponent' } });
/** "Exile all but the bottom card of target player's library", "... of each opponent's library" (CR 401.1, 608.2h). */
const allButBottom: P<Steps> = map(seq(word('exile'), lit('all but the bottom card of'), alt<P<{ who: Group } | { ref: Ref }>[]>(
  map(alt(lit("each opponent's"), lit("each of your opponents'")), () => ({ who: 'eachOpponent' as const })), map(lit("each player's"), () => ({ who: 'eachPlayer' as const })),
  map(lit("target player's"), () => ({ ref: aPlayer('any') })), map(lit("target opponent's"), () => ({ ref: aPlayer('opponent') })),
), word('library', 'libraries')), ([, , whose]) => {
  const n: Quantity = { minus: [{ cards: 'library', of: 'thatPlayer' }, 1] };
  const body = { steps: [{ op: 'exile' as const, what: { t: 'top' as const, n, who: 'thatPlayer' as const } }] };
  return 'who' in whose ? [{ op: 'eachDoes', who: whose.who, body }]
    : [{ op: 'eachDoes', who: whose.ref.t === 'target' && whose.ref.req.players === 'opponent' ? 'targetOpponent' : 'targetPlayer', whoRef: whose.ref, body }];
});
const ABILITIES: ObjectFilter['onStack'] = ['activated', 'triggered'];
const ALL_THREE: ObjectFilter['onStack'] = ['spell', 'activated', 'triggered'];
const onStack = (kinds: ObjectFilter['onStack'], theirs: boolean): ObjectFilter => sortFilter({ zone: 'stack', onStack: kinds, ...(theirs ? { controller: 'opponent' as const } : {}) });
/** "Counter all abilities your opponents control", "counter all spells your opponents control and all abilities your opponents control" (CR 701.6a). */
const counterAll: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('counter all spells'), opt(lit('your opponents control')), lit('and all abilities'), opt(lit('your opponents control'))), ([, a, , b]) =>
    ((a === undefined) !== (b === undefined) ? null : [{ op: 'counter', what: { t: 'each', filter: onStack(ALL_THREE, a !== undefined) } }])),
  map(seq(lit('counter all abilities'), opt(lit('your opponents control'))), ([, a]) => [{ op: 'counter', what: { t: 'each', filter: onStack(ABILITIES, a !== undefined) } }]),
  // "For each spell and ability your opponents control, counter it unless its controller pays {4}": one after the other.
  map(seq(lit('for each spell'), opt(lit('and ability')), lit('your opponents control'), punct(','), lit('counter it unless its controller pays'), manaRun), ([, both, , , , mana]) =>
    [{ op: 'eachOne', what: { t: 'each', filter: both ? onStack(ALL_THREE, true) : sortFilter({ zone: 'stack', controller: 'opponent' }) }, body: { steps: [{ op: 'counter', what: IT, unless: { mana, parts: [] } }] } }]),
);

/** "Starting with you, each player chooses up to one ... from among permanents your opponents control" (CR 101.4, 608.2d): no targets; what they chose is "them". */
const eachPicks: P<Steps> = map(seq(
  alt(map(lit('starting with you'), () => 'youFirst' as const), map(lit('starting with the next opponent in turn order'), () => 'youLast' as const)), punct(','),
  alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const)),
  alt(map(lit('may choose'), () => true), map(seq(word('chooses'), opt(lit('up to'))), ([, u]) => u !== undefined)), count, filterPhrase, opt(lit('from among permanents your opponents control'))),
([order, , who, upTo, n, f, theirs]) => {
  if ((f.f.zone ?? 'battlefield') !== 'battlefield' || (f.f.controller !== undefined && f.f.controller !== 'opponent') || (theirs !== undefined && f.f.controller !== undefined)) return null;
  const filter = sortFilter({ ...f.f, ...(theirs !== undefined ? { controller: 'opponent' as const } : {}) });
  return [{ op: 'eachDoes', who, order, body: { steps: [{ op: 'chooses', who: 'thatPlayer', filter, n, any: true, ...(upTo ? { upTo: true as const } : {}) }] } }];
});

/** "Return each other card exiled with ~ to its owner's graveyard" (CR 607.2a): all it has exiled but the one just spoken of. */
const othersExiled: P<Steps> = map(seq(word('return', 'put'), lit('each other card exiled with ~'), alt(lit("to its owner's graveyard"), lit("into its owner's graveyard"))), () =>
  [{ op: 'move', what: { t: 'linked', key: 'exiled', only: { other: true } }, to: 'graveyard' }]);

/** "For each Aura and Equipment you control, you may attach it to a creature you control": each asked about by itself (CR 701.3, 608.2d). */
const eachAttached: P<Steps> = map(seq(lit('for each'), filterPhrase, punct(','), lit('you may attach it to'), word('a', 'an'), filterPhrase), ([, f, , , , to]) =>
  (!f.f.subtypes?.every((s) => s === 'Aura' || s === 'Equipment') || f.f.controller !== 'you' || (f.f.zone ?? 'battlefield') !== 'battlefield' || to.plural || (to.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : [{ op: 'eachOne', what: { t: 'each', filter: f.f }, body: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'attach', what: IT, to: { t: 'each', filter: to.f }, pick: 'to' }] } }] } }]));

const HEADS: Quantity = { bound: HEADS_UP };
/** "Take an extra turn after this one for each coin that comes up heads" (CR 500.7, 705.3). */
const turnsForHeads: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('take an extra turn after this one for each coin that'), word('comes', 'came'), lit('up heads')), () => [{ op: 'extraTurn', who: 'you', n: HEADS }]),
  map(seq(lit('draw a card for each coin that'), word('comes', 'came'), lit('up heads')), () => [{ op: 'draw', who: 'you', n: HEADS }]),
);

const twoCombats: P<Steps> = map(seq(lit('after this'), opt(word('main')), word('phase'), punct(','), lit('there are'), number, lit('additional combat phases')), ([, , , , , n]) =>
  (n < 2 || n > 10 ? null : [{ op: 'extraPhase', phases: Array.from({ length: n }, () => 'combat' as const) }]));

/** What is done as a token or creature just spoken of leaves, or dies, whenever that is (CR 603.7c): only that one is watched. */
/** "When you lose control of that artifact, tap it": another player gains control of it again (CR 108.4a, 603.7c). */
const lostAgain: P<{ when: TriggerIR; on: Ref }> = map(seq(lit('when you lose control of'), alt(thatRef('creature', 'artifact', 'permanent'), map(seq(word('the', 'that'), word('creature', 'artifact', 'permanent', 'equipment')), (): Ref => ({ t: 'it', noun: 'permanent' }))), ahead(punct(','))),
  ([, on]) => ({ when: { ev: 'losesControl', whose: 'your' }, on }));
export const watchedEver: P<{ when: TriggerIR; on: Ref }> = alt(lostAgain, map(seq(word('when'), thatRef('creature', 'permanent', 'token'), alt(map(lit('leaves the battlefield'), () => 'leaves' as const), map(word('dies'), () => 'dies' as const)), ahead(punct(','))),
  ([, on, ev]) => ({ when: { ev }, on })));

/** "Return any number of cards with different mana values from your graveyard to your hand", "Choose any number of creatures with different powers": chosen as it is carried out (CR 608.2d). */
const apartFrom: P<Steps> = (t, i, c) => {
  const r = withTogether(seq(word('return', 'choose'), lit('any number of'), not(word('target')), filterPhrase), t, i, c);
  const by = r?.limit.apartBy;
  if (!r || by === undefined || by === 'creatureType') return null;
  const [verb, , , f] = r.v;
  const to = alt(map(lit('to your hand'), () => 'hand' as const), map(lit('to the battlefield'), () => 'battlefield' as const))(t, r.i, c);
  const pick: StepIR = { op: 'chooses', who: 'you', filter: f.f, n: 99, upTo: true, any: true, differentNames: by === 'name' ? true : by };
  if (verb === 'choose') return f.f.zone === undefined ? { v: [pick], i: r.i } : null;
  if (!to || f.f.zone !== 'graveyard' || f.f.controller !== 'you') return null;
  return { v: [pick, to.v === 'hand' ? { op: 'returnToHand', what: IT } : { op: 'move', what: IT, to: 'battlefield' }], i: to.i };
};
/** "For each creature exiled this way, its controller reveals cards ...", "... cloaks the top card of their library": as often for each player as they controlled such ones (CR 608.2h), in turn order. */
const eachLost: P<Steps> = map(seq(lit('for each'), alt(map(seq(filterPhrase, lit('exiled this way')), ([f]) => (f.plural || f.f.controller !== undefined ? null : f.f)), map(lit('of those creatures'), (): ObjectFilter => ({ types: ['creature'] }))), punct(','), lit('its controller'), alt<P<StepIR>[]>(
  map(lit('cloaks the top card of their library'), (): StepIR => ({ op: 'cloak', who: 'thatPlayer' })),
  map(seq(lit('reveals cards from the top of their library until they reveal a'), filterPhrase, punct(','), lit('puts that card onto the battlefield'), punct(','), lit('then shuffles'), alt(lit('the rest into their library'), lit('their library'))), ([, f]): StepIR | null => {
    const until = f.plural ? null : cardOnly(f.f);
    return until === null ? null : { op: 'revealUntil', who: 'thatPlayer', until, to: 'battlefield', rest: 'shuffle' };
  }),
)), ([, f, , , step]) => [{ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ op: 'process', times: { result: 'exiled', filter: sortFilter({ ...f, controller: 'thatPlayer' }) }, body: { steps: [step] } }] } }]);
/** "Return each of them to the battlefield under its owner's control. Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker." */
export const eachBack: P<Steps> = map(seq(lit('at the beginning of the next end step'), punct(','), lit("return each of them to the battlefield under its owner's control"), punct('.'), lit("each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker")), () => {
  const more = (type: 'creature' | 'planeswalker', kind: string): { kind: string; n: number; if: ObjectFilter } => ({ kind, n: 1, if: { types: [type] } });
  return [{ op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'move', what: IT, to: 'battlefield', under: 'owner', entersWith: [more('creature', '+1/+1'), more('planeswalker', 'loyalty')] }] } }];
});
/** "Populate X times" (CR 701.36a): one after the other. */
const populateTimes: P<Steps> = map(seq(word('populate'), alt(map(word('x'), (): Quantity => ({ x: true })), map(number, (n): Quantity => n)), word('times')), ([, times]) => [{ op: 'process', body: { steps: [{
  op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'oneOf', of: { t: 'each', filter: { types: ['creature'], controller: 'you', token: true } } } },
}] }, times }]);

export const playedClauses: P<Steps>[] = [allButBottom, counterAll, eachPicks, othersExiled, eachAttached, eachLost, apartFrom, turnsForHeads, twoCombats, populateTimes];

/** Later moments of a turn (CR 603.7): "at the beginning of the next combat", "at the beginning of your next first main phase". */
export const combatLater: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('at the beginning of the next'), word('combat'), ahead(alt(punct(','), punct('.'), end))), () => ({ ev: 'step' as const, step: 'beginCombat' as const, whose: 'each' as const })),
  map(lit('at the beginning of your next first main phase'), () => ({ ev: 'step' as const, step: 'main1' as const, whose: 'your' as const })),
);
/** "At the beginning of each combat this turn": every one still to come. */
export const eachCombatThisTurn: P<TriggerIR> = map(lit('at the beginning of each combat this turn'), () => ({ ev: 'step' as const, step: 'beginCombat' as const, whose: 'each' as const }));
