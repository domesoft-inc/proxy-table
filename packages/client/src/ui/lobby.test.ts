// The lobby's screen changes: the room list, creating, joining and watching a room, a refusal, a lost
// seat, leaving and coming back. The server is a fake socket: the first one is the room list's, the
// next the room's.
import { APP_VERSION, type RoomSummary, type ServerMsg } from '@proxytable/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { asElement, asFake, FakeElement, type FakeText } from '../testing/fakeDom.js';
import { lobbyView, makeView, playerSummary, SOLDIERS, useFakeDom } from '../testing/tableKit.js';
import { demoIndex } from '../demo/demoCards.js';
import { roomOf, rulesPlayer, seatView } from '../testing/rulesKit.js';
import { enterLobby, type Lobby } from './lobby.js';
import { songFor } from '../audio/songList.js';
import { playMusic } from '../audio/musicPlayer.js';
import { Overrides } from './overrides.js';

vi.mock('../audio/musicPlayer.js', () => ({ playMusic: vi.fn(), mixMusic: vi.fn() }));
const music = (): unknown => vi.mocked(playMusic).mock.lastCall?.[0];

class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  readonly sent: Record<string, unknown>[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.closed = true;
  }
  receive(msg: ServerMsg | { t: 'spectator'; room: string }): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const index = { ...demoIndex(), listDecks: async () => [], loadDeck: async () => ({}) } as unknown as CardIndex;

let root: FakeElement;
let lobby: Lobby;
let editorOpened = 0;
const socket = (): FakeWebSocket => FakeWebSocket.all.at(-1)!;
/** What a player can read: text under a hidden element is left out. */
const visible = (el: FakeElement): string => (el.hidden ? '' : el.childNodes.map((n) => (n instanceof FakeElement ? visible(n) : (n as FakeText).data)).join(''));
const text = (): string => visible(root);
const byClass = (cls: string) => root.find(cls, (el) => el.className === cls);
const row = (id: string) => root.find(`row ${id}`, (el) => el.tagName === 'li' && el.dataset.room === id);
/** The seat plates shown, as "name [tags]". */
const plates = (): string[] =>
  root
    .elements()
    .filter((el) => el.tagName === 'li' && el.className.includes('ptl-plate') && !el.className.includes('open'))
    .map((li) => {
      const name = li.find('name', (el) => el.className === 'seat-name').textContent;
      const tags = li.elements().filter((el) => el.className.startsWith('ptl-tag')).map((el) => el.textContent);
      return [name, ...tags].join(' ');
    });

const ROOM: RoomSummary = { id: 'QWER', name: "Bea's room", mode: 'manual', host: 'Bea', seats: [{ name: 'Bea', connected: true }], spectators: 0, started: false, createdAt: 0 };

useFakeDom({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
beforeEach(() => {
  FakeWebSocket.all = [];
  editorOpened = 0;
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '' });
  root = new FakeElement('div');
  lobby = enterLobby({ root: asElement(root), index, overrides: new Overrides(null) });
});

/** The room list's socket opens and the server sends this list. */
function listRooms(rooms: RoomSummary[], feed = socket()): FakeWebSocket {
  if (feed.sent.length === 0) feed.onopen?.();
  feed.receive({ t: 'roomList', rooms, now: Date.now() });
  return feed;
}
function typeName(name = 'Ann'): void {
  byClass('name-input').value = name;
  byClass('name-input').dispatch('input');
}
/** Presses Create room and confirms the window. */
async function createRoom(): Promise<FakeWebSocket> {
  typeName();
  root.button('Create room').click();
  root.find('create form', (el) => el.tagName === 'form').dispatch('submit');
  await vi.advanceTimersByTimeAsync(0);
  socket().onopen?.();
  return socket();
}
/** Creates a room, and has the server seat the player in room QWER with `key`. */
async function seated(key = 'key-1'): Promise<FakeWebSocket> {
  const ws = await createRoom();
  ws.receive({ t: 'seat', seatKey: key, seat: 0, room: 'QWER' });
  ws.receive({ t: 'room', id: 'QWER', name: "Ann's room", mode: 'manual', spectators: 0 });
  ws.receive({ t: 'state', view: lobbyView() });
  return ws;
}
/** The connection drops and comes back; the server answers with `key`. */
async function reconnect(key: string): Promise<void> {
  socket().onclose?.({ code: 1006 });
  await vi.advanceTimersByTimeAsync(500);
  socket().onopen?.();
  expect(socket().sent[0]).toEqual({ t: 'join', room: 'QWER', name: 'Ann', create: false, seatKey: 'key-1' });
  socket().receive({ t: 'seat', seatKey: key, seat: 0, room: 'QWER' });
  socket().receive({ t: 'state', view: lobbyView() });
}

