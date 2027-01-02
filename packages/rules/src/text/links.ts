// Linked abilities, settled for a whole card face (CR 607.2a: abilities are linked only when they
// are printed on the same object). grammar/linked.ts reads the words; here, once every ability of
// the face is read:
//  - "the exiled card" after an exile in the same effect is what that effect exiled (CR 608.2c);
//  - a card that speaks of what it exiled ("the exiled card", "exiled with ~") gets every exile of
//    its other abilities marked, so the permanent remembers what they exiled (StepIR exile linked,
//    ReplacementOutcome moveInstead linked);
//  - an ability that speaks of exiled or chosen objects on a card where nothing read exiles or
//    chooses goes back to the players whole: the engine would find nothing and say nothing.
import type { StepIR, AbilityIR } from '../ir.js';
import { EXILED_FOR_COST } from '../ir.js';

/** A part of a read ability that has fields of its own: no list, no word and no number. */
export type Rec = Record<string, unknown>;
export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What a card's text says that the reader needs to know before it reads a line (ParseCtx.links). */
export interface LinkWords { chosen?: true }
export function linkWords(text: string): LinkWords {
  return /\bthe chosen (?:creature|permanent)\b/i.test(text) ? { chosen: true } : {};
}

const usesExiled = (v: unknown): boolean => /"typeOfExiled"|"nameOfExiled"|"linkedTo":"exiled"|"t":"linked","key":"exiled"|"addLinkedActivated"|"k":"exiledTypes"|"k":"lookAtExiled"|"ownersOfExiled"|"ofSpell":"exiledTypes"/.test(JSON.stringify(v));
const usesChosen = (v: unknown): boolean => /"linkedTo":"chosen"|"t":"linked","key":"chosen"/.test(JSON.stringify(v));
/** Hideaway links what it exiles by itself (effects/hideaway.ts). */
const hides = (v: unknown): boolean => /"kw":"hideaway"|"op":"hideaway"/.test(JSON.stringify(v));
const exiles = (v: unknown): boolean => /"op":"exile"/.test(JSON.stringify(v));

/** "each card exiled with ~" as a reference: the linked cards themselves, also for a source that has left (effects/linked.ts). */
function eachToLinked<T>(v: T): T {
  if (Array.isArray(v)) return v.map(eachToLinked) as T;
  if (!isRec(v)) return v;
  if (v.t === 'each' && isRec(v.filter) && typeof v.filter.linkedTo === 'string') {
    const { linkedTo, zone: _z, ...only } = v.filter;
    return { t: 'linked', key: linkedTo, ...(Object.keys(only).length > 0 ? { only } : {}) } as T;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, eachToLinked(x)])) as T;
}

/** "Each other card exiled with ~", not yet settled as other than which. */
const OTHERS = /"t":"linked","key":"exiled","only":\{[^{}]*"other":true/;

/** A plain "the exiled card" under v read as what this effect's own exile exiled (Ref result). */
function ownExile<T>(v: T): T {
  if (Array.isArray(v)) return v.map(ownExile) as T;
  if (!isRec(v)) return v;
  // "Each other card exiled with ~": all but what this effect has just exiled, the one before stays "the others" (CR 607.2a).
  if (v.t === 'linked' && v.key === 'exiled' && isRec(v.only) && v.only.other) {
    const { other: _o, ...only } = v.only;
    return { ...v, only: { ...only, notRef: { t: 'it' } } } as T;
  }
  if (v.t === 'linked' && v.key === 'exiled' && v.mvX === undefined && !v.all) return { t: 'result', of: 'exiled', ...(v.only !== undefined ? { only: v.only } : {}) } as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ownExile(x)])) as T;
}

/** "{T}: Add one mana of any of the exiled card's colors": a mana ability is carried out at once (CR 605.3b), and with only {T} and mana to pay its source is still there. */
/** "Add {C}. If a card is exiled with ~, add {C}{C} instead": asked at once, with the source there (CR 605.3b). */
const manaEither = (s: StepIR | undefined): boolean => s?.op === 'if' && [s.then, s.otherwise].every((e) => e === undefined || e.steps.every((x) => x.op === 'addMana'));
const manaOfExiled = (a: AbilityIR): boolean => a.kind === 'activated' && a.effect.steps.length === 1 && (a.effect.steps[0]?.op === 'addMana' || manaEither(a.effect.steps[0])) && a.cost.parts.length === 0;

