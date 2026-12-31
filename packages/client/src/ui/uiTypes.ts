// What every part of the table UI gets from the table: the current view and the shared services.
import type { CardView, ClientMsg, PlayerView, PublicZone, Zone } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import type { ImageCache } from './cardFace.js';
import type { CastInfo } from './castable.js';
import type { Overrides } from './overrides.js';
import type { RulesController } from './rules/controller.js';

/** Where a card is shown; the same card can be shown in two places (a pile top and its viewer). */
export type Slot = 'main' | 'pile' | 'viewer' | 'look' | 'reveal' | 'opp' | 'pick';

export interface Pov {
  name: string;
  /** They let watchers see their hand. */
  shared: boolean;
}

export interface Ui {
  readonly view: PlayerView;
  readonly index: CardIndex;
  readonly overrides: Overrides;
  readonly images: ImageCache;
  /** Verdicts for the viewer's hand and command zone cards. */
  readonly casts: Map<string, CastInfo>;
  /** The rules game, in a room played with the rules engine; undefined at a manual table. */
  readonly rules?: RulesController | undefined;
  /** Watching from a player's side. */
  readonly pov?: Pov | undefined;
  /** Watching the room without a seat: nothing on the table can be worked. */
  readonly spectating?: boolean | undefined;
  /** A watcher looks from this player's side (a click on their name). */
  readonly pickSeat?: ((seat: number) => void) | undefined;
  send(msg: ClientMsg): void;
  /** A card element for this card in this place, reused across renders. */
  card(slot: Slot, card: CardView, zone: Zone, opts?: { small?: boolean }): HTMLElement;
  showDetails(card: CardView, zone: Zone): void;
  openPile(seat: number, zone: PublicZone): void;
  openTokenPicker(): void;
  /** Opens the mana source editor for a card name (from the card's menu). */
  editSource(name: string): void;
  clearSource(name: string): void;
  /** Draw the table again from the last view (after a local change such as an override). */
  rerender(): void;
}
