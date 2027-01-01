// Which X a triggered ability means (CR 107.3). An X that no sentence of it defines is the one
// announced for the spell the event is about (triggers.ts castBindings), or, of abilities printed on
// the same card, the one chosen as its cycling cost, its morph or disguise cost or its "monstrosity
// X" was paid (CR 701.37c, 702.37f, 702.168e; for cycling the same reading). Any other X nobody
// chooses: the ability is left to the players, it would be 0.
import type { AbilityIR, CostIR, TriggerIR } from '../ir.js';
import type { AbilityOf } from '../ir.js';

type Triggered = Pick<AbilityOf<'triggered'>, 'when' | 'effect'>;

const ofSpell = (w: TriggerIR): boolean => ((w.ev === 'cast' || w.ev === 'enters') && w.filter?.nameIsSelf === true) || (w.ev === 'cast' && w.filter?.xCost === true);
/** Events that carry the X of a cost another ability of the same card has. */
const ofOwnCost = (w: TriggerIR): boolean => (w.ev === 'discards' && w.cycled === true) || ((w.ev === 'becomesMonstrous' || w.ev === 'turnedFaceUp') && w.filter?.nameIsSelf === true);
const eventsIn = (w: TriggerIR): TriggerIR[] => [w, ...(w.or ?? [])];

/** "When ~ enters, ... X ...": the X of the spell it was (CR 107.3m), which only what the effect asks as it goes on the stack or resolves can use. */
export const xOfItself = (body: { kind: string }): boolean => body.kind === 'triggered' && eventsIn((body as unknown as Triggered).when).every((w) => w.ev === 'enters' && w.filter?.nameIsSelf === true);

/** Whether the effect has an X that is not the X of a cost it asks to be paid; abilities it hands out are lines of their own. */
function saysX(effect: AbilityOf<'triggered'>['effect']): boolean {
  const text = JSON.stringify(effect, (k, v: unknown) => (k === 'abilities' || k === 'ability' ? undefined
    : typeof v === 'object' && v !== null && (v as { op?: unknown }).op === 'delayed' && ofSpell((v as { when: TriggerIR }).when) ? undefined : v));
  return /\{"x":true\}|"manaValueX"/.test(text) && !text.includes('"kind":"x"') && !/"k":"(?:energy|life)","n":\{"x":true\}/.test(text);
}

/** An X in a triggered ability that nothing defines, whatever else the card says. */
export function strayX(body: Triggered): boolean {
  return !eventsIn(body.when).every((w) => ofSpell(w) || ofOwnCost(w)) && saysX(body.effect);
}

/** Whether its event brings an X of its own: the one a spell was cast with, or that of a cost of the card. */
export const ownX = (body: Triggered): boolean => eventsIn(body.when).some((w) => ofSpell(w) || ofOwnCost(w));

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
