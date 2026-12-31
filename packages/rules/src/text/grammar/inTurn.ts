// What each of several players does by themselves (CR 101.4, 608.2c; StepIR eachDoes):
//  - "each player may discard their hand and draw five cards";
//  - "each player who controls a creature with power 4 or greater draws a card";
//  - "each player searches their library for a basic land card, puts it onto the battlefield, then shuffles";
//  - after such an instruction, "each player who discarded a card this way draws a card", "each
//    opponent who doesn't loses 2 life", "~ deals 5 damage to each opponent who discarded their hand this way".
// The words are read as told to "that player" (effect.ts chain asks this only for a clause that nothing
// else reads). text/settleInTurn.ts keeps "who does" to where an instruction before offered something.
import type { ConditionIR, DoneByEach, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { lex } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { saidOfPlayer } from './otherPlayers.js';

type EachDoes = Extract<StepIR, { op: 'eachDoes' }>;
interface Who { who: EachDoes['who']; cond?: ConditionIR; did?: boolean; act?: DoneByEach }

const everyone: P<EachDoes['who']> = alt<P<EachDoes['who']>[]>(
  // Of an Aura on a player who is attacked: only the active player attacks (CR 506.2), and only as an opponent of yours.
  map(lit('each opponent attacking that player'), () => 'attackingOpponent' as const),
  map(alt(lit('each opponent'), lit('each other player'), lit('each of your opponents')), () => 'eachOpponent' as const),
  map(lit('each player'), () => 'eachPlayer' as const),);
/** "who discarded a card this way", "who does", "who can't": did what the instruction before offered, or not. */
const didIt: P<Pick<Who, 'did' | 'act'>> = alt<P<Pick<Who, 'did' | 'act'>>[]>(
  map(word('does', 'did'), () => ({ did: true })),
  map(seq(word('discarded'), alt(lit('a card'), lit('their hand')), lit('this way')), () => ({ did: true, act: 'discarded' as const })),
  map(seq(word('sacrificed'), word('a', 'an'), word('creature', 'permanent', 'land', 'artifact'), lit('this way')), () => ({ did: true, act: 'sacrificed' as const })),
  map(alt(word("doesn't", "didn't", "can't"), lit('(does|did) not')), () => ({ did: false })),
);
/** "each opponent who controls an artifact": which of them. */
const whoOfThem: P<Who> = map(seq(everyone, word('who', 'that'), alt<P<Omit<Who, 'who'>>[]>(didIt, map(saidOfPlayer, (cond) => ({ cond })))), ([who, , rest]) => ({ who, ...rest }));
/** "for each opponent who doesn't, ...". */
const forWhom: P<Who> = map(seq(word('for'), whoOfThem, opt(punct(','))), ([, w]) => w);

/** Verbs in the base form as told to one other player. */
export const TOLD: Readonly<Record<string, string>> = {
  discard: 'discards', draw: 'draws', sacrifice: 'sacrifices', search: 'searches', shuffle: 'shuffles', put: 'puts', reveal: 'reveals', return: 'returns',
  gain: 'gains', lose: 'loses', mill: 'mills', create: 'creates', scry: 'scries', surveil: 'surveils', untap: 'untaps',
};
const thirdPerson = (toks: readonly Token[]): Token[] => {
  let verbNext = true;
  return toks.map((tk) => {
    const here = verbNext;
    verbNext = (tk.k === 'punct' && tk.p === ',') || (tk.k === 'word' && (tk.w === 'and' || tk.w === 'then') && (here || true));
    const told = here && tk.k === 'word' ? TOLD[tk.w] : undefined;
    return told !== undefined && tk.k === 'word' ? { ...tk, w: told, raw: told } : tk;
  });
};

const thatPlayer = (at: number): Token[] => lex('that player').map((tk) => ({ ...tk, from: at, to: at }));

/**
 * The rest of a sentence (toks from i on) as an eachDoes, or null. read: the instructions of a list of
 * tokens, read whole with nothing left by hand, or null.
 */
export function inTurn(toks: readonly Token[], i: number, c: ParseCtx, read: (toks: readonly Token[]) => StepIR[] | null): StepIR[] | null {
  const from = toks[i]?.from ?? 0;
  const make = (w: Who, may: boolean, body: readonly Token[]): StepIR[] | null => {
    const steps = read(body);
    // Nothing in it is targeted or announced: those are chosen once for the whole effect (CR 601.2c).
    if (!steps || steps.length === 0 || /"t":"target"|"op":"(modal|eachDoes)"/.test(JSON.stringify(steps))) return null;
    return [{ op: 'eachDoes', who: w.who, ...(w.cond ? { cond: w.cond } : {}), ...(w.did === undefined ? {} : { did: w.did }), ...(w.act ? { act: w.act } : {}), body: { steps: may ? [{ op: 'may', who: 'thatPlayer', body: { steps } }] : steps } }];
  };
  const told = forWhom(toks, i, c);
  if (told) return make(told.v, false, toks.slice(told.i));
  const some = whoOfThem(toks, i, c);
  if (some) return make(some.v, false, [...thatPlayer(from), ...toks.slice(some.i)]);
  const all = everyone(toks, i, c);
  if (all) {
    const may = word('may')(toks, all.i, c);
    return make({ who: all.v }, may !== null, [...thatPlayer(from), ...(may ? thirdPerson(toks.slice(may.i)) : toks.slice(all.i))]);
  }
  // "~ deals 5 damage to each opponent who discarded their hand this way".
  for (let k = i + 1; k < toks.length; k++) {
    const last = whoOfThem(toks, k, c);
    // "it deals damage to each opponent equal to the number of cards in that player's hand": worked out for each.
    const each = last ? null : everyone(toks, k, c);
    if (each && toks.slice(each.i).some((tk, j, rest) => tk.k === 'word' && tk.w === 'that' && rest[j + 1]?.k === 'word' && /^player('s)?$/.test((rest[j + 1] as { w: string }).w))) {
      return make({ who: each.v }, false, [...toks.slice(i, k), ...thatPlayer(toks[k]?.from ?? from), ...toks.slice(each.i)]);
    }
    if (last) return last.i === toks.length ? make(last.v, false, [...toks.slice(i, k), ...thatPlayer(toks[k]?.from ?? from)]) : null;
  }
  return null;
}
