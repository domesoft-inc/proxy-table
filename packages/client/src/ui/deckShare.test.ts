// A deck sent by another player: offered, and saved only on a yes.
import { describe, expect, it } from 'vitest';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import type { SharedDeck } from '@proxytable/shared';
import { emitServerMessage } from '../net/serverBus.js';
import { offerSharedDeck, sendDeck, shareTargets } from './deckShare.js';

useFakeDom();

const deck: SharedDeck = { name: 'Zz Deck', format: '', comments: '', entries: [{ name: 'Zz Card', set: 'ZZ', num: '7', count: 3, zone: 'main' }] };

describe('passing decks around a room', () => {
  it('saves what was sent only when asked to', async () => {
    const saved: SharedDeck[] = [];
    const host = document.createElement('div');
    offerSharedDeck('Ann', deck, async (d) => void saved.push(d), host);
    const el = asFake(host);
    expect(el.textContent).toContain('Ann sent you the deck');
    expect(el.textContent).toContain('3 cards');
    expect(saved).toEqual([]);
    el.button('Add to my decks').click();
    await Promise.resolve();
    expect(saved).toEqual([deck]);
  });

  it('sends to another player at the table, not to yourself', () => {
    const sent: unknown[] = [];
    const view = { seat: 0, players: [{ seat: 0, name: 'Me', connected: true }, { seat: 1, name: 'Bea', connected: true }, { seat: 2, name: 'Gone', connected: false }] };
    emitServerMessage({ t: 'state', view } as never, (m) => (sent.push(m), true));
    expect(shareTargets()).toEqual([{ seat: 1, name: 'Bea' }]);
    expect(sendDeck(1, { ...deck, id: 'x', bannerCard: '', tags: [], createdAt: 0, updatedAt: 0 })).toBe(true);
    expect(sent).toEqual([{ t: 'shareDeck', to: 1, deck }]);
  });
});
