// Dice, coins flipped several times, random picks, values chosen on resolution, divided amounts
// and choices among keywords (CR 705, 706, 701.9b, 608.2d, 601.2d, 122.1b). effect.ts lists the
// clauses among its own and asks rollTable before it reads an effect; chanceWords.ts has the
// amounts and conditions; text/settleChance.ts checks the readings as a whole.
//
//  - "roll a d20", "roll a six-sided die"; "roll a d6: destroy target ... with mana value less
//    than or equal to the result" (the target is chosen before the roll, CR 601.2c, so the roll
//    decides whether it is destroyed);
//  - a results table under a roll (CR 706.3), which split.ts joins to the roll's line;
//  - "flip a coin three times" (then "for each flip you won");
//  - "discard a card at random";
//  - "choose a number from 1 to 10", "choose 8 or 24";
//  - "choose Blood, Food, or Treasure. Create a token of the chosen type.";
//  - "gains your choice of flying, vigilance, or lifelink until end of turn";
//  - "put a +1/+1 counter and your choice of a flying, lifelink, or indestructible counter on ~";
//  - "deals 5 damage divided as you choose among any number of targets", "distribute three +1/+1
//    counters among one, two, or three target creatures".
import type { Color } from '@proxytable/shared';
import type { AbilityIR, Comparison, ConditionIR, EffectIR, ObjectFilter, Quantity, Ref, StepIR, TargetReq } from '../../ir.js';
import { landTypesToChoose } from '../../chosen.js';
import { KEYWORDS } from '../../keywords.js';
import type { Token } from '../lexer.js';
import { NUMBER_WORDS, lex } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { nameSaid } from './searchTheirs.js';
import { ahead, alt, end, lazy, lit, many, map, number, opt, punct, seq, tok, whole, word } from './kit.js';
import { CHOSEN_VALUE, ROLLED } from './chanceWords.js';
import { counterKind } from './counterWords.js';
import { duration } from './duration.js';
import { clause, granted, kwAbility } from './effect.js';
import { filterPhrase, sortFilter } from './filter.js';
import { player } from './player.js';
import { amount, count, equalTo, forEach, thatMany } from './quantity.js';
import { objectRef, target, ANY_NUMBER } from './target.js';
import { PREDEFINED_TOKENS } from './token.js';
import { PLAIN_KEYWORDS, RULES_WORDS, keywordName, singular, titleCase } from './vocab.js';

type Steps = StepIR[];
const digits: P<number> = tok((tk) => (tk.k === 'num' && tk.sign === '' ? tk.n : null));

// ---------------------------------------------------------------------------------------------
// Dice (CR 706)
// ---------------------------------------------------------------------------------------------

/** "d20", "D6", "20-sided die", "six-sided die" (CR 706.1a). */
const die: P<number> = alt<P<number>[]>(
  map(seq(word('d'), digits), ([, n]) => n),
  map(seq(digits, punct('-'), word('sided'), word('die', 'dice')), ([n]) => n),
  map(seq(tok((tk) => { const m = tk.k === 'word' ? /^([a-z]+)-sided$/.exec(tk.w) : null; return m ? NUMBER_WORDS[m[1] as string] ?? null : null; }), word('die', 'dice')), ([n]) => n),
);

/** What a result is changed by: "the number of cards in your hand", "that spell's mana value". */
const modifier: P<Quantity> = (t, i, c) => { const r = equalTo(t.slice(0, i).concat(EQUAL_TO, t.slice(i)), i, c); return r && r.i > i + 2 ? { v: r.v, i: r.i - 2 } : null; };
const EQUAL_TO: readonly Token[] = lex('equal to');
/** "roll a d20": one die; several dice at once are not read. */
const rollHead: P<number> = map(seq(opt(word('you')), word('roll'), word('a', 'an', 'one'), die), ([, , , sides]) => (sides >= 2 ? sides : null));
const rollStep = (sides: number): StepIR => ({ op: 'roll', sides });

const atMost: P<Comparison> = alt(
  map(alt(lit('less than or equal to'), lit('less or equal to'), lit('equal to or less than'), lit('lower than or equal to')), () => '<=' as const),
  map(alt(lit('greater than or equal to'), lit('greater or equal to'), lit('equal to or greater than')), () => '>=' as const),
  map(lit('less than'), () => '<' as const),
  map(lit('greater than'), () => '>' as const),
  map(lit('equal to'), () => '=' as const),
);

