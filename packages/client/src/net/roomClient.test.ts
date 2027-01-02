import type { SeatView } from '@proxytable/rules';
import { isKnownMessageType, type ServerIn } from './rulesTypes.js';
import type { CardRef, ClientMsg, PlayerSummary, PlayerView, ServerMsg } from '@proxytable/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeConnection } from '../testing/netKit.js';
import { createRoomClient, VIEW_WAIT_MS, type DeckChoice } from './roomClient.js';
import { lastSendWent, onServerMessage } from './serverBus.js';

const ref = (name: string): CardRef => ({ name, set: 'T', num: '1' });
const DECK: DeckChoice = { cards: [ref('A'), ref('B')], commanders: [] };
const OTHER: DeckChoice = { cards: [ref('C')], commanders: [ref('C')] };
const LOST = { state: 'waiting', delayMs: 500, code: 1006 } as const;

function view(hasDeck: boolean, started = false): PlayerView {
  const me: PlayerSummary = {
    seat: 0,
    name: 'Ann',
    connected: true,
    life: 40,
    counters: {},
    handCount: 0,
    libraryCount: 0,
    zones: { battlefield: [], graveyard: [], exile: [], command: [] },
    hasDeck,
    mulligans: 0,
    owedBottom: 0,
  };
  return {
    seat: 0,
    started,
    turn: started ? { activeSeat: 0, phase: 'Untap', number: 1 } : null,
    players: [me],
    hand: [],
    looking: [],
    revealed: [],
    log: [],
    settings: { startingLife: 40, autoUntap: true, autoDraw: true, skipFirstDraw: true },
  };
}

const decks = (sent: ClientMsg[]) => sent.filter((m) => m.t === 'deck');
const state = (v: PlayerView): ServerMsg => ({ t: 'state', view: v });
const deckMsg = (d: DeckChoice) => ({ t: 'deck', ...d });

describe('sending the deck', () => {
  // 'seat' is a (re)join; the other steps are the lobby state the server answers with.
  it.each<[string, ('seat' | 'lobby' | 'lobby+deck' | 'started')[], number]>([
    ['once, with the first lobby state', ['seat', 'lobby', 'lobby', 'lobby+deck'], 1],
    ['replacing the deck the seat already holds', ['seat', 'lobby+deck'], 1],
    ['never once the game has started, so a rejoin cannot touch the table', ['seat', 'started', 'seat', 'started'], 0],
    ['not again after a reconnect to a seat that still has it', ['seat', 'lobby', 'seat', 'lobby+deck'], 1],
    ['again after a reconnect to a seat without it (server restarted)', ['seat', 'lobby', 'seat', 'lobby'], 2],
  ])('goes %s', (_name, steps, count) => {
    const fake = fakeConnection();
    createRoomClient(fake.conn, DECK);
    for (const step of steps) {
      if (step === 'seat') fake.seat();
      else fake.receive(state(view(step === 'lobby+deck' || step === 'started', step === 'started')));
    }
    expect(decks(fake.sent)).toEqual(Array(count).fill(deckMsg(DECK)));
  });

  it('sends a new choice straight away in the lobby', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, DECK);
    fake.seat();
    fake.receive(state(view(false)));
    client.setDeck(OTHER);
    expect(decks(fake.sent)).toEqual([deckMsg(DECK), deckMsg(OTHER)]);
  });

  it('holds a new choice made while disconnected and sends it on return', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, DECK);
    fake.seat();
    fake.receive(state(view(false)));
    fake.setStatus(LOST);
    client.setDeck(OTHER);
    fake.seat();
    fake.receive(state(view(true)));
    expect(decks(fake.sent)).toEqual([deckMsg(DECK), deckMsg(OTHER)]);
  });

  it('with the printing this player sees, for a line that names none', () => {
    const fake = fakeConnection();
    createRoomClient(fake.conn, DECK, undefined, { printing: (ref) => ({ ...ref, set: ref.set || 'ABC', num: ref.num || '7' }) });
    fake.seat();
    fake.receive(state(view(false, false)));
    const [sent] = decks(fake.sent) as { cards: { set: string; num: string }[] }[];
    expect(sent!.cards.every((c) => c.set !== '' && c.num !== '')).toBe(true);
  });

  it('can join without a deck and choose one later', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    fake.seat();
    fake.receive(state(view(false)));
    expect(fake.sent).toEqual([]);
    client.setDeck(DECK);
    expect(decks(fake.sent)).toHaveLength(1);
  });
});

