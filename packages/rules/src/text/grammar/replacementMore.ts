// More replacement effects (CR 614), beside grammar/replacement.ts: counters of any kind, tokens with
// one more of another kind, what caused an ability to trigger again, where what would die goes
// instead, life that is not gained, extra turns skipped, and damage said in more ways. Every wording is
// read whole or not at all.
import type { EventFilter, ObjectFilter, ReplacementIR, ReplacementOutcome, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import { auraReplacements } from './replacementAuras.js';
import { clause } from './effect.js';
import { condition } from './condition.js';
import { counterKind } from './counterWords.js';
import { eachKind, recipient } from './damageInstead.js';
import type { Recipient } from './damageInstead.js';
import { filterPhrase, sortFilter } from './filter.js';
import { energySymbol } from './quantity.js';
import { tokenPhrase } from './token.js';

type Rep = ReplacementIR;
type Cause = NonNullable<EventFilter['cause']>;
const comma = opt(punct(','));
const onBoard = (f: ObjectFilter): boolean => f.zone === undefined || f.zone === 'battlefield';

/** "a creature, Spacecraft, or Planet you control": three kinds or more, one word each. */
const kindList: P<ObjectFilter> = map(seq(word('a', 'an'), eachKind, many(map(seq(punct(','), eachKind), ([, k]) => k), undefined, 1), punct(','), word('or'), eachKind, opt(lit('you control'))), ([, first, more, , , last, own]) =>
  ({ ...(own ? { controller: 'you' as const } : {}), anyOf: [first, ...more, last] }));
/** "a permanent you control", "another Soldier you control", "a creature, Spacecraft, or Planet you control". */
export const oneOrKinds: P<ObjectFilter> = (t, i, c) => {
  const list = kindList(t, i, c);
  if (list) return list;
  const one = alt<P<ObjectFilter>[]>(
    map(seq(word('another'), filterPhrase), ([, f]) => (f.plural || !onBoard(f.f) ? null : sortFilter({ ...f.f, other: true }))),
    map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || !onBoard(f.f) ? null : f.f)),
  )(t, i, c);
  if (!one) return null;
  // More kinds, of which the last says whose: "a creature, Spacecraft, or Planet you control".
  const kinds = [one.v];
  let at = one.i;
  for (;;) {
    const next = seq(alt(seq(punct(','), opt(word('or'))), word('or')), opt(word('a', 'an')), filterPhrase)(t, at, c);
    if (!next || next.v[2].plural || !onBoard(next.v[2].f)) break;
    kinds.push(next.v[2].f);
    at = next.i;
  }
  const last = kinds[kinds.length - 1] as ObjectFilter;
  if (kinds.length === 1) return one;
  // "a creature or Vehicle you control": "you control" is said of every kind before it, so none of those says it.
  if (kinds.slice(0, -1).some((k) => k.controller !== undefined || k.other)) return one;
  return { v: { anyOf: kinds.map((k) => sortFilter({ ...k, ...(last.controller ? { controller: last.controller } : {}) })) }, i: at };
};

// --- counters (CR 122.6) -----------------------------------------------------------------------