/** The one card or permanent an ability's cost exiled: "Exile a creature card from your graveyard: ... the exiled card" (CR 602.1a, 608.2h). */
const costExiles = (a: AbilityIR): boolean => {
  const parts = a.kind === 'activated' ? a.cost.parts.filter((p) => p.k === 'exile') : [];
  const [p] = parts;
  return parts.length === 1 && p !== undefined && p.k === 'exile' && p.what.t === 'choose' && p.n === 1 && !p.all;
};

/** "The exiled card" under v as the one its cost exiled. */
function paidExile<T>(v: T): T {
  if (Array.isArray(v)) return v.map(paidExile) as T;
  if (!isRec(v)) return v;
  if (v.t === 'linked' && v.key === 'exiled' && v.mvX === undefined && v.only === undefined && !v.all) return { t: 'bound', name: EXILED_FOR_COST } as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, paidExile(x)])) as T;
}

/** Under v, "all other cards exiled with ~" as all but what this effect has just exiled. */
function otherThanThese<T>(v: T): T {
  if (Array.isArray(v)) return v.map(otherThanThese) as T;
  if (!isRec(v)) return v;
  if (v.t === 'linked' && v.key === 'exiled' && isRec(v.only) && v.only.other) return ownExile(v) as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, otherThanThese(x)])) as T;
}

/** "Each other card exiled with ~" after one of them was put elsewhere: those that are left. */
function theOthers(s: unknown): unknown {
  if (!isRec(s) || !isRec(s.what) || s.what.t !== 'linked' || !isRec(s.what.only) || s.what.only.other !== true) return s;
  const { other: _o, ...only } = s.what.only;
  const { only: _all, ...what } = s.what;
  return { ...s, what: { ...what, ...(Object.keys(only).length > 0 ? { only } : {}) } };
}

/** The instructions in order, each after an exile of the same effect reading "the exiled card" as that one (CR 608.2c). */
function settleOwn(steps: readonly unknown[], seen: { exiled: boolean; ever?: boolean }): unknown[] {
  return steps.map((s, i) => {
    // "Return a creature card exiled with ~ to the battlefield. Return each other card exiled with ~ ...": the one is no longer in exile.
    // "You may exile all cards from your hand. If you do, put all other cards you own exiled with ~ into your hand": other than those.
    const asked = isRec(s) && s.op === 'may' && exiles(s.body) ? { ...s, ...(s.ifYouDo ? { ifYouDo: otherThanThese(s.ifYouDo) } : {}), ...(s.whenYouDo ? { whenYouDo: otherThanThese(s.whenYouDo) } : {}) } : s;
    if (asked !== s) { seen.exiled = true; return asked; }
    // ("It" is all of them only right after they were exiled: said later, the line is left by hand below.)
    const far = seen.exiled && !exiles(steps[i - 1]) && OTHERS.test(JSON.stringify(s));
    const out = far ? s : seen.exiled ? ownExile(s) : i > 0 && isRec(steps[i - 1]) && isRec((steps[i - 1] as Record<string, unknown>).pick) ? theOthers(s) : s;
    // ("Exile the top card of that player's library", face up, is an exile of its own: StepIR impulse.)
    // (Not where "exiled with ~" is said: that is any card it ever exiled, CR 607.2a.)
    if (exiles(s) || (isRec(s) && s.op === 'impulse' && !s.faceDown && !seen.ever)) seen.exiled = true;
    return out;
  });
}

/** Marks every exile under v as linked to its source. */
function markExiles<T>(v: T, looked = false): T {
  if (Array.isArray(v)) return v.map((x: unknown) => markExiles(x, looked)) as T;
  if (!isRec(v)) return v;
  const next = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, markExiles(x, looked)]));
  if (looked && v.op === 'exile' && v.faceDown) return { ...next, linked: true, looked: true } as T;
  if (v.op === 'exile' || v.op === 'impulse' || ((v.op === 'search' || v.op === 'dig') && v.to === 'exile')) return { ...next, linked: true } as T;
  return next as T;
}

const unread = (a: AbilityIR, why: string): AbilityIR => ({ kind: 'unread', text: a.span.text, conf: 'none', span: a.span, why });

/** Fields of an instruction whose number is worked out as it is followed. */
const COUNTS_AT_ONCE = new Set(['n', 'amount', 'power', 'toughness', 'min', 'max', 'x']);
const plainCount = (v: unknown): boolean => {
  if (!isRec(v) || !isRec(v.count) || typeof v.count.linkedTo !== 'string' || Object.keys(v).length !== 1) return false;
  return Object.keys(v.count).every((k) => ['linkedTo', 'zone', 'types', 'subtypes', 'supertypes', 'colors'].includes(k));
};

