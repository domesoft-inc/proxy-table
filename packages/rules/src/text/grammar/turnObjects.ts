// What died or entered this turn, counted by a description (Quantity turned; turnFacts.ts keeps the
// objects as they were): "for each nontoken creature that died this turn", "the number of creatures you
// had enter the battlefield under your control this turn", "if another Human died under your control
// this turn", "if two or more creatures entered under your control this turn" (CR 608.2h, 700.4).
// The plain "a creature died this turn" stays with condition.ts and quantity.ts.
import type { Comparison, ConditionIR, ObjectFilter, Quantity, StepIR } from '../../ir.js';
import { lex } from '../lexer.js';
import type { P } from './kit.js';
import { PLAIN_CTX, alt, lit, map, number, opt, seq, whole, word } from './kit.js';
import { whereX } from './quantity.js';
import { filterPhrase, sortFilter } from './filter.js';
import { thisTurn } from './vocab.js';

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
const intoYards = alt(intoYard, map(lit('put into graveyards from the battlefield'), () => false));
const buried = (f: Read, own: boolean, mine: boolean): Turned | null => {
  const q = kept(f, 'died', mine ? 'you' : 'anyone');
  return q && own ? { ...q, filter: sortFilter({ ...q.filter, owner: 'you' as const }) } : q;
};
const under: P<Turned['who']> = map(opt(alt<P<Turned['who']>[]>(map(lit('under your control'), () => 'you' as const), map(alt(lit("under an opponent's control"), lit("under your opponents' control")), () => 'opponent' as const))), (w) => w ?? 'anyone');
const entered = seq(word('entered'), opt(lit('the battlefield')));
const leftIt = seq(word('left'), lit('the battlefield'));

/** "creatures that died this turn", "creatures you controlled that died this turn", "creatures you had enter under your control this turn". */
const those: P<{ q: Turned; many: boolean }> = alt<P<{ q: Turned; many: boolean }>[]>(
  map(seq(filterPhrase, opt(lit('you controlled')), lit('that died'), under, thisTurn), ([f, mine, , who]) => { const q = kept(f, 'died', mine ? 'you' : who); return q === null || (mine && who !== 'anyone') ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, opt(lit('you controlled')), opt(lit('that (was|were)')), intoYards, thisTurn), ([f, mine, , own]) => { const q = buried(f, own, mine !== undefined); return q === null ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, word('that'), entered, under, thisTurn), ([f, , , who]) => { const q = kept(f, 'entered', who); return q === null ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, word('that'), leftIt, under, thisTurn), ([f, , , who]) => { const q = kept(f, 'left', who); return q === null ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, lit('that (was|were) exiled'), under, thisTurn), ([f, , who]) => { const q = who === 'anyone' ? null : kept(f, 'exiled', who); return q === null ? null : { q, many: f.plural === true }; }),
  map(seq(filterPhrase, lit('you had enter'), opt(lit('the battlefield')), lit('under your control this turn')), ([f]) => { const q = kept(f, 'entered', 'you'); return q === null ? null : { q, many: f.plural === true }; }),
);
/** Plain creatures that died are in the count every ability can ask for (state.ts happened), also one that is always on. */
const plainest = (q: Turned): Quantity => (q.turned === 'died' && q.who !== 'opponent' && JSON.stringify(q.filter) === '{"types":["creature"]}' ? { happened: 'creatureDied', who: q.who } : q);
// (A kind of creature may have no plural of its own: "the number of Zubera that died this turn".)
export const turnedAmount: P<Quantity> = map(seq(lit('the number of'), those), ([, r]) => (r.many || (r.q.filter.subtypes !== undefined && r.q.filter.types === undefined) ? plainest(r.q) : null));
/** "the greatest mana value among instant and sorcery spells you've cast this turn" (CR 202.3): each as it was cast. */
export const greatestCast: P<Quantity> = map(seq(opt(word('the')), word('greatest', 'highest'), lit('mana value among'), filterPhrase, alt(lit("you've cast"), lit('you have cast'), lit('you cast')), thisTurn), ([, , , f]) => {
  const { zone, ...rest } = f.f;
  const q = zone === 'stack' ? kept({ ...f, f: rest }, 'cast', 'you') : null;
  return q === null || !f.plural || rest.controller !== undefined ? null : { ...q, greatest: 'manaValue' as const };
});
/** "the number of other spells you've cast this turn", "the total mana value of (other) spells you've cast this turn" (CR 601.2i, 202.3); "other" than the spell that says it, so compile.ts keeps it to instants and sorceries. */
export const castAmount: P<Quantity> = map(seq(opt(word('the')), alt(map(lit('number of'), () => false), map(lit('total mana value of'), () => true)), opt(word('other')), word('spells'), alt(lit("you've cast"), lit('you have cast')), thisTurn), ([, sum, other]) =>
  (!sum && other === undefined ? null : { turned: 'cast' as const, filter: {}, who: 'you' as const, ...(sum ? { sum: 'manaValue' as const } : {}), ...(other !== undefined ? { butIt: 'self' as const } : {}) }));
