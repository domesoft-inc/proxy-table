// The printing this player chose for a token. It is theirs on this computer, whatever the deck: a
// game uses it when they make that token.
import type { CardRef } from '@proxytable/shared';
import type { KeyValueStore } from './kvStore.js';

/** The most choices sent with a deck. */
const MOST = 200;

/** A choice of art: one printing, or (with `any`) a new one of these for every token. */
export interface TokenArt {
  set: string;
  num: string;
  any?: { set: string; num: string }[];
}

/** The set and number a random choice is saved with: no printing has them. */
export const RANDOM_ART = { set: '*', num: '*' } as const;

let chosen: Record<string, TokenArt> = {};

export function setTokenArt(next: Record<string, TokenArt>): void {
  chosen = next;
}

export function tokenArt(name: string): TokenArt | undefined {
  return Object.hasOwn(chosen, name) ? chosen[name] : undefined;
}

export function tokenArtRefs(): CardRef[] {
  return Object.entries(chosen)
    .flatMap(([name, p]) => (p.any ?? [p]).map(({ set, num }) => ({ name, set, num })))
    .slice(0, MOST);
}

/** Reads the choices the deck editor saved, so that a game has them before the editor is opened. */
export async function loadTokenArt(store: KeyValueStore): Promise<void> {
  const prefs = (await store.get('deckeditor:prefs')) as { tokenArt?: typeof chosen } | undefined;
  if (prefs?.tokenArt) setTokenArt(prefs.tokenArt);
}
