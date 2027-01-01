// One of two things to pay, and the keyword actions that are an offer or an exchange:
//  - "you may sacrifice an artifact or discard a card. If you do, ...", "unless they sacrifice a
//    nonland permanent of their choice or discard a card" (CR 118.12): the payer is offered the
//    first, and when they decline (or cannot) the second, before anything else happens;
//  - forage (CR 701.61), endure (CR 701.63), learn (CR 701.48), recruit (CR 701.70), written out as
//    the instructions the rules give them, which the engine already carries out;
//  - "... unless ~ attacked this turn": an instruction with its exception after it (CR 608.2c).
import { learnSteps } from './outside.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import type { CostIR, EffectIR, ObjectFilter, PlayerRef, Quantity, Ref, StepIR, TokenSpec } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cost, manaRun } from './cost.js';
import { amount } from './quantity.js';

type Pay = Extract<StepIR, { op: 'pay' }>;
type Steps = StepIR[];

const PLAIN_VERB: Record<string, string> = { sacrifices: 'sacrifice', discards: 'discard', pays: 'pay', exiles: 'exile', taps: 'tap', returns: 'return' };
const VERBS = [...Object.values(PLAIN_VERB), 'remove'];

const manaPaid: P<CostIR> = map(manaRun, (mana) => ({ mana, parts: [] }));
/** A cost told as something somebody does: "sacrifices a creature of their choice" is "sacrifice a creature" (CR 701.21a: whoever sacrifices chooses). */
export const deed: P<CostIR> = (t, i, c) => {
  const tk = t[i];
  if (tk?.k !== 'word') return null;
  const base = PLAIN_VERB[tk.w];
  if (base === undefined && !VERBS.includes(tk.w)) return null;
  const said: readonly Token[] = base === undefined ? t : [...t.slice(0, i), { ...tk, w: base }, ...t.slice(i + 1)];
  // "Exiles a card from their graveyard": whoever pays, out of their own.
  const own = base === 'exile' || tk.w === 'exile' ? said.map((w, k) => (k > i && k < i + 9 && w.k === 'word' && w.w === 'their' && (said[k + 1] as { w?: string } | undefined)?.w === 'graveyard' ? { ...w, w: 'your' } : w)) : said;
  const r = cost(own, i, c) ?? (tk.w === 'pay' || base === 'pay' ? manaPaid(said, i + 1, c) : null);
  if (!r) return null;
  const choice = lit('of (your|their) choice')(t, r.i, c);
  return { v: r.v, i: choice ? choice.i : r.i };
};

const oneWay: P<CostIR> = alt(manaPaid, map(seq(number, word('life')), ([n]): CostIR => ({ parts: [{ k: 'life', n }] })));
const FORAGE: readonly [CostIR, CostIR] = [
  { parts: [{ k: 'exile', what: { t: 'choose', filter: { zone: 'graveyard', controller: 'you' } }, n: 3, forage: true }] },
  { parts: [{ k: 'sacrifice', what: { t: 'choose', filter: { subtypes: ['Food'] } }, n: 1, forage: true }] },
];
/** Two ways to pay. Each is one thing: "sacrifice a creature and discard a card or pay {2}" could be read two ways. */
export const eitherDeed: P<readonly [CostIR, CostIR]> = alt(
  map(seq(deed, word('or'), deed), ([a, , b]) => (a.parts.length + (a.mana ? 1 : 0) === 1 && b.parts.length + (b.mana ? 1 : 0) === 1 ? [a, b] as const : null)),
  // "Pays {B} or {3}", "pays {1} or 1 life": one verb for both.
  map(seq(word('pay', 'pays'), oneWay, word('or'), oneWay), ([, a, , b]) => [a, b] as const),
  map(word('forage', 'forages'), () => FORAGE),
);

/** The offer of the first, and of the second to whoever did not take it. */
export const eitherPay = (who: PlayerRef, [a, b]: readonly [CostIR, CostIR], more: { then?: EffectIR; otherwise?: EffectIR; each?: true } = {}): Pay => {
  const { each, ...rest } = more;
  return { op: 'pay', who, cost: a, ...(rest.then ? { then: rest.then } : {}), otherwise: { steps: [{ op: 'pay', who: each ? 'thatPlayer' : who, cost: b, ...rest }] }, ...(each ? { each } : {}) };
};
/** The second offer inside the first, or null when this is an ordinary payment. */
export function secondOffer(l: Pay): Pay | null {
  const only = l.otherwise?.steps.length === 1 ? l.otherwise.steps[0] : undefined;
  return only?.op === 'pay' && !only.each && !l.together && !l.each && only.who === l.who && JSON.stringify(only.then) === JSON.stringify(l.then) ? only : null;
}
/** What follows an offer of two things: of either of them ("If you do"), or of neither ("If you don't"). */
export function afterEither(l: StepIR, part: { then?: EffectIR; otherwise?: EffectIR }): Pay | null {
  if (l.op !== 'pay') return null;
  const second = secondOffer(l);
  if (!second || (part.then ? second.then : second.otherwise) !== undefined) return null;
  return eitherPay(l.who, [l.cost, second.cost], { ...(second.then ? { then: second.then } : {}), ...(second.otherwise ? { otherwise: second.otherwise } : {}), ...part });
}