/**
 * "destroy target nonland permanent with mana value less than or equal to the result": the result
 * is not known as the target is chosen, so any such permanent may be targeted and the comparison
 * is made as the instruction is carried out (CR 608.2h).
 */
const byResult: P<Steps> = map(seq(word('destroy', 'exile'), target, lit('with mana value'), atMost, lit('the result')), ([verb, what, , cmp]): Steps => [{
  op: 'if', cond: { c: 'compare', a: { stat: 'manaValue', of: what }, cmp, b: { bound: ROLLED } }, then: { steps: [{ op: verb as 'destroy' | 'exile', what }] },
}]);

/** "Roll two d8 and choose one result", "roll two d20 and ignore the lower roll" (CR 706.2, 706.6). */
const rollTwo: P<StepIR> = map(seq(opt(word('you')), lit('roll two'), die, word('and'), alt(map(lit('choose one result'), () => 'choose' as const), map(lit('ignore the lower roll'), () => 'higher' as const))), ([, , sides, , keep]) =>
  (sides < 2 ? null : { op: 'roll', sides, n: 2, keep }));
/** "Roll a d20 and add the number of cards in your hand", "... and subtract ..." (CR 706.2). */
const rollWith: P<StepIR> = map(seq(rollHead, word('and'), word('add', 'subtract'), modifier), ([sides, , how, n]): StepIR => ({ op: 'roll', sides, ...(how === 'add' ? { add: n } : { subtract: n }) }));
/** "roll a d6", and "roll a d6: <what the result decides>" written as one sentence. */
const roll: P<Steps> = alt<P<Steps>[]>(
  map(alt(rollTwo, rollWith), (s): Steps => [s]),
  // "Roll X six-sided dice", "roll a six-sided die plus an additional six-sided die for each mana from Treasures spent to activate this ability".
  map(seq(rollHead, lit('plus an additional'), die, forEach), ([sides, , again, more]): Steps | null => (again !== sides ? null : [{ op: 'roll', sides, n: 1, more }])),
  map(seq(opt(word('you')), word('roll'), amount, die, opt(lit('and total the results'))), ([, , n, sides, total]): Steps | null => (n === 1 || sides < 2 ? null : [{ op: 'roll', sides, n, ...(total === undefined ? {} : { total: true as const }) }])),
  map(seq(rollHead, punct(':'), alt(byResult, lazy(() => clause))), ([sides, , then]): Steps => [rollStep(sides), ...then]),
  map(rollHead, (sides): Steps => [rollStep(sides)]),
);

const listSep = alt(seq(punct(','), word('or')), punct(','), word('or'));
/**
 * "Choose land or nonland: | 1 | ... | 2 | ...": what is done for each of the words a player may choose as the effect is
 * carried out (CR 608.2d), as sameWordsPlayed.ts writes out "the chosen type"; row 1 is for the first word.
 */
const wordsHead: P<StepIR> = map(seq(opt(word('you')), word('choose'), many(map(many(tok((tk) => (tk.k === 'word' && !['a', 'an', 'target', 'or', 'up', 'any'].includes(tk.w) ? tk.w : null)), undefined, 1), (ws) => (ws.length > 2 ? null : ws.join(' '))), listSep, 2)), ([, , options]) =>
  (new Set(options).size !== options.length ? null : { op: 'chooseValue', of: 'word', options }));

const underRolled = seq(rollWith, opt(punct('.')));
const belowRows: P<number> = map(seq(lit('if the result is'), number, lit('or less'), punct(',')), ([, n]) => n);

/** One row mark of a results table as split.ts writes it: "| 1-13 |", "| 20 |", "| 15+ |". */
function rowMark(toks: readonly Token[], i: number): { from: number; to: number | null; next: number } | null {
  const bar = (k: number): boolean => { const tk = toks[k]; return tk !== undefined && tk.k === 'punct' && tk.p === '|'; };
  const num = (k: number): number | null => { const tk = toks[k]; return tk !== undefined && tk.k === 'num' && tk.sign === '' ? tk.n : null; };
  const a = num(i + 1);
  if (!bar(i) || a === null) return null;
  if (bar(i + 2)) return { from: a, to: a, next: i + 3 };
  const mid = toks[i + 2];
  if (mid === undefined || mid.k !== 'punct') return null;
  if (mid.p === '+' && bar(i + 3)) return { from: a, to: null, next: i + 4 };
  const b = num(i + 3);
  if (['-', '–', '—'].includes(mid.p) && b !== null && bar(i + 4)) return { from: a, to: b, next: i + 5 };
  return null;
}

