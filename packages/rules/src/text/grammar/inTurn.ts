// What each of several players does by themselves (CR 101.4, 608.2c; StepIR eachDoes):
//  - "each player may discard their hand and draw five cards";
//  - "each player who controls a creature with power 4 or greater draws a card";
//  - "each player searches their library for a basic land card, puts it onto the battlefield, then shuffles";
//  - "each opponent loses 1 life for each creature they control", "it deals damage to defending player equal to
//    the number of cards in their hand": an amount of each one's own;
//  - after such an instruction, "each player who discarded a card this way draws a card", "each
//    opponent who doesn't loses 2 life", "~ deals 5 damage to each opponent who discarded their hand this way".
// The words are read as told to "that player" (effect.ts chain asks this only for a clause that nothing
// else reads). text/settleInTurn.ts keeps "who does" to where an instruction before offered something.
import type { ConditionIR, DoneByEach, PlayerRef, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { lex } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { alt, lit, longest, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { saidOfPlayer } from './otherPlayers.js';
import { player } from './player.js';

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
/** "who didn't discard a creature card this way", "who didn't discard two nonland cards this way": of what each of them discarded (CR 608.2h). */
const didToSome: P<Omit<Who, 'who'>> = map(seq(opt(word("didn't")), word('discard', 'discarded'), alt(map(word('a', 'an'), () => 1), number), filterPhrase, lit('this way')), ([no, verb, n, f]) => {
  const { zone: _z, ...rest } = f.f;
  if ((no !== undefined) !== (verb === 'discard') || f.plural !== n > 1 || rest.controller !== undefined || Object.keys(rest).length === 0) return null;
  return { cond: { c: 'compare', a: { result: 'discarded', filter: sortFilter({ ...rest, controller: 'thatPlayer' }) }, cmp: no ? '<' : '>=', b: n } };
});
/** "Each player dealt damage this way" (CR 120.3): by the instruction before (thisWay.ts holds it to one that deals damage). */
const dealtToThem: P<Who> = map(seq(everyone, opt(lit('who (is|was|were)')), lit('dealt damage this way')), ([who]) => ({ who, cond: { c: 'dealtThisWay', who: 'thatPlayer', n: ['>=', 1] } }));
const whoOfThem: P<Who> = alt(dealtToThem, map(seq(everyone, word('who', 'that'), longest<P<Omit<Who, 'who'>>[]>(didIt, didToSome, map(saidOfPlayer, (cond) => ({ cond })))), ([who, , rest]) => ({ who, ...rest })));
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

/** "Creatures they control", "cards in their hand", "the life they lost this turn", as said of "that player". */
const OWN_WORDS: readonly (readonly [P<unknown>, string])[] = [
  [lit('they control'), 'that player controls'],
  [lit('they own in exile'), 'that player owns in exile'],
  [lit('a commander they own'), 'a commander that player owns'],
  [lit('in their hand'), "in that player's hand"],
  [lit('in their graveyard'), "in that player's graveyard"],
  [lit("they've cast this turn"), 'that player has cast this turn'],
  [lit('they discarded this way'), 'that player discarded this way'],
  [lit('they sacrificed this way'), 'that player sacrificed this way'],
  [lit('they controlled that'), 'that player controlled that'],
  [lit('life they lost this turn'), 'life that player lost this turn'],
];
export const ofTheirOwn = (toks: readonly Token[], from: number, c: ParseCtx): Token[] | null => {
  const out: Token[] = toks.slice(0, from);
  let said = false;
  for (let k = from; k < toks.length; k++) {
    const hit = OWN_WORDS.map(([p, words]) => { const r = p(toks, k, c); return r ? { i: r.i, words } : null; }).find((x) => x !== null);
    if (!hit) { out.push(toks[k] as Token); continue; }
    out.push(...lex(hit.words).map((tk) => ({ ...tk, from: toks[k]?.from ?? 0, to: toks[hit.i - 1]?.to ?? 0 })));
    said = true;
    k = hit.i - 1;
  }
  return said ? out : null;
};
/** One player at a time, an amount of whose own can be told. */
const ONE_OF_THEM: readonly EachDoes['who'][] = ['targetPlayer', 'targetOpponent', 'defendingPlayer', 'controllerOfIt', 'ownerOfIt'];
const GROUP_OF_THEM: readonly EachDoes['who'][] = ['eachPlayer', 'eachOpponent'];
const amountNext = alt(lit('equal to'), lit('for each'));
const LOSES_OR_SO = word('loses', 'gains', 'draws', 'mills', 'adds');

/**
 * "Each opponent loses 1 life for each creature they control", "~ deals damage to defending player equal
 * to the number of cards in their hand" (CR 608.2h): "they" is the player the instruction is told of, and
 * the amount is worked out for each. What follows for you ("... and you gain 1 life") is done once, after.
 */
export function amountOfTheirOwn(toks: readonly Token[], i: number, c: ParseCtx, read: (toks: readonly Token[]) => StepIR[] | null): StepIR[] | null {
  if (!toks.some((tk, k) => k > i && tk.k === 'word' && (tk.w === 'they' || tk.w === 'their' || tk.w === "they've"))) return null;
  let at = -1;
  let who = player(toks, i, c);
  const they = word('they')(toks, i, c);
  // "Whenever a player casts a spell, they lose 1 life for each ...": the player of the event.
  if (they && word('lose', 'gain', 'draw', 'mill', 'add')(toks, they.i, c)) {
    const verb = toks[they.i];
    const told = verb?.k === 'word' ? [...toks.slice(0, i), ...thatPlayer(toks[i]?.from ?? 0), { ...verb, w: verb.w + 's', raw: verb.w + 's' }, ...toks.slice(they.i + 1)] : null;
    return told && amountOfTheirOwn(told, i, c, read);
  }
  if (who && LOSES_OR_SO(toks, who.i, c)) at = i;
  else {
    for (let k = i + 1; k < toks.length && at < 0; k++) {
      if (!lit('damage to')(toks, k, c)) continue;
      who = player(toks, k + 2, c);
      if (!who || !amountNext(toks, who.i, c)) return null;
      at = k + 2;
    }
  }
  if (at < 0 || !who) return null;
  const group = GROUP_OF_THEM.includes(who.v as EachDoes['who']);
  if (who.v !== 'thatPlayer' && !group && !ONE_OF_THEM.includes(who.v as EachDoes['who'])) return null;
  let amount = who.i;
  while (amount < toks.length && !amountNext(toks, amount, c)) amount++;
  const theirs = ofTheirOwn(toks, amount, c);
  if (!theirs) return null;
  const steps = read([...theirs.slice(i, at), ...thatPlayer(toks[at]?.from ?? 0), ...theirs.slice(who.i)]);
  if (!steps || steps.length === 0 || /"op":"(modal|eachDoes|may|pay|delayed)"/.test(JSON.stringify(steps))) return null;
  const told = (s: StepIR | undefined): boolean => s !== undefined && 'n' in s && (('who' in s && s.who === 'thatPlayer') || (s.op === 'damage' && ((s.to.t === 'player' && s.to.p === 'thatPlayer') || (s.to.t === 'bound' && s.to.name === 'player'))));
  const first = steps[0] as StepIR;
  if (!told(first) || !JSON.stringify(first).includes('"n":{') || /"t":"target"/.test(JSON.stringify(first))) return null;
  if (who.v === 'thatPlayer') return steps;
  const n = steps.findIndex((s) => !told(s));
  const [body, after] = n < 0 ? [steps, []] : [steps.slice(0, n), steps.slice(n)];
  if (after.some((s) => !('who' in s) || s.who !== 'you') || /"thatPlayer"|"t":"it"|"t":"target"/.test(JSON.stringify(after))) return null;
  return [{ op: 'eachDoes', who: who.v as EachDoes['who'], body: { steps: body } }, ...after];
}

/**
 * "Target opponent loses X life, where X is the number of cards in their hand": the instructions once their X is known, when that
 * is an amount of the player they are told of (saidWithX: the same as the card says them). "... and you gain X life" goes with it for one player, never for several.
 */
export function xOfTheirOwn(steps: readonly StepIR[], saidWithX: readonly StepIR[]): StepIR[] | null {
  const told = (s: StepIR): EachDoes['who'] | null => {
    if (s.op === 'damage') return s.to.t === 'player' ? s.to.p as EachDoes['who'] : s.to.t === 'bound' && s.to.name === 'player' ? 'thatPlayer' as EachDoes['who'] : s.to.t === 'target' && s.to.req.what === 'player' && s.to.req.max === 1 && s.to.req.min === 1 ? (s.to.req.players === 'opponent' ? 'targetOpponent' : 'targetPlayer') : null;
    return (s.op === 'loseLife' || s.op === 'gainLife' || s.op === 'draw' || s.op === 'mill' || s.op === 'discard') && !s.whoRef ? s.who as EachDoes['who'] : null;
  };
  const who = steps[0] ? told(steps[0]) : null;
  // The player the event was about: nothing to turn, the amount says the same player already.
  if (steps.length > 0 && steps.every((s) => told(s) === ('thatPlayer' as PlayerRef))) return [...steps];
  if (who === null || (!GROUP_OF_THEM.includes(who) && !ONE_OF_THEM.includes(who))) return null;
  const body: StepIR[] = [];
  for (const s of steps) {
    const whose = told(s);
    if (whose === who) body.push(s.op === 'damage' ? { ...s, to: { t: 'player', p: 'thatPlayer' } } : { ...s, who: 'thatPlayer' } as StepIR);
    else if (whose === ('you' as PlayerRef) && ONE_OF_THEM.includes(who)) body.push(s);
    else return null;
  }
  // One X for all that is done with it, also where the first instruction changes what it counts (CR 608.2h).
  // "... and you gain life equal to the number of cards in that player's hand": no X, so it is counted when it is done.
  const own = (s: StepIR, i: number): boolean => 'n' in s && typeof s.n === 'object' && JSON.stringify(s) === JSON.stringify(saidWithX[i]);
  const withX = steps.flatMap((s, i) => (own(s, i) ? [] : [i]));
  return [{ op: 'eachDoes', who, ...(body.length > 1 ? { fixed: withX.length === steps.length ? true as const : withX } : {}), body: { steps: body } }];
}

/**
 * The rest of a sentence (toks from i on) as an eachDoes, or null. read: the instructions of a list of
 * tokens, read whole with nothing left by hand, or null.
 */
export function inTurn(toks: readonly Token[], i: number, c: ParseCtx, read: (toks: readonly Token[]) => StepIR[] | null): StepIR[] | null {
  const from = toks[i]?.from ?? 0;
  const make = (w: Who, may: boolean, body: readonly Token[]): StepIR[] | null => {
    const own = may ? ofTheirOwn(body, 2, c) : null;
    const steps = read(body) ?? (own ? read(own) : null);
    // Nothing in it is targeted or announced: those are chosen once for the whole effect (CR 601.2c).
    if (!steps || steps.length === 0 || /"t":"target"|"op":"(modal|eachDoes)"/.test(JSON.stringify(steps))) return null;
    return [{ op: 'eachDoes', who: w.who, ...(w.cond ? { cond: w.cond } : {}), ...(w.did === undefined ? {} : { did: w.did }), ...(w.act ? { act: w.act } : {}), body: { steps: may ? [{ op: 'may', who: 'thatPlayer', body: { steps } }] : steps } }];
  };
  const told = forWhom(toks, i, c);
  if (told) return make(told.v, false, toks.slice(told.i));
  const some = whoOfThem(toks, i, c);
  if (some) return make(some.v, false, [...thatPlayer(from), ...toks.slice(some.i)]);
  // "Each opponent who voted for a choice you voted for may scry 2" (CR 701.38).
  const voted = player(toks, i, c);
  const all = voted?.v === 'votedWithYou' && word('may')(toks, voted.i, c) ? { v: voted.v, i: voted.i } : everyone(toks, i, c);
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
