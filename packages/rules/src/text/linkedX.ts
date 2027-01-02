// Which X a triggered ability means (CR 107.3). An X that no sentence of it defines is the one
// announced for the spell the event is about (triggers.ts castBindings), or, of abilities printed on
// the same card, the one chosen as its cycling cost, its morph or disguise cost or its "monstrosity
// X" was paid (CR 701.37c, 702.37f, 702.168e; for cycling the same reading). Any other X nobody
// chooses: the ability is left to the players, it would be 0.
import type { AbilityIR, CostIR, EffectIR, TriggerIR } from '../ir.js';
import type { AbilityOf } from '../ir.js';

type Triggered = Pick<AbilityOf<'triggered'>, 'when' | 'effect'>;

const ofSpell = (w: TriggerIR): boolean => ((w.ev === 'cast' || w.ev === 'enters') && w.filter?.nameIsSelf === true) || (w.ev === 'cast' && w.filter?.xCost === true);
/** Events that carry the X of a cost another ability of the same card has. */
const ofOwnCost = (w: TriggerIR): boolean => (w.ev === 'discards' && w.cycled === true) || ((w.ev === 'becomesMonstrous' || w.ev === 'turnedFaceUp') && w.filter?.nameIsSelf === true);
/** An event with those said beside it ("or"). */
export const eventsIn = (w: TriggerIR): TriggerIR[] => [w, ...(w.or ?? [])];

/** "When ~ enters, ... X ..." and "when you cast this spell, ...": the X of the spell it was (CR 107.3m), which only what the effect asks as it goes on the stack or resolves can use. */
export const xOfItself = (body: { kind: string }): boolean => body.kind === 'triggered' && eventsIn((body as unknown as Triggered).when).every((w) => (w.ev === 'enters' || w.ev === 'cast') && w.filter?.nameIsSelf === true);

/** Whether the effect has an X that is not the X of a cost it asks to be paid; abilities it hands out are lines of their own. */
function saysX(effect: AbilityOf<'triggered'>['effect']): boolean {
  // "Can't block unless their controller pays {X}": that X is the ability's, not one chosen as it is paid.
  let asked = false;
  JSON.stringify(effect, (k, v: unknown) => { if (k === 'abilities' || k === 'ability') return undefined; if (typeof v === 'object' && v !== null && (v as { op?: unknown }).op === 'combatRule' && JSON.stringify((v as { rule?: { cost?: unknown } }).rule?.cost ?? null).includes('"kind":"x"')) asked = true; return v; });
  if (asked) return true;
  const text = JSON.stringify(effect, (k, v: unknown) => (k === 'abilities' || k === 'ability' ? undefined
    : typeof v === 'object' && v !== null && (v as { op?: unknown }).op === 'delayed' && ofSpell((v as { when: TriggerIR }).when) ? undefined : v));
  return /\{"x":true\}|"manaValueX"/.test(text) && !text.includes('"kind":"x"') && !asksForX(effect) && !/"k":"(?:energy|life)","n":\{"x":true\}/.test(text);
}

/** An X in a triggered ability that nothing defines, whatever else the card says. */
export function strayX(body: Triggered): boolean {
  return !eventsIn(body.when).every((w) => ofSpell(w) || ofOwnCost(w)) && saysX(body.effect);
}

/** Whether its event brings an X of its own: the one a spell was cast with, or that of a cost of the card. */
export const ownX = (body: Triggered): boolean => eventsIn(body.when).some((w) => ofSpell(w) || ofOwnCost(w));

/**
 * An X in an activated ability that its cost does not bring (CR 107.3a, 107.3k): nobody chooses it, it would be 0.
 * A cost has one in its mana, in how many of something it takes, or as the mana value or power of what is given up; so has a loyalty cost of minus X.
 */
export const strayCostX = (body: Pick<AbilityOf<'activated'>, 'cost' | 'effect' | 'loyaltyX'>): boolean => saysX(body.effect) && body.loyaltyX === undefined && !COST_X.test(JSON.stringify(body.cost));
const COST_X = /"x":true|"kind":"x"|"manaValueX"|"x"/;

