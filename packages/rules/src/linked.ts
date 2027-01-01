// Linked abilities (CR 607): what a permanent exiled or chose, kept on the permanent itself.
//
//  - "Exile target creature until ~ leaves the battlefield" (CR 610.3): the exiled cards are held
//    by the source and come back at once when it leaves, each to the zone it was exiled from, a
//    permanent under its owner's control. The source that has already left exiles nothing
//    (effects/linked.ts).
//  - "the exiled card", "cards exiled with ~" (CR 607.2a) and "the chosen creature" (CR 607.2d)
//    mean only what an ability of that very object exiled or chose. The object is new after any
//    zone change (CR 400.7), so the links are a field of GameObject and are simply not carried
//    over; and they name objects by id, so a card that left exile, or a permanent that left the
//    battlefield, is no longer meant either.
//  - An ability of a permanent that has left ("When ~ leaves the battlefield, return the exiled
//    card", or one that sacrifices its source as a cost) still speaks of what that permanent had
//    exiled (CR 603.10a, 113.7a): the links of a permanent that leaves are kept by its old id in
//    GameState.leftLinks.
//
// Nothing here is hidden information: that a card in exile was put there by a permanent is public
// whether the card is face up or face down (CR 406.3); which card a face-down one is stays with
// view.ts canSee.
import { phaseBack } from './phasing.js';
import type { MoveResult } from './contracts.js';
import { askedTypes, isOfSubtype } from './creatureTypes.js';
import { emit } from './events.js';
import type { ObjectFilter } from './ir.js';
import type { CardLibrary } from './library.js';
import { NO_VALUES, printedValues } from './library.js';
import type { CopiableValues, GameObject, GameState, LinkedObjects, MoveRequest, ObjId, Seat, ZoneName } from './state.js';
import { makeMoveRequest } from './state.js';

export type LinkKey = 'exiled' | 'chosen' | 'crafted';

/** Where a linked object must still be to be the object that was meant (CR 400.7). */
const ZONE_OF: Readonly<Record<LinkKey, ZoneName>> = { exiled: 'exile', chosen: 'battlefield', crafted: 'exile' };

/** How many permanents that left are remembered; an ability of one resolves long before this many more have left. */
const MAX_LEFT = 24;

/** The links of an object: its own while it is on the battlefield, the remembered ones once it has left. */
function linksOf(state: GameState, source: ObjId | null): LinkedObjects | undefined {
  if (source === null) return undefined;
  const src = state.objects[source];
  if (src) return src.zone === 'battlefield' || src.zone === 'phased' ? src.linked : undefined;
  return state.leftLinks?.[source];
}

/** Whether the object with this id is one the source's linked ability exiled or chose; also for an object that is gone (a trigger looking back, CR 603.10a). */
export function isLinked(state: GameState, source: ObjId | null, key: LinkKey, id: ObjId): boolean {
  return linksOf(state, source)?.[key]?.includes(id) ?? false;
}

/** The linked objects that are still the objects they were: cards still in exile, permanents still on the battlefield. */
export function linkedIds(state: GameState, source: ObjId | null, key: LinkKey): ObjId[] {
  return (linksOf(state, source)?.[key] ?? []).filter((id) => state.objects[id]?.zone === ZONE_OF[key]);
}

/** The source, a permanent on the battlefield, remembers these objects; held: they come back when it leaves (CR 610.3). */
export function noteLinks(state: GameState, source: ObjId, key: LinkKey, ids: readonly ObjId[], held: readonly { id: ObjId; to: ZoneName; tapped?: true }[] = []): boolean {
  const src = state.objects[source];
  if (!src || src.zone !== 'battlefield') return false;
  if (ids.length === 0 && held.length === 0) return true;
  const links: LinkedObjects = { ...(src.linked ?? {}) };
  // Ids of objects that no longer exist say nothing any more (CR 400.7): dropped as new ones are added.
  const live = (list: readonly ObjId[] | undefined): ObjId[] => (list ?? []).filter((id) => state.objects[id] !== undefined);
  if (ids.length > 0) links[key] = [...new Set([...live(links[key]), ...ids])];
  if (held.length > 0) links.held = [...(links.held ?? []).filter((h) => state.objects[h.id] !== undefined && !held.some((x) => x.id === h.id)), ...held.map((h) => ({ id: h.id, to: h.to, ...(h.tapped ? { tapped: true as const } : {}) }))];
  src.linked = links;
  return true;
}

/**
 * Called by zones.ts after every move, with the object as it was. A replacement effect that
 * exiled for a card that speaks of "cards exiled with ~" links the exiled card to its source
 * (MoveRequest.linkTo, CR 607.2a). A permanent with links that left the battlefield: its links are
 * remembered by its old id, and the cards it held come back at once and together (CR 610.3).
 */
