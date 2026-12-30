// Watching from a player's side: choosing whose, their hand when they allow it, and the card they
// point at; and the player's side of it, the permission and the pointing.
import { DEFAULT_SETTINGS } from '@proxytable/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { demoIndex } from '../demo/demoCards.js';
import { setPref } from '../prefs.js';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { rulesPlayer, seatView } from '../testing/rulesKit.js';
import { cardView, makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import './attackControl.js';
import { enterLobby } from './lobby.js';
import { Overrides } from './overrides.js';
import { createWatchShare, setSharing, SHARE_PREF } from './watchShare.js';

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
const ROOM = { id: 'QWER', name: "Bea's room", mode: 'manual' as const, host: 'Bea', seats: [{ name: 'Bea', connected: true }], spectators: 0, started: true, turn: 1, createdAt: 0 };
const socket = (): FakeWebSocket => FakeWebSocket.all.at(-1)!;
let root: FakeElement;
const sessions = new Map<string, string>();

useFakeDom({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
beforeEach(async () => {
  FakeWebSocket.all = [];
  setPref(SHARE_PREF, undefined);
  setPref('watch.allCursors', undefined);
  setPref('watch.autoFollow', undefined);
  // Everything has a size, so that a cursor has somewhere to be.
  vi.spyOn(FakeElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 10, height: 10 } as never);
  sessions.clear();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => sessions.get(k) ?? null, setItem: (k: string, v: string) => void sessions.set(k, v), removeItem: (k: string) => void sessions.delete(k) });
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '' });
  root = new FakeElement('div');
  enterLobby({ root: asElement(root), index, overrides: new Overrides(null) });
  await vi.advanceTimersByTimeAsync(0);
});

const players = [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: 'Bea' })];

async function watch(rules: boolean): Promise<FakeWebSocket> {
  const feed = socket();
  feed.onopen?.();
  feed.receive({ t: 'roomList', rooms: [{ ...ROOM, mode: rules ? 'rules' : 'manual' }], now: 0 });
  root.button('Watch').click();
  await vi.advanceTimersByTimeAsync(0);
  const ws = socket();
  ws.onopen?.();
  ws.receive({ t: 'spectator', room: 'QWER' });
  ws.receive({ t: 'state', view: makeView({ seat: -1, players, settings: { ...DEFAULT_SETTINGS, mode: rules ? 'rules' : 'manual' } }) });
  return ws;
}
const all = (cls: string): FakeElement[] => root.elements().filter((el) => el.classList.contains(cls));
/** What the empty hand strip says (drawn by CSS from this attribute). */
const strip = (): string => root.elements().map((el) => el.dataset.empty ?? '').join(' ');
const choose = (name: string): void => all('pov-choice').find((b) => b.textContent === name)!.click();
const followed = (ws: FakeWebSocket): unknown[] => ws.sent.filter((m) => m.t === 'pov').map((m) => m.seat);
const ghostNames = (): string[] => all('ghost-name').map((el) => el.textContent).sort();
const cursors = (...aims: { seat: number; zone: string; iid?: string; index?: number }[]) => ({ t: 'cursors', cursors: aims.map((aim) => ({ seat: aim.seat, aim: { x: 0.5, y: 0.5, ...aim } })) });
const tick = (label: string): void => {
  const box = root.find(label, (el) => el.tagName === 'label' && el.textContent === label).childNodes[0] as FakeElement;
  box.checked = !box.checked;
  box.dispatch('change');
};

