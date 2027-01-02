// Suspected (CR 701.60): a designation a permanent keeps until it leaves the battlefield or an effect
// takes it away. For as long as it is suspected it has menace and "This creature can't block"; both
// are abilities another effect may take away, so they are an effect of layer 6 that begins with the
// designation (CR 613.7) and ends with it.
import type { AbilityIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { GameState, ObjId } from './state.js';
import { stamp } from './state.js';

const TEXT = "Suspected (it can't block)";

export const suspectedAbilities = (): AbilityIR[] => [
  { kind: 'keyword', kw: 'menace', conf: 'understood', span: dataSpan('Suspected (it has menace)') },
  { kind: 'static', mods: [{ rule: { k: 'cantBlock', affected: { t: 'self' } } }], conf: 'understood', span: dataSpan(TEXT) },
];

/** It is suspected no more: what being suspected gave it ends. */
export function unsuspect(state: GameState, id: ObjId): void {
  state.effects = state.effects.filter((e) => !('locked' in e.affected && e.affected.locked.includes(id)
    && e.modify.k === 'addAbilities' && e.modify.abilities.some((a) => a.span.text === TEXT)));
  stamp(state);
}
