// The printing this player chose for a token. It is theirs on this computer, whatever the deck: a
// game uses it when they make that token.
import type { CardRef } from '@proxytable/shared';
import type { KeyValueStore } from './kvStore.js';

/** The most choices sent with a deck. */
const MOST = 200;

let chosen: Record<string, { set: string; num: string }> = {};

export function setTokenArt(next: Record<string, { set: string; num: string }>): void {
  chosen = next;
}

export function tokenArt(name: string): { set: string; num: string } | undefined {
  return Object.hasOwn(chosen, name) ? chosen[name] : undefined;
}

export function tokenArtRefs(): CardRef[] {
  return Object.entries(chosen).slice(0, MOST).map(([name, p]) => ({ name, set: p.set, num: p.num }));
}

/** Reads the choices the deck editor saved, so that a game has them before the editor is opened. */
export async function loadTokenArt(store: KeyValueStore): Promise<void> {
  const prefs = (await store.get('deckeditor:prefs')) as { tokenArt?: typeof chosen } | undefined;
  if (prefs?.tokenArt) setTokenArt(prefs.tokenArt);
}