describe('watching from a side', () => {
  it('starts on the first player, follows the one chosen and can show the whole table', async () => {
    const ws = await watch(false);
    expect(all('pov-choice').map((b) => b.textContent)).toEqual(['Whole table', 'Ann', 'Bea']);
    expect(followed(ws)).toEqual([0]);
    choose('Bea');
    expect(followed(ws)).toEqual([0, 1]);
    expect(strip()).toContain('Bea keeps their hand private');
    choose('Whole table');
    expect(followed(ws)).toEqual([0, 1, null]);
    expect(strip()).not.toContain('keeps their hand private');
  });

  it('draws the chosen side without treating it as the watcher\'s own', async () => {
    const ws = await watch(false);
    ws.receive({ t: 'state', view: makeView({ seat: -1, players, turn: { number: 1, activeSeat: 0, phase: 'Main1' } }) });
    const main = all('table')[0]!;
    choose('Whole table');
    expect(main.classList.contains('watching')).toBe(true);
    choose('Ann');
    expect(main.classList.contains('watching')).toBe(false);
    expect(all('pt-attack')).toHaveLength(0);
    expect(root.textContent).not.toContain('Your turn');
    expect(root.textContent).toContain("Ann's turn");
    choose('Whole table');
    expect(main.classList.contains('watching')).toBe(true);
  });

  it('shows the hand that is sent, and lights the card pointed at', async () => {
    const ws = await watch(false);
    choose('Ann');
    const card = cardView('Plains', { iid: 'h1' });
    ws.receive({ t: 'pov', seat: 0, shared: true, hand: [card], objects: [] });
    const shown = root.elements().filter((el) => el.dataset.iid === 'h1');
    expect(shown).toHaveLength(1);
    ws.receive(cursors({ seat: 0, zone: 'hand', iid: 'h1', index: 0 }));
    expect(shown[0]!.classList.contains('pov-point')).toBe(true);
    expect(ghostNames()).toEqual(['Ann']);
    ws.receive({ t: 'cursors', cursors: [] });
    expect(all('pov-point')).toHaveLength(0);
    expect(ghostNames()).toEqual([]);
  });

  it('starts on the first player even when a computer player\'s hand is open: that side has the mouse and menus', async () => {
    const feed = socket();
    feed.onopen?.();
    feed.receive({ t: 'roomList', rooms: [{ ...ROOM }], now: 0 });
    root.button('Watch').click();
    await vi.advanceTimersByTimeAsync(0);
    const ws = socket();
    ws.onopen?.();
    ws.receive({ t: 'spectator', room: 'QWER' });
    ws.receive({ t: 'room', id: 'QWER', name: "Bea's room", mode: 'manual', spectators: 1, bots: [{ seat: 1, level: 'steady', quiet: false, open: true }] });
    ws.receive({ t: 'state', view: makeView({ seat: -1, players }) });
    expect(followed(ws)).toEqual([0]);
  });

  it('drops its own enlarged card while the player has a menu open, so the menu is not covered', async () => {
    const ws = await watch(false);
    choose('Ann');
    ws.receive({ t: 'pov', seat: 0, shared: true, hand: [cardView('Plains', { iid: 'h1' })], objects: [] });
    ws.receive(cursors({ seat: 0, zone: 'hand', iid: 'h1', index: 0 }));
    expect(all('ghost-preview')[0]!.hidden).toBe(false);
    ws.receive({ t: 'mirror', seat: 0, panels: [{ x: 0, y: 0, w: 0.2, h: 0.2, node: { t: 'div', c: 'menu' } }] });
    expect(all('ghost-preview')[0]!.hidden).toBe(true);
    ws.receive({ t: 'mirror', seat: 0, panels: [{ x: 0, y: 0, w: 0.2, h: 0.2, node: { t: 'div', c: 'rail-tabs' } }] });
    expect(all('ghost-preview')[0]!.hidden).toBe(false);
  });

  it('shows only the followed player\'s cursor until every cursor is asked for', async () => {
    const ws = await watch(false);
    choose('Whole table');
    ws.receive(cursors({ seat: 0, zone: 'library' }, { seat: 1, zone: 'library' }));
    expect(ghostNames()).toEqual([]);
    choose('Bea');
    expect(ghostNames()).toEqual(['Bea']);
    tick('Show all player cursors');
    expect(ghostNames()).toEqual(['Ann', 'Bea']);
    choose('Whole table');
    expect(ghostNames()).toEqual(['Ann', 'Bea']);
    tick('Show all player cursors');
    expect(ghostNames()).toEqual([]);
  });

  it('leaves a knocked-out player\'s own cursor out of all the cursors', async () => {
    // Bea has a seat of their own, and is then knocked out.
    const feed = socket();
    feed.onopen?.();
    feed.receive({ t: 'roomList', rooms: [{ ...ROOM, mode: 'rules', started: false, seats: [{ name: 'Ann', connected: true }] }], now: 0 });
    const name = root.find('name', (el) => el.className === 'name-input');
    name.value = 'Bea';
    name.dispatch('input');
    root.button('Join').click();
    await vi.advanceTimersByTimeAsync(0);
    const ws = socket();
    ws.onopen?.();
    ws.receive({ t: 'seat', seatKey: 'k', seat: 1, room: 'QWER' });
    ws.receive({ t: 'state', view: makeView({ seat: 1, players, settings: { ...DEFAULT_SETTINGS, mode: 'rules' } }) });
    ws.receive({ t: 'rulesView', view: seatView({ viewer: 1, players: [rulesPlayer(0), rulesPlayer(1, { status: 'lost' })] }), v: 1 });
    tick('Show all player cursors');
    ws.receive(cursors({ seat: 0, zone: 'library' }, { seat: 1, zone: 'library' }));
    expect(ghostNames()).toEqual(['Ann']);
  });

  it('draws a player across the table as a dot, and no other', async () => {
    const ws = await watch(false);
    tick('Show all player cursors');
    choose('Ann');
    ws.receive(cursors({ seat: 0, zone: 'library' }, { seat: 1, zone: 'library' }));
    const across = (): string[] => all('ghost-cursor').filter((g) => g.classList.contains('across')).map((g) => g.textContent);
    expect(across()).toEqual(['Bea']);
    choose('Bea');
    expect(across()).toEqual(['Ann']);
    // Over the whole table nobody has a side of their own.
    choose('Whole table');
    expect(across()).toEqual([]);
  });

  it('switches side when a player\'s name is clicked', async () => {
    const ws = await watch(false);
    const names = (): FakeElement[] => root.elements().filter((el) => el.classList.contains('pick-seat') && el.textContent.includes('Bea'));
    names()[0]!.click();
    expect(followed(ws)).toEqual([0, 1]);
  });

  it('follows the active turn when asked, a picked player holding until the next one', async () => {
    const ws = await watch(false);
    const turn = (number: number, activeSeat: number): void => ws.receive({ t: 'state', view: makeView({ seat: -1, players, turn: { number, activeSeat, phase: 'Main1' } }) });
    turn(1, 1);
    expect(followed(ws)).toEqual([0]);
    tick('Auto-follow active turn');
    expect(followed(ws)).toEqual([0, 1]);
    turn(2, 0);
    expect(followed(ws)).toEqual([0, 1, 0]);
    choose('Bea');
    turn(2, 0);
    expect(followed(ws)).toEqual([0, 1, 0, 1]);
    turn(3, 1);
    turn(4, 0);
    expect(followed(ws)).toEqual([0, 1, 0, 1, 0]);
  });

  it('leaves a watcher nothing to work the table with', async () => {
    const ws = await watch(false);
    ws.receive({ t: 'state', view: makeView({ seat: -1, players: [playerSummary(0, { battlefield: [cardView('Plains', { iid: 'b1' })] }, { name: 'Ann' }), players[1]!] }) });
    choose('Ann');
    const card = root.find('the card', (el) => el.dataset.iid === 'b1');
    expect(card.draggable).toBe(false);
    card.click();
    card.dispatch('contextmenu');
    all('library')[0]!.click({ clientX: 0, clientY: 0 });
    expect(ws.sent.filter((m) => !['join', 'pov', 'playmat', 'back'].includes(m.t as string))).toEqual([]);
    expect((document.body as unknown as FakeElement).elements().filter((el) => el.classList.contains('menu'))).toEqual([]);
  });

  it('comes back to the same room and side after a reload', async () => {
    await watch(false);
    choose('Bea');
    root = new FakeElement('div');
    enterLobby({ root: asElement(root), index, overrides: new Overrides(null) });
    await vi.advanceTimersByTimeAsync(0);
    const ws = socket();
    ws.onopen?.();
    expect(ws.sent[0]).toMatchObject({ t: 'join', room: 'QWER', spectate: true });
    ws.receive({ t: 'spectator', room: 'QWER' });
    ws.receive({ t: 'state', view: makeView({ seat: -1, players }) });
    expect(followed(ws)).toEqual([1]);
  });


  it('places the mirrored windows again when the watcher resizes, with nothing new from the server', async () => {
    const resized: (() => void)[] = [];
    Object.assign(window, { addEventListener: (type: string, heard: () => void) => void (type === 'resize' && resized.push(heard)), removeEventListener: () => {} });
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    const ws = await watch(false);
    choose('Ann');
    ws.receive({ t: 'mirror', seat: 0, panels: [{ x: 0, y: 0, w: 0.5, h: 0.5, vw: 1280, vh: 800, node: { g: 'div', c: 'menu' } }] });
    const window_ = (): FakeElement => all('mirror-layer')[0]!.childNodes[0] as FakeElement;
    expect(window_().style['transform']).toBe('scale(1)');
    vi.stubGlobal('innerWidth', 640);
    vi.stubGlobal('innerHeight', 400);
    for (const heard of resized) heard();
    expect(window_().style['transform']).toBe('scale(0.5)');
  });

  it('turns a card preview upward when the cursor is low on the screen', async () => {
    vi.stubGlobal('innerHeight', 200);
    vi.spyOn(FakeElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 150, width: 10, height: 10 } as never);
    const ws = await watch(false);
    choose('Ann');
    ws.receive(cursors({ seat: 0, zone: 'library' }));
    expect(all('ghost-cursor')[0]!.classList.contains('near-bottom')).toBe(true);
  });

  it('starts a rules game on the first player\'s side', async () => {
    const ws = await watch(true);
    ws.receive({ t: 'rulesView', view: seatView({ viewer: null }), v: 1 });
    expect(followed(ws)).toEqual([0]);
    choose('Bea');
    expect(followed(ws)).toEqual([0, 1]);
  });
});