describe('a game server of another version', () => {
  const text = (el: FakeElement): string => (el.hidden ? '' : el.childNodes.map((n) => (n instanceof FakeElement ? text(n) : (n as FakeText).data)).join(''));
  it.each([
    ['one that does not say', undefined, true],
    ['an older one', '0.1.3', true],
    ['the same', APP_VERSION, false],
    ['a newer one', '99.0.0', false],
  ])('%s: the player is told when what is new may be missing', async (_name, version, told) => {
    const ws = await createRoom();
    ws.receive({ t: 'seat', seatKey: 'key-1', seat: 0, room: 'QWER' });
    ws.receive({ t: 'room', ...(version ? { version } : {}), id: 'QWER', name: "Ann's room", mode: 'rules', spectators: 0 });
    ws.receive({ t: 'state', view: lobbyView() });
    expect(text(root).includes('hosted on an older version')).toBe(told);
  });
});

describe('the desktop app, which nobody serves', () => {
  const desktopLobby = (saved?: string, hosts: string[] = []) => {
    FakeWebSocket.all = [];
    const kept = new Map<string, string>(saved ? [['proxytable:server', saved]] : []);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    vi.stubGlobal('location', { protocol: 'http:', host: 'tauri.localhost', origin: 'http://tauri.localhost', hostname: 'tauri.localhost', search: '' });
    root = new FakeElement('div');
    lobby = enterLobby({ root: asElement(root), index, overrides: new Overrides(null), desktop: true, hosts: () => hosts });
    return kept;
  };
  const serverBox = () => root.find('server box', (el) => el.id === 'ptl-server');
  const submit = () => root.find('server form', (el) => el.className.includes('ptl-server-card')).dispatch('submit', { preventDefault: () => {} });

  it('asks where the game server is before opening any connection, and remembers the answer', () => {
    const kept = desktopLobby();
    expect(text()).toContain('Game server');
    expect(FakeWebSocket.all).toHaveLength(0);
    serverBox().value = 'not an address';
    submit();
    expect(text()).toContain('That does not look like an address');
    expect(FakeWebSocket.all).toHaveLength(0);
    serverBox().value = 'host.example.ts.net';
    submit();
    expect(socket().url).toBe('wss://host.example.ts.net/ws');
    expect(kept.get('proxytable:server')).toBe('host.example.ts.net');
  });

  const answer = (ws: FakeWebSocket): void => {
    ws.onopen?.();
    ws.receive({ t: 'roomList', rooms: [], now: 0 });
  };

  it('uses the first of the group\'s hosts that answers, whichever answers soonest', async () => {
    desktopLobby(undefined, ['one.example.ts.net', 'two.example.ts.net', 'three.example.ts.net']);
    expect(text()).toContain('Looking for a host');
    const [one, two, three] = FakeWebSocket.all;
    expect([one!.url, two!.url, three!.url]).toEqual(['wss://one.example.ts.net/ws', 'wss://two.example.ts.net/ws', 'wss://three.example.ts.net/ws']);
    answer(three!);
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toContain('Looking for a host');
    one!.onclose?.({ code: 1006 });
    answer(two!);
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toContain('Playing on two.example.ts.net.');
    // The room list is then that server's, on a connection of its own.
    expect(socket().url).toBe('wss://two.example.ts.net/ws');
    expect(FakeWebSocket.all).toHaveLength(4);
  });

  it('says so when no host is online, and "Look again" cannot be pressed over and over', async () => {
    desktopLobby(undefined, ['one.example.ts.net']);
    await vi.advanceTimersByTimeAsync(4000); // nothing answered in time
    expect(text()).toContain('No host is online right now.');
    expect(FakeWebSocket.all).toHaveLength(1);
    expect(root.button('Look again').disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    root.button('Look again').click();
    expect(text()).toContain('Looking for a host');
    expect(FakeWebSocket.all).toHaveLength(2);
    expect(root.button('Look again').disabled).toBe(true);
    answer(socket());
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toContain('Playing on one.example.ts.net.');
  });

  describe('reloaded while in a room', () => {
    const HOST = 'one.example.ts.net';
    /** The window's own memory, which a reload keeps, and the app started again with it. */
    const reloaded = (memory: Record<string, unknown>) => {
      const kept = new Map(Object.entries(memory).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
      vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
      desktopLobby(undefined, [HOST]);
      return kept;
    };
    const seat = { 'proxytable:session': { room: 'QWER', name: 'Ann', deckFile: null, commanders: [] }, 'proxytable:seat:QWER': 'key-1' };

    it('looks for the host first, then goes back to the seat', async () => {
      reloaded(seat);
      expect(text()).toContain('Returning to your room…');
      answer(socket());
      await vi.advanceTimersByTimeAsync(0);
      expect(socket().url).toBe(`wss://${HOST}/ws`);
      socket().onopen?.();
      expect(socket().sent).toEqual([{ t: 'join', room: 'QWER', name: 'Ann', create: false, seatKey: 'key-1' }]);
      expect(text()).not.toContain('There is no game server');
    });

    it('goes back to watching the same way', async () => {
      reloaded({ 'proxytable:watch': { room: 'QWER' } });
      answer(socket());
      await vi.advanceTimersByTimeAsync(0);
      socket().onopen?.();
      expect(socket().sent).toEqual([{ t: 'join', room: 'QWER', name: '', spectate: true }]);
    });

    it('ends on the home screen when no host answers, and the room is still remembered', async () => {
      const kept = reloaded(seat);
      await vi.advanceTimersByTimeAsync(4000);
      expect(text()).toContain('There is no game server to play on yet.');
      expect(text()).toContain('No host is online right now.');
      expect(kept.has('proxytable:session')).toBe(true);
    });

    it('looks again when the list of hosts changes meanwhile', async () => {
      reloaded(seat);
      const first = socket();
      lobby.findServer();
      expect(FakeWebSocket.all).toHaveLength(2);
      answer(first); // the older search no longer counts
      await vi.advanceTimersByTimeAsync(0);
      expect(text()).toContain('Returning to your room…');
      answer(socket());
      await vi.advanceTimersByTimeAsync(0);
      socket().onopen?.();
      expect(socket().sent[0]).toMatchObject({ t: 'join', room: 'QWER' });
      expect(FakeWebSocket.all).toHaveLength(3);
    });
  });

  it('goes straight to the remembered server next time, and a browser is never asked', () => {
    desktopLobby('192.168.1.20:8787');
    expect(socket().url).toBe('ws://192.168.1.20:8787/ws');
    expect(serverBox().value).toBe('192.168.1.20:8787');
  });
});

describe('the home screen', () => {
  it('starts on the room list, asking the server for the rooms; there is no room code anywhere', () => {
    expect(text()).toContain('Your name');
    expect(root.button('Create room').disabled).toBe(true);
    expect(text()).not.toMatch(/room code/i);
    expect(FakeWebSocket.all).toHaveLength(1);
    expect(socket().url).toBe('ws://table:8787/ws');
    socket().onopen?.();
    expect(socket().sent).toEqual([{ t: 'rooms' }]);
    listRooms([]);
    expect(text()).toContain('No rooms yet. Create one.');
  });

  it('shows the rooms the server lists and follows every change, on the one socket', () => {
    const feed = listRooms([ROOM]);
    expect(visible(row('QWER'))).toContain("Bea's roomFree tableWaiting to startHost: Bea1 of 4 players");
    listRooms([{ ...ROOM, seats: [...ROOM.seats, { name: 'Cy', connected: true }], spectators: 1 }, { ...ROOM, id: 'ZXCV', name: 'Rules night', mode: 'rules' }], feed);
    expect(visible(row('QWER'))).toContain('2 of 4 playersBeaCy1 watching');
    expect(visible(row('ZXCV'))).toContain('Rules nightRules table');
    listRooms([], feed);
    expect(text()).toContain('No rooms yet. Create one.');
    expect(FakeWebSocket.all).toHaveLength(1);
    expect(feed.sent).toEqual([{ t: 'rooms' }]);
  });

  it('has no Deck editor button unless the app gives it one to open; showHome() comes back from it', () => {
    expect(root.elements().some((el) => el.textContent === 'Deck editor')).toBe(false);
    const other = new FakeElement('div');
    const withEditor = enterLobby({ root: asElement(other), index, overrides: new Overrides(null), onDeckEditor: () => (editorOpened += 1) });
    other.button('Deck editor').click();
    expect(editorOpened).toBe(1);
    // The editor took the page over; when it closes the app asks for the home screen again.
    other.replaceChildren();
    withEditor.showHome();
    expect(other.button('Create room')).toBeDefined();
    expect(other.button('Deck editor')).toBeDefined();
  });

  it('re-scans the cards from the home screen: progress, what changed, and the new count', async () => {
    expect(root.elements().some((el) => el.textContent === 'Re-scan cards')).toBe(false);
    const other = new FakeElement('div');
    const newer = { ...index, byName: new Map([...index.byName, ['Brand New', { ...index.byName.values().next().value!, name: 'Brand New' }]]) };
    let release = (): void => {};
    enterLobby({
      root: asElement(other),
      index,
      overrides: new Overrides(null),
      rescan: async (current, ui) => {
        expect(current).toBe(index);
        ui.say('Reading your cards…');
        await new Promise<void>((resolve) => (release = resolve));
        return { index: newer, lines: ['1 new card: Brand New'] };
      },
    });
    other.button('Re-scan cards').click();
    const dialog = () => asFake(document.body).find('dialog', (el) => el.className.includes('ptl-rescan'));
    expect(dialog().textContent).toContain('Reading your cards…');
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(dialog().textContent).toContain('1 new card: Brand New');
    expect(other.textContent).toContain(`${newer.byName.size} cards ready`);
    dialog().button('Done').click();
    expect(asFake(document.body).elements().some((el) => el.className.includes('ptl-rescan'))).toBe(false);
  });

  it('has a Store button only when the app gives it a store to open', () => {
    expect(root.elements().some((el) => el.textContent === 'Store')).toBe(false);
    const other = new FakeElement('div');
    let opened = 0;
    enterLobby({ root: asElement(other), index, overrides: new Overrides(null), onStore: () => (opened += 1) });
    other.button('Store').click();
    expect(opened).toBe(1);
  });

  it('locks the Store button until the Store Key is earned', () => {
    const other = new FakeElement('div');
    const progression = { storeLocked: () => true, card: () => asElement(new FakeElement('section')), deck: () => {}, paid: () => {}, onChange: () => {} };
    enterLobby({ root: asElement(other), index, overrides: new Overrides(null), onStore: () => {}, progression });
    expect(other.button('🔒 Store').disabled).toBe(true);
  });
});

describe('creating a room', () => {
  it('goes to the waiting room as host, with no code to share', async () => {
    const feed = listRooms([]);
    const ws = await createRoom();
    expect(feed.closed).toBe(true);
    expect(text()).toContain('Creating your room…');
    expect(ws.sent).toEqual([{ t: 'create', name: 'Ann', mode: 'manual' }]);
    ws.receive({ t: 'seat', seatKey: 'key-1', seat: 0, room: 'QWER' });
    ws.receive({ t: 'room', id: 'QWER', name: "Ann's room", mode: 'manual', spectators: 0 });
    ws.receive({ t: 'state', view: lobbyView() });
    expect(text()).not.toContain('Creating your room…');
    expect(plates()).toEqual(['Ann You Host']);
    expect(byClass('ptl-room-title').textContent).toBe("Ann's room");
    expect(text()).toContain('You are the host');
    expect(text()).toContain('Friends will see this room in the list when they open http://table:8787.');
    expect(text()).not.toMatch(/room code|copy code/i);
  });

  it('asks for a rules room with the name typed, when that is what the window says', async () => {
    listRooms([]);
    typeName();
    root.button('Create room').click();
    byClass('manual-mode').checked = false;
    byClass('rules-mode').checked = true;
    byClass('room-name-input').value = 'Rules night';
    root.find('create form', (el) => el.tagName === 'form').dispatch('submit');
    await vi.advanceTimersByTimeAsync(0);
    socket().onopen?.();
    expect(socket().sent).toEqual([{ t: 'create', name: 'Ann', mode: 'rules', roomName: 'Rules night' }]);
  });
});

describe('joining and watching from the list', () => {
  it('Join takes a seat in that room: a join that can never make a room', async () => {
    const feed = listRooms([ROOM]);
    typeName();
    row('QWER').button('Join').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(feed.closed).toBe(true);
    expect(text()).toContain("Joining Bea's room…");
    socket().onopen?.();
    expect(socket().sent).toEqual([{ t: 'join', room: 'QWER', name: 'Ann', create: false }]);
    socket().receive({ t: 'seat', seatKey: 'key-9', seat: 1, room: 'QWER' });
    socket().receive({ t: 'room', id: 'QWER', name: "Bea's room", mode: 'manual', spectators: 0 });
    socket().receive({ t: 'state', view: { ...lobbyView(), seat: 1, players: [playerSummary(0, {}, { name: 'Bea', hasDeck: false }), playerSummary(1, {}, { name: 'Ann', hasDeck: false })] } });
    expect(plates()).toEqual(['Bea Host', 'Ann You']);
    expect(text()).toContain('Host: Bea');
  });

  it('Watch opens the room without a seat or a name, and offers nothing to play with', async () => {
    listRooms([ROOM]);
    row('QWER').button('Watch').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toContain("Opening Bea's room…");
    socket().onopen?.();
    expect(socket().sent).toEqual([{ t: 'join', room: 'QWER', name: '', spectate: true }]);
    socket().receive({ t: 'spectator', room: 'QWER' });
    socket().receive({ t: 'room', id: 'QWER', name: "Bea's room", mode: 'manual', spectators: 1 });
    socket().receive({ t: 'state', view: { ...lobbyView(), seat: -1, players: [playerSummary(0, {}, { name: 'Bea', hasDeck: false })] } });
    expect(text()).toContain('You are watching this room.');
    expect(text()).toContain('1 watching');
    expect(plates()).toEqual(['Bea Host']);
    expect(text()).not.toContain('Start game');
  });

  it('a refused join never shows "Joining…" next to the refusal, and ends on the room list with the reason', async () => {
    listRooms([ROOM]);
    typeName();
    row('QWER').button('Join').click();
    await vi.advanceTimersByTimeAsync(0);
    socket().onopen?.();
    socket().receive({ t: 'error', text: 'The room is full.' });
    expect(text()).toContain('The room is full.');
    expect(text()).not.toContain('Joining');
    await vi.advanceTimersByTimeAsync(1000); // the connection closes the socket itself
    const sockets = FakeWebSocket.all.length;
    socket().onclose?.({ code: 1000 });
    expect(root.button('Create room')).toBeDefined();
    expect(text()).toContain('The room is full.');
    expect(text()).not.toContain('Leave room');
    // The list is live again, on a new socket.
    expect(FakeWebSocket.all).toHaveLength(sockets + 1);
    listRooms([ROOM]);
    expect(visible(row('QWER'))).toContain("Bea's room");
    expect(byClass('name-input').value).toBe('Ann');
  });

  it('a link to a room walks straight in once the list shows it, when the name is known', async () => {
    const other = new FakeElement('div');
    vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '?room=qwer' });
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'proxytable:name' ? 'Ann' : null), setItem: () => {}, removeItem: () => {} });
    enterLobby({ root: asElement(other), index, overrides: new Overrides(null) });
    listRooms([ROOM]);
    await vi.advanceTimersByTimeAsync(0);
    socket().onopen?.();
    expect(socket().sent).toEqual([{ t: 'join', room: 'QWER', name: 'Ann', create: false }]);
  });

  it('a link to a room that is gone, or with no name to join under, stays on the list and says so', () => {
    const gone = new FakeElement('div');
    vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '?room=GONE' });
    enterLobby({ root: asElement(gone), index, overrides: new Overrides(null) });
    listRooms([ROOM]);
    expect(visible(gone)).toContain('The room that link pointed to is no longer open.');

    const nameless = new FakeElement('div');
    vi.stubGlobal('location', { protocol: 'http:', host: 'table:8787', origin: 'http://table:8787', hostname: 'table', search: '?room=QWER' });
    enterLobby({ root: asElement(nameless), index, overrides: new Overrides(null) });
    const sockets = FakeWebSocket.all.length;
    listRooms([ROOM]);
    expect(visible(nameless)).toContain("To join Bea's room: enter your name, then press Join on its row.");
    expect(nameless.find('row', (el) => el.dataset.room === 'QWER').className).toContain('marked');
    expect(FakeWebSocket.all).toHaveLength(sockets);
  });
});