describe('what the screens get', () => {
  it('keeps the latest view and tells listeners about views and status', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    let changes = 0;
    client.onChange(() => (changes += 1));
    expect(client.view).toBeNull();
    fake.seat();
    const latest = view(false);
    fake.receive(state(latest));
    expect(client.view).toBe(latest);
    expect(changes).toBeGreaterThanOrEqual(2);
    expect(client.status).toEqual({ state: 'joined' });
  });

  it('passes server errors on, and nothing else', () => {
    const fake = fakeConnection();
    const got: string[] = [];
    createRoomClient(fake.conn, null).onError((text) => got.push(text));
    fake.receive({ t: 'error', text: 'The room is full.' });
    fake.receive({ t: 'log', text: 'Bob joined' });
    expect(got).toEqual(['The room is full.']);
  });

  it('says so, and records it, when an action cannot be sent', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    const got: string[] = [];
    client.onError((text) => got.push(text));
    expect(client.send({ t: 'draw', n: 1 })).toBe(false);
    expect(got).toEqual(['Not connected, so that was not sent. Try again once you are reconnected.']);
    expect(lastSendWent()).toBe(false); // a typed chat message can stay in its box
    fake.seat();
    client.send({ t: 'chat', text: 'hi' });
    expect(lastSendWent()).toBe(true);
  });

  it('leaving closes the connection and stops reporting', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    let changes = 0;
    client.onChange(() => (changes += 1));
    client.leave();
    fake.setStatus({ state: 'closed' });
    fake.receive(state(view(false)));
    expect(fake.isClosed()).toBe(true);
    expect(changes).toBe(0);
  });

  it('keeps what the server says about the room: its name, kind and how many are watching', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    let changes = 0;
    client.onChange(() => (changes += 1));
    expect(client.info).toBeNull();
    fake.seat();
    fake.receive({ t: 'room', id: 'ABCD', name: "Ann's room", mode: 'manual', spectators: 0 });
    expect(client.info).toEqual({ id: 'ABCD', name: "Ann's room", mode: 'manual', spectators: 0 });
    const before = changes;
    fake.receive({ t: 'room', id: 'ABCD', name: "Ann's room", mode: 'manual', spectators: 2 });
    expect(client.info?.spectators).toBe(2);
    expect(changes).toBe(before + 1);
  });

  it('says the old seat is gone and drops the old view when the seat was lost', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    let changes = 0;
    client.onChange(() => (changes += 1));
    fake.seat();
    fake.receive(state(view(true, true)));
    expect(client.notice).toBeNull();
    fake.seat(true);
    expect(client.notice).toBe('Your old seat in this room was gone (the seat was given up, or the host restarted), so you have been seated as a new player.');
    expect(client.view).toBeNull();
    expect(changes).toBeGreaterThan(1);
  });
});

describe('drawing a rules game', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const table = (log: string[] = []): PlayerView => {
    const v = view(true, true);
    return { ...v, log, settings: { ...v.settings, mode: 'rules' } };
  };
  // (Only the version is looked at. The kit's own view would bring the whole table's code in.)
  const arrive = (v: number): ServerIn => ({ t: 'rulesView', view: { v } as SeatView, v });
  /** A game under way, counting what is drawn from here on: the version of the table and the lines of the log. */
  function playing() {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    const drawn: [number | undefined, number | undefined][] = [];
    fake.seat();
    fake.receive(state(table()));
    fake.receive(arrive(1));
    client.onChange(() => drawn.push([client.rules.view?.v, client.view?.log.length]));
    return { fake, client, drawn };
  }

  it('draws one change of the table once, the log and the board together', () => {
    const { fake, drawn } = playing();
    fake.receive(state(table(['Ann plays a land'])));
    expect(drawn).toEqual([]);
    fake.receive(arrive(2));
    vi.runAllTimers();
    expect(drawn).toEqual([[2, 1]]);
  });

  it('never makes two changes one: each view is drawn as it arrives', () => {
    const { fake, drawn } = playing();
    for (const v of [2, 3]) {
      fake.receive(state(table(Array(v).fill('line'))));
      fake.receive(arrive(v));
    }
    expect(drawn).toEqual([[2, 2], [3, 3]]);
  });

  it('draws chat, which brings no view, after a moment however much of it there is', () => {
    const { fake, drawn } = playing();
    fake.receive(state(table(['hi'])));
    vi.advanceTimersByTime(VIEW_WAIT_MS - 1);
    fake.receive(state(table(['hi', 'hello'])));
    expect(drawn).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(drawn).toEqual([[1, 2]]);
  });

  it('draws nothing after leaving', () => {
    const { fake, client, drawn } = playing();
    fake.receive(state(table(['hi'])));
    client.leave();
    vi.runAllTimers();
    expect(drawn).toEqual([]);
  });

  it('a free table is drawn at once', () => {
    const fake = fakeConnection();
    const client = createRoomClient(fake.conn, null);
    let changes = 0;
    client.onChange(() => (changes += 1));
    fake.receive(state(view(true, true)));
    expect(changes).toBe(1);
  });
});