describe('being watched', () => {
  const sent: unknown[] = [];
  const send = (m: unknown): boolean => (sent.push(m), true);
  const room = (spectators: number) => ({ t: 'room' as const, id: 'QWER', name: 'x', mode: 'manual' as const, spectators });
  beforeEach(() => {
    sent.length = 0;
    setPref(SHARE_PREF, undefined);
  });

  it('lets watchers see the hand unless the player unticks it', () => {
    const share = createWatchShare();
    share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0, room: 'QWER' }, send);
    expect(sent).toEqual([{ t: 'share', on: true }]);
    setSharing(false);
    expect(sent.at(-1)).toEqual({ t: 'share', on: false });
    setSharing(true);
    expect(sent.at(-1)).toEqual({ t: 'share', on: true });
    share.destroy();
  });

  it('stays unticked in the next room, until ticked again', () => {
    const share = createWatchShare();
    const sit = (id: string): unknown => {
      share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0, room: id }, send);
      return sent.at(-1);
    };
    sit('QWER');
    setSharing(false);
    expect(sit('QWER')).toEqual({ t: 'share', on: false });
    expect(sit('ASDF')).toEqual({ t: 'share', on: false });
    setSharing(true);
    expect(sit('ZXCV')).toEqual({ t: 'share', on: true });
    share.destroy();
  });

  it('stops sharing when another window has unticked it', () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) });
    const shown: boolean[] = [];
    const share = createWatchShare(Date.now, (seen) => void (shown.at(-1) === seen || shown.push(seen)));
    share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0, room: 'QWER' }, send);
    share.onServerMessage(room(1), send);
    setSharing(true);
    expect([sent.at(-1), shown.at(-1)]).toEqual([{ t: 'share', on: true }, true]);
    // The other window writes the one saved setting; this one is not told.
    for (const key of saved.keys()) saved.set(key, 'false');
    share.onServerMessage(room(1), send);
    // The line is gone from the hand only because the server was told to stop.
    expect([sent.at(-1), shown.at(-1)]).toEqual([{ t: 'share', on: false }, false]);
    share.destroy();
  });

  it('counts a player who is out of the game and may follow, who is no spectator', () => {
    const share = createWatchShare();
    share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0, room: 'QWER' }, send);
    share.onServerMessage(room(0), send);
    expect(share.watched()).toBe(false);
    share.onServerMessage({ ...room(0), watching: 1 }, send);
    expect(share.watched()).toBe(true);
    // Back in the game: nobody follows any more. A spectator alone counts too.
    share.onServerMessage(room(0), send);
    expect(share.watched()).toBe(false);
    share.onServerMessage(room(1), send);
    expect(share.watched()).toBe(true);
    share.destroy();
  });

  it('goes on saying the hand is seen while the server could not be told to stop', () => {
    const shown: boolean[] = [];
    let open = true;
    const line = (m: unknown): boolean => open && send(m);
    const share = createWatchShare(Date.now, (seen) => void (shown.at(-1) === seen || shown.push(seen)));
    share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0, room: 'QWER' }, line);
    share.onServerMessage(room(1), line);
    setSharing(true);
    open = false;
    setSharing(false);
    expect([sent.at(-1), shown.at(-1)]).toEqual([{ t: 'share', on: true }, true]);
    open = true;
    share.onServerMessage(room(1), line);
    expect([sent.at(-1), shown.at(-1)]).toEqual([{ t: 'share', on: false }, false]);
    share.destroy();
  });

  it('says on the hand that watchers can see it, only while it is shared and somebody watches', () => {
    const shown: boolean[] = [];
    const share = createWatchShare(Date.now, (seen) => void (shown.at(-1) === seen || shown.push(seen)));
    share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0, room: 'QWER' }, send);
    expect(shown).toEqual([false]);
    share.onServerMessage(room(1), send);
    expect(shown).toEqual([false, true]);
    setSharing(false);
    setSharing(true);
    share.onServerMessage(room(0), send);
    share.onServerMessage(room(2), send);
    setSharing(false);
    expect(shown).toEqual([false, true, false, true, false, true, false]);
    share.destroy();
  });

  it('points only while somebody watches, and not too often', async () => {
    const share = createWatchShare(() => Date.now());
    share.onServerMessage({ t: 'seat', seatKey: 'k', seat: 0 }, send);
    const aim = (iid: string) => ({ seat: 0, zone: 'battlefield' as const, iid, x: 0, y: 0 });
    share.point(aim('a'));
    expect(sent.filter((m) => (m as { t: string }).t === 'point')).toEqual([]);
    share.onServerMessage(room(1), send);
    share.point(aim('a'));
    share.point(aim('b'));
    share.point(aim('c'));
    await vi.advanceTimersByTimeAsync(500);
    share.point(aim('c'));
    await vi.advanceTimersByTimeAsync(500);
    expect(sent.filter((m) => (m as { t: string }).t === 'point')).toEqual([{ t: 'point', aim: aim('a') }, { t: 'point', aim: aim('c') }]);
    share.destroy();
  });
});