export function afterMove(
  state: GameState, lib: CardLibrary, old: GameObject, req: MoveRequest, result: MoveResult,
  moveObjects: (state: GameState, lib: CardLibrary, requests: MoveRequest[]) => MoveResult[],
): void {
  if (result.k !== 'moved') return;
  if (req.linkTo !== undefined && result.obj !== null && result.to === 'exile') noteLinks(state, req.linkTo, 'exiled', [result.obj, ...(result.also ?? [])]);
  const links = old.zone === 'battlefield' ? old.linked : undefined;
  if (!links) return;
  const left: Record<ObjId, LinkedObjects> = { ...(state.leftLinks ?? {}) };
  delete left[old.id];
  left[old.id] = { ...(links.exiled ? { exiled: [...links.exiled] } : {}), ...(links.chosen ? { chosen: [...links.chosen] } : {}), ...(links.crafted ? { crafted: [...links.crafted] } : {}) };
  const keys = Object.keys(left);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_LEFT))) delete left[k];
  state.leftLinks = left;
  // CR 610.3: the duration has ended. A card that is no longer in exile as that object stays where it is (CR 400.7).
  phaseBack(state, (links.held ?? []).filter((h) => state.objects[h.id]?.zone === 'phased'));
  const back = (links.held ?? []).filter((h) => state.objects[h.id]?.zone === 'exile');
  if (back.length === 0) return;
  // CR 610.3, 110.2a: a permanent returns under its owner's control (the request's default), untapped, as a new object.
  moveObjects(state, lib, back.map((h) => makeMoveRequest(h.id, h.to, 'effect')));
}

/** Marks a card this permanent exiled face down as one its controller may look at (CR 702.75a). */
export function noteHidden(state: GameState, source: ObjId, ids: readonly ObjId[]): void {
  const src = state.objects[source];
  if (!src?.linked || src.zone !== 'battlefield') return;
  src.linked = { ...src.linked, hidden: [...(src.linked.hidden ?? []).filter((id) => state.objects[id] !== undefined), ...ids] };
}

/** A permanent came under another player's control: that player sees what it hid, which cannot be taken back (engine.ts isFinal). */
export function showHidden(state: GameState, permanent: GameObject, to: Seat): void {
  const objs = (permanent.linked?.hidden ?? []).filter((id) => { const o = state.objects[id]; return o?.zone === 'exile' && o.status.faceDown && o.controller !== to; });
  if (objs.length > 0) emit(state, [to], { k: 'reveal', to: [to], objs });
}

/** Whether seat controls the permanent that hid this card away (CR 702.75a): its controller as the effects have it (control.ts heldBy). */
export function hiddenFor(state: GameState, id: ObjId, seat: Seat): boolean {
  return state.zones.battlefield.some((p) => { const o = state.objects[p]; return o !== undefined && (o.heldBy ?? o.controller) === seat && o.linked?.hidden?.includes(id) === true; });
}

/** For the view: each card in exile that a permanent on the battlefield exiled, and that permanent. */
export function exiledWith(state: GameState): Record<ObjId, ObjId> {
  const out: Record<ObjId, ObjId> = {};
  for (const id of state.zones.battlefield) {
    const links = state.objects[id]?.linked;
    if (!links) continue;
    for (const x of [...(links.exiled ?? []), ...(links.crafted ?? []), ...(links.held ?? []).map((h) => h.id)]) if (state.objects[x]?.zone === 'exile') out[x] = id;
  }
  return out;
}

/** The filter fields a count of exiled cards can be judged by from copiable values (CR 707.2); anything else is not judged. */
const COUNTED: readonly (keyof ObjectFilter)[] = ['types', 'subtypes', 'allTypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'zone', 'linkedTo', 'keyword'];

/**
 * "for each creature card exiled with ~" in a static ability (statics.ts): the cards the source
 * exiled that are still in exile and fit, by their copiable values. null when the description
 * asks for something those do not say.
 */
export const linkedCount = (state: GameState, lib: CardLibrary | undefined, source: ObjId, f: ObjectFilter): number | null => linkedValues(state, lib, source, f)?.length ?? null;

/** The same cards, each as its copiable values say it is ("the total power of the exiled cards used to craft it"). */
export function linkedValues(state: GameState, lib: CardLibrary | undefined, source: ObjId, f: ObjectFilter): CopiableValues[] | null {
  if (!lib || f.linkedTo === undefined) return null;
  if ((Object.keys(f) as (keyof ObjectFilter)[]).some((k) => f[k] !== undefined && !COUNTED.includes(k))) return null;
  if (f.zone !== undefined && f.zone !== ZONE_OF[f.linkedTo]) return [];
  const out: CopiableValues[] = [];
  for (const id of linkedIds(state, source, f.linkedTo)) {
    const o = state.objects[id];
    // One exiled face down is counted, but nothing is known of it (CR 406.3a).
    const v = !o ? null : o.zone === 'exile' && o.status.faceDown ? NO_VALUES : printedValues(state, lib, o);
    if (!v) continue;
    const subs = v.subtypes.map((s) => s.toLowerCase());
    if (f.types && !f.types.some((t) => v.types.includes(t))) continue;
    if (f.allTypes && !f.allTypes.every((t) => v.types.includes(t))) continue;
    if (f.subtypes && !f.subtypes.some((s) => isOfSubtype(v, s, askedTypes(f)))) continue;
    if (f.allSubtypes && !f.allSubtypes.every((s) => isOfSubtype(v, s, askedTypes(f)))) continue;
    if (f.supertypes && !f.supertypes.some((s) => v.supertypes.includes(s))) continue;
    if (f.colors && !f.colors.some((c) => v.colors.includes(c))) continue;
    if (f.colorless && v.colors.length > 0) continue;
    if (f.keyword && !v.abilities.some((a) => a.kind === 'keyword' && a.kw === f.keyword)) continue;
    out.push(v);
  }
  return out;
}

/** The cards a mana ability asks the colors of (CR 702.167c); none for a source that is not there. */
export const craftedWith = (state: GameState, lib: CardLibrary, source: ObjId | null, f: ObjectFilter): CopiableValues[] => (source === null ? null : linkedValues(state, lib, source, f)) ?? [];
