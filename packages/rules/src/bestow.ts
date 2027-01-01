// Bestow (CR 702.103): one more way to cast the card, as an Aura spell with enchant creature. The spell
// and the permanent it becomes are that Aura, and no creature, until it is attached to nothing: then it
// is the creature its card says, and stays on the battlefield (CR 702.103f, sba.ts). A spell whose
// target is gone as it begins to resolve is a creature spell from then on (CR 702.103e, stack.ts).
// Whether and when it may be cast is asked of the Aura it would be (CR 702.103d).
import type { WayOption } from './castWays.js';
import { castWays } from './castWays.js';
import { clone } from './clone.js';
import type { AbilityIR, CostIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { CardLibrary } from './library.js';
import { costText } from './text/explain.js';
import type { CastWay, Derived, GameObject, GameState, Seat } from './state.js';

/** The way of a spell cast bestowed (StackData.way), and the mark of the permanent it becomes (GameObject.designations). */
export const BESTOW_TAG = 'bestow';
export const BESTOWED = 'bestowed';

const ENCHANT: AbilityIR = { kind: 'keyword', kw: 'enchant', arg: 'creature', filter: { types: ['creature'] }, conf: 'understood', span: dataSpan('Enchant creature') };

/** Whether this object is a bestowed Aura now: a spell cast that way, or a permanent that still enchants something. */
export function isBestowed(obj: GameObject): boolean {
  if (obj.zone === 'stack') return obj.stack?.kind === 'spell' && obj.stack.way?.tag === BESTOW_TAG;
  return obj.zone === 'battlefield' && obj.attachedTo !== null && (obj.designations ?? []).includes(BESTOWED);
}

/** Attached to nothing from now on; and one that was bestowed is so no more, whatever it is attached to later (CR 702.103f-g). Changes obj in place. */
export function unattach(obj: GameObject): void {
  obj.attachedTo = null;
  if (obj.designations?.includes(BESTOWED)) obj.designations = obj.designations.filter((x) => x !== BESTOWED);
}

/** The Aura it is while bestowed (CR 702.103b): no creature, so none of its creature types either (CR 205.1a) and no size (CR 208.3). Changes d in place. */
export function applyBestow(d: Derived): void {
  d.types = d.types.filter((t) => t !== 'creature');
  if (!d.types.includes('enchantment')) d.types.push('enchantment');
  d.subtypes = ['Aura'];
  d.power = d.basePower = null;
  d.toughness = d.baseToughness = null;
  d.abilities = [...d.abilities, { ir: ENCHANT, origin: { k: 'rule', rule: 'bestow' } }];
  d.keywords = d.keywords.includes('enchant') ? d.keywords : [...d.keywords, 'enchant'];
}

/** The card as the Aura spell it would be. */
export function asBestowed(d: Derived): Derived {
  const aura = clone(d);
  applyBestow(aura);
  return aura;
}

/** The ways to cast it bestowed: every permission that would have its mana cost paid, for the bestow cost instead (CR 702.103a, 118.9a). aura is asBestowed of the card. */
export function bestowWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, abilities: readonly AbilityIR[], aura: Derived): WayOption[] {
  const costs = abilities.flatMap((a) => (a.kind === 'keyword' && a.kw === 'bestow' && a.cost ? [a.cost] : []));
  if (costs.length === 0) return [];
  return castWays(state, lib, seat, obj, aura, abilities, [], false, true).flatMap((o) => (o.way !== null && o.way.cost !== 'normal' ? [] : costs.map((cost) => bestowWay(o.way, cost))));
}

/** Cast bestowed for this cost, in place of a way that pays the mana cost; what else belongs to that way stays. */
export function bestowWay(instead: CastWay | null, cost: CostIR): WayOption {
  const way: CastWay = { ...(instead ?? {}), cost: 'alt', alt: clone(cost), tag: BESTOW_TAG, label: 'bestowed, for ' + costText(cost) };
  return { way, text: 'Cast it bestowed, as an Aura that enchants a creature, for ' + costText(cost) };
}