/**
 * A roll with its results table (CR 706.3): "roll a d20: | 1-13 | ... | 14-19 | ... | 20 | ...".
 * Each row is read as an effect of its own (read) and becomes an "if" about the result; null when
 * toks[from, to) is not such a table, or a row's numbers do not fit the die or meet another row's.
 */
export function rollTable(toks: readonly Token[], c: ParseCtx, from: number, to: number, read: (s: number, e: number, c?: ParseCtx) => StepIR[]): StepIR[] | null {
  return rowsOfX(toks, c, from, to, read) ?? rowsOfSteps(toks, c, from, to, read);
}

const xIs = seq(lit('x is'), number, opt(punct('.')));
/** "Roll a d20. <what is done with X>. | 1-9 | X is one. | 10-20 | X is two.": the table gives the X of what stands before it (CR 706.3b, 107.3i). */
function rowsOfX(toks: readonly Token[], c: ParseCtx, from: number, to: number, read: (s: number, e: number, c?: ParseCtx) => StepIR[]): StepIR[] | null {
  const rows: [number, number][] = [];
  let first = -1;
  let last: number | null = 0;
  for (let i = from; i < to;) {
    const m = rowMark(toks, i);
    if (!m) { if (first >= 0) return null; i++; continue; }
    const r = xIs(toks, m.next, c);
    if (!r || last === null || m.from !== last + 1) return null;
    if (first < 0) first = i;
    rows.push([m.from, r.v[1]]);
    last = m.to;
    i = r.i;
  }
  const stop = toks.findIndex((tk, k) => k >= from && tk.k === 'punct' && tk.p === '.');
  const head = first < 0 || stop < 0 || stop >= first ? null : whole(rollHead)(toks.slice(0, stop), from, c);
  if (!head || (last !== null && last !== head.v)) return null;
  const text = JSON.stringify(read(stop + 1, first));
  if (!text.includes('{"x":true}') || text.includes('"op":"manual"')) return null;
  return [rollStep(head.v), ...JSON.parse(text.split('{"x":true}').join(JSON.stringify({ rolledRow: rows }))) as StepIR[]];
}