describe('leaving while the last deck is still being read', () => {
  /** A lobby that remembers a deck, whose file is read when the test says so. */
  const slowDeck = () => {
    const reads: (() => void)[] = [];
    const slow = { ...index, loadDeck: () => new Promise((resolve) => reads.push(() => resolve(SOLDIERS))) } as unknown as CardIndex;
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'proxytable:deck' ? 'Soldiers.cod' : key === 'proxytable:name' ? 'Ann' : null), setItem: () => {}, removeItem: () => {} });
    FakeWebSocket.all = [];
    root = new FakeElement('div');
    enterLobby({ root: asElement(root), index: slow, overrides: new Overrides(null) });
    listRooms([ROOM]);
    return reads;
  };

  it('stays on the home screen, connected to no room', async () => {
    const reads = slowDeck();
    row('QWER').button('Join').click();
    expect(text()).toContain('Reading your deck…');
    root.button('Leave room').click();
    const sockets = FakeWebSocket.all.length;
    reads[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(root.button('Create room')).toBeDefined();
    expect(text()).not.toContain('Leave room');
    expect(FakeWebSocket.all).toHaveLength(sockets);
  });

  it('and then joining goes in once, also when the first read ends last', async () => {
    const reads = slowDeck();
    row('QWER').button('Join').click();
    root.button('Leave room').click();
    listRooms([ROOM]);
    row('QWER').button('Join').click();
    const sockets = FakeWebSocket.all.length;
    reads[1]!();
    await vi.advanceTimersByTimeAsync(0);
    reads[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeWebSocket.all).toHaveLength(sockets + 1);
    socket().onopen?.();
    expect(socket().sent[0]).toMatchObject({ t: 'join', room: 'QWER', name: 'Ann' });
  });
});

