// Mutate (CR 702.140): one more way to cast a creature card, for its mutate cost. It is a creature spell
// all the same, but it targets a non-Human creature with its owner, and as it resolves it merges with that
// creature (merged.ts), on top or underneath as its controller says then (CR 702.140c). Nothing enters.
// With its target gone as it begins to resolve it is a creature spell like any other (CR 702.140b, stack.ts).
import { ask, makePrompt } from './agenda.js';
import type { WayOption } from './castWays.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { copiableValuesOf } from './copyValues.js';
import { emit } from './events.js';
import type { AbilityIR, CostIR, TargetReq } from './ir.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import type { MergedPart } from './state.js';
import { addPart, keepPlaces } from './merged.js';
import { MUTATE_TITLE } from './promptTitles.js';
import { carryToPermanent } from './spellEffects.js';
import { hasteThisTurn, gainsFrom } from './suspend.js';
import { costText } from './text/explain.js';
import type { CastWay, GameObject, GameState, ObjId, Task } from './state.js';
import { findObject } from './state.js';

/** The way of a spell cast for its mutate cost (StackData.way). */
export const MUTATE_TAG = 'mutate';

export const isMutating = (obj: GameObject): boolean => obj.zone === 'stack' && obj.stack?.kind === 'spell' && obj.stack.way?.tag === MUTATE_TAG;

/** What it targets (CR 702.140a). */
export const MUTATE_TARGET: TargetReq = {
  what: 'object', filter: { types: ['creature'], not: { subtypes: ['Human'] } }, sameOwner: true, min: 1, max: 1, text: 'the non-Human creature with the same owner it mutates with',
};

export const mutateCosts = (abilities: readonly AbilityIR[]): CostIR[] => abilities.flatMap((a) => (a.kind === 'keyword' && a.kw === 'mutate' && a.cost ? [a.cost] : []));

/** Cast for this mutate cost, in place of a way that pays the mana cost; what else belongs to that way stays. */
export function mutateWay(instead: CastWay | null, cost: CostIR): WayOption {
  const way: CastWay = { ...(instead ?? {}), cost: 'alt', alt: clone(cost), tag: MUTATE_TAG, label: 'mutating, for ' + costText(cost) };
  return { way, text: 'Cast it for its mutate cost ' + costText(cost) + ', to merge with a non-Human creature' };
}

/** CR 702.140c: the creature the spell is about to merge with, asked once its target was found legal; null when it is an ordinary creature spell. */
export function mutatesWith(state: GameState, obj: GameObject): GameObject | null {
  const target = isMutating(obj) ? obj.stack?.targets[0]?.[0] : undefined;
  const host = target && 'obj' in target ? findObject(state, target.obj) : undefined;
  return host?.zone === 'battlefield' ? host : null;
}

/** Asks its controller whether it goes on top, and goes on with that task. */
export function askOver(state: GameState, lib: CardLibrary, obj: GameObject, host: GameObject, next: Task): void {
  const [name, on] = [obj, host].map((o) => { const d = chars(state, lib, o.id); return { name: d.name || 'a face-down creature', size: d.power + '/' + d.toughness }; }) as [{ name: string; size: string }, { name: string; size: string }];
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: MUTATE_TITLE,
    body: { k: 'yesNo', text: 'Put ' + name.name + ' (' + name.size + ') on top of ' + on.name + ' (' + on.size + ')? The creature is what the card on top says and has the abilities of both. No: ' + name.name + ' goes underneath.' },
    default: { k: 'yesNo', yes: true },
  }), next);
}

/** The spell merges with the creature (CR 702.140c, 731.2): it leaves the stack, and the creature is the same permanent as before. */
export function mergeSpell(state: GameState, lib: CardLibrary, obj: GameObject, host: GameObject, over: boolean): void {
  const way = obj.stack?.way;
  const copied = obj.stack?.copy?.def ?? null;
  const part: Omit<MergedPart, 'nth'> = obj.kind === 'spellCopy' && obj.copyOf
    // CR 731.2: a copy of the spell is part of it as a token.
    ? { kind: 'token', card: null, tokenDef: { values: clone(obj.copyOf), def: copied }, copyOf: null, face: 'front', faceDown: false, token: obj.id }
    : { kind: 'card', card: obj.card, tokenDef: null, copyOf: null, face: obj.face, faceDown: false };
  state.zones.stack = state.zones.stack.filter((id) => id !== obj.id);
  delete state.objects[obj.id];
  mergeWith(state, lib, host, [part], over);
  host.mutated = (host.mutated ?? 0) + 1;
  // CR 702.140f: what was done to the spell is done to the permanent.
  carryToPermanent(state, obj.id, host.id);
  if (way?.then === 'haste') hasteThisTurn(state, host);
  if (way?.gains) gainsFrom(state, host, way.gains);
  emit(state, 'public', { k: 'acted', obj: host.id, act: 'mutates' });
}

/** Puts these parts, the upper ones first, on top of a permanent or underneath it; what was counted of its abilities goes on being counted. */
export function mergeWith(state: GameState, lib: CardLibrary, host: GameObject, parts: readonly Omit<MergedPart, 'nth'>[], over: boolean): void {
  noteCopies(state, host);
  const listed = (): readonly AbilityIR[] => (copiableValuesOf(state, lib, host) ?? printedValues(state, lib, host))?.abilities ?? [];
  const before = listed();
  for (const part of over ? [...parts].reverse() : parts) addPart(state, host, part, over);
  keepPlaces(host, before, listed());
}

/** The copy effects that are on it already: what merges from here on comes after them (CR 731.2a, 613.2; library.ts copiedValues). */
function noteCopies(state: GameState, host: GameObject): void {
  const last = Math.max(host.nth ?? 0, ...(host.pile ?? []).map((p) => p.nth));
  const on = state.effects.filter((e) => e.layer === '1' && e.modify.k === 'copy' && 'locked' in e.affected && e.affected.locked.includes(host.id));
  if (on.length > 0) host.copiedAt = Object.fromEntries(on.map((e) => [e.id, host.copiedAt?.[e.id] ?? last]));
  else delete host.copiedAt;
}
