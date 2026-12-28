// The send popup: several decks to several players at once.
import { describe, expect, it, vi } from 'vitest';
import { emptyDeck, type MyDecks } from '../../data/myDecks.js';
import { emitServerMessage } from '../../net/serverBus.js';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { sendDialog } from './sendDialog.js';

useFakeDom();

describe('sending decks', () => {
  it('sends every ticked deck to every ticked player', async () => {
    vi.useFakeTimers();
    const sent: { to: number; deck: { name: string } }[] = [];
    const players = ['Me', 'Bea', 'Cy'].map((name, seat) => ({ seat, name, connected: true }));
    emitServerMessage({ t: 'state', view: { seat: 0, players } } as never, (m) => (sent.push(m as never), true));
    const deck = (name: string) => ({ ...emptyDeck(name), entries: [{ name: 'Zz Card', set: 'ZZ', num: '1', count: 1, zone: 'main' as const }] });
    const saved = deck('Zz Saved');
    const decks = { list: async () => [saved], load: async () => saved } as unknown as MyDecks;
    const layer = document.createElement('div');
    await sendDialog({ layer, toast: () => {} }, deck('Zz Open'), decks);
    const root = asFake(layer);
    for (const box of root.elements().filter((el) => el.tagName === 'input')) {
      (box as unknown as { checked: boolean }).checked = true;
      box.dispatch('change');
    }
    root.button('Send 2 decks to 2 players').click();
    await vi.runAllTimersAsync();
    expect(sent.map((m) => `${m.deck.name} ${m.to}`)).toEqual(['Zz Open 1', 'Zz Open 2', 'Zz Saved 1', 'Zz Saved 2']);
    vi.useRealTimers();
  });

  it('locks every choice while it runs, and reads nothing more once closed', async () => {
    vi.useFakeTimers();
    const players = ['Me', 'Bea'].map((name, seat) => ({ seat, name, connected: true }));
    emitServerMessage({ t: 'state', view: { seat: 0, players } } as never, () => true);
    const deck = (name: string) => ({ ...emptyDeck(name), entries: [{ name: 'Zz Card', set: 'ZZ', num: '1', count: 1, zone: 'main' as const }] });
    const saved = deck('Zz Saved');
    const load = vi.fn(async () => saved);
    const layer = document.createElement('div');
    await sendDialog({ layer, toast: () => {} }, deck('Zz Open'), { list: async () => [saved], load } as unknown as MyDecks);
    const root = asFake(layer);
    const boxes = root.elements().filter((el) => el.tagName === 'input');
    for (const box of boxes) {
      (box as unknown as { checked: boolean }).checked = true;
      box.dispatch('change');
    }
    root.button('Send 2 decks to 1 player').click();
    const all = root.elements().filter((el) => el.tagName === 'button' && el.textContent === 'All');
    expect(all.map((b) => (b as unknown as { disabled: boolean }).disabled)).toEqual([true, true]);
    root.button('Cancel').click();
    await vi.runAllTimersAsync();
    expect(load).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
