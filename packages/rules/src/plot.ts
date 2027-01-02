// Plot (CR 702.170, 116.2k). "Plot [cost]" is a special action of the card's owner from their hand, at the
// time they could cast a sorcery: pay the cost and exile the card, face up. It is offered and paid like
// suspend's (suspend.ts). An effect may plot a card in exile too ("it becomes plotted", CR 702.170c).
//
// On any later turn its owner may cast a plotted card from exile without paying its mana cost, only as they
// could cast a sorcery (CR 702.170d), whether or not it still has plot: a permission on the card
// (RuleEffect 'mayPlay' with free, laterTurn and asSorcery; castWays.ts grants).
import { grantCast } from './castWays.js';
import { sorceryNow } from './costs.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import type { GameObject, GameState, ObjId, Seat } from './state.js';
import { findObject, makeMoveRequest } from './state.js';
import * as zones from './zones.js';

export const PLOTTED = 'plotted';

/** Why seat cannot plot a card now, or null (CR 702.170a). */
export const plotProblem = (state: GameState, seat: Seat): string | null =>
  (sorceryNow(state, seat, '') ? null : 'You can plot a card only during your own main phase, while the stack is empty.');

/** The cost is paid: the card is exiled and becomes plotted. */
export function plot(state: GameState, lib: CardLibrary, card: GameObject): void {
  const moved = zones.moveObject(state, lib, makeMoveRequest(card.id, 'exile', 'effect'));
  if (moved.k === 'moved' && moved.obj !== null) becomePlotted(state, moved.obj);
}

/** A card in exile becomes plotted; nothing else can. */
export function becomePlotted(state: GameState, id: ObjId): void {
  const card = findObject(state, id);
  if (!card || card.kind !== 'card' || card.zone !== 'exile') return;
  card.revealedTo = 'all';   // CR 406.3: exiled face up
  if (!(card.designations ?? []).includes(PLOTTED)) card.designations = [...(card.designations ?? []), PLOTTED];
  grantCast(state, [id], card.owner, 'permanent', { free: true, laterTurn: true, asSorcery: true, spellsOnly: true });
  emit(state, 'public', { k: 'plotted', obj: id });
}
