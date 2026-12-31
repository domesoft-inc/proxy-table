// What died or entered this turn, counted by a description (Quantity turned; turnFacts.ts keeps the
// objects as they were): "for each nontoken creature that died this turn", "the number of creatures you
// had enter the battlefield under your control this turn", "if another Human died under your control
// this turn", "if two or more creatures entered under your control this turn" (CR 608.2h, 700.4).
// The plain "a creature died this turn" stays with condition.ts and quantity.ts.
import type { Comparison, ConditionIR, ObjectFilter, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';

type Turned = Extract<Quantity, { turned: unknown }>;
type Read = ReturnType<typeof filterPhrase> extends { v: infer V } | null ? V : never;

/** What is still known of an object that has left: what it was, never what it was doing or where it is. */
const KEPT: readonly string[] = ['types', 'allTypes', 'supertypes', 'subtypes', 'colors', 'token', 'not', 'other', 'power', 'toughness', 'manaValue', 'keyword', 'zone', 'nameIsSelf'];
/** "Modified", "enchanted": a permanent that died is known by the counters and the attachments it left with (CR 700.9, 603.10a). */
const MODIFIED = /^\[\{"counters":\{"kind":"\*"\}\},\{"attached":"equipped"\},\{"attached":"enchanted","attachedBy":"itsController"\}\]$/;
const kept = (f: Read, turned: Turned['turned'], who: Turned['who']): Turned | null => {
  const { zone, controller, ...rest } = f.f;
  if ((zone !== undefined && zone !== 'battlefield') || Object.keys(rest).some((k) => !KEPT.includes(k) && !(turned === 'entered' && k === 'faceDown') && !(turned === 'died' && (k === 'attached' || (k === 'anyOf' && MODIFIED.test(JSON.stringify(rest.anyOf))))))) return null;
  // "Died" is said of creatures and planeswalkers (CR 700.4): a kind that may be something else is asked for by its type or subtype.
  const whose = controller === undefined ? who : controller === 'you' && who === 'anyone' ? 'you' as const : null;
  return whose === null ? null : { turned, filter: sortFilter(rest as ObjectFilter), who: whose };
};
/** "Put into your graveyard from the battlefield this turn": whose it was, not who controlled it (CR 404.2). */
const intoYard = map(seq(lit('put into'), alt(map(word('a'), () => false), map(word('your'), () => true)), lit('graveyard from the battlefield')), ([, own]) => own);
const buried = (f: Read, own: boolean, mine: boolean): Turned | null => {
  const q = kept(f, 'died', mine ? 'you' : 'anyone');
  return q && own ? { ...q, filter: sortFilter({ ...q.filter, owner: 'you' as const }) } : q;
};
const under: P<Turned['who']> = map(opt(alt<P<Turned['who']>[]>(map(lit('under your control'), () => 'you' as const), map(alt(lit("under an opponent's control"), lit("under your opponents' control")), () => 'opponent' as const))), (w) => w ?? 'anyone');
const entered = seq(word('entered'), opt(lit('the battlefield')));
const thisTurn = lit('this turn');

/** "creatures that died this turn", "creatures you controlled that died this turn", "creatures you had enter under your control this turn". */
const those: P<{ q: Turned; many: boolean }> = alt<P<{ q: Turned; many: boolean }>[]>(
  map(seq(filterPhrase, opt(lit('you controlled')), lit('that died'), under, thisTurn), ([f, mine, , who]) => { const q = kept(f, 'died', mine ? 'you' : who); return q === null || (mine && who !== 'anyone') ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, opt(lit('you controlled')), opt(lit('that (was|were)')), intoYard, thisTurn), ([f, mine, , own]) => { const q = buried(f, own, mine !== undefined); return q === null ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, word('that'), entered, under, thisTurn), ([f, , , who]) => { const q = kept(f, 'entered', who); return q === null ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, lit('you had enter'), opt(lit('the battlefield')), lit('under your control this turn')), ([f]) => { const q = kept(f, 'entered', 'you'); return q === null ? null : { q, many: f.plural === true }; }),
);
/** Plain creatures that died are in the count every ability can ask for (state.ts happened), also one that is always on. */
const plainest = (q: Turned): Quantity => (q.turned === 'died' && q.who !== 'opponent' && JSON.stringify(q.filter) === '{"types":["creature"]}' ? { happened: 'creatureDied', who: q.who } : q);
export const turnedAmount: P<Quantity> = map(seq(lit('the number of'), those), ([, r]) => (r.many ? plainest(r.q) : null));
/** "the greatest mana value among instant and sorcery spells you've cast this turn" (CR 202.3): each as it was cast. */
export const greatestCast: P<Quantity> = map(seq(opt(word('the')), word('greatest', 'highest'), lit('mana value among'), filterPhrase, alt(lit("you've cast"), lit('you have cast'), lit('you cast')), thisTurn), ([, , , f]) => {
  const { zone, ...rest } = f.f;
  const q = zone === 'stack' ? kept({ ...f, f: rest }, 'cast', 'you') : null;
  return q === null || !f.plural || rest.controller !== undefined ? null : { ...q, greatest: 'manaValue' as const };
});
export const forEachTurned: P<Quantity> = map(seq(lit('for each'), those), ([, r]) => (r.many ? null : plainest(r.q)));

const some: P<{ f: Read; n: number }> = alt<P<{ f: Read; n: number }>[]>(
  map(seq(number, lit('or more'), filterPhrase), ([n, , f]) => (f.plural ? { f, n } : null)),
  // "another Human": the filter reads "another" itself.
  map(seq(opt(word('a', 'an')), filterPhrase), ([a, f]) => (f.plural || (a === undefined && f.f.other === undefined) ? null : { f, n: 1 })),
);
/** "if another Human died under your control this turn", "if two or more creatures entered under your control this turn". */
const buriedCondition: P<ConditionIR> = map(seq(some, opt(lit('you controlled')), word('was', 'were'), intoYard, thisTurn), ([s, mine, , own]) => {
  const q = buried(s.f, own, mine !== undefined);
  return q && { c: 'compare' as const, a: q, cmp: '>=' as Comparison, b: s.n };
});
export const turnedCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(buriedCondition, map(seq(some, alt(map(word('died'), () => 'died' as const), map(entered, () => 'entered' as const)), under, thisTurn), ([s, turned, who]) => {
  const q = kept(s.f, turned, who);
  if (q === null) return null;
  const plain = plainest(q);
  if (typeof plain === 'object' && 'happened' in plain && plain.who !== 'opponents') return { c: 'happened' as const, what: plain.happened, who: plain.who, ...(s.n > 1 ? { n: ['>=', s.n] as [Comparison, number] } : {}) };
  return { c: 'compare' as const, a: q, cmp: '>=' as Comparison, b: s.n };
}));

/** "If X is 5 or more": the announced X (CR 107.3; settleInTurn.ts keeps it to a spell or cost with an X). */
export const xCondition: P<ConditionIR> = map(seq(lit('x is'), number, alt(map(alt(lit('or more'), lit('or greater')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const))), ([, n, cmp]) => ({ c: 'compare' as const, a: { x: true as const }, cmp, b: n }));

/** "three or more lands with the same name", after "you control" (CR 201.2). */
export const sameNameCondition: P<ConditionIR> = map(seq(lit('you control'), number, lit('or more'), filterPhrase, lit('with the same name'), opt(lit('as one another'))), ([, n, , f]) =>
  (!f.plural || f.f.controller !== undefined || n < 2 ? null : { c: 'compare' as const, a: { count: sortFilter({ ...f.f, controller: 'you' as const }), sameName: true as const }, cmp: '>=' as const, b: n }));
