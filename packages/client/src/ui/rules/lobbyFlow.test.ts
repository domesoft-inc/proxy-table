// The lobby with a rules room over a fake socket: creating the room asks for rules, the waiting room says so,
// and the table appears once the engine's first view is in.
import { DEFAULT_SETTINGS } from '@proxytable/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../../data/cardIndex.js';
import { asElement, FakeElement } from '../../testing/fakeDom.js';
import { seatView } from '../../testing/rulesKit.js';
import { demoIndex } from '../../demo/demoCards.js';
import { lobbyView, makeView, playerSummary, useFakeDom } from '../../testing/tableKit.js';
import { enterLobby } from '../lobby.js';
import { Overrides } from '../overrides.js';

class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  readonly sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {}
  receive(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const index = { ...demoIndex(), listDecks: async () => [], loadDeck: async () => ({}) } as unknown as CardIndex;
const RULES = { ...DEFAULT_SETTINGS, mode: 'rules' as const, absentSeconds: 60, turnTimerSeconds: 0 };

let root: FakeElement;
const socket = (): FakeWebSocket => FakeWebSocket.all.at(-1)!;

useFakeDom({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
beforeEach(() => {
  FakeWebSocket.all = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table' });
  root = new FakeElement('div');
  enterLobby({ root: asElement(root), index, overrides: new Overrides(null) });
});

/** Creates a room from the home screen, as a rules room or a free table. */
async function create(rules: boolean): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  const name = root.find('name', (el) => el.className === 'name-input');
  name.value = 'Ann';
  name.dispatch('input');
  root.button('Create room').click();
  root.find('free box', (el) => el.className === 'manual-mode').checked = !rules;
  root.find('rules box', (el) => el.className === 'rules-mode').checked = rules;
  root.find('form', (el) => el.tagName === 'form').dispatch('submit');
  await vi.advanceTimersByTimeAsync(0);
  socket().onopen?.();
}

describe('a rules room from the lobby', () => {
  it('asks for rules when creating the room, then shows the mode and the table', async () => {
    await create(true);
    expect(socket().sent[0]).toEqual({ t: 'create', name: 'Ann', mode: 'rules' });
    socket().receive({ t: 'seat', seatKey: 'k', seat: 0, room: 'ABCD' });
    socket().receive({ t: 'state', view: lobbyView(RULES) });
    socket().receive({ t: 'rulesSummary', protocol: 1, seats: [{ seat: 0, name: 'Ann', hasDeck: false, cards: 0, full: 0, partly: 0, none: 0 }], overrides: null });
    expect(root.textContent).toContain('This room plays with the rules engine');
    // Started: the table waits for the engine's view.
    const started = makeView({ players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: 'Bob' })], settings: RULES });
    socket().receive({ t: 'state', view: started });
    expect(root.textContent).not.toContain('Turn 2');
    socket().receive({ t: 'rulesView', view: seatView(), v: 5 });
    expect(root.find('bar', (el) => el.className.includes('rules-bar')).textContent).toContain('Turn 2');
  });

  it('asks for a free table otherwise', async () => {
    await create(false);
    expect(socket().sent[0]).toEqual({ t: 'create', name: 'Ann', mode: 'manual' });
  });
});