function rowsOfSteps(toks: readonly Token[], c: ParseCtx, from: number, to: number, read: (s: number, e: number, c?: ParseCtx) => StepIR[]): StepIR[] | null {
  const marks: { at: number; from: number; to: number | null; next: number }[] = [];
  for (let i = from; i < to; i++) {
    const m = rowMark(toks, i);
    if (m && m.next <= to) { marks.push({ at: i, ...m }); i = m.next - 1; }
  }
  const first = marks[0];
  if (!first) return null;
  // What is done before the roll, in a sentence of its own or before ", then": it is read as any effect, and the
  // rows may speak of what it was about ("Exile target creature, then roll a d20.").
  const upTo = toks.slice(0, first.at);
  const said = (k: number, ...w: string[]): boolean => { const tk = toks[k]; return (tk?.k === 'word' && w.includes(tk.w)) || (tk?.k === 'punct' && w.includes(tk.p)); };
  const headAt = (k: number) => whole(seq(alt(rollTwo, rollWith, map(rollHead, rollStep), wordsHead), opt(punct(':', '.', '—'))))(upTo, k, c);
  let at = from;
  let head = headAt(from);
  for (let k = from + 1; head === null && k < first.at; k++) if (said(k - 1, '.', 'then')) { at = k; head = headAt(k); }
  // "Roll a d20 and subtract .... If the result is 0 or less, discard your hand. | 1-9 | ...": what is below the first row (CR 706.2, 706.3).
  let low: { upTo: number; steps: StepIR[] } | undefined;
  const stop = head === null ? upTo.findIndex((tk, k) => k >= from && tk.k === 'punct' && tk.p === '.') : -1;
  const under = stop < 0 ? null : belowRows(upTo, stop + 1, c);
  if (stop >= 0 && under && under.v < first.from) {
    at = from;
    head = whole(underRolled)(toks.slice(0, stop + 1), from, c);
    low = { upTo: under.v, steps: read(under.i, first.at) };
  }
  if (!head || (low && low.steps.length === 0)) return null;
  const roll = head.v[0];
  const words = roll.op === 'chooseValue' ? roll.options : undefined;
  if (words && (marks.length !== words.length || marks.some((m, k) => m.from !== k + 1 || m.to !== k + 1))) return null;
  if (roll.op !== 'roll' && !words) return null;
  const sides = roll.op === 'roll' ? roll.sides : marks.length;
  const open = roll.op === 'roll' && (roll.add !== undefined || roll.subtract !== undefined);
  let before = at;
  while (before > from && said(before - 1, 'then', ',', '.')) before--;
  const steps: StepIR[] = [...(before > from ? read(from, before) : []), roll];
  // "Choose target creature, then roll a d20.": "that creature" of a row is that target (CR 608.2c).
  const aims = steps.flatMap((s) => (s.op === 'aim' && s.what.t === 'target' ? [s.what] : []));
  const aim = aims.length === 1 ? aims[0] : undefined;
  const rows: ParseCtx = aim === undefined ? c : { ...c, aimed: { ref: aim, many: aim.req.max > 1 } };
  const taken: [number, number][] = [];
  const found: { cond: ConditionIR; then: EffectIR }[] = low ? [{ cond: { c: 'compare', a: { bound: ROLLED }, cmp: '<=', b: low.upTo }, then: { steps: low.steps } }] : [];
  for (const [k, m] of marks.entries()) {
    // With something added to the roll, "15+" has no end, and it may start past what the die shows.
    const hi = m.to ?? Math.max(sides, open ? m.from : 0);
    if (m.from < 1 || (hi > sides && !open) || hi < m.from) return null;
    const last = m.to === null && open ? Infinity : hi;
    if (taken.some(([from_, to_]) => m.from <= to_ && from_ <= last)) return null;
    taken.push([m.from, last]);
    const end = marks[k + 1]?.at ?? to;
    const then = m.next < end ? read(m.next, end, rows) : [];
    if (then.length === 0) return null;
    const r: Quantity = { bound: ROLLED };
    const cond: ConditionIR = words ? choseWord(k) : m.from === hi && !(open && m.to === null) ? { c: 'compare', a: r, cmp: '=', b: hi }
      : m.from === 1 && !low && !open ? { c: 'compare', a: r, cmp: '<=', b: hi }
        : m.to === null || (hi === sides && !open) ? { c: 'compare', a: r, cmp: '>=', b: m.from }
          : { c: 'all', conds: [{ c: 'compare', a: r, cmp: '>=', b: m.from }, { c: 'compare', a: r, cmp: '<=', b: hi }] };
    found.push({ cond, then: { steps: then } });
  }
  // One row is carried out (CR 706.3, 608.2c). A row that rolls or chooses again changes the number the others ask about, so those are asked only where it was not the one.
  const asked = words ? 'chooseValue' : 'roll';
  const again = found.slice(0, -1).some((r) => JSON.stringify(r.then).includes('"op":"' + asked + '"'));
  if (!again) steps.push(...found.map((r): StepIR => ({ op: 'if', ...r })));
  else steps.push(found.reduceRight<StepIR | null>((rest, r) => ({ op: 'if', ...r, ...(rest ? { otherwise: { steps: [rest] } } : {}) }), null) as StepIR);
  return steps;
}

// ---------------------------------------------------------------------------------------------
// Coins, random discards, chosen values
// ---------------------------------------------------------------------------------------------

const times: P<Quantity> = alt<P<Quantity>[]>(map(word('twice'), () => 2 as Quantity), map(seq(amount, word('times')), ([n]) => n));
/** "flip a coin three times", "flip two coins": each flip is its own (CR 705). */
const flips: P<Steps> = alt<P<Steps>[]>(
  map(seq(opt(word('you')), lit('flip a coin until you lose a flip'), opt(lit('or choose to stop flipping'))), ([, , stop]): Steps => [{ op: 'flip', untilLost: true, ...(stop ? { stop: true as const } : {}) }]),
  map(seq(alt(lit('that player'), word('they')), lit('flips a coin')), (): Steps => [{ op: 'flip', who: 'thatPlayer' }]),
  map(seq(opt(word('you')), lit('flip a coin'), times), ([, , n]): Steps => [{ op: 'flip', n }]),
  map(seq(opt(word('you')), word('flip'), amount, word('coins')), ([, , n]): Steps | null => (n === 1 ? null : [{ op: 'flip', n }])),
);

/** "discard a card at random", "target opponent discards two cards at random" (CR 701.9b). */
const randomDiscard: P<Steps> = map(seq(opt(player), word('discard', 'discards'), count, word('card', 'cards'), lit('at random')), ([p, , n]): Steps =>
  [{ op: 'discard', who: p ?? 'you', n, random: true }]);

