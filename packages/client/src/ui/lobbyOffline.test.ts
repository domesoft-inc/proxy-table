// A game against the computer runs in the page, from a part of the app that is fetched when it is
// first wanted. When that part cannot be had, or will not seat the player, the player is told.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { demoIndex } from '../demo/demoCards.js';
import { asElement, FakeElement, type FakeText } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { enterLobby } from './lobby.js';
import { Overrides } from './overrides.js';

vi.mock('../audio/musicPlayer.js', () => ({ playMusic: vi.fn(), mixMusic: vi.fn() }));

class FakeWebSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  send(): void {}
  close(): void {}
}

const index = { ...demoIndex(), listDecks: async () => [], loadDeck: async () => ({}) } as unknown as CardIndex;
let root: FakeElement;
const visible = (el: FakeElement): string => (el.hidden ? '' : el.childNodes.map((n) => (n instanceof FakeElement ? visible(n) : (n as FakeText).data)).join(''));
const byClass = (cls: string) => root.find(cls, (el) => el.className.split(' ').includes(cls));

useFakeDom({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '' });
  root = new FakeElement('div');
  enterLobby({ root: asElement(root), index, overrides: new Overrides(null) });
});

async function playTheComputer(): Promise<void> {
  byClass('name-input').value = 'Ann';
  byClass('name-input').dispatch('input');
  byClass('ptl-versus').click();
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(0);
}

describe('starting a game against the computer', () => {
  it('goes back to the start with the reason when its part of the app cannot be loaded', async () => {
    vi.doMock('../offline/offlineRoom.js', () => {
      throw new Error('the chunk could not be fetched');
    });
    await playTheComputer();
    expect(visible(root)).not.toContain('Creating your room');
    expect(visible(root)).toContain('The game against the computer could not be loaded.');
    vi.doUnmock('../offline/offlineRoom.js');
  });

  it('and with what the room said when it will not seat the player', async () => {
    vi.doMock('../offline/offlineRoom.js', () => ({
      connectOffline: () => {
        throw new Error('That name cannot be used.');
      },
    }));
    await playTheComputer();
    expect(visible(root)).not.toContain('Creating your room');
    expect(visible(root)).toContain('That name cannot be used.');
    vi.doUnmock('../offline/offlineRoom.js');
  });
});
