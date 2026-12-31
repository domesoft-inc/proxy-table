// Linked abilities, settled for a whole card face (CR 607.2a: abilities are linked only when they
// are printed on the same object). grammar/linked.ts reads the words; here, once every ability of
// the face is read:
//  - "the exiled card" after an exile in the same effect is what that effect exiled (CR 608.2c);
//  - a card that speaks of what it exiled ("the exiled card", "exiled with ~") gets every exile of
//    its other abilities marked, so the permanent remembers what they exiled (StepIR exile linked,
//    ReplacementOutcome moveInstead linked);
//  - an ability that speaks of exiled or chosen objects on a card where nothing read exiles or
//    chooses goes back to the players whole: the engine would find nothing and say nothing.
import type { AbilityIR } from '../ir.js';
import { EXILED_FOR_COST } from '../ir.js';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What a card's text says that the reader needs to know before it reads a line (ParseCtx.links). */
export interface LinkWords { chosen?: true }
export function linkWords(text: string): LinkWords {
  return /\bthe chosen (?:creature|permanent)\b/i.test(text) ? { chosen: true } : {};
}

const usesExiled = (v: unknown): boolean => /"typeOfExiled"|"linkedTo":"exiled"|"t":"linked","key":"exiled"|"addLinkedActivated"|"ownersOfExiled"/.test(JSON.stringify(v));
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
    // "All other cards exiled with ~": the source is no card in exile, so it is the ones exiled just now that are meant (CR 608.2c).
    if (linkedTo === 'exiled' && 'other' in only) { delete (only as { other?: true }).other; (only as { notRef?: unknown }).notRef = { t: 'it' }; }
    return { t: 'linked', key: linkedTo, ...(Object.keys(only).length > 0 ? { only } : {}) } as T;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, eachToLinked(x)])) as T;
}

/** A plain "the exiled card" under v read as what this effect's own exile exiled (Ref result). */
function ownExile<T>(v: T): T {
  if (Array.isArray(v)) return v.map(ownExile) as T;
  if (!isRec(v)) return v;
  if (v.t === 'linked' && v.key === 'exiled' && v.mvX === undefined && !v.all) return { t: 'result', of: 'exiled', ...(v.only !== undefined ? { only: v.only } : {}) } as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ownExile(x)])) as T;
}

/** "{T}: Add one mana of any of the exiled card's colors": a mana ability is carried out at once (CR 605.3b), and with only {T} and mana to pay its source is still there. */
const manaOfExiled = (a: AbilityIR): boolean => a.kind === 'activated' && a.effect.steps.length === 1 && a.effect.steps[0]?.op === 'addMana' && a.cost.parts.length === 0;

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

/** The instructions in order, each after an exile of the same effect reading "the exiled card" as that one (CR 608.2c). */
function settleOwn(steps: readonly unknown[], seen: { exiled: boolean }): unknown[] {
  return steps.map((s) => {
    const out = seen.exiled ? ownExile(s) : s;
    if (exiles(s)) seen.exiled = true;
    return out;
  });
}

/** Marks every exile under v as linked to its source. */
function markExiles<T>(v: T): T {
  if (Array.isArray(v)) return v.map(markExiles) as T;
  if (!isRec(v)) return v;
  const next = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, markExiles(x)]));
  if (v.op === 'exile') return { ...next, linked: true } as T;
  return next as T;
}

const unread = (a: AbilityIR, why: string): AbilityIR => ({ kind: 'unread', text: a.span.text, conf: 'none', span: a.span, why });

/** The abilities of one face with their links settled. Abilities that speak of no link are returned as they are. */
export function linkFace(read: readonly AbilityIR[]): AbilityIR[] {
  // Only a permanent can be waited for (CR 610.3): an instant or sorcery that says "until ~ leaves the battlefield" is the players' to work out.
  const abilities = read.map((a) => (a.kind === 'spell' && /"until":"sourceLeaves"/.test(JSON.stringify(a)) ? unread(a, 'an exile until this leaves the battlefield, on a card that is never there') : a));
  if (!abilities.some((a) => usesExiled(a) || usesChosen(a) || /"op":"link"/.test(JSON.stringify(a)))) return [...abilities];
  let out = abilities.map((a): AbilityIR => {
    if (a.kind !== 'spell' && a.kind !== 'activated' && a.kind !== 'triggered') return a;
    const linked = eachToLinked(a.effect);
    const effect = costExiles(a) ? paidExile(linked) : linked;
    return { ...a, effect: { ...effect, steps: settleOwn(effect.steps, { exiled: false }) as typeof effect.steps } };
  });
  // (What a target must be is judged as it is chosen and again on resolution, also for a source that has left: linked.ts isLinked.)
  // A count of linked cards inside an effect is judged from the source as it stands, which may be gone by then: not read.
  out = out.map((a) => (!manaOfExiled(a) && (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered') && /"linkedTo"/.test(JSON.stringify(a.effect, (k, v: unknown) => (k === 'req' ? undefined : v)))
    ? unread(a, 'counts linked cards inside an effect, which the engine cannot do once the source has left') : a));
  if (out.some(usesExiled)) {
    out = out.map((a): AbilityIR => {
      if (a.kind === 'replacement') {
        const ap = a.rep.apply;
        return a.rep.event === 'zoneChange' && ap.k === 'moveInstead' && ap.to === 'exile' ? { ...a, rep: { ...a.rep, apply: { ...ap, linked: true } } } : a;
      }
      return a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? { ...a, effect: markExiles(a.effect) } : a;
    });
    const provided = out.some((a) => hides(a) || /"linked":true/.test(JSON.stringify(a)));
    // CR 607.2a: nothing read on this card exiles, so "the exiled card" would name nothing.
    if (!provided) out = out.map((a) => (usesExiled(a) ? unread(a, 'speaks of cards this card exiled, and nothing read on it exiles') : a));
  }
  if (out.some(usesChosen) && !out.some((a) => /"op":"link"/.test(JSON.stringify(a)))) {
    out = out.map((a) => (usesChosen(a) ? unread(a, 'speaks of a chosen creature, and nothing read on this card chooses one') : a));
  }
  return out;
}