const howMany: P<{ by: number; times: number }> = alt<P<{ by: number; times: number }>[]>(
  map(lit('twice that many'), () => ({ by: 0, times: 2 })),
  map(seq(lit('that many plus'), number), ([, n]) => ({ by: n, times: 1 })),
  map(seq(lit('that many plus'), word('one')), () => ({ by: 1, times: 1 })),
);
const changeBy = (m: { by: number; times: number }): ReplacementOutcome => ({ k: 'change', by: m.by, ...(m.times !== 1 ? { times: m.times } : {}) });
const onIt = alt(word('it'), lit('that creature'), lit('that permanent'), lit('that artifact'), lit('~'));
const eachOfThose = lit('of each of those kinds of counters');
const anyKind: P<Rep> = alt<P<Rep>[]>(
  // On the player themselves: poison, energy, experience and so on (CR 122.1).
  map(seq(lit('if you would get one or more counters'), comma, lit('you get'), howMany, eachOfThose, word('instead')), ([, , , m]): Rep => ({ event: 'counters', match: { player: 'you' }, apply: changeBy(m) })),
  map(seq(lit('if you would get one or more'), lazy(() => energySymbol), comma, lit('you get'), howMany, lazy(() => energySymbol), word('instead')), ([, , , , m]): Rep => ({ event: 'counters', match: { player: 'you', counter: 'energy' }, apply: changeBy(m) })),
  map(seq(lit('if one or more counters would be put on'), oneOrKinds, comma, howMany, eachOfThose, lit('are put on'), onIt, word('instead')),
    ([, what, , m]): Rep => ({ event: 'counters', match: { what }, apply: changeBy(m) })),
  map(seq(lit('if you would put one or more counters on'), oneOrKinds, comma, word('put'), howMany, eachOfThose, word('on'), onIt, word('instead')),
    ([, what, , , m]): Rep => ({ event: 'counters', match: { what, by: 'you' }, apply: changeBy(m) })),
  map(seq(lit('if one or more'), counterKind, lit('counters would be put on'), oneOrKinds, comma, howMany, counterKind, lit('counters are put on'), onIt, word('instead')),
    ([, kind, , what, , m, same]): Rep | null => (kind !== same ? null : { event: 'counters', match: { what, counter: kind }, apply: changeBy(m) })),
  map(seq(lit('if you would put one or more'), counterKind, lit('counters on'), oneOrKinds, comma, word('put'), howMany, counterKind, lit('counters on'), onIt, word('instead')),
    ([, kind, , what, , , m, same]): Rep | null => (kind !== same ? null : { event: 'counters', match: { what, counter: kind, by: 'you' }, apply: changeBy(m) })),
);
/** "... that many -1/-1 counters minus one are put on it instead". */
const oneFewer: P<Rep> = map(seq(lit('if one or more'), counterKind, lit('counters would be put on'), oneOrKinds, comma, lit('that many'), counterKind, lit('counters minus'), number, lit('are put on'), onIt, word('instead')),
  ([, kind, , what, , , same, , n]): Rep | null => (kind !== same ? null : { event: 'counters', match: { what, counter: kind }, apply: { k: 'change', by: -n } }));

// --- tokens (CR 111.1) -------------------------------------------------------------------------

/** "tokens", "Treasure tokens", "artifact tokens". */
const whichTokens: P<ObjectFilter | undefined> = alt<P<ObjectFilter | undefined>[]>(map(word('tokens'), () => undefined), map(filterPhrase, (f) => (f.plural && f.f.token === true && f.f.controller === undefined ? f.f : null)));
const plainToken = (r: { tapped?: unknown; attacking?: unknown; attachTo?: unknown; spec: { copyOf?: unknown } }): boolean => !r.tapped && !r.attacking && !r.attachTo && !r.spec.copyOf;
/** "an additional Treasure token": the phrase without that word. */
const oneAdditional: P<Extract<ReplacementOutcome, { k: 'also' }>> = (t, i, c) => {
  if (!lit('an additional')(t, i, c)) return null;
  const r = tokenPhrase([...t.slice(0, i + 1), ...t.slice(i + 2)], i, c);
  return r && plainToken(r.v) ? { v: { k: 'also', token: r.v.spec, n: r.v.n }, i: r.i + 1 } : null;
};
const moreTokens: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('if you would create one or more'), whichTokens, comma, lit('instead create those tokens plus'), oneAdditional), ([, what, , , apply]): Rep =>
    ({ event: 'token', match: { player: 'you', ...(what ? { what } : {}) }, apply })),
  map(seq(lit('if one or more'), whichTokens, lit('would be created under your control'), comma, lit('three times that many of those tokens are created instead')), ([, what]): Rep =>
    ({ event: 'token', match: { player: 'you', ...(what ? { what } : {}) }, apply: { k: 'change', by: 0, times: 3 } })),
  // "If you would create a Food token, instead create a Food token and a Treasure token": one of each for each of them.
  map(seq(lit('if you would create'), word('a', 'an'), filterPhrase, comma, lit('instead create'), tokenPhrase, word('and'), tokenPhrase), ([, , what, , , a, , b]): Rep | null =>
    (what.plural || what.f.token !== true || what.f.controller !== undefined || !plainToken(a) || !plainToken(b) || a.n !== 1 || b.n !== 1 ? null : { event: 'token', match: { player: 'you', what: what.f }, apply: { k: 'otherTokens', tokens: [a.spec, b.spec] } })),
  // "If you would create a Fish token, create a 3/3 blue Shark creature token instead": each of them.
  map(seq(lit('if you would create'), word('a', 'an'), filterPhrase, comma, word('create'), tokenPhrase, word('instead')), ([, , what, , , r]): Rep | null =>
    (what.plural || what.f.token !== true || what.f.controller !== undefined || !plainToken(r) || r.n !== 1 ? null : { event: 'token', match: { player: 'you', what: what.f }, apply: { k: 'otherTokens', tokens: [r.spec] } })),
);

