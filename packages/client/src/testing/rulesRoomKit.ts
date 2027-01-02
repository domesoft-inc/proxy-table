// Test support for rules rooms: a room run in the page (demo/localRulesRoom.ts) with real room
// clients and controllers for each seat, decks of the invented demo cards, and the table drawn on
// the fake DOM. Not imported by app code.
import type { PlayerView } from '@proxytable/shared';
import type { SeatView } from '@proxytable/rules';
import { demoIndex } from '../demo/demoCards.js';
import { LocalRulesRoom, seededRng } from '../demo/localRulesRoom.js';
import { defaultMove, fixtureDeck } from '../demo/rulesDemo.js';
import { deckCardData } from '../net/rulesCards.js';
import type { ClientOut } from '../net/rulesTypes.js';
import { createRoomClient, type RoomClient } from '../net/roomClient.js';
import { Overrides } from '../ui/overrides.js';
import { adaptView, deckRefs } from '../ui/rules/adapter.js';
import { RulesController } from '../ui/rules/controller.js';
import { loadTokenReader } from '../ui/rules/tokenText.js';
import { disposeTable, renderTable } from '../ui/table.js';
import { asElement, FakeElement } from './fakeDom.js';
import { flush, recordSends } from './rulesKit.js';

export { fixtureDeck };

export const NAMES = ['Ann', 'Bob', 'Cat', 'Dan'];

export interface Seat {
  seat: number;
  client: RoomClient;
  rules: RulesController;
  conn: ReturnType<LocalRulesRoom['connect']>;
  /** Every message this seat's client sent, oldest first. */
  sent: ClientOut[];
}

/** n seated players in a rules room, each with a fixture deck sent (card data first). */
export async function rulesWorld(n = 2, seed = 7) {
  // As in the app by the time anyone makes a token.
  await loadTokenReader();
  const index = demoIndex();
  const room = new LocalRulesRoom({ rng: seededRng(seed) });
  const seats: Seat[] = [];
  for (let i = 0; i < n; i++) {
    const conn = room.connect(NAMES[i]!);
    const sent = recordSends(conn);
    const client = createRoomClient(conn, fixtureDeck(i), undefined, { cardData: (d) => deckCardData(d, index).cards });
    const rules = new RulesController(client, { card: (name) => index.byName.get(name) });
    seats.push({ seat: i, client, rules, conn, sent });
    await flush();
  }
  await flush();
  const start = async (): Promise<void> => {
    seats[0]!.client.send({ t: 'start' });
    await flush();
  };
  const view = (seat: number): SeatView => seats[seat]!.client.rules.view!;
  /** The seat the game waits on first. */
  const waited = (): number => view(0).waiting[0]!.seat;
  /** Plays every seat's default move until cond holds for seat 0's view. */
  const playUntil = async (cond: (v: SeatView) => boolean, max = 400): Promise<void> => {
    for (let i = 0; i < max; i++) {
      if (cond(view(0))) return;
      const s = waited();
      const move = defaultMove(view(s));
      if (!move) throw new Error('seat ' + s + ' has nothing to do');
      seats[s]!.rules.act(move);
      await flush();
    }
    throw new Error('not reached in ' + max + ' moves');
  };
  return { room, seats, index, start, view, waited, playUntil, defaultMove };
}

/** The table of one seat drawn on the fake DOM, redrawn whenever its room client changes. */
export function mountRulesTable(world: Awaited<ReturnType<typeof rulesWorld>>, seat: number) {
  const s = world.seats[seat]!;
  const root = new FakeElement('div');
  const draw = (): void => {
    const room = s.client.view as PlayerView;
    const sv = s.client.rules.view;
    if (!room || !sv) return;
    const shown = adaptView(room, sv, { refs: deckRefs(sv.viewer, fixtureDeck(seat).cards), tax: s.rules.tax, commanderSeats: s.rules.commanderSeats });
    renderTable(shown, { index: world.index, overrides: new Overrides(null), root: asElement(root), images: async () => null, send: (m) => void s.client.send(m), rules: s.rules });
  };
  const off = s.client.onChange(draw);
  draw();
  return {
    root,
    draw,
    close(): void {
      off();
      disposeTable(asElement(root));
    },
  };
}
