// What each of several players does with something of their own that they choose (CR 101.4,
// 608.2d): "each player returns a creature they control to its owner's hand", "each player puts
// two +1/+1 counters on up to one creature they control", and "each player sacrifices a Food or
// artifact token". The players choose in turn order starting with the active player, each knowing
// what was chosen before them (CR 101.4b); then it happens to everything chosen at once.
// The choice is StepIR chooses told of a group; the instruction after it is about "it".
import type { ObjectFilter, PlayerRef, StepIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, tok, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { filterPhrase } from './filter.js';
import { player } from './player.js';
import { count } from './quantity.js';
import { subtypeWord } from './vocab.js';

type Steps = StepIR[];

const GROUPS: readonly PlayerRef[] = ['eachPlayer', 'eachOpponent'];
/** Who may be told to choose among their own: a group, or one player an effect can find. */
const TOLD: readonly PlayerRef[] = [...GROUPS, 'targetPlayer', 'targetOpponent', 'thatPlayer'];

/** A filter that says nothing of anybody else's permanents and of no other zone, without its controller; null otherwise. */
function theirOwn(f: ObjectFilter): ObjectFilter | null {
  if (f.controller !== undefined && f.controller !== 'thatPlayer') return null;
  if (f.zone !== undefined && f.zone !== 'battlefield') return null;
  const { controller: _c, zone: _z, ...rest } = f;
  return rest;
}

/** "Each player returns a creature they control to its owner's hand" (CR 101.4): chosen in turn order, returned together. */
const groupReturns: P<Steps> = map(
  seq(player, word('returns'), count, filterPhrase, opt(lit('they control')), alt(lit("to its owner's hand"), lit("to their owner's hand"), lit("to their owners' hands"), lit('to their hand'))),
  ([who, , n, f]): Steps | null => {
    const filter = theirOwn(f.f);
    if (!GROUPS.includes(who) || !filter) return null;
    return [{ op: 'chooses', who, filter, n }, { op: 'returnToHand', what: { t: 'it' } }];
  },
);

/** "Each player puts two +1/+1 counters on up to one creature they control": the creature is chosen as the effect resolves, no target (CR 115.1). */
const groupCounters: P<Steps> = map(
  seq(player, word('puts'), count, counterKind, word('counter', 'counters'), word('on'), opt(lit('up to')), alt(map(word('a', 'an', 'one'), () => 1), map(word('two'), () => 2)), filterPhrase, lit('they control')),
  ([who, , n, kind, , , upTo, m, f]): Steps | null => {
    const filter = theirOwn(f.f);
    if (!TOLD.includes(who) || !filter || f.plural !== (m > 1)) return null;
    return [{ op: 'chooses', who, filter, n: m, ...(upTo !== undefined ? { upTo: true as const } : {}) }, { op: 'counters', kind, n, on: { t: 'it' } }];
  },
);

const permanentType: P<CardType> = tok((tk) => (tk.k === 'word' && (tk.w === 'artifact' || tk.w === 'creature' || tk.w === 'enchantment') ? (tk.w as CardType) : null));

/**
 * "sacrifices a Food or artifact token": a subtype or a card type, of tokens ("token" is said of
 * both, as "instant or sorcery spell" is in filter.ts).
 */
const groupSacrificesMixed: P<Steps> = map(
  seq(player, word('sacrifices'), count, (t, i, c) => subtypeWord(c.ownSubtypes)(t, i, c), word('or'), permanentType, word('token'), opt(lit('they control'))),
  ([who, , n, sub, , type]): Steps | null => {
    if (sub.plural) return null;
    return [{ op: 'playerSacrifices', who, filter: { token: true, anyOf: [{ subtypes: [sub.subtype] }, { types: [type] }] }, n }];
  },
);

/**
 * "Each player chooses six lands they control, then sacrifices the rest", "each player puts a vow
 * counter on a creature they control and sacrifices the rest" (CR 101.4, 701.21a): the choices are
 * made one after the other, and all the rest is sacrificed at once.
 */
const keepsSome: P<Steps> = map(
  seq(player, alt(map(word('chooses'), () => ''), map(seq(word('puts'), word('a', 'an'), counterKind, lit('counter on')), ([, , kind]) => kind)), opt(lit('up to')), count, filterPhrase, lit('they control'), opt(punct(',')), word('then', 'and'), lit('sacrifices the rest')),
  ([who, kind, upTo, n, f]): Steps | null => {
    const filter = theirOwn(f.f);
    if (!TOLD.includes(who) || !filter || f.plural !== (n !== 1)) return null;
    return [
      { op: 'chooses', who, filter, n, ...(upTo !== undefined ? { upTo: true as const } : {}) },
      ...(kind === '' ? [] : [{ op: 'counters' as const, kind, n: 1, on: { t: 'it' as const } }]),
      { op: 'playerSacrifices', who, filter, n: 0, all: true, rest: true },
    ];
  },
);

export const eachPlayerClauses: P<Steps>[] = [keepsSome, groupReturns, groupCounters, groupSacrificesMixed];

/**
 * The step whose player a verb without a subject goes on with ("..., then draws a card"): the
 * last one, or the choice before it when the last one is what those players did with what they chose.
 */
export function toldBefore(steps: readonly StepIR[]): StepIR | undefined {
  const last = steps[steps.length - 1];
  const prev = steps[steps.length - 2];
  if (last && prev && prev.op === 'chooses' && prev.who !== 'you' && JSON.stringify(last).includes('"t":"it"')) return prev;
  return last;
}