/** Whether the ability asks for the X the spell was cast with: an instruction of the spell, the counters a permanent enters with, or "when ~ enters" and "when you cast ~" (CR 107.3, 107.3m). */
function ofTheCast(a: AbilityIR): boolean {
  if (a.conf === 'none') return false;
  if (a.kind === 'spell') return saysX(a.effect);
  if (a.kind === 'replacement') return a.rep.event === 'enter' && /\{"x":true\}/.test(JSON.stringify(a.rep.apply, (k, v: unknown) => (k === 'abilities' ? undefined : v)));
  return a.kind === 'triggered' && eventsIn(a.when).every((w) => (w.ev === 'cast' || w.ev === 'enters') && w.filter?.nameIsSelf === true) && saysX(a.effect) && !asksForX(a.effect);
}

/** An effect whose X is how often a cost was paid as it resolved. ("You may reveal X black cards. If you do, ..." asks nobody for a number yet.) */
const asksForX = (effect: EffectIR): boolean => /"op":"pay",[^]*"times":\{/.test(JSON.stringify(effect));

/**
 * The abilities of one face, those that speak of the X the spell was cast with given to the players where no cost of
 * it has one. elsewhere: the mana cost has {X}, or the other face brings it. Any cost paid as it is cast will do: an
 * additional or alternative one, or one of a keyword (kicker, foretell, flashback).
 */
export function settleCastX(all: readonly AbilityIR[], elsewhere: boolean, leave: (a: AbilityIR) => AbilityIR): AbilityIR[] {
  // One that was not read may be that cost ("Kicker {X}. X can't be 0"): the line that speaks of it is as good as the reading was.
  const brings = (a: AbilityIR): boolean => (a.conf === 'none' ? a.kind !== 'activated' && /\bX\b/.test(a.span.text) : (a.kind === 'keyword' || a.kind === 'static') && COST_X.test(JSON.stringify({ ...a, span: null })));
  if (elsewhere || all.some(brings)) return [...all];
  return all.map((a) => (ofTheCast(a) ? leave(a) : a));
}

const hasX = (cost: CostIR | undefined): boolean => (cost?.mana ?? []).some((s) => s.kind === 'x');
/** Whether one of the abilities has a cost with {X} whose X that event carries. */
function provided(w: TriggerIR, all: readonly AbilityIR[]): boolean {
  if (ofSpell(w)) return true;
  return all.some((a) => (w.ev === 'becomesMonstrous'
    ? a.kind === 'activated' && hasX(a.cost) && /"n":\{"x":true\}.*"as":"monstrous"/.test(JSON.stringify(a.effect))
    : a.kind === 'keyword' && hasX(a.cost) && (w.ev === 'discards' ? a.kw === 'cycling' : a.kw === 'morph' || a.kw === 'megamorph' || a.kw === 'disguise')));
}

/** Whether an ability handed on inside v speaks of the X of a cost of the card it is printed on: it is not printed beside that cost (CR 107.3j, 607.2). */
function handsOnX(v: unknown, inside = false): boolean {
  if (typeof v !== 'object' || v === null) return false;
  if (inside && !Array.isArray(v) && (v as AbilityIR).kind === 'triggered') {
    const a = v as AbilityOf<'triggered'>;
    if (eventsIn(a.when).some(ofOwnCost) && saysX(a.effect)) return true;
  }
  return Object.entries(v).some(([k, x]) => handsOnX(x, inside || k === 'abilities' || k === 'ability'));
}

/** The abilities of one face, those that speak of an X no other of them has in its cost given to the players. */
export function settleLinkedX(all: readonly AbilityIR[], leave: (a: AbilityIR) => AbilityIR): AbilityIR[] {
  return all.map((a) => {
    if (handsOnX(a)) return leave(a);
    if (a.kind !== 'triggered' || a.conf === 'none' || !eventsIn(a.when).some(ofOwnCost) || !saysX(a.effect)) return a;
    return eventsIn(a.when).every((w) => provided(w, all)) ? a : leave(a);
  });
}