// --- abilities that trigger again (CR 603.2d) ----------------------------------------------------

/** "a land or Bird you control", "a legendary permanent or an artifact": what the event was about. */
const eitherKind: P<ObjectFilter> = oneOrKinds;
const again = alt(lit('that ability triggers an additional time'), lit('it triggers an additional time'));
const happened: P<Pick<Cause, 'ev' | 'orEv'>> = alt<P<Pick<Cause, 'ev' | 'orEv'>>[]>(
  map(lit('entering or leaving the battlefield'), () => ({ ev: 'enters' as const, orEv: 'leaves' as const })),
  map(lit('entering the battlefield'), () => ({ ev: 'enters' as const })),
  map(word('entering'), () => ({ ev: 'enters' as const })),
  map(word('attacking'), () => ({ ev: 'attacks' as const })),
  map(word('dying'), () => ({ ev: 'dies' as const })),
  map(lit('dealing combat damage to a player'), () => ({ ev: 'combatDamage' as const })),
);
const causedAgain: P<Rep> = map(seq(word('if'), eitherKind, happened, lit('causes a triggered ability of'), oneOrKinds, lit('to trigger'), comma, again), ([, what, how, , source]): Rep =>
  ({ event: 'triggerFires', match: { source, cause: { ...how, what } }, apply: { k: 'change', by: 1 } }));
const gainAgain: P<Rep> = map(seq(lit('if you gaining life causes a triggered ability of'), oneOrKinds, lit('to trigger'), comma, again), ([, source]): Rep =>
  ({ event: 'triggerFires', match: { source, cause: { ev: 'youGainLife', what: {} } }, apply: { k: 'change', by: 1 } }));
/** "Turning a face-down permanent face up causes ..." (CR 708.8). */
const turnedAgain: P<Rep> = map(seq(lit('if turning a face-down permanent face up causes a triggered ability of'), oneOrKinds, lit('to trigger'), comma, again), ([, source]): Rep =>
  ({ event: 'triggerFires', match: { source, cause: { ev: 'turnedFaceUp', what: {} } }, apply: { k: 'change', by: 1 } }));
