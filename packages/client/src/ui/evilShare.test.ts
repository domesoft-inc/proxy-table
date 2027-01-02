// The evil score in the waiting room: told of every player's deck, but only to a server that knows it.
import type { ClientMsg, ServerMsg } from '@proxytable/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { emitServerMessage, leftRoom } from '../net/serverBus.js';
import { indexCard, useFakeDom } from '../testing/tableKit.js';
import { ownDeck, summaryEvil } from './evilShare.js';
import { summarizeDeck, type DeckSelection } from './lobbyModel.js';

useFakeDom();

const cards = [indexCard('Bare Earth', 'Sorcery', '{3}{W}', 'Destroy all lands.'), indexCard('Bear', 'Creature — Bear', '{1}{G}', '')];
const index = { findCard: (ref: { name: string }) => cards.find((c) => c.name === ref.name) };
const deckOf = (...names: string[]): DeckSelection => {
  const summary = summarizeDeck('d.cod', { name: 'D', comments: '', entries: names.map((name) => ({ zone: 'main', count: 1, name, set: '', num: '' })) } as never, index as never);
  return { file: 'd.cod', summary, commanders: [] } as never;
};
let sent: ClientMsg[] = [];
const send = (m: ClientMsg): boolean => (sent.push(m), true);
const room = (extra: object = {}): void => emitServerMessage({ t: 'room', id: 'ABCD', name: 'R', mode: 'manual', spectators: 0, ...extra } as ServerMsg, send);
const join = (t = 'seat'): void => emitServerMessage({ t, room: 'ABCD', seat: 0 } as never, send);
const evils = () => sent.filter((m) => m.t === 'myEvil').map((m) => (m as { score: number | null }).score);

afterEach(async () => {
  await ownDeck(null, index as never);
  sent = [];
});

describe('telling the evil score', () => {
  it('tells the number of each deck chosen, and takes it back with the deck', async () => {
    join();
    room({ evil: [] });
    expect(evils()).toEqual([]);
    await ownDeck(deckOf('Bare Earth', 'Bear'), index as never);
    expect(evils()).toHaveLength(1);
    expect(evils()[0]).toBeGreaterThan(0);
    await ownDeck(deckOf('Bear'), index as never);
    await ownDeck(null, index as never);
    expect(evils().slice(1)).toEqual([0, null]);
  });

  it('is told again on a new connection, and never to an older server or by someone watching', async () => {
    join();
    room();
    await ownDeck(deckOf('Bare Earth'), index as never);
    expect(evils()).toEqual([]);
    join();
    room({ evil: [] });
    join();
    room({ evil: [] });
    expect(evils()).toHaveLength(2);
    join('spectator');
    room({ evil: [] });
    expect(evils()).toHaveLength(2);
  });

  it('tells the next room nothing of the deck of the one that was left', async () => {
    join();
    room({ evil: [] });
    await ownDeck(deckOf('Bare Earth'), index as never);
    expect(evils()).toHaveLength(1);
    leftRoom();
    join();
    room({ evil: [] });
    expect(evils()).toHaveLength(1);
  });

  it('counts a commander for more', () => {
    const { summary } = deckOf('Bare Earth', 'Bear');
    const lead = summary.distinct[0]!.ref;
    expect(summaryEvil(summary, [lead], index as never).score).toBeGreaterThan(summaryEvil(summary, [], index as never).score);
  });
});

describe('a card that is a commander and in the deck too', () => {
  it('counts for more only as often as it leads', () => {
    const { summary } = deckOf('Bare Earth', 'Bare Earth', 'Bare Earth', 'Bear');
    const lead = summary.distinct.find((d) => d.ref.name === 'Bare Earth')!.ref;
    const { worst } = summaryEvil(summary, [lead], index as never);
    expect(worst.map((w) => [w.count, w.commander]).sort()).toEqual([[1, true], [2, false]]);
  });
});
