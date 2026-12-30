// Limits on how often an ability works in a turn (CR 603.2h, 700.2): "This ability triggers only
// twice each turn", "For each opponent, this ability triggers only once each turn", a trigger on
// the nth card drawn or the nth loss of life of a turn, and a mode list that leaves out the modes
// chosen earlier in the turn. effect.ts, triggerEvents.ts and compile.ts each ask here once.
import type { ConditionIR, StepIR, TriggerIR, TriggerLimitIR } from '../../ir.js';
import { lex } from '../lexer.js';
import type { P } from './kit.js';
import { PLAIN_CTX, alt, lit, map, number, opt, punct, seq, word } from './kit.js';

const times: P<number> = alt(
  map(word('once'), () => 1),
  map(word('twice'), () => 2),
  map(seq(number, word('times')), ([n]) => (n >= 1 ? n : null)),
);
const eachTurn = alt(lit('each turn'), lit('per turn'));
const triggersOnly = alt(lit('this ability triggers only'), lit('this ability only triggers'));

/**
 * The sentence after the effect of a triggered ability that says how often it triggers. A plain
 * "only once each turn" is effect.ts's own; this reads a number of times and "for each opponent".
 */
export const triggerLimit: P<TriggerLimitIR> = alt<P<TriggerLimitIR>[]>(
  map(seq(lit('for each opponent'), opt(punct(',')), triggersOnly, times, eachTurn), ([, , , perTurn]) => ({ perTurn, perOpponent: true as const })),
  map(seq(triggersOnly, times, eachTurn, lit('for each opponent')), ([, perTurn]) => ({ perTurn, perOpponent: true as const })),
  map(seq(triggersOnly, times, eachTurn), ([, perTurn]) => (perTurn === 1 ? null : { perTurn })),
);

/**
 * Takes the limit out of the effect of a triggered ability, where effectBody left its sentence as
 * words (the last instruction). Only there: on anything else the sentence stays as words.
 */
export function takeTriggerLimit(steps: StepIR[]): { steps: StepIR[]; limit?: TriggerLimitIR } {
  const last = steps[steps.length - 1];
  if (!last || last.op !== 'manual' || steps.length < 2) return { steps };
  const toks = lex(last.text);
  const r = triggerLimit(toks, 0, PLAIN_CTX);
  if (!r || toks.slice(r.i).some((tk) => !(tk.k === 'punct' && tk.p === '.'))) return { steps };
  return { steps: steps.slice(0, -1), limit: r.v };
}

/**
 * "At the beginning of your end step, if <condition>, A. Otherwise, B.": with an "Otherwise" the
 * ability does something either way, so the condition is not an intervening "if" (CR 603.4) but a
 * choice between two effects made as the ability resolves (CR 608.2c). null when the effect has no
 * such "Otherwise", or more than one.
 */
export function ifOtherwise(cond: ConditionIR, steps: StepIR[]): StepIR[] | null {
  const marks = steps.flatMap((s, i) => (s.op === 'manual' && /^otherwise$/i.test(s.text.trim()) ? [i] : []));
  const at = marks[0];
  if (marks.length !== 1 || at === undefined || at === 0 || at === steps.length - 1) return null;
  return [{ op: 'if', cond, then: { steps: steps.slice(0, at) }, otherwise: { steps: steps.slice(at + 1) } }];
}

const whose: P<'your' | 'opponent' | 'each'> = alt(
  map(word('you'), () => 'your' as const),
  map(lit('an opponent'), () => 'opponent' as const),
  map(lit('a player'), () => 'each' as const),
);
const ordinal: P<number> = alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3), map(word('fourth'), () => 4), map(word('fifth'), () => 5));
const everyTurn = alt(lit('each turn'), lit('of each turn'), lit('in a turn'), lit('of a turn'));

/**
 * "you draw your first card each turn", "an opponent loses life for the first time each turn",
 * "... for the first time during each of their turns" (only in that player's own turn), "you gain
 * life for the first time each turn" (the first time only: turnFacts.nthRange).
 */
export const nthEvent: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whose, word('draw', 'draws'), word('your', 'their'), ordinal, word('card'), everyTurn), ([w, , , nth]) => ({ ev: 'draws' as const, whose: w, nth })),
  map(seq(whose, word('lose', 'loses'), lit('life for the'), ordinal, word('time'),
    alt(map(everyTurn, () => undefined), map(lit('during each of (their|his) turns'), () => 'theirs' as const), map(lit('during each of your turns'), () => 'your' as const))),
  ([w, , , nth, , turn]) => {
    // "during each of their turns" is said of the player who loses life; "your turns" of the controller.
    if (turn === 'theirs' && w === 'your') return { ev: 'losesLife' as const, whose: w, nth, turn: 'your' as const };
    return { ev: 'losesLife' as const, whose: w, nth, ...(turn ? { turn } : {}) };
  }),
  map(seq(whose, word('gain', 'gains'), lit('life for the first time'), everyTurn), ([w]) => ({ ev: 'gainsLife' as const, whose: w, nth: 1 })),
);

/** "for the second time each turn": which time it must be. */
export const nthTime: P<number> = map(seq(lit('for the'), ordinal, word('time'), everyTurn), ([, n]) => n);

const UNCHOSEN = /^choose one that (?:hasn't|has not|hasn’t) been chosen( this turn)?\s*[—:-]?\s*$/i;

/**
 * "Choose one that hasn't been chosen this turn —" over a mode list: the header the reader left
 * as words becomes part of the modal instruction after it (StepIR modal.unchosenThisTurn). Only a
 * choice of exactly one mode, "this turn" or ever (modal.unchosenEver): anything else stays as words.
 */
export function unchosenModes(steps: StepIR[]): StepIR[] {
  const at = steps.findIndex((s) => s.op === 'manual' && UNCHOSEN.test(s.text.trim()));
  const modal = steps.find((s) => s.op === 'modal');
  if (at < 0 || !modal || modal.op !== 'modal' || modal.min !== 1 || modal.max !== 1 || modal.costs) return steps;
  const ever = UNCHOSEN.exec((steps[at] as Extract<StepIR, { op: 'manual' }>).text.trim())?.[1] === undefined;
  return steps.filter((_, i) => i !== at).map((s) => (s === modal ? { ...modal, unchosenThisTurn: true as const, ...(ever ? { unchosenEver: true as const } : {}) } : s));
}