/** "A triggered ability of a colorless spell you control or another colorless permanent you control": the abilities a spell has as it is cast, too. */
const spellsAgain: P<Rep> = map(seq(lit('if a triggered ability of'), word('a', 'an'), filterPhrase, word('or'), word('another'), filterPhrase, word('triggers'), comma, again), ([, , a, , , b]): Rep | null => {
  const { zone, ...spell } = a.f;
  return a.plural || b.plural || zone !== 'stack' || spell.controller !== 'you' || b.f.controller !== 'you' || (b.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : { event: 'triggerFires', match: { source: { ...b.f, other: true }, sourceSpell: spell }, apply: { k: 'change', by: 1 } };
});
/** "Ward abilities of creatures your opponents control don't trigger" (CR 702.21a, 101.2). */
const wardStopped: P<Rep> = map(seq(lit('ward abilities of'), filterPhrase, alt(lit("don't trigger"), lit('do not trigger'))), ([, f]): Rep | null =>
  (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { event: 'triggerFires', match: { source: f.f, ward: true }, apply: { k: 'change', by: 0, times: 0 } }));
/** "A triggered ability of ~ or an emblem you own". */
const emblemsAgain: P<Rep> = map(seq(word('if'), eitherKind, happened, lit('causes a triggered ability of ~ or an emblem you own to trigger'), comma, again), ([, what, how]): Rep =>
  ({ event: 'triggerFires', match: { source: 'self', sourceEmblem: true, cause: { ...how, what } }, apply: { k: 'change', by: 1 } }));
/** "A triggered ability of equipped creature", "... of ~ or an Equipment attached to it" (CR 301.5, 603.2d). */
const hostAgain: P<Rep> = map(seq(lit('if a triggered ability of'), alt<P<Pick<EventFilter, 'source' | 'sourceHost'>>[]>(
  map(lit('equipped creature'), () => ({ sourceHost: true as const })),
  map(alt(lit('enchanted creature'), lit('the permanent ~ is attached to')), () => ({ sourceHost: true as const })),
  map(seq(lit('~ or an'), word('aura', 'equipment'), lit('attached to'), alt(word('it'), lit('~'))), ([, kind]) => ({ source: { anyOf: [{ nameIsSelf: true as const }, { subtypes: [kind === 'aura' ? 'Aura' : 'Equipment'], attachedTo: 'self' as const }] } })),
), word('triggers'), comma, again), ([, of]): Rep => ({ event: 'triggerFires', match: of, apply: { k: 'change', by: 1 } }));
/** "... triggers while you control six or more Shrines, that ability triggers an additional time". */
const againWhile: P<Rep> = map(seq(lit('if a triggered ability of'), oneOrKinds, lit('triggers while'), condition, comma, again), ([, source, , cond]): Rep =>
  ({ event: 'triggerFires', match: { source }, apply: { k: 'change', by: 1 }, unless: { c: 'not', cond } }));

// --- where it goes instead (CR 614.6) ------------------------------------------------------------

type Move = Extract<ReplacementOutcome, { k: 'moveInstead' }>;
const its = alt(word('it'), lit('that card'), lit('~'));
const place: P<Move> = alt<P<Move>[]>(
  map(seq(word('put'), its, lit("on top of its owner's library")), () => ({ k: 'moveInstead' as const, to: 'library' as const, pos: 'top' as const })),
  map(seq(word('put'), its, lit("on the bottom of its owner's library")), () => ({ k: 'moveInstead' as const, to: 'library' as const, pos: 'bottom' as const })),
  map(seq(word('return'), its, lit("to its owner's hand")), () => ({ k: 'moveInstead' as const, to: 'hand' as const })),
  map(seq(word('exile'), its, opt(seq(alt(word('with'), lit('and put')), alt(map(word('a', 'an'), () => 1), number), counterKind, word('counter', 'counters'), lit('on it')))), ([, , c]) =>
    ({ k: 'moveInstead' as const, to: 'exile' as const, ...(c ? { counters: { kind: c[2], n: c[1] } } : {}) })),
);
const insteadOf = <T>(p: P<T>): P<T> => alt<P<T>[]>(map(seq(word('instead'), p), ([, v]) => v), map(seq(p, word('instead')), ([v]) => v));
/** "a creature dealt damage by ~ this turn" (CR 120.3): by the turn's log. */
const hurtByIt: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase, alt(map(lit('dealt damage by ~ this turn'), () => true as const), map(lit('dealt damage by enchanted creature this turn'), () => 'host' as const))), ([, f, damagedBySource]) => (f.plural || !onBoard(f.f) ? null : sortFilter({ ...f.f, damagedBySource })));
const wouldDie: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('if ~ would die'), comma, insteadOf(place)), ([, , apply]): Rep => ({ event: 'zoneChange', match: { what: 'self', to: ['graveyard'] }, apply })),
  map(seq(word('if'), alt(hurtByIt, oneOrKinds), lit('would die'), comma, insteadOf(place)), ([, what, , , apply]): Rep => ({ event: 'zoneChange', match: { what, to: ['graveyard'] }, apply })),
  map(seq(lit('if a permanent would be put into a graveyard'), comma, insteadOf(place)), ([, , apply]): Rep => ({ event: 'zoneChange', match: { what: {}, to: ['graveyard'] }, apply })),
);
/** "... exile it instead. When you do, create a 1/1 green Saproling creature token." (CR 603.12). Nothing after it may speak of what was exiled. */
const diesThen: P<Rep> = map(seq(wouldDie, punct('.'), lit('when you do'), comma, lazy(() => clause)), ([rep, , , , steps]): Rep | null => {
  const said = JSON.stringify(steps);
  if (rep.apply.k !== 'moveInstead' || rep.match.what === 'self' || said.includes('"op":"manual"') || said.includes('"t":"it"') || said.includes('"t":"self"') || said.includes('"bound"')) return null;
  return { ...rep, apply: { ...rep.apply, then: { steps: steps as StepIR[] } } };
});
const spellCard: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || f.f.zone !== undefined || f.f.controller !== undefined || f.f.token !== undefined || Object.keys(f.f).join() !== 'types' ? null : f.f));
/** "If an instant or sorcery card would be put into a graveyard from anywhere, exile it instead." */
const cardFromAnywhere: P<Rep> = map(seq(word('if'), spellCard, opt(word('card')), lit('would be put into a graveyard from anywhere'), comma, insteadOf(map(seq(word('exile'), its), () => true))), ([, what]): Rep | null =>
  (what.types?.every((x) => x === 'instant' || x === 'sorcery') ? { event: 'zoneChange', match: { anywhere: 'any', what, to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } } : null));

