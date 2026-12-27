// When a rules game is decided, everyone is taken back to the main menu: at a press, or by itself
// unless they say they are staying. Until then the table is there to put a wrong verdict right.
import { DEFAULT_SETTINGS } from '@proxytable/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { demoIndex } from '../demo/demoCards.js';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { seatView } from '../testing/rulesKit.js';
import { makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import { enterLobby } from './lobby.js';
import { Overrides } from './overrides.js';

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
  closed = false;
  close(): void {
    this.closed = true;
  }
  receive(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const index = { ...demoIndex(), listDecks: async () => [], loadDeck: async () => ({}) } as unknown as CardIndex;
const RULES = { ...DEFAULT_SETTINGS, mode: 'rules' as const, absentSeconds: 60, turnTimerSeconds: 0 };
const WON = { winners: [0], draw: false };

let root: FakeElement;
/** Stands in for pressing Continue on the rewards screen. */
let continued: () => void = () => {};
const progression = { storeLocked: () => false, card: () => document.createElement('div'), deck: () => {}, paid: (_r: unknown, done: () => void) => void (continued = done), onChange: () => {} };
const socket = (): FakeWebSocket => FakeWebSocket.all.at(-1)!;
const body = (): FakeElement => document.body as unknown as FakeElement;
const banner = (): FakeElement | undefined => body().elements().find((el) => el.classList.contains('pt-over'));
const atMenu = (): boolean => root.elements().some((el) => el.tagName === 'button' && el.textContent === 'Create room');

useFakeDom({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
beforeEach(async () => {
  FakeWebSocket.all = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '' });
  root = new FakeElement('div');
  enterLobby({ root: asElement(root), index, overrides: new Overrides(null), progression });
  await vi.advanceTimersByTimeAsync(0);
  const name = root.find('name', (el) => el.className === 'name-input');
  name.value = 'Ann';
  name.dispatch('input');
  root.button('Create room').click();
  root.find('form', (el) => el.tagName === 'form').dispatch('submit');
  await vi.advanceTimersByTimeAsync(0);
  socket().onopen?.();
  socket().receive({ t: 'seat', seatKey: 'k', seat: 0, room: 'ABCD' });
  socket().receive({ t: 'state', view: makeView({ players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: 'Bob' })], settings: RULES }) });
  socket().receive({ t: 'rulesView', view: seatView(), v: 5 });
});

const decide = (): void => socket().receive({ t: 'rulesView', view: seatView({ v: 6, result: WON }), v: 6 });

describe('the end of a rules game', () => {
  it('offers the way back to the main menu, and takes it at a press', () => {
    expect(banner()).toBeUndefined();
    const game = socket();
    decide();
    banner()!.button('Back to the main menu').click();
    expect(atMenu()).toBe(true);
    expect(banner()).toBeUndefined();
    // Not "leave", which in a rules game means conceding: the connection is simply closed.
    expect(game.closed).toBe(true);
  });

  it('stays at the table when the rewards screen is closed: the bar is the way out', () => {
    const game = socket();
    decide();
    socket().receive({ t: 'gameResult', gameId: 'g1' });
    expect(atMenu()).toBe(false);
    continued();
    expect(atMenu()).toBe(false);
    expect(game.closed).toBe(false);
    expect(banner()).toBeDefined();
  });

  it('does not count down behind the rewards screen', async () => {
    decide();
    await vi.advanceTimersByTimeAsync(10_000);
    const rewards = new FakeElement('div');
    rewards.className = 'sb-over';
    body().append(rewards);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(atMenu()).toBe(false);
    rewards.remove();
    // The minute goes on from where it was: there is time left to look at the table.
    await vi.advanceTimersByTimeAsync(49_000);
    expect(atMenu()).toBe(false);
    expect(banner()!.textContent).toContain('1 s');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(atMenu()).toBe(true);
  });

  it('stays for as long as the player likes once they say so, with the way out still there', async () => {
    decide();
    banner()!.button('Stay at the table').click();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(atMenu()).toBe(false);
    expect(banner()!.textContent).not.toContain(' s');
    banner()!.button('Back to the main menu').click();
    expect(atMenu()).toBe(true);
  });

  it('takes everyone back after a minute by itself', async () => {
    decide();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(atMenu()).toBe(false);
    expect(banner()!.textContent).toContain('1 s');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(atMenu()).toBe(true);
    expect(banner()).toBeUndefined();
  });

  it('stays at the table when the result is taken back with a fix', async () => {
    decide();
    socket().receive({ t: 'rulesView', view: seatView({ v: 7 }), v: 7 });
    expect(banner()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(atMenu()).toBe(false);
  });
});