/** "choose a number from 1 to 10", "choose a number between 1 and 6", "choose 8 or 24" (CR 608.2d). */
const chooseNumber: P<Steps> = alt<P<Steps>[]>(
  // "choose a creature type": of a spell (text/enterChoice.ts settleChoices); a permanent's "as ~ enters" is another thing.
  map(seq(opt(word('you')), lit('choose a creature type')), (): Steps => [{ op: 'chooseValue', of: 'creatureType' }]),
  map(seq(opt(word('you')), word('choose'), lit('a number'), alt(seq(word('from'), number, word('to'), number), seq(word('between'), number, word('and'), number))), ([, , , [, lo, , hi]]): Steps | null =>
    (hi < lo ? null : [{ op: 'chooseValue', of: 'number', min: lo, max: hi }])),
  map(seq(opt(word('you')), word('choose'), many(digits, listSep, 2)), ([, , values]): Steps | null =>
    (new Set(values).size !== values.length ? null : [{ op: 'chooseValue', of: 'number', values }])),
);

/** "chosen = i" for the i-th word of a choice. */
const choseWord = (i: number): ConditionIR => ({ c: 'compare', a: { bound: CHOSEN_VALUE }, cmp: '=', b: i });

const tokenName: P<string> = tok((tk) => {
  if (tk.k !== 'word' || !/^[A-Z]/.test(tk.raw) || RULES_WORDS.has(tk.w)) return null;
  const s = titleCase(singular(tk.w).w);
  return PREDEFINED_TOKENS.includes(s) ? s : null;
});
/**
 * "Choose Blood, Food, or Treasure. Create a token of the chosen type." (CR 608.2d, 111.10): the
 * words must all be tokens the rules define; what is created follows the choice.
 */
const chooseToken: P<Steps> = map(
  seq(opt(word('you')), word('choose'), many(tokenName, listSep, 2), punct('.'), opt(word('you')), lit('create a token of the chosen'), word('type', 'kind')),
  ([, , names]): Steps | null => (new Set(names).size !== names.length ? null : [
    { op: 'chooseValue', of: 'word', options: names },
    ...names.map((name, i): StepIR => ({ op: 'if', cond: choseWord(i), then: { steps: [{ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: [name], abilities: [], predefined: name }, n: 1 }] } })),
  ]),
);

/** Instructions of this file that run over a full stop; effect.ts tries them at the start of a sentence. */
export const chanceSentences: P<Steps> = chooseToken;

// ---------------------------------------------------------------------------------------------
// "Your choice of": keywords and keyword counters (CR 608.2d, 122.1b)
// ---------------------------------------------------------------------------------------------

const plainKeyword: P<AbilityIR> = map(keywordName, (kw) => (PLAIN_KEYWORDS.has(kw) ? kwAbility({ kw }) : null));
/** "target creature you control gains your choice of flying, vigilance, or lifelink until end of turn". */
const gainsChoice: P<Steps> = alt<P<Steps>[]>(
  map(seq(objectRef, opt(word('each')), word('gain', 'gains'), lit('your choice of'), many(plainKeyword, listSep, 2), duration), ([what, , , , abilities, dur]): Steps =>
    [{ op: 'grant', what, abilities, dur, oneOf: true }]),
  map(seq(duration, punct(','), objectRef, opt(word('each')), word('gain', 'gains'), lit('your choice of'), many(plainKeyword, listSep, 2)), ([dur, , what, , , , abilities]): Steps =>
    [{ op: 'grant', what, abilities, dur, oneOf: true }]),
);

/** "Target creature loses your choice of flying, first strike, or trample until end of turn" (CR 608.2d, 613.1f). */
const losesChoice: P<Steps> = map(seq(objectRef, word('lose', 'loses'), lit('your choice of'), many(keywordName, listSep, 2), duration), ([what, , , kws, dur]): Steps | null =>
  (what.t !== 'target' || what.req.max !== 1 ? null : [{ op: 'aim', what }, { op: 'modal', who: 'you', min: 1, max: 1, modes: kws.map((kw) => ({ steps: [{ op: 'become', what: { t: 'it' }, mods: [{ layer: '6', modify: { k: 'removeAbilities', which: [kw] } }], dur }] })) }]));

