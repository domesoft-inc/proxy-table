// The printing this player chose for a token. It is theirs on this computer, whatever the deck: a
// game uses it when they make that token.
import { LIMITS, type CardRef } from '@proxytable/shared';
import type { KeyValueStore } from './kvStore.js';

/** The most choices sent with a deck: as many as the server takes. */
const MOST = LIMITS.maxDeckSize;

type Printings = (name: string) => readonly { set: string; num: string }[] | undefined;
let current: Printings | undefined;

/** Where a random choice looks for the token's printings as they are now. */
export function tokenPrintingsFrom(source: Printings | undefined): void {
  current = source;
}

/** A choice of art: one printing, or (with `any`) a new one of these for every token. */
export interface TokenArt {
  set: string;
  num: string;
  any?: { set: string; num: string }[];
}

/** The set and number a random choice is saved with: no printing has them. */
export const RANDOM_ART = { set: '*', num: '*' } as const;

/** Where the deck editor keeps its settings, the choices of token art among them (ui/deckEditor/state.ts). */
export const EDITOR_PREFS_KEY = 'deckeditor:prefs';

/** The part of those settings read here. */
export interface TokenArtPrefs {
  /** The printing chosen for a token's name: games use it when the token is made. */
  tokenArt: Record<string, TokenArt>;
}

let chosen: TokenArtPrefs['tokenArt'] = {};

export function setTokenArt(next: Record<string, TokenArt>): void {
  chosen = next;
}

export function tokenArt(name: string): TokenArt | undefined {
  return Object.hasOwn(chosen, name) ? chosen[name] : undefined;
}

export function tokenArtRefs(): CardRef[] {
  const each = Object.entries(chosen).map(([name, p]) => {
    const now = p.any ? current?.(name) : undefined;
    return (now?.length ? now : (p.any ?? [p])).map(({ set, num }) => ({ name, set, num }));
  });
  // A first printing for every token before a second for any, so that none is crowded out.
  const out: CardRef[] = [];
  for (let round = 0; out.length < MOST && each.some((list) => round < list.length); round++) {
    for (const list of each) if (round < list.length && out.length < MOST) out.push(list[round]!);
  }
  // Each token's printings together again, in order.
  return each.flatMap((list) => out.filter((ref) => ref.name === list[0]?.name));
}

/** Reads the choices the deck editor saved, so that a game has them before the editor is opened. */
export async function loadTokenArt(store: KeyValueStore): Promise<void> {
  const prefs = (await store.get(EDITOR_PREFS_KEY)) as Partial<TokenArtPrefs> | undefined;
  if (prefs?.tokenArt) setTokenArt(prefs.tokenArt);
}
