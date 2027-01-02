// Merged permanents (CR 731): one permanent that several cards or tokens stand for, as mutate makes it
// (mutate.ts). The object keeps its id and everything that happened to it (CR 731.2c). Its own card,
// token or face is the topmost part; the parts underneath are kept with it (GameObject.pile), and the
// physical card of each points at the one permanent. It has the characteristics of the top and the
// abilities of all (CR 702.140e, 731.2a): library.printedValues puts them together, so copies have them
// too. When it leaves the battlefield each part goes where it goes (CR 731.3; zones.ts).
import { clone } from './clone.js';
import type { AbilityIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { getDef, hasBack } from './library.js';
import type { GameObject, GameState, MergedPart, ObjId } from './state.js';
import { cardOf, makeObject, stamp } from './state.js';
import { newObjId } from './rng.js';

/** What the top of it is, as one of its parts. mark: the designations that belong to the card and not to the permanent. */
function topPart(obj: GameObject): MergedPart {
  const marks = (obj.designations ?? []).filter((x) => x === 'prototyped');
  return {
    kind: obj.kind === 'token' ? 'token' : 'card', card: obj.card, tokenDef: obj.tokenDef, copyOf: obj.copyOf, face: obj.face,
    faceDown: obj.status.faceDown, nth: obj.nth ?? 0, ...(marks.length > 0 ? { marks } : {}), ...(obj.kind === 'token' ? { token: obj.topToken ?? obj.id } : {}),
  };
}

/** Puts one more part on top of the permanent or underneath it (CR 731.2). Changes host in place; the caller has taken the part from where it was. */
export function addPart(state: GameState, host: GameObject, part: Omit<MergedPart, 'nth'>, over: boolean): void {
  const nth = Math.max(host.nth ?? 0, ...(host.pile ?? []).map((p) => p.nth)) + 1;
  const card = part.card === null ? undefined : state.cards[part.card];
  if (card) card.obj = host.id;
  if (!over) {
    host.pile = [...(host.pile ?? []), { ...clone(part), nth }];
    return;
  }
  host.pile = [topPart(host), ...(host.pile ?? [])];
  setTop(host, { ...clone(part), nth });
}

/** This part is the top of the permanent from now on: its status is that part's (CR 731.2e), which is not being turned face up. */
function setTop(host: GameObject, part: MergedPart): void {
  host.kind = part.kind;
  host.card = part.card;
  host.tokenDef = part.tokenDef;
  host.copyOf = part.copyOf;
  host.face = part.face;
  host.nth = part.nth;
  if (part.token === undefined) delete host.topToken; else host.topToken = part.token;
  const keep = (host.designations ?? []).filter((x) => x !== 'prototyped' && (part.faceDown || !['cloaked', 'manifested', 'morphed', 'disguised'].includes(x)));
  const marks = [...keep, ...(part.marks ?? [])];
  if (marks.length > 0 || host.designations) host.designations = marks;
  host.status.faceDown = part.faceDown;
}

/** The part an object would be: itself, and what is under it already. */
export function partsOf(obj: GameObject): Omit<MergedPart, 'nth'>[] {
  return [topPart(obj), ...(obj.pile ?? [])].map(({ nth: _nth, ...part }) => part);
}

/** CR 731.3c: these objects, and with one that was part of a merged permanent the others that left the battlefield with it. */
export function withOthers(state: GameState, ids: readonly ObjId[]): ObjId[] {
  return [...new Set(ids.flatMap((id) => [id, ...(state.objects[id]?.together ?? []).filter((x) => state.objects[x] !== undefined)]))];
}

/** Every card of the permanent, the top one first. */
export function cardKeysOf(obj: GameObject): string[] {
  return [obj.card, ...(obj.pile ?? []).map((p) => p.card)].filter((k): k is string => k !== null);
}

/** The commander among its cards, if any: the merged permanent is that player's commander (CR 903.3c). */
export function commanderKeys(state: GameState, obj: GameObject): string[] {
  return cardKeysOf(obj).filter((k) => state.cards[k]?.commander === true);
}

/** Whether a part is a card with another face on its back (CR 712.1), or a token with two. */
export function partTurns(state: GameState, lib: CardLibrary, part: Pick<GameObject, 'card' | 'tokenDef'>): boolean {
  if (part.tokenDef) return part.tokenDef.back !== undefined;
  const card = part.card === null ? undefined : state.cards[part.card];
  return card !== undefined && hasBack(getDef(lib, card.def));
}

/**
 * The parts underneath a permanent that has just left, each as a card of its own that waits in exile
 * for its move to where the permanent went (CR 731.3; zones.ts). A token underneath just ceases to
 * exist (CR 111.7).
 */
export function comeApart(state: GameState, obj: GameObject): ObjId[] {
  return (obj.pile ?? []).flatMap((part) => {
    const card = part.card === null ? undefined : state.cards[part.card];
    if (!card) return [];
    const made = makeObject({ id: newObjId(state), kind: 'card', owner: obj.owner, zone: 'exile', card: card.key, timestamp: stamp(state) });
    state.objects[made.id] = made;
    state.zones.exile.push(made.id);
    card.obj = made.id;
    return [made.id];
  });
}

/** By hand (fix.ts): the parts underneath become permanents of their own, beside it, as they lay. */
export function splitByHand(state: GameState, obj: GameObject): ObjId[] {
  const out: ObjId[] = [];
  for (const part of obj.pile ?? []) {
    const made = makeObject({
      id: newObjId(state), kind: part.kind, owner: obj.owner, controller: obj.controller, zone: 'battlefield', card: part.card, tokenDef: part.tokenDef,
      timestamp: stamp(state), controlSinceTurn: obj.controlSinceTurn,
    });
    made.copyOf = part.copyOf;
    made.face = part.face;
    made.status = { ...made.status, faceDown: part.faceDown, tapped: obj.status.tapped };
    if (part.marks) made.designations = [...part.marks];
    state.objects[made.id] = made;
    state.zones.battlefield.push(made.id);
    const card = cardOf(state, made);
    if (card) card.obj = made.id;
    out.push(made.id);
  }
  // A copy effect that was there before the card on top stays with the uppermost card it made a copy (CR 731.2a).
  for (const [id, since] of Object.entries(obj.copiedAt ?? {})) {
    const effect = (obj.nth ?? 0) > since ? state.effects.find((e) => e.id === id) : undefined;
    const at = (obj.pile ?? []).findIndex((p) => p.nth <= since);
    if (effect && 'locked' in effect.affected) effect.affected = { locked: effect.affected.locked.map((x) => (x === obj.id ? out[at] ?? x : x)) };
  }
  delete obj.copiedAt;
  delete obj.pile;
  delete obj.nth;
  delete obj.topToken;
  delete obj.mutated;
  return out;
}

/** Numbers that point into its list of abilities still mean the same ones after a part came (addPart lists new ones after the printed ones that were there). */
export function keepPlaces(obj: GameObject, before: readonly AbilityIR[], after: readonly AbilityIR[]): void {
  const said = after.map((a) => JSON.stringify(a));
  const taken = new Set<number>();
  const map = before.map((a) => {
    const at = said.findIndex((s, i) => !taken.has(i) && s === JSON.stringify(a));
    if (at >= 0) taken.add(at);
    return at;
  });
  const moved = (i: number): number => (i < before.length ? map[i] ?? -1 : i + after.length - before.length);
  obj.usedAbilities = obj.usedAbilities.map(moved).filter((i) => i >= 0);
  if (obj.exhausted) obj.exhausted = obj.exhausted.map(moved).filter((i) => i >= 0);
}
