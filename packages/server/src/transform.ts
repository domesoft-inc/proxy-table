// The other face of a transform or meld card. The server holds no card data, so the client says
// which face to show. The original ref is kept on the card and comes back with `null`, or when the
// card leaves the battlefield.
import type { CardRef, Zone } from '@proxytable/shared';
import { cardRef } from './validate.js';

export interface Faced {
  /** What the card shows now. */
  ref: CardRef;
  /** The original face, held while another one is showing. */
  front?: CardRef;
}

export type TransformResult = { refused: string } | { changed: boolean };

/** Applies a `transform` message's `ref` to a card the sender owns, found in `zone`. */
export function transform(card: Faced, zone: Zone, raw: unknown): TransformResult {
  if (zone !== 'battlefield') return { refused: 'Only a card on your battlefield can transform.' };
  if (raw === null) return { changed: restoreFace(card) };
  const face = cardRef(raw);
  if (!face) return { refused: 'Malformed card face.' };
  // Asking for the face already showing changes nothing, so it takes no undo step.
  if (face.name === card.ref.name && face.set === card.ref.set && face.num === card.ref.num) return { changed: false };
  // The original face asked for by name is a return to it, not another face.
  const front = card.front;
  const unprinted = face.set === '' && face.num === '';
  if (front && face.name === front.name && (unprinted || (face.set === front.set && face.num === front.num))) return { changed: restoreFace(card) };
  card.front ??= card.ref;
  card.ref = face;
  return { changed: true };
}

/** Back to the original face; false when it was already showing. */
export function restoreFace(card: Faced): boolean {
  if (!card.front) return false;
  card.ref = card.front;
  delete card.front;
  return true;
}