const COLORS_OF: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
/** "Creatures you control gain protection from the color of your choice": one of the five, chosen as the instruction runs (CR 608.2d, 702.16a). */
const anyProtection = (): AbilityIR[] => COLORS_OF.map((color) => kwAbility({ kw: 'protection', filter: { colors: [color] } }));
/** "protection from the color of your choice", "protection from colorless or from the color of your choice": the qualities to choose from. */
const chosenProtection: P<AbilityIR[]> = map(seq(lit('protection from'), opt(seq(alt(map(word('colorless'), (): ObjectFilter => ({ colorless: true })), map(word('artifacts'), (): ObjectFilter => ({ types: ['artifact'] }))), lit('or from'))), lit('the color of your choice')),
  ([, or]) => [...(or ? [kwAbility({ kw: 'protection', filter: or[0] })] : []), ...anyProtection()]);
const gainsProtection: P<Steps> = alt<P<Steps>[]>(
  map(seq(objectRef, opt(word('each')), word('gain', 'gains'), chosenProtection, duration), ([what, , , abilities, dur]): Steps => [{ op: 'grant', what, abilities, dur, oneOf: true }]),
  // "... of its controller's choice": whoever controls it says which.
  map(seq(objectRef, word('gains'), lit("protection from the color of its controller's choice"), duration), ([what, , , dur]): Steps | null => (what.t !== 'target' || what.req.max !== 1 ? null : [{ op: 'grant', what, abilities: anyProtection(), dur, oneOf: true, chooser: 'itsController' }])),
  map(seq(duration, punct(','), objectRef, opt(word('each')), word('gain', 'gains'), chosenProtection), ([dur, , what, , , abilities]): Steps => [{ op: 'grant', what, abilities, dur, oneOf: true }]),
);

/** A counter's kind in a list: a keyword by its name ("first strike"), a "+1/+1", or one other word. */
const kindInList: P<string> = alt<P<string>[]>(
  map(keywordName, (kw) => KEYWORDS[kw].name.toLowerCase()),
  tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && tk.n === undefined && !RULES_WORDS.has(tk.w) ? tk.w : null)),
);
/** "put a +1/+1 counter and your choice of a flying, lifelink, or indestructible counter on ~": one counter of the kind chosen. */
const chooseCreatureType: P<Steps> = map(seq(opt(word('you')), word('choose'), alt(map(lit('a creature type'), () => 'creatureType' as const), map(seq(lit('a color'), ahead(alt(punct('.'), end, seq(punct(','), word('then'))))), () => 'color' as const), lazy(() => named), map(seq(word('a'), opt(word('basic')), lit('land type')), ([, b]) => ({ land: b ? 'basic' as const : 'any' as const })))), ([, , of]): Steps => [typeof of === 'object' && 'land' in of ? { op: 'chooseValue', of: 'creatureType', land: of.land, options: landTypesToChoose(of.land === 'basic') } : typeof of === 'string' ? { op: 'chooseValue', of } : { op: 'chooseValue', of: 'cardName', ...of }]);
/** "Choose a nonland card name." (CR 201.4): the sentence after it says what for. */
const named = map(seq(nameSaid, ahead(alt(punct('.'), end, seq(punct(','), word('then'))))), ([kind]) => kind);
const counterChoice: P<Steps> = map(
  seq(word('put'), opt(seq(count, counterKind, word('counter', 'counters'), word('and'))), alt<P<string[]>[]>(
    map(seq(lit('your choice of'), word('a', 'an'), many(kindInList, listSep, 2), word('counter')), ([, , kinds]) => kinds),
    // "put a flying, lifelink, or +1/+1 counter on it": one counter, of a kind its controller chooses (CR 608.2d).
    map(seq(word('a', 'an'), many(kindInList, listSep, 2), word('counter')), ([, kinds]) => kinds),
    // "your choice of a reach counter, a vigilance counter, or a trample counter"
    map(seq(lit('your choice of'), many(map(seq(word('a', 'an'), kindInList, word('counter')), ([, k]) => k), listSep, 2)), ([, kinds]) => kinds),
    // "a counter from among flying, first strike, lifelink, or vigilance"
    map(seq(opt(lit('your choice of')), lit('a counter from among'), many(kindInList, alt(listSep, seq(opt(punct(',')), word('and'))), 2)), ([, , kinds]) => kinds),
  ), word('on'), objectRef),
  ([, first, kinds, , on]): Steps | null => {
    if (new Set(kinds).size !== kinds.length) return null;
    // After the first instruction "it" is what got the counter: the same target is not asked for twice.
    const again: Ref = first && (on.t === 'target' || on.t === 'each' || on.t === 'oneOf') ? { t: 'it' } : on;
    const chosen: StepIR = { op: 'counters', kind: kinds[0] as string, n: 1, on: again, kinds, ...(first ? { withLast: true as const } : {}) };
    return first ? [{ op: 'counters', kind: first[1], n: first[0], on }, chosen] : [chosen];
  },
);