/** The abilities of one face with their links settled. Abilities that speak of no link are returned as they are. */
export function linkFace(read: readonly AbilityIR[]): AbilityIR[] {
  // Only a permanent can be waited for (CR 610.3): an instant or sorcery that says "until ~ leaves the battlefield" is the players' to work out.
  const abilities = read.map((a) => (a.kind === 'spell' && /"until":"sourceLeaves"/.test(JSON.stringify(a)) ? unread(a, 'an exile until this leaves the battlefield, on a card that is never there') : a));
  if (!abilities.some((a) => usesExiled(a) || usesChosen(a) || /"op":"link"/.test(JSON.stringify(a)))) return [...abilities];
  let out = abilities.map((a): AbilityIR => {
    if (a.kind !== 'spell' && a.kind !== 'activated' && a.kind !== 'triggered') return a;
    const linked = eachToLinked(a.effect);
    const effect = costExiles(a) ? paidExile(linked) : linked;
    return { ...a, effect: { ...effect, steps: settleOwn(effect.steps, { exiled: false, ever: /\bexiled with\b/i.test(a.span.text) }) as typeof effect.steps } };
  });
  // (What a target must be is judged as it is chosen and again on resolution, also for a source that has left: linked.ts isLinked.)
  // "Each other card exiled with ~" where nothing was exiled just before: other than which is not said.
  out = out.map((a) => (OTHERS.test(JSON.stringify(a)) ? unread(a, 'other than which exiled card is not said') : a));
  // A plain number of them an instruction works out as it is followed is counted from what the source is known to have exiled (effects/context.ts quantity).
  // Any other mention inside an effect is judged from the source as it stands, which may be gone by then: not read.
  out = out.map((a) => (!manaOfExiled(a) && (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered') && /"linkedTo"/.test(JSON.stringify(a.effect, (k, v: unknown) => (k === 'req' || (a.kind !== 'spell' && COUNTS_AT_ONCE.has(k) && plainCount(v)) ? undefined : v)))
    ? unread(a, 'counts linked cards inside an effect, which the engine cannot do once the source has left') : a));
  if (out.some(usesExiled)) {
    const looked = out.some((a) => JSON.stringify(a).includes('"k":"lookAtExiled"'));
    out = out.map((a): AbilityIR => {
      if (a.kind === 'replacement') {
        const ap = a.rep.apply;
        // "As ~ enters, exile an instant or sorcery card from your graveyard" (enterDeed.ts).
        if (ap.k === 'asEnters' || ap.k === 'instead') return { ...a, rep: { ...a.rep, apply: { ...ap, effect: markExiles(ap.effect, looked) } } };
        return a.rep.event === 'zoneChange' && ap.k === 'moveInstead' && ap.to === 'exile' ? { ...a, rep: { ...a.rep, apply: { ...ap, linked: true } } } : a;
      }
      return a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? { ...a, effect: markExiles(a.effect, looked) } : a;
    });
    const provided = out.some((a) => hides(a) || /"linked":true/.test(JSON.stringify(a)));
    // CR 607.2a: nothing read on this card exiles, so "the exiled card" would name nothing.
    if (!provided) out = out.map((a) => (usesExiled(a) ? unread(a, 'speaks of cards this card exiled, and nothing read on it exiles') : a));
  }
  // The one creature or planeswalker an ability has its controller choose, with more said after it, is "the chosen creature" all the same (CR 607.2d).
  if (out.some(usesChosen) && !out.some((a) => /"op":"link"/.test(JSON.stringify(a)))) {
    const choosing = out.filter((a) => JSON.stringify(a).includes('"op":"chooses"'));
    const [one] = choosing;
    if (choosing.length === 1 && one && (one.kind === 'activated' || one.kind === 'triggered')) {
      const at = one.effect.steps.findIndex((s) => s.op === 'chooses' && s.n === 1 && s.who === 'you' && !s.among && (s.filter.zone ?? 'battlefield') === 'battlefield');
      if (at >= 0 && JSON.stringify(one).split('"op":"chooses"').length === 2) {
        const steps = [...one.effect.steps.slice(0, at + 1), { op: 'link' as const, what: { t: 'it' as const }, as: 'chosen' as const }, ...one.effect.steps.slice(at + 1)];
        out = out.map((a) => (a === one ? { ...one, effect: { ...one.effect, steps } } : a));
      }
    }
  }
  if (out.some(usesChosen) && !out.some((a) => /"op":"link"/.test(JSON.stringify(a)))) {
    out = out.map((a) => (usesChosen(a) ? unread(a, 'speaks of a chosen creature, and nothing read on this card chooses one') : a));
  }
  return out;
}