describe('leaving the seat', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function leaving(shown: PlayerView | null, connected = true) {
    const fake = fakeConnection();
    const keys = new Map([['ABCD', 'k']]);
    const forgotten: string[] = [];
    const seats = {
      seatKey: (room: string) => keys.get(room),
      forgetSeatKey: (room: string) => {
        forgotten.push(room);
        keys.delete(room);
      },
    };
    const client = createRoomClient(fake.conn, null, seats);
    fake.seat();
    if (shown) fake.receive(state(shown));
    if (!connected) fake.setStatus(LOST);
    client.leave();
    return { fake, forgotten, keys };
  }

  it('in the lobby asks to leave but keeps the key until the server has freed the seat', () => {
    const { fake, forgotten } = leaving(view(true));
    expect(fake.sent).toEqual([{ t: 'leave' }]);
    expect(forgotten).toEqual([]);
    expect(fake.isClosed()).toBe(false);
    fake.setStatus({ state: 'waiting', delayMs: 500, code: 1000 }); // the server closed the socket: done
    expect(forgotten).toEqual(['ABCD']);
    expect(fake.isClosed()).toBe(true);
  });

  it('does not forget a newer key that a quick rejoin stored meanwhile', () => {
    const { fake, forgotten, keys } = leaving(view(true));
    keys.set('ABCD', 'newer');
    fake.setStatus({ state: 'waiting', delayMs: 500, code: 1000 });
    expect(forgotten).toEqual([]);
    expect(keys.get('ABCD')).toBe('newer');
  });

  it.each<[string, () => ReturnType<typeof leaving>, boolean]>([
    ['the answer never comes', () => {
      const out = leaving(view(true));
      vi.advanceTimersByTime(5000);
      return out;
    }, true],
    ['the connection drops before the server confirmed', () => {
      const out = leaving(view(true));
      out.fake.setStatus(LOST);
      return out;
    }, true],
    // Told all the same, so that a game everyone has left is closed at once; the seat stays.
    ['a free game has started', () => leaving(view(true, true)), true],
    // In a rules game "leave" would concede.
    ['a rules game has started', () => leaving({ ...view(true, true), settings: { ...view(true, true).settings, mode: 'rules' } }), false],
    ['there is no connection to say so on', () => leaving(view(true), false), false],
    ['it is not yet known whether the game has started', () => leaving(null), false],
  ])('keeps the key when %s, so the player can return', (_name, run, asked) => {
    const { fake, forgotten } = run();
    expect(forgotten).toEqual([]);
    expect(fake.sent).toEqual(asked ? [{ t: 'leave' }] : []);
    expect(fake.isClosed()).toBe(true);
  });
});

describe('watching a room', () => {
  it('tells the add-ons, which have no seat to be told of', () => {
    const fake = fakeConnection();
    const heard: string[] = [];
    const off = onServerMessage((m) => void heard.push(m.t));
    createRoomClient(fake.conn, null);
    fake.receive({ t: 'spectator', room: 'ABCD' } as unknown as ServerMsg);
    off();
    expect(heard).toEqual(['spectator']);
  });
});

describe('what a watcher is sent', () => {
  it('is not dropped as a message from a newer server', () => {
    for (const t of ['pov', 'cursors', 'mirror']) expect(isKnownMessageType(t)).toBe(true);
  });
});