/** "Put a flying counter, a deathtouch counter, and a lifelink counter on target creature": one of each, on the same object. */
const severalKinds: P<Steps> = map(
  seq(word('put'), many(map(seq(word('a', 'an'), kindInList, word('counter')), ([, k]) => k), alt(seq(punct(','), word('and')), punct(','), word('and')), 2), word('on'), objectRef),
  ([, kinds, , on]): Steps | null => {
    if (new Set(kinds).size !== kinds.length) return null;
    const again: Ref = on.t === 'target' || on.t === 'each' || on.t === 'oneOf' ? { t: 'it' } : on;
    return kinds.map((kind, i): StepIR => ({ op: 'counters', kind, n: 1, on: i === 0 ? on : again }));
  },
);

/** "Put a +1/+1 counter on each creature you control and a loyalty counter on each planeswalker you control": two instructions under one verb. */
const twoPuts: P<Steps> = map(
  seq(word('put'), word('a', 'an'), counterKind, word('counter'), word('on'), objectRef, word('and'), word('a', 'an'), counterKind, word('counter'), word('on'), objectRef),
  ([, , k1, , , on1, , , k2, , , on2]): Steps | null =>
    (on1.t !== 'each' || on2.t !== 'each' ? null : [{ op: 'counters', kind: k1, n: 1, on: on1 }, { op: 'counters', kind: k2, n: 1, on: on2 }]),
);

// ---------------------------------------------------------------------------------------------
// Divided amounts (CR 601.2d)
// ---------------------------------------------------------------------------------------------

/** How many targets an amount is divided among: "any number of", "up to three", "one or two", "one, two, or three". */
interface Among { min: number; max: number; upTo?: Quantity; exactly?: true }
const among: P<Among> = alt<P<Among>[]>(
  // "Among X target creatures": as many as the X of the spell (CR 601.2c).
  map(seq(word('x'), ahead(word('target'))), () => ({ min: 0, max: ANY_NUMBER, upTo: { x: true as const }, exactly: true as const })),
  map(lit('any number of'), () => ({ min: 0, max: ANY_NUMBER })),
  map(seq(lit('up to'), number), ([, n]) => ({ min: 0, max: n })),
  map(lit('one , two , or three'), () => ({ min: 1, max: 3 })),
  map(lit('one or two'), () => ({ min: 1, max: 2 })),
  map(number, (n) => (n >= 1 ? { min: n, max: n } : null)),
);
const req = (what: TargetReq['what'], n: Among, extra: Partial<TargetReq> = {}): TargetReq => ({ what, ...extra, ...n, text: '' });
const wordsOf = (t: readonly Token[], from: number, to: number): string =>
  t.slice(from, to).map((tk) => (tk.k === 'word' ? (tk.w === 'x' ? 'X' : tk.w) : tk.k === 'num' ? String(tk.n) : tk.k === 'punct' ? tk.p : tk.k === 'pt' ? tk.p + '/' + tk.t : '')).join(' ').replace(/ ,/g, ',').replace(/ \/ /g, '/');

/** The targets of a divided amount: "any number of targets" (CR 115.4), "... target creatures and/or players", "... target creatures". */
/** "... to any number of targets", with no "among". */
const dividedTo: P<Ref> = (t, i, c) => { const r = lit('any number of targets')(t, i, c); return r ? { v: { t: 'target', i: 0, req: { what: 'any', min: 0, max: 99, text: 'any number of targets' } }, i: r.i } : null; };
export const dividedAmong: P<Ref> = (t, i, c) => {
  const body: P<TargetReq> = alt<P<TargetReq>[]>(
    map(seq(among, word('targets')), ([n]) => req('any', n)),
    map(seq(among, word('target'), lit('creatures , players , and / or planeswalkers')), ([n]) => req('any', n, { filter: { types: ['creature', 'planeswalker'] } })),
    map(seq(among, word('target'), lit('creatures , planeswalkers , and / or players')), ([n]) => req('any', n, { filter: { types: ['creature', 'planeswalker'] } })),
    map(seq(among, word('target'), lit('creatures and / or players')), ([n]) => req('any', n, { filter: { types: ['creature'] } })),
    map(seq(among, opt(word('other')), word('target'), filterPhrase), ([n, other, , f]) => req('object', n, { filter: other ? sortFilter({ ...f.f, other: true }) : f.f })),
  );
  const r = body(t, i, c);
  return r ? { v: { t: 'target', i: 0, req: { ...r.v, text: wordsOf(t, i, r.i) } }, i: r.i } : null;
};

