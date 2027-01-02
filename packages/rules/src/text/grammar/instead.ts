// "X. If <condition>, Y instead." (CR 608.2c): Y is done in place of X while the condition holds.
// The reader folds the two sentences into one "if ..., Y; otherwise X" only where it is plain what
// Y takes the place of; anywhere else the second sentence stays by hand, so that Y is never done
// on top of X.
import type { ThatNoun } from './referents.js';
import { fits, kindsOfRef } from './referents.js';
import type { PlayerRef, ConditionIR, EffectIR, Ref, StepIR } from '../../ir.js';

/** The object X acts on, standing for "it" in Y until the targets are numbered (settleInstead). */
export const INSTEAD_OF = 'insteadOf';

/** Instructions with a choice or a branch of their own: what would take their place is not plain. */
export const NOT_PLAIN: readonly string[] = ['if', 'may', 'pay', 'modal', 'delayed', 'manual', 'flip', 'choosePlayer', 'chooses'];

/** The object references of one instruction (not of the abilities it hands out). */
function objectRefs(s: StepIR): Ref[] {
  const out: Ref[] = [];
  const walk = (v: unknown, key?: string): void => {
    if (typeof v !== 'object' || v === null || key === 'abilities' || key === 'whoRef' || key === 'underRef') return;
    if (Array.isArray(v)) { v.forEach((x) => walk(x)); return; }
    const rec = v as Record<string, unknown>;
    if (typeof rec.t === 'string' && ['self', 'target', 'it', 'bound', 'each', 'enchanted', 'equipped', 'result'].includes(rec.t)) { out.push(v as Ref); return; }
    if (rec.t === 'player') return;
    for (const [k, x] of Object.entries(rec)) walk(x, k);
  };
  walk(s);
  return out;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Puts r wherever v says "it" (or names the very same target again); abilities handed out are left alone. */
function withIt<T>(v: T, r: Ref): T {
  const put = (x: unknown, key?: string): unknown => {
    if (typeof x !== 'object' || x === null || key === 'abilities') return x;
    if (Array.isArray(x)) return x.map((y) => put(y));
    const rec = x as Record<string, unknown>;
    // "If that land is a Mountain" after damage to any target: not the target (referents.ts); settleThat.ts finds the land.
    if (rec.t === 'it' && typeof rec.noun === 'string' && fits(rec.noun as ThatNoun, kindsOfRef(r) ?? null) === 'no') return rec;
    // "Put a +1/+1 counter on ~. If that creature was a Goblin ...": a card says "it" of itself, so that one is another (CR 608.2c); settleThat.ts finds it.
    if (rec.t === 'it' && typeof rec.noun === 'string' && r.t === 'self') return rec;
    // A "nonland permanent card" is no land either.
    if (rec.t === 'it' && typeof rec.noun === 'string' && r.t === 'target' && (r.req.filter?.not?.types as string[] | undefined)?.includes(rec.noun)) return rec;
    // "Deals 1 damage to any target. If that creature ...": the target, unless the event was about a creature too (settleThat.ts looks).
    if (rec.t === 'it' && typeof rec.noun === 'string' && r.t === 'target' && r.req.what === 'any') return { t: 'bound', name: INSTEAD_OF, noun: rec.noun };
    if (rec.t === 'it' || (rec.t === 'target' && r.t === 'target' && same(rec, r))) return r.t === 'target' ? { t: 'bound', name: INSTEAD_OF } : r;
    return Object.fromEntries(Object.entries(rec).map(([k, y]) => [k, put(y, k)]));
  };
  return put(v) as T;
}

/** The one instruction of a "you may" with nothing hanging on it. */
function plainMay(s: StepIR | undefined): StepIR | null {
  return s?.op === 'may' && s.who === 'you' && s.body.steps.length === 1 && !s.ifYouDo && !s.whenYouDo && !s.ifYouDont && !s.must && !s.once && s.again === undefined ? s.body.steps[0] as StepIR : null;
}

/**
 * The steps that take the place of prev (the instructions of the sentence before) once "If cond,
 * then instead." follows; null when it is not plain what is replaced:
 *  - the sentence before is one instruction: Y takes its place;
 *  - it is a choice and what is done with it: Y takes the place of both;
 *  - it is several, and Y begins by saying the first of them again and goes on: Y takes the place
 *    of them all ("draw a card, then discard a card. If ..., draw a card and ... instead");
 *  - it is several, and Y is as many instructions of the same kinds in the same order: Y says the
 *    whole sentence again ("deals 1 damage to each creature and each player. If ..., deals 2 damage
 *    to each creature and each player instead");
 *  - it is several, Y is one instruction of the same kind as the last and as no other: Y takes the
 *    place of the last ("gets +3/+0 and gains first strike ... If ..., it gains double strike instead").
 * "It" in the condition and in Y is what the replaced instruction acts on, which has not happened
 * when the condition is looked at.
 */
export function foldInstead(prev: readonly StepIR[], cond: ConditionIR, then: readonly StepIR[], all = false): StepIR[] | null {
  if (prev.length === 0 || then.length === 0) return null;
  // "Return up to two creature cards from your graveyard to the battlefield. If ..., return all of them instead":
  // the choice and what is done with it are one instruction, and Y, which names its own objects, takes its place.
  // (Not where Y takes the place of everything above it: below.)
  const [picks, does] = prev.slice(-2);
  if (!all && picks?.op === 'chooses' && picks.who === 'you' && does && then.length === 1 && then[0]?.op === does.op && 'what' in does && does.what?.t === 'it'
    && !/"t":"it"|OfIt"/.test(JSON.stringify([cond, then])) && !prev.slice(0, -2).some((s) => NOT_PLAIN.includes(s.op))) {
    return [...prev.slice(0, -2), { op: 'if', cond, then: { steps: [...then] }, otherwise: { steps: [picks, does] } }];
  }
  // "You may return target card to your hand. If ..., you may return that card to the battlefield instead": both are left to you, and the
  // first is what you may still do when you turn the second down (CR 608.2d: which of them is chosen as it is carried out).
  const offer = prev.length === 1 ? plainMay(prev[0]) : null;
  const better = then.length === 1 ? plainMay(then[0]) : null;
  if (offer && better) {
    const inner = foldInstead([offer], cond, [better]);
    const s = inner?.length === 1 ? inner[0] : undefined;
    const ref = objectRefs(offer);
    if (s?.op !== 'if' || ref.length !== 1) return null;
    const may = (body: StepIR[], rest?: StepIR[]): StepIR => ({ op: 'may', who: 'you', body: { steps: body }, ...(rest ? { ifYouDont: { steps: rest } } : {}) });
    return [{ ...s, then: { steps: [may(s.then.steps, [may([withIt(offer, ref[0] as Ref)])])] }, otherwise: { steps: [may([offer])] } }];
  }
  // "Destroy target creature if it has mana value 2 or less. If ..., destroy that creature if it has mana value 4 or less instead":
  // the target is chosen either way, and which "if" is asked of it hangs on the condition.
  const [chosen, asked] = prev;
  if (prev.length === 2 && chosen?.op === 'aim' && chosen.what.t === 'target' && asked?.op === 'if' && !asked.otherwise && asked.then.steps.length === 1 && then.length === 1) {
    const does = then[0]?.op === 'if' && !then[0].otherwise && then[0].then.steps.length === 1 ? then[0].then.steps[0] : then[0];
    const acts = does && !NOT_PLAIN.includes(does.op) ? objectRefs(does) : [];
    if (acts.length !== 1 || acts[0]?.t !== 'it' || /"t":"target"/.test(JSON.stringify([cond, then]))) return null;
    return [chosen, { op: 'if', cond, then: { steps: [...then] }, otherwise: { steps: [asked] } }];
  }
  // On a line of its own ("Threshold — If ..., instead Y"), Y that names nothing of what is above takes the place of it all, whatever that is.
  if (all && !then.some((s) => s.op === 'manual') && !/"t":"it"|OfIt"|"thatPlayer"|"bound"|"result"|"dealtThisWay"/.test(JSON.stringify([cond, then]))) return [{ op: 'if', cond, then: { steps: [...then] }, otherwise: { steps: [...prev] } }];
  if (prev.some((s) => NOT_PLAIN.includes(s.op)) || then.some((s) => s.op === 'manual')) return null;
  let keep: StepIR[];
  let replaced: StepIR[];
  if (prev.length === 1 || all) { keep = []; replaced = [...prev]; }
  else if (then.length >= 2 && same(then[0], prev[0])) { keep = []; replaced = [...prev]; }
  else if (then.length === prev.length && then.every((s, i) => s.op === prev[i]?.op)) { keep = []; replaced = [...prev]; }
  else if (then.length === 1 && then[0]?.op === prev[prev.length - 1]?.op && prev.filter((s) => s.op === then[0]?.op).length === 1) { keep = prev.slice(0, -1); replaced = prev.slice(-1); }
  else return null;
  // What "it" means: the one object the first replaced instruction acts on.
  const head = replaced[0] as StepIR;
  const refs = objectRefs(head);
  // Damage is dealt to it, or by it to itself; anything else is done to it.
  const acted: unknown = head.op === 'damage' ? (typeof head.to === 'object' && 'itself' in head.to && head.to.itself && head.from ? head.from : head.to) : 'what' in head ? head.what : 'on' in head ? head.on : undefined;
  const first = typeof acted === 'object' && acted !== null && refs.some((r) => r === acted) ? (acted as Ref) : refs[0];
  const one = first !== undefined && (first === acted || refs.every((r) => same(r, first))) ? first : undefined;
  let c = cond;
  // "~ deals 1 damage to each creature. If ..., it deals 4 damage to each creature instead": "it" that deals is the same source, not what is dealt damage.
  let y = then.map((s) => {
    // ("That creature deals ..." names what was dealt damage: it stays, and is settled as any "that creature".)
    if (s.op !== 'damage' || s.from?.t !== 'it' || 'noun' in s.from || head.op !== 'damage' || head.from !== undefined) return s;
    const { from: _f, ...rest } = s;
    return rest as StepIR;
  });
  // "... equal to its power. If ..., it deals twice that much damage to itself instead": as much as the instruction whose place it takes would have dealt.
  if (head.op === 'damage' && typeof head.to === 'object' && 'itself' in head.to) {
    y = y.map((s) => (s.op === 'damage' && typeof s.n === 'object' && 'times' in s.n && typeof s.n.of === 'object' && 'bound' in s.n.of && s.n.of.bound === 'amount' ? { ...s, n: { times: s.n.times, of: head.n } } as StepIR : s));
  }
  // "Target player loses 1 life. If ..., that player loses 3 life instead": the player who is the target (CR 115.1), never the
  // one the triggering event was about.
  if (JSON.stringify(y).includes('"thatPlayer"')) {
    const named = replaced.find((s): s is StepIR & { who: PlayerRef } => 'who' in s && (s.who === 'targetPlayer' || s.who === 'targetOpponent'));
    if (named) y = y.map((s) => ('who' in s && s.who === 'thatPlayer' ? { ...s, who: named.who } as StepIR : s));
    if (named && JSON.stringify(y).includes('"thatPlayer"')) return null;
  }
  const saysIt = (v: unknown): boolean => /"t":"it"|"controllerOfIt"|"ownerOfIt"/.test(JSON.stringify(v));
  if (one && one.t !== 'it') {
    // "Its controller", "its owner" cannot be told before the instruction ran: not read.
    if (/"controllerOfIt"|"ownerOfIt"/.test(JSON.stringify([c, y]))) return null;
    c = withIt(c, one);
    y = withIt(y, one);
    // "Return those cards instead", of several things that several instructions named: not the first of them alone.
    if (all && saysIt([cond, then]) && new Set(replaced.flatMap(objectRefs).filter((r) => r.t === 'target').map((r) => JSON.stringify(r))).size > 1) return null;
  } else if (!one && keep.length === 0 && refs.length > 0 && saysIt([c, y])) return null;
  return [...keep, { op: 'if', cond: c, then: { steps: y }, otherwise: { steps: replaced } }];
}

/** After the targets are numbered: "it" in the condition and in Y is the one target of the instruction replaced (CR 115.1). */
export function settleInstead(effect: EffectIR): EffectIR {
  if (!JSON.stringify(effect).includes(INSTEAD_OF)) return effect;
  const targetOf = (steps: readonly StepIR[]): Ref | null => {
    const found = steps.flatMap(objectRefs).filter((r) => r.t === 'target');
    return found[0] ?? null;
  };
  const put = (x: unknown, r: Ref | null): unknown => {
    if (typeof x !== 'object' || x === null) return x;
    if (Array.isArray(x)) return x.map((y) => put(y, r));
    const rec = x as Record<string, unknown>;
    if (rec.t === 'bound' && rec.name === INSTEAD_OF) return r ?? { t: 'it' };
    return Object.fromEntries(Object.entries(rec).map(([k, y]) => [k, put(y, r)]));
  };
  const walk = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x;
    if (Array.isArray(x)) return x.map(walk);
    const rec = x as Record<string, unknown>;
    if (rec.op === 'if' && rec.otherwise && JSON.stringify([rec.cond, rec.then]).includes(INSTEAD_OF)) {
      const r = targetOf((rec.otherwise as EffectIR).steps);
      return { ...rec, cond: put(rec.cond, r), then: walk(put(rec.then, r)), otherwise: walk(rec.otherwise) };
    }
    return Object.fromEntries(Object.entries(rec).map(([k, y]) => [k, walk(y)]));
  };
  return walk(effect) as EffectIR;
}