/** "For each other spell cast this turn", "for each instant and sorcery spell you've cast this turn" (CR 601.2i): "other" than the spell the permanent was. */
export const forEachCast: P<Quantity> = map(seq(lit('for each'), opt(word('other')), filterPhrase, alt(map(alt(lit("you've cast"), lit('you have cast'), lit('you cast')), () => 'you' as const), map(lit('your opponents have cast'), () => 'opponent' as const), map(word('cast'), () => 'anyone' as const)), thisTurn), ([, other, f, who]) => {
  const { zone, ...rest } = f.f;
  const q = zone === 'stack' && !f.plural ? kept({ ...f, f: rest }, 'cast', who) : null;
  return q === null || rest.controller !== undefined || rest.other ? null : { ...q, ...(other !== undefined ? { butIt: 'self' as const } : {}) };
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
export const turnedCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(buriedCondition,
  // "A creature not named ~ died this turn" (CR 201.5).
  map(lit('a creature not named ~ died this turn'), () => ({ c: 'compare' as const, a: { turned: 'died' as const, filter: { types: ['creature' as const], not: { namedAsSelf: true as const } }, who: 'anyone' as const }, cmp: '>=' as const, b: 1 })),
  map(seq(some, alt(map(word('died'), () => 'died' as const), map(entered, () => 'entered' as const), map(leftIt, () => 'left' as const)), under, thisTurn), ([s, turned, who]) => {
  // (Whoever controlled it: that is said of a permanent in the words of turnFacts.ts.)
  const q = turned === 'left' && who === 'anyone' ? null : kept(s.f, turned, who);
  if (q === null) return null;
  if (turned === 'left' && who === 'you' && Object.keys(q.filter).length === 0) return { c: 'happened' as const, what: 'leftBattlefield' as const, who, ...(s.n > 1 ? { n: ['>=', s.n] as [Comparison, number] } : {}) };
  const plain = plainest(q);
  if (typeof plain === 'object' && 'happened' in plain && plain.who !== 'opponents' && plain.who !== 'enchantedPlayer') return { c: 'happened' as const, what: plain.happened, who: plain.who, ...(s.n > 1 ? { n: ['>=', s.n] as [Comparison, number] } : {}) };
  return { c: 'compare' as const, a: q, cmp: '>=' as Comparison, b: s.n };
}));

/** "If X is 5 or more": the announced X (CR 107.3; settleInTurn.ts keeps it to a spell or cost with an X). */
export const xCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('x is'), number, alt(map(alt(lit('or more'), lit('or greater')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const))), ([, n, cmp]) => ({ c: 'compare' as const, a: { x: true as const }, cmp, b: n })),
  // "If X is greater than or equal to the number of cards in your library".
  map(lit('x is greater than or equal to the number of cards in your library'), () => ({ c: 'compare' as const, a: { x: true as const }, cmp: '>=' as const, b: { cards: 'library' as const, of: 'you' as const } })),
);
/** What a description of permanents may ask without a pump or a counter changing which of them fit it. */
const LASTING: ReadonlySet<string> = new Set(['zone', 'controller', 'owner', 'types', 'subtypes', 'supertypes', 'token', 'basic', 'not']);
/** Instructions that leave every permanent where it is, and none the more of them. */
const STAY_PUT = ['pump', 'grant', 'counters', 'dig', 'draw', 'gainLife', 'loseLife', 'scry'] as const;
/**
 * Amounts the engine may work out again for the later sentence, the instructions between being these: one that puts something onto
 * the battlefield, moves it or takes it away changes the number of permanents, devotion and what happened this turn (CR 608.2h).
 */