// --- life and cards --------------------------------------------------------------------------------

const lifeMore: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('if a player would gain life'), comma, lit('that player gains no life instead')), (): Rep => ({ event: 'life', match: { player: 'eachPlayer', life: 'gain' }, apply: { k: 'change', by: 0, times: 0 } })),
  map(seq(lit('if you would gain life while'), condition, comma, lit('you gain twice that much life instead')), ([, cond]): Rep => ({ event: 'life', match: { player: 'you', life: 'gain' }, apply: { k: 'change', by: 0, times: 2 }, unless: { c: 'not', cond } })),
);
const millMore: P<Rep> = map(seq(lit('if an opponent would mill one or more cards'), comma, lit('they mill that many cards plus'), number, word('instead')), ([, , , n]): Rep =>
  ({ event: 'mill', match: { player: 'eachOpponent' }, apply: { k: 'change', by: n } }));
/** "If you would draw one or more cards, you draw that many cards plus one instead": all an instruction has you draw, as one event (CR 614.1a, 614.11). */
const drawsTogether: P<Rep> = alt<P<Rep>[]>(
  map(seq(opt(seq(lit('as long as'), condition, comma)), lit('if you would draw one or more cards'), comma, lit('you draw that many cards plus'), number, word('instead')), ([when, , , , n]): Rep =>
    ({ event: 'drawing', match: { player: 'you' }, apply: { k: 'change', by: n }, ...(when ? { unless: { c: 'not' as const, cond: when[1] } } : {}) })),
  map(seq(lit('if an opponent would draw two or more cards'), comma, lit('instead you and that player each draw a card')), (): Rep => ({ event: 'drawing', match: { player: 'eachOpponent' }, apply: { k: 'eachDrawsOne' } })),
);
const drawWhile: P<Rep> = map(seq(lit('if you would draw a card while'), condition, comma, opt(word('you')), word('draw'), number, lit('cards instead')), ([, cond, , , , n]): Rep | null =>
  (n < 2 ? null : { event: 'draw', match: { player: 'you' }, apply: { k: 'change', by: 0, times: n }, unless: { c: 'not', cond } }));

// --- damage ----------------------------------------------------------------------------------------

const parity: P<'odd' | 'even'> = map(tok((tk) => (tk.k === 'word' && (tk.w === 'odd' || tk.w === 'even') ? tk.w : null)), (w) => w as 'odd' | 'even');
const combatWord: P<Pick<EventFilter, 'combat'>> = map(opt(word('combat', 'noncombat')), (w) => (w === undefined ? {} : { combat: w === 'combat' }));
const toThat = opt(seq(word('to'), alt(lit('that permanent or player'), lit('that player or permanent'), lit('that player'), lit('that permanent'), lit('that creature'))));
const doubles = seq(alt(lit('it deals double that damage'), lit('that source deals double that damage'), lit('it deals twice that much damage')), toThat, word('instead'));
const twice: ReplacementOutcome = { k: 'change', by: 0, times: 2 };
const whom: P<Recipient> = alt<P<Recipient>[]>(map(lit('the chosen player or a permanent they control'), () => ({ chosenSide: true as const })), recipient);
const doubled: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('if a source would deal'), combatWord, lit('damage to'), whom, comma, doubles), ([, combat, , to]): Rep => ({ event: 'damage', match: { ...combat, ...to }, apply: twice })),
  map(seq(lit('if a source you control with an'), parity, lit('mana value would deal'), combatWord, word('damage'), opt(seq(word('to'), whom)), comma, doubles), ([, p, , combat, , to]): Rep =>
    ({ event: 'damage', match: { source: { controller: 'you', manaValueIs: p }, ...combat, ...(to?.[1] ?? {}) }, apply: twice })),
  map(lit('double all damage ~ would deal'), (): Rep => ({ event: 'damage', match: { source: 'self' }, apply: twice })),
  map(lit('double all damage that sources you control of the chosen type would deal'), (): Rep => ({ event: 'damage', match: { source: { controller: 'you', chosenType: true } }, apply: twice })),
);