/** The whole amount must be known as the targets are chosen (CR 601.2d): a number or the announced X. */
const dividedDamage: P<Steps> = map(
  seq(opt(alt(lit('~'), word('it'))), word('deal', 'deals'), amount, word('damage'), opt(punct(',')), lit('divided as you choose among'), dividedAmong),
  ([from, , n, , , , to]): Steps => [{ op: 'damage', n, to, ...(from === 'it' ? { from: { t: 'it' as const } } : {}), divide: true }],
);
/** "Deals damage equal to its power divided as you choose among any number of targets": the power as the ability is put on the stack or activated (CR 601.2d). */
const dividedPower: P<Steps> = map(
  seq(alt(lit('~'), word('it')), lit('deals damage equal to'), alt(lit("~'s power"), lit('its power')), opt(punct(',')), lit('divided as you choose among'), dividedAmong),
  ([from, , , , , to]): Steps => [{ op: 'damage', n: { stat: 'power', of: { t: from === 'it' ? 'it' : 'self' } }, to, ...(from === 'it' ? { from: { t: 'it' as const } } : {}), divide: true }],
);
/** "Three +1/+1 counters", "that many +1/+1 counters", "a number of +1/+1 counters equal to its power". */
const countersToShare: P<[Quantity, string]> = alt<P<[Quantity, string]>[]>(
  map(seq(alt(amount, thatMany), counterKind, word('counters')), ([n, kind]) => [n, kind]),
  map(seq(lit('a number of'), counterKind, word('counters'), equalTo), ([, kind, , n]) => [n, kind]),
);
/** "Prevent the next 4 damage that would be dealt this turn to any number of targets, divided as you choose" (CR 601.2d, 615.7). */
const dividedShield: P<Steps> = map(
  seq(lit('prevent the next'), amount, lit('damage that would be dealt this turn to'), dividedTo, punct(','), lit('divided as you choose')),
  ([, n, , what]): Steps => [{ op: 'prevent', n, side: 'to', what, divide: true }],
);
const dividedCounters: P<Steps> = map(
  seq(word('distribute'), opt(lit('up to')), countersToShare, word('among'), dividedAmong),
  ([, less, [n, kind], , on]): Steps => [{ op: 'counters', kind, n, on, divide: true, ...(less ? { upTo: true as const } : {}) }],
);

/** Among permanents that are not targeted: the split is asked as the effect resolves (CR 608.2d), so the amount may be anything known then. */
const spreadAmongTheirs: P<Steps> = map(
  seq(word('distribute'), countersToShare, word('among'), lit('any number of'), filterPhrase),
  ([, [n, kind], , , f]): Steps | null => (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'shareCounters', kind, n, filter: f.f }]),
);

// ---------------------------------------------------------------------------------------------
// A wording the rows of a table use
// ---------------------------------------------------------------------------------------------

const ptChange: P<[number, number]> = tok((tk) => (tk.k === 'pt' && /^[+-]\d+$/.test(tk.p) && /^[+-]\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] : null));
/** "Until end of turn, equipped creature gets +1/+0, gains deathtouch and "..."": the change, then what it gains. */
const getsCommaGains: P<Steps> = map(
  seq(duration, punct(','), objectRef, opt(word('each')), word('get', 'gets'), ptChange, punct(','), opt(word('and')), word('gain', 'gains'), lazy(() => granted)),
  ([dur, , what, , , [pw, tg], , , , abilities]): Steps => [{ op: 'pump', what, p: pw, t: tg, dur }, { op: 'grant', what: { t: 'it' }, abilities, dur }],
);

export const chanceClauses: P<Steps>[] = [roll, flips, randomDiscard, chooseNumber, chooseCreatureType, gainsChoice, losesChoice, gainsProtection, counterChoice, severalKinds, twoPuts, dividedDamage, dividedPower, dividedCounters, dividedShield, spreadAmongTheirs, getsCommaGains];