/** "You may sacrifice an artifact or discard a card", "you may forage": a sentence of its own. */
export const mayEither: P<Pay> = alt(map(seq(lit('you may'), eitherDeed), ([, two]) => eitherPay('you', two)),
  // "That player may pay {R}{R} or 2 life": of the player the event is about.
  map(seq(lit('that player may'), eitherDeed), ([, two]) => eitherPay('thatPlayer', two)),
  // "You may pay {G} or {U}", "{G}, {W}, or {U}": the first two of three single symbols are one hybrid symbol (CR 107.4e).
  map(seq(lit('you may pay'), manaRun, opt(map(seq(punct(','), manaRun), ([, m]) => m)), opt(punct(',')), word('or'), manaRun), ([, a, b, comma, , z]): Pay | null => {
    const color = (run: CostSymbol[]): Color | null => { const [s] = run; return run.length === 1 && s?.kind === 'color' ? s.c : null; };
    const [x, y] = [color(a), b ? color(b) : null];
    if ((b === undefined) !== (comma === undefined) || (b && (!x || !y))) return null;
    return eitherPay('you', [{ mana: x && y ? [{ kind: 'hybrid', options: [x, y] }] : a, parts: [] }, { mana: z, parts: [] }]);
  }));

/** "unless they sacrifice a nonland permanent of their choice or discard a card"; who they are, the caller says. */
export const unlessEither: P<{ you: boolean; named?: PlayerRef; its?: true; that?: true; two: readonly [CostIR, CostIR] }> = map(
  seq(word('unless'), alt<P<{ you: boolean; named?: PlayerRef; its?: true; that?: true }>[]>(
    map(word('you'), () => ({ you: true })), map(word('they'), () => ({ you: false })), map(lit('that player'), () => ({ you: false, that: true as const })), map(alt(lit('its controller'), lit("that spell's controller")), () => ({ you: false, its: true as const })), map(lit('target opponent'), () => ({ you: false, named: 'targetOpponent' as const }))), eitherDeed),
  ([, who, two]) => ({ ...who, two }));

/** Instructions done once, there and then, that an "unless" after them may call off; a restriction or a change that lasts is asked about as it applies instead (CR 611.3a). */
const ONCE: ReadonlySet<StepIR['op']> = new Set(['sacrifice', 'playerSacrifices', 'destroy', 'exile', 'move', 'damage', 'loseLife', 'tap', 'counters', 'discard', 'draw', 'gainLife', 'mill', 'token', 'returnToHand'] as StepIR['op'][]);
export const calledOff = (steps: readonly StepIR[]): boolean => steps.length > 0 && steps.every((s) => ONCE.has(s.op));

const white = (subtypes: string[], n: Quantity): TokenSpec => ({ colors: ['W'], supertypes: [], types: ['creature'], subtypes, power: n, toughness: n, abilities: [] });
const NONLAND: ObjectFilter = { not: { types: ['land'] } };

/** CR 701.63a: its controller creates the token unless they put the counters on it. Enduring 0 does nothing (CR 701.63b). */
function endures(on: Ref, n: Quantity): StepIR {
  const who: PlayerRef = on.t === 'self' ? 'you' : 'controllerOfIt';
  const spirit: StepIR = { op: 'token', spec: white(['Spirit'], n), n: 1, ...(who === 'you' ? {} : { under: who }) };
  const offer: StepIR = { op: 'pay', who, cost: { parts: [] }, then: { steps: [{ op: 'counters', kind: '+1/+1', n, on }] }, otherwise: { steps: [spirit] } };
  return typeof n === 'number' ? offer : { op: 'if', cond: { c: 'compare', a: n, cmp: '>=', b: 1 }, then: { steps: [offer] } };
}
const endure: P<Steps> = map(seq(alt<P<Ref>[]>(map(lit('~'), () => ({ t: 'self' as const })), map(word('it'), () => ({ t: 'it' as const }))), word('endures', 'endure'), amount), ([on, , n]) =>
  (n === 0 ? null : [endures(on, n)]));

/** CR 701.48a. */
const learn: P<Steps> = map(word('learn'), learnSteps);

/** CR 701.70a. */
const recruit: P<Steps> = map(word('recruit'), (): Steps => [
  { op: 'draw', who: 'you', n: 1 },
  { op: 'discard', who: 'you', n: 1 },
  { op: 'if', cond: { c: 'result', of: 'discarded', filter: NONLAND }, then: { steps: [{ op: 'token', spec: white(['Human', 'Soldier'], 1), n: 1 }] } },
]);

/** effect.ts lists them among its instructions. */
export const offerActions: P<Steps>[] = [endure, learn, recruit];

/** "~ endures 2", as explain.ts says it; null when the step is something else. */
export function endureWords(s: StepIR, amountWords: (q: Quantity) => string): string | null {
  const pay = s.op === 'if' ? s.then.steps[0] : s;
  const put = pay?.op === 'pay' && pay.then?.steps.length === 1 ? pay.then.steps[0] : undefined;
  if (put?.op !== 'counters' || (put.on.t !== 'self' && put.on.t !== 'it') || JSON.stringify(endures(put.on, put.n)) !== JSON.stringify(s)) return null;
  return (put.on.t === 'self' ? '~' : 'it') + ' endures ' + amountWords(put.n);
}