describe('the deck the challenges are dealt from', () => {
  it('is the one a finished game was played with, not every deck tried on in the waiting room', async () => {
    const told: string[] = [];
    const decks = { ...index, listDecks: async () => [{ file: 'A.cod', name: 'A' }, { file: 'B.cod', name: 'B' }], loadDeck: async (file: string) => ({ ...SOLDIERS, name: file.slice(0, 1) }) } as unknown as CardIndex;
    const progression = { storeLocked: () => false, card: () => asElement(new FakeElement('section')), deck: (d: { name: string }) => void told.push(`deck ${d.name}`), paid: (r: { deck: { name: string } | null }) => void told.push(`paid with ${r.deck?.name}`), onChange: () => {} };
    FakeWebSocket.all = [];
    root = new FakeElement('div');
    enterLobby({ root: asElement(root), index: decks, overrides: new Overrides(null), progression });
    const ws = await seated();
    for (const file of ['A.cod', 'B.cod', 'A.cod', 'B.cod']) {
      root.find(file, (el) => el.tagName === 'button' && el.dataset.file === file).click();
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(told).toEqual([]);
    ws.receive({ t: 'gameResult', gameId: 'g1', deck: null } as unknown as ServerMsg);
    // Told with the payment, which alone decides whether the game counts: a result that turns out
    // to be paid already must not change the deck, and with it the challenges.
    expect(told).toEqual(['paid with B']);
  });

  it("is the server's reading of it when the deck file could not be read again after a reload", async () => {
    const told: string[] = [];
    const progression = { storeLocked: () => false, card: () => asElement(new FakeElement('section')), deck: (d: { name: string }) => void told.push(`deck ${d.name}`), paid: (r: { deck: { name: string } | null }) => void told.push(`paid with ${r.deck?.name}`), onChange: () => {} };
    FakeWebSocket.all = [];
    root = new FakeElement('div');
    enterLobby({ root: asElement(root), index, overrides: new Overrides(null), progression });
    const ws = await seated();
    ws.receive({ t: 'gameResult', gameId: 'g1', deck: { name: 'Invented', cards: [], colors: [], types: {} } } as unknown as ServerMsg);
    expect(told).toEqual(['paid with Invented']);
  });
});

describe('in a room', () => {
  it('explains it when the old seat is gone and the player was seated anew', async () => {
    await seated();
    await reconnect('key-2');
    expect(text()).toContain('Your old seat in this room was gone');
    expect(plates()).toEqual(['Ann You Host']);
  });

  it('says nothing of the kind when the seat simply came back', async () => {
    await seated();
    await reconnect('key-1');
    expect(text()).not.toContain('old seat');
  });

  it('goes back to the room list when the room is gone on reconnecting', async () => {
    await seated();
    socket().onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(500);
    socket().onopen?.();
    socket().receive({ t: 'error', text: 'That room is no longer open.' });
    await vi.advanceTimersByTimeAsync(1000);
    socket().onclose?.({ code: 1000 });
    expect(root.button('Create room')).toBeDefined();
    expect(text()).toContain('That room is no longer open.');
    expect(text()).not.toContain('Leave room');
  });

  it('shows how many are watching as the server says', async () => {
    const ws = await seated();
    expect(text()).toContain('Nobody watching');
    ws.receive({ t: 'room', id: 'QWER', name: "Ann's room", mode: 'manual', spectators: 3 });
    expect(text()).toContain('3 watching');
  });

  it('Leave room gives the lobby seat up and goes back to the room list, live again', async () => {
    const leaving = await seated();
    const sockets = FakeWebSocket.all.length;
    root.button('Leave room').click();
    expect(leaving.sent.at(-1)).toEqual({ t: 'leave' });
    expect(root.button('Create room').disabled).toBe(false); // the name is still there
    expect(FakeWebSocket.all).toHaveLength(sockets + 1);
    listRooms([]);
    expect(text()).toContain('No rooms yet. Create one.');
  });

  it('plays the menu music on the home screen, the lobby music in the waiting room and the game music at the table', async () => {
    expect(music()).toBe('menu');
    const ws = await seated();
    expect(music()).toBe('lobby');
    ws.receive({ t: 'state', view: makeView({ players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: 'Bea' })] }) });
    expect(music()).toBe('game');
    // Everyone given this code hears the same song.
    expect(vi.mocked(playMusic).mock.lastCall?.[1]).toBe(songFor('QWER'));
    root.button('Leave').click();
    (document.body as unknown as FakeElement).find('confirm box', (el) => el.className === 'pt-confirm-backdrop').button('Leave').click();
    expect(music()).toBe('menu');
  });

  it('leaving a started game keeps the seat: the room is in the list with Rejoin, which goes back by seat key', async () => {
    const ws = await seated();
    const game = makeView({ players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: 'Bea' })] });
    ws.receive({ t: 'state', view: game });
    expect(root.find('title', (el) => el.className === 'room-title').textContent).toBe("Ann's room");
    root.button('Leave').click();
    const asked = (): FakeElement => (document.body as unknown as FakeElement).find('confirm box', (el) => el.className === 'pt-confirm-backdrop');
    expect(asked().textContent).toContain('Your seat is kept');
    asked().button('Cancel').click();
    expect(ws.closed).toBe(false);
    expect(root.button('Leave')).toBeDefined(); // still at the table
    root.button('Leave').click();
    expect(ws.closed).toBe(false); // nothing happens before the answer
    asked().button('Leave').click();
    expect(ws.sent.filter((m) => m.t === 'leave')).toHaveLength(1); // said so, though the seat stays
    const started: RoomSummary = { ...ROOM, name: "Ann's room", host: 'Ann', seats: [{ name: 'Ann', connected: false }, { name: 'Bea', connected: true }], started: true, turn: 3 };
    listRooms([started, { ...ROOM, id: 'ZXCV', started: true, turn: 1 }]);
    expect(visible(row('QWER'))).toContain('In progress, turn 3');
    expect(row('QWER').elements().filter((b) => b.tagName === 'button' && !b.hidden).map((b) => b.textContent)).toEqual(['Rejoin', 'Watch']);
    expect(row('ZXCV').elements().filter((b) => b.tagName === 'button' && !b.hidden).map((b) => b.textContent)).toEqual(['Watch']);
    row('QWER').button('Rejoin').click();
    await vi.advanceTimersByTimeAsync(0);
    socket().onopen?.();
    expect(socket().sent).toEqual([{ t: 'join', room: 'QWER', name: 'Ann', create: false, seatKey: 'key-1' }]);
  });

  it('a player who is out watches the others from the same seat, and their own name takes them back', async () => {
    const ws = await seated();
    const names = ['Ann', 'Bea', 'Cy'];
    const out = (status: 'playing' | 'lost') => seatView({ players: names.map((_, i) => ({ ...rulesPlayer(i), ...(i === 0 ? { status } : {}) })) as never, graveyards: [[], [], []], turn: { number: 3, active: 1, step: 'main1', priority: 1 }, waiting: [], myActions: [] });
    ws.receive({ t: 'state', view: { ...roomOf(...names), seat: 0 } });
    ws.receive({ t: 'rulesView', view: out('playing'), v: 5 } as never);
    const views = (): FakeElement[] => root.elements().filter((el) => el.className.split(' ').includes('pov-choice'));
    expect(views()).toHaveLength(0);
    ws.receive({ t: 'rulesView', view: { ...out('lost'), v: 6 }, v: 6 } as never);
    expect(ws.sent.at(-1)).toEqual({ t: 'pov', seat: 1 });
    expect(views().map((b) => [b.textContent, b.className.includes(' out')])).toEqual([['Ann (out)', true], ['Bea', false], ['Cy', false]]);
    expect(root.find('table', (el) => el.tagName === 'main').className).toContain('spectating');
    root.button('Cy').click();
    expect(ws.sent.at(-1)).toEqual({ t: 'pov', seat: 2 });
    // Their own side: the table as it was, to put something right.
    root.button('Ann (out)').click();
    expect(ws.sent.at(-1)).toEqual({ t: 'pov', seat: null });
    expect(root.find('table', (el) => el.tagName === 'main').className).not.toContain('spectating');
    // Back in the game after a fix.
    ws.receive({ t: 'rulesView', view: { ...out('playing'), v: 7 }, v: 7 } as never);
    expect(views()).toHaveLength(0);
  });

  it('someone watching a free table gets the table with no hand, and cannot act on it', async () => {
    listRooms([{ ...ROOM, started: true, turn: 1 }]);
    row('QWER').button('Watch').click();
    await vi.advanceTimersByTimeAsync(0);
    const ws = socket();
    ws.onopen?.();
    ws.receive({ t: 'spectator', room: 'QWER' });
    ws.receive({ t: 'room', id: 'QWER', name: "Bea's room", mode: 'manual', spectators: 1 });
    ws.receive({ t: 'state', view: makeView({ seat: -1, players: [playerSummary(0, {}, { name: 'Bea' }), playerSummary(1, {}, { name: 'Cy' })] }) });
    expect(root.find('title', (el) => el.className === 'room-title').textContent).toBe("Watching Bea's room · 1 watching");
    // It starts on the first player's side; the whole table is one click away.
    root.button('Whole table').click();
    expect(root.find('table', (el) => el.tagName === 'main').className).toContain('watching');
    // Both players are drawn as the others at the table; nobody is "you".
    expect(root.elements().filter((el) => el.tagName === 'section' && el.className.includes('opp ')).map((el) => el.dataset.seat)).toEqual(['0', '1']);
    const sent = ws.sent.length;
    root.find('chat', (el) => el.className === 'chat-input').value = 'hello';
    root.find('chat form', (el) => el.className.startsWith('chat-form')).dispatch('submit');
    // Someone watching cannot say anything aloud: what they type opens the whisper box, and goes to one player.
    expect(ws.sent).toHaveLength(sent);
    const popup = (document.body as unknown as FakeElement).find('whisper box', (el) => el.className === 'wsp-overlay');
    popup.find('form', (el) => el.className === 'wsp-box').dispatch('submit');
    expect(ws.sent.slice(sent).map((m) => (typeof m === 'string' ? JSON.parse(m) : m))).toEqual([{ t: 'whisper', to: 0, name: expect.any(String), text: 'hello' }]);
    root.button('Leave').click();
    (document.body as unknown as FakeElement).find('confirm box', (el) => el.className === 'pt-confirm-backdrop').button('Stop watching').click();
    expect(root.button('Create room')).toBeDefined();
  });
});