/** "Prevent all damage that ~ would deal to snow creatures", "... that would be dealt to ~ by Deserts" (CR 615.1a). */
const prevents = (match: EventFilter): Rep => ({ event: 'damage', match, apply: { k: 'prevent', n: 'all' } });
const sources: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(opt(eachKind), word('sources'), opt(lit('you control'))), ([f, , own]) => (!f && !own ? null : { ...(f ?? {}), ...(own ? { controller: 'you' as const } : {}) })),
  map(filterPhrase, (f) => (f.plural && (onBoard(f.f) || f.f.zone === 'stack') ? f.f : null)),
);
const protectedOnes: P<Recipient> = alt<P<Recipient>[]>(
  map(lit('~'), () => ({ what: 'self' as const })),
  map(lit('you and permanents you control'), () => ({ what: { controller: 'you' as const }, orYou: true as const })),
  map(word('you'), () => ({ player: 'you' as const })),
  map(word('players'), () => ({ recipient: 'player' as const })),
  map(filterPhrase, (f) => (f.plural && onBoard(f.f) ? { what: f.f } : null)),
);
const preventMore: P<Rep> = alt<P<Rep>[]>(
  map(seq(lit('prevent all'), combatWord, lit('damage that ~ would deal to'), filterPhrase), ([, combat, , f]): Rep | null => (f.plural && onBoard(f.f) ? prevents({ ...combat, source: 'self', what: f.f }) : null)),
  map(seq(lit('prevent all'), combatWord, lit('damage that would be dealt to'), protectedOnes, word('by'), sources), ([, combat, , to, , source]): Rep => prevents({ ...combat, ...to, source })),
);

// --- instead of entering (CR 614.12) ---------------------------------------------------------------

export const wouldEnter: P<Rep> = alt<P<Rep>[]>(
  map(seq(word('if'), oneOrKinds, lit("would enter and it wasn't cast"), comma, insteadOf(map(seq(word('exile'), its), () => true))), ([, what]): Rep | null =>
    (what.zone === undefined ? { event: 'enter', match: { what, notCast: true }, apply: { k: 'moveInstead', to: 'exile' } } : null)),
  map(seq(lit('if ~ would enter'), comma, alt<P<Extract<ReplacementOutcome, { k: 'payToEnter' }>>[]>(
    map(seq(word('sacrifice'), alt(map(word('a', 'an'), () => 1), number), filterPhrase, word('instead')), ([, n, f]) => ((n === 1) === !f.plural && onBoard(f.f) && f.f.controller === undefined ? { k: 'payToEnter' as const, act: 'sacrifice' as const, n, filter: f.f } : null)),
    map(seq(lit('you may discard'), word('a', 'an'), filterPhrase, opt(word('card')), word('instead')), ([, , f]) => (f.plural || Object.keys(f.f).join() !== 'types' ? null : { k: 'payToEnter' as const, act: 'discard' as const, n: 1, filter: f.f, may: true as const })),
  ), punct('.'), lit('if you do'), comma, lit('put ~ onto the battlefield'), punct('.'), lit("if you don't"), comma, lit("put it into its owner's graveyard")), ([, , apply]): Rep => ({ event: 'enter', match: { what: 'self' }, apply })),
);

/** Those that begin like an older form and go on: tried before it. */
export const moreFirst: P<Rep> = alt<P<Rep>[]>(diesThen, preventMore);
export const moreReplacements: P<Rep> = alt<P<Rep>[]>(...auraReplacements, drawsTogether, anyKind, oneFewer, moreTokens, causedAgain, gainAgain, turnedAgain, spellsAgain, emblemsAgain, wardStopped, againWhile, hostAgain, wouldEnter, wouldDie, cardFromAnywhere, lifeMore, millMore, drawWhile, doubled);
