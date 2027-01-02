// What a token's own rules text does, for the tokens a player makes by hand in a rules game. Reading
// it takes the card-text compiler, and with it the whole rules engine, so it is fetched when the first
// such token is made: most games never need one, and a game against the computer already has the engine
// in its worker.
import type { Card } from '@proxytable/shared';
import type { AbilityIR } from '@proxytable/rules';

type Reader = typeof import('./tokenReader.js');
let reader: Reader | null = null;
let loading: Promise<void> | null = null;

/** Fetches the compiler, once. Never rejects: if it cannot be had, the next call tries again. */
export function loadTokenReader(): Promise<void> {
  return (loading ??= import('./tokenReader.js').then(
    (found) => void (reader = found),
    (error: unknown) => {
      loading = null;
      console.warn('Token texts cannot be read', error);
    },
  ));
}

/**
 * Runs `make`, which builds a token: at once when texts can be read, else when the compiler is there.
 * Without it the token is made all the same, and its text is left to the players.
 */
export function withTokenReader(make: () => void): void {
  if (reader) make();
  else void loadTokenReader().then(make);
}

/** The text read the way the room reads a deck's cards; nothing for a token with no text. */
export function tokenAbilities(card: Card | undefined): AbilityIR[] {
  if (!reader || !card || typeof card.text !== 'string' || card.text.trim() === '') return [];
  try {
    return reader.compileCard(card).faces[0]?.abilities ?? [];
  } catch {
    return [];
  }
}