describe('the warning that tokens.xml was not found', () => {
  const tokens = 'tokens.xml was not found in the Cockatrice folder, so its cards will be missing.';
  const cards = 'cards.xml was not found in the Cockatrice folder, so its cards will be missing.';

  it('leaves a warning about an empty tokens.xml as the alert it is', () => {
    root = new FakeElement('div');
    const empty = 'tokens.xml contains no cards.';
    const warned = enterLobby({ root: asElement(root), index: { ...index, warnings: [empty] }, overrides: new Overrides(null) });
    typeName();
    root.button('Create room').click();
    root.find('create form', (el) => el.tagName === 'form').dispatch('submit');
    root.button('Leave room').click();
    expect(text()).toContain('Warning: ' + empty);
  });

  it('is a quiet line until the player first goes into a room, however often the join screen is drawn; other warnings stay', () => {
    root = new FakeElement('div');
    const warned = enterLobby({ root: asElement(root), index: { ...index, warnings: [tokens, cards] }, overrides: new Overrides(null) });
    expect(root.find('quiet line', (el) => el.className === 'ptl-hint' && el.textContent === tokens)).toBeDefined();
    expect(text()).toContain('Warning: ' + cards);
    // The desktop app draws the screen again once its search for a host ends.
    warned.showHome();
    expect(text()).toContain(tokens);
    typeName();
    root.button('Create room').click();
    root.find('create form', (el) => el.tagName === 'form').dispatch('submit');
    root.button('Leave room').click();
    expect(text()).not.toContain(tokens);
    expect(text()).toContain('Warning: ' + cards);
  });
});