const steady = (q: Quantity, between: readonly StepIR[]): boolean => {
  if (typeof q !== 'object') return false;
  if ('spent' in q) return true;
  const only = (...ops: StepIR['op'][]): boolean => between.every((s) => ops.includes(s.op));
  const libraryOnly = between.every((s) => s.op !== 'dig' || s.to === 'library');
  if ('happened' in q || 'turned' in q) return only('pump', 'grant', 'counters') && (!JSON.stringify(q).toLowerCase().includes('counter') || only('pump', 'grant'));
  if ('devotion' in q) return only(...STAY_PUT) && libraryOnly;
  return 'count' in q && (q.count.zone === undefined || q.count.zone === 'battlefield') && Object.keys(q.count).every((k) => LASTING.has(k)) && only(...STAY_PUT) && libraryOnly;
};
const ASKS_X = '"a":{"x":true}';
/** The instructions before the last one that asks "if X is ..."; null where one is asked inside another instruction, or inside what the answer leads to. */
function beforeAsked(body: unknown): readonly StepIR[] | null {
  const steps = (body as { effect?: { steps: readonly StepIR[] } }).effect?.steps ?? [];
  const asks = steps.map((s) => JSON.stringify(s).includes(ASKS_X));
  const last = asks.lastIndexOf(true);
  const at = steps[last];
  return at?.op !== 'if' || JSON.stringify([at.then, at.otherwise]).includes(ASKS_X) ? null : steps.slice(0, last);
}
/**
 * "Put X +1/+1 counters on ..., where X is the number of permanents you've sacrificed this turn. If X is three or more, ...":
 * the X of the later sentence is the one said before it. null when another amount could be meant, or when it could have changed since.
 */
export function laterX<T>(body: T, text: string): T | null {
  const said = [...text.matchAll(/\bwhere X is ([^.]+)\./gi)];
  const asked = /\bif X is\b/i.exec(text);
  const [only] = said;
  if (said.length !== 1 || !only || !asked || asked.index < only.index) return null;
  const q = whole(whereX)(lex('where X is ' + String(only[1])), 0, PLAIN_CTX)?.v;
  const between = beforeAsked(body);
  if (q === undefined || between === null || !steady(q, between)) return null;
  const put = (v: unknown): unknown => (typeof v !== 'object' || v === null ? v : Array.isArray(v) ? v.map(put)
    : (v as { c?: string }).c === 'compare' && JSON.stringify((v as { a: unknown }).a) === '{"x":true}' ? { ...v, a: q } : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x)])));
  return put(body) as T;
}

/** "three or more lands with the same name", after "you control" (CR 201.2). */
export const sameNameCondition: P<ConditionIR> = map(seq(lit('you control'), number, lit('or more'), filterPhrase, lit('with the same name'), opt(lit('as one another'))), ([, n, , f]) =>
  (!f.plural || f.f.controller !== undefined || n < 2 ? null : { c: 'compare' as const, a: { count: sortFilter({ ...f.f, controller: 'you' as const }), sameName: true as const }, cmp: '>=' as const, b: n }));
