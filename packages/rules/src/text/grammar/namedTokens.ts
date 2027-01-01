// Around tokens made by name and what is done to them next (CR 111.4, 608.2c):
//  - "the mana value of the exiled creature": a stat of what the instruction before exiled;
//  - "Exile target creature card from a graveyard. If you do, create ...": "if you do" after an
//    instruction that is no choice asks whether it really happened;
//  - "... create Brass Lantern. Put two charge counters on it.": what is said next of "it" is said
//    of the token, so it belongs with the token's making when that depends on a condition.
// The token phrases themselves are in token.ts.
import type { AbilityIR, ConditionIR, Quantity, ResultOf, StepIR } from '../../ir.js';
import { wholeHand } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, seq, word } from './kit.js';

const stat: P<'power' | 'toughness' | 'manaValue'> = alt(
  map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const),
);
const exiledNoun = word('creature', 'card', 'permanent', 'artifact', 'spell');
const exiledPossessive = word("creature's", "card's", "permanent's", "artifact's", "spell's");

/** "the mana value of the exiled creature", "the exiled card's power": thisWay.ts keeps it only where one instruction before exiled something. */
export const exiledStat: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(word('the'), stat, lit('of the exiled'), exiledNoun), ([, s]): Quantity => ({ stat: s, of: { t: 'result', of: 'exiled' } })),
  // "the power of the creature exiled this way" (CR 608.2h).
  map(seq(word('the'), stat, lit('of the'), exiledNoun, lit('exiled this way')), ([, s]): Quantity => ({ stat: s, of: { t: 'result', of: 'exiled' } })),
  map(seq(lit('the exiled'), exiledPossessive, stat), ([, , s]): Quantity => ({ stat: s, of: { t: 'result', of: 'exiled' } })),
);

/** What "If you do" asks after an instruction that is carried out without asking: whether it did that to anything (CR 608.2c). */
const DID: Partial<Record<StepIR['op'], ResultOf>> = { exile: 'exiled', destroy: 'destroyed', sacrifice: 'sacrificed', counter: 'countered', returnToHand: 'returned', tap: 'tapped', untap: 'untapped' };

/** The condition "if you do" stands for after prev, or null when prev is not such an instruction (a "may" and a payment have their own reading). */
export function ifYouDid(prev: StepIR | undefined): ConditionIR | null {
  if (!prev) return null;
  if (prev.op === 'tap' && prev.orUntap) return null;
  // "Discard a card. If you do, ...", "Sacrifice a creature. If you do, ...": told to you.
  if ((prev.op === 'discard' && !prev.all) || (prev.op === 'playerSacrifices' && !prev.all)) return prev.who === 'you' ? { c: 'result', of: prev.op === 'discard' ? 'discarded' : 'sacrificed', ...(wholeHand(prev) ? { hand: true as const } : {}) } : null;
  // "Exile ~, then return it to the battlefield transformed. If you do, ...": whether it came.
  if (prev.op === 'move' && prev.to === 'battlefield' && prev.what.t === 'it') return { c: 'result', of: 'entered' };
  const of = DID[prev.op];
  return of === undefined ? null : { c: 'result', of };
}

/** The instruction that makes a token (offered or not), with these abilities said of it in the next sentence; null when it makes none, or a token that is known by its name. */
export function tokenHaving(s: StepIR, abilities: readonly AbilityIR[]): StepIR | null {
  if (s.op === 'token' && s.spec.copyOf === undefined && s.spec.predefined === undefined && (s.spec.types.length > 0 || s.spec.subtypes.length > 0)) return { ...s, spec: { ...s.spec, abilities: [...s.spec.abilities, ...abilities] } };
  if (s.op !== 'may' || s.ifYouDo || s.whenYouDo || s.ifYouDont) return null;
  const last = s.body.steps[s.body.steps.length - 1];
  const made = last ? tokenHaving(last, abilities) : null;
  return made ? { ...s, body: { steps: [...s.body.steps.slice(0, -1), made] } } : null;
}

const speaksOfIt = (s: StepIR): boolean => {
  switch (s.op) {
    case 'counters': return s.on.t === 'it';
    case 'pump': case 'grant': case 'tap': case 'untap': case 'goad': return s.what.t === 'it';
    case 'attach': return s.what.t === 'it' || s.to.t === 'it';
    default: return false;
  }
};

/**
 * "If you do, create a Lantern token. Put two charge counters on it.": the instructions about
 * "it" that follow a token made under a condition are carried out with it, or not at all.
 */
export function joinTokenFollowers(steps: readonly StepIR[]): StepIR[] {
  const out: StepIR[] = [];
  for (const s of steps) {
    const before = out[out.length - 1];
    if (before && before.op === 'if' && !before.otherwise && speaksOfIt(s)) {
      const inner = before.then.steps;
      const made = inner.some((x) => x.op === 'token') && inner.every((x) => x.op === 'token' || speaksOfIt(x));
      if (made) { out[out.length - 1] = { ...before, then: { steps: [...inner, s] } }; continue; }
    }
    out.push(s);
  }
  return out;
}
