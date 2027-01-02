// The room list and the rooms behind it, over real websockets: what a listener is sent and when,
// creating, joining, watching and leaving rooms of both kinds, that the list carries nothing
// hidden, the limits, and getting back in after a reload. Invented names and cards only.
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { DEFAULT_PLAYERS, LIMITS, RULES_LIMITS, type AnyServerMsg, type RoomSummary } from '@proxytable/shared';
import { seeded } from './game/testkit.js';
import { boot, bootClocked, connect, deck, eventually, MIN, seated, type TestClient } from './testkit.js';
import type { RunningServer } from './server.js';

/** A client that has asked for the room list. */
async function listener(server: RunningServer): Promise<TestClient> {
  const c = await connect(server);
  await c.listen();
  return c;
}

/** A new client that created a room (throws when refused). */
async function host(server: RunningServer, name: string, extra: Record<string, unknown> = {}): Promise<TestClient> {
  const c = await connect(server);
  const reply = await c.create(name, extra);
  if (reply.t !== 'seat') throw new Error(`${name} could not create a room: ${JSON.stringify(reply)}`);
  return c;
}

/** A new client seated in a room the list showed (never makes one). */
async function joiner(server: RunningServer, room: string, name: string, seatKey?: string): Promise<TestClient> {
  const c = await connect(server);
  const reply = await c.join(room, name, seatKey, { create: false });
  if (reply.t !== 'seat') throw new Error(`${name} was refused: ${JSON.stringify(reply)}`);
  return c;
}

async function watcher(server: RunningServer, room: string): Promise<TestClient> {
  const c = await connect(server);
  const reply = await c.watch(room);
  if (reply.t !== 'spectator') throw new Error(`could not watch: ${JSON.stringify(reply)}`);
  return c;
}

/** Every seat sends its deck (tagged by seat), then the host starts. */
async function startGame(players: TestClient[]): Promise<void> {
  players.forEach((p, i) => p.send(deck('DECK' + i)));
  await players[0]!.until(() => players[0]!.view.players.every((p) => p.hasDeck), 'every deck');
  for (const p of players) p.send({ t: 'ready', on: true });
  await Promise.all(players.map((p) => p.until(() => p.view.started, 'the start')));
}

const SUMMARY_KEYS = ['createdAt', 'host', 'id', 'mode', 'name', 'seats', 'spectators', 'started', 'turn'];

describe('the room list', () => {
  it('is empty at first, then shows each room: name, kind, host, seats, watchers, state and age', async () => {
    const { server, clock } = await bootClocked();
    const list = await listener(server);
    expect(list.msgs).toEqual([{ t: 'roomList', rooms: [], now: clock.now() }]);

    const ann = await host(server, 'Ann', { roomName: '  Friday pod  ' });
    expect(ann.room).toMatch(/^[A-Z]{4}$/);
    expect(ann.msgs.slice(0, 3)).toMatchObject([
      { t: 'seat', seat: 0, room: ann.room },
      { t: 'room', id: ann.room, name: 'Friday pod', mode: 'manual', spectators: 0 },
      { t: 'state', view: { seat: 0, started: false } },
    ]);
    await list.listed((rooms) => rooms.length === 1, 'the new room');
    expect(list.rooms).toEqual([
      { id: ann.room, name: 'Friday pod', mode: 'manual', host: 'Ann', seats: [{ name: 'Ann', connected: true }], spectators: 0, started: false, createdAt: clock.now() },
    ] satisfies RoomSummary[]);

    clock.advance(90_000);
    const bob = await host(server, 'Bob', { mode: 'rules' });
    await list.listed((rooms) => rooms.length === 2, 'the second room');
    expect(list.rooms[1]).toMatchObject({ id: bob.room, name: "Bob's room", mode: 'rules', host: 'Bob', started: false });
    // The age of a room is told against the server's clock, which every list carries.
    const last = list.of('roomList').at(-1)!;
    expect(last.now - last.rooms[0]!.createdAt).toBe(90_000);
    expect(last.now - last.rooms[1]!.createdAt).toBe(0);
  });

  it('is sent again on every change: a join, a drop, a watcher, the start, each turn, a leave, the room going', async () => {
    const { server, clock } = await bootClocked({ seatGraceMs: MIN, unstartedRoomTtlMs: 2 * MIN });
    const list = await listener(server);
    const ann = await host(server, 'Ann');
    const id = ann.room;
    const room = (): RoomSummary => list.rooms.find((r) => r.id === id)!;
    await list.listed((rooms) => rooms.length === 1, 'the room');

    const bob = await joiner(server, id, 'Bob');
    await list.listed(() => room().seats.length === 2, 'Bob in the list');
    expect(room().seats).toEqual([
      { name: 'Ann', connected: true },
      { name: 'Bob', connected: true },
    ]);

    bob.ws.terminate();
    await list.listed(() => room().seats[1]?.connected === false, 'Bob shown as away');
    const back = await joiner(server, id, 'Bob', bob.seatKey);
    await list.listed(() => room().seats[1]?.connected === true, 'Bob shown as back');

    const eve = await watcher(server, id);
    await list.listed(() => room().spectators === 1, 'one watching');

    await startGame([ann, back]);
    await list.listed(() => room().started, 'the game shown as started');
    expect(room()).toMatchObject({ started: true, turn: 1, spectators: 1 });
    const active = ann.view.turn!.activeSeat === 0 ? ann : back;
    active.send({ t: 'passTurn' });
    await list.listed(() => room().turn === 2, 'turn 2');

    eve.send({ t: 'leave' });
    expect((await eve.closed()).code).toBe(1000);
    await list.listed(() => room().spectators === 0, 'nobody watching');

    // A game all its players are away from leaves the list at once, and is kept a few minutes.
    ann.ws.terminate();
    back.ws.terminate();
    await list.listed((rooms) => rooms.length === 0, 'the room gone from the list');
    await eventually(() => server.stats().emptyRooms === 1, 'the room to be empty');
    expect(server.roomCount()).toBe(1);
    clock.advance(5 * MIN - 1);
    expect(server.roomCount()).toBe(1);
    clock.advance(1);
    expect(server.roomCount()).toBe(0);

    // Nothing was sent that changed nothing: every list differs from the one before it.
    const lists = list.of('roomList').map((m) => JSON.stringify(m.rooms));
    expect(lists.every((text, i) => i === 0 || text !== lists[i - 1])).toBe(true);
  });

  it('drops a waiting room from the list when its last player leaves, and passes the host on when the host does', async () => {
    const server = await boot();
    const list = await listener(server);
    const ann = await host(server, 'Ann');
    const named = await host(server, 'Nia', { roomName: 'Draft night' });
    const bob = await joiner(server, ann.room, 'Bob');
    const cy = await joiner(server, named.room, 'Cy');
    await list.listed((rooms) => rooms.length === 2 && rooms.every((r) => r.seats.length === 2), 'both rooms with two seats');

    ann.send({ t: 'leave' });
    named.send({ t: 'leave' });
    await list.listed((rooms) => rooms.every((r) => r.seats.length === 1), 'both hosts gone');
    // The next seat is the host now. A room called after its host follows; a room that was named keeps its name.
    expect(list.rooms.map((r) => [r.name, r.host])).toEqual([
      ["Bob's room", 'Bob'],
      ['Draft night', 'Cy'],
    ]);
    await bob.until(() => bob.view.seat === 0 && bob.roomInfo.name === "Bob's room", 'Bob told he is first now');

    bob.send({ t: 'leave' });
    cy.send({ t: 'leave' });
    await list.listed((rooms) => rooms.length === 0, 'no rooms listed');
  });

  it('carries nothing hidden: no card, deck, hand, seat key or log line, whatever happens in the rooms', async () => {
    const server = await boot({ rng: seeded(5) });
    const list = await listener(server);
    const ann = await host(server, 'Ann');
    const bob = await joiner(server, ann.room, 'Bob');
    const eve = await watcher(server, ann.room);
    await startGame([ann, bob]);
    for (const p of [ann, bob]) {
      p.send({ t: 'draw', n: 2 });
      await p.until(() => p.view.hand.length === 9, 'a hand of 9');
      p.send({ t: 'move', iid: p.view.hand[0]!.iid, to: 'battlefield' });
      p.send({ t: 'move', iid: p.view.hand[1]!.iid, to: 'battlefield', faceDown: true });
      p.send({ t: 'reveal', iids: [p.view.hand[2]!.iid] });
      p.send({ t: 'chat', text: 'secret plans' });
    }
    const first = ann.view.turn!.activeSeat === 0 ? ann : bob;
    first.send({ t: 'passTurn' });
    await list.listed((rooms) => rooms[0]?.turn === 2, 'turn 2 in the list');
    await ann.sync([ann, bob, eve]);

    const frames = list.frames.join('\n');
    expect(frames).not.toMatch(/DECK\d-card-/);
    expect(frames).not.toContain('secret plans');
    for (const key of [ann.seatKey, bob.seatKey]) expect(frames).not.toContain(key);
    expect(list.msgs.every((m) => m.t === 'roomList')).toBe(true);
    for (const m of list.of('roomList')) {
      expect(Object.keys(m).sort()).toEqual(['now', 'rooms', 't']);
      for (const r of m.rooms) {
        expect(SUMMARY_KEYS).toEqual(expect.arrayContaining(Object.keys(r)));
        for (const s of r.seats) expect(Object.keys(s).sort()).toEqual(['connected', 'name']);
      }
    }
  });

  it('goes only to connections that asked and are in no room, and stops when one joins a room', async () => {
    const server = await boot();
    const list = await listener(server);
    const silent = await connect(server);
    const ann = await host(server, 'Ann');
    await list.listed((rooms) => rooms.length === 1, 'the room');
    expect(ann.of('roomList')).toEqual([]);
    expect(silent.msgs).toEqual([]);

    // The same socket may join from the list; from then on it hears of its room only.
    expect(await list.join(ann.room, 'Lee', undefined, { create: false })).toMatchObject({ t: 'seat', seat: 1, room: ann.room });
    const mark = list.msgs.length;
    const other = await host(server, 'Oz');
    await other.sync(other);
    await list.sync([list, ann]);
    expect(list.of('roomList', mark)).toEqual([]);
    // And in a room, asking for the list or for a new room is answered with a plain refusal.
    for (const msg of [{ t: 'rooms' }, { t: 'create', name: 'Lee' }]) {
      const before = list.msgs.length;
      list.send(msg);
      await list.until(() => list.errorsSince(before).length > 0, 'a refusal');
      expect(list.errorsSince(before)).toEqual(['Leave this room first.']);
    }
    expect(server.roomCount()).toBe(2);
  });
});

describe('creating and joining from the list', () => {
  it('seats four players in a room of either kind unless the host says otherwise, and refuses a fifth', async () => {
    const server = await boot();
    for (const mode of ['manual', 'rules'] as const) {
      const first = await host(server, 'P0', { mode });
      const players = [first];
      for (let i = 1; i < DEFAULT_PLAYERS; i++) {
        players.push(await joiner(server, first.room, 'P' + i));
        const all = players;
        await first.until(() => first.view.players.length === all.length, 'seat ' + i);
      }
      expect(first.view.players.map((p) => [p.seat, p.name])).toEqual([[0, 'P0'], [1, 'P1'], [2, 'P2'], [3, 'P3']]);
      expect(first.view.settings.mode).toBe(mode === 'rules' ? 'rules' : undefined);
      expect(first.roomInfo).toMatchObject({ id: first.room, mode, name: "P0's room" });
      const fifth = await connect(server);
      expect(await fifth.join(first.room, 'P4', undefined, { create: false })).toEqual({ t: 'error', text: 'The room is full.' });
      // A full room can still be watched: a watcher is never a seat.
      expect(await fifth.watch(first.room)).toMatchObject({ t: 'spectator', room: first.room });
      expect(fifth.view.players).toHaveLength(4);
    }
  });

  it('never makes a room for a join that says create: false, nor for a watch; an older client\'s join by code still does', async () => {
    const server = await boot();
    const c = await connect(server);
    expect(await c.join('GONE', 'Ann', undefined, { create: false })).toEqual({ t: 'error', text: 'That room is no longer open.' });
    expect(await c.join('GONE', 'Ann', 'an-old-seat-key', { create: false })).toEqual({ t: 'error', text: 'That room is no longer open.' });
    expect(await c.watch('GONE')).toEqual({ t: 'error', text: 'That room is no longer open.' });
    expect(server.roomCount()).toBe(0);
    expect(c.ws.readyState).toBe(WebSocket.OPEN);

    const list = await listener(server);
    expect(await c.join('gone', 'Ann')).toMatchObject({ t: 'seat', seat: 0, room: 'GONE' });
    await list.listed((rooms) => rooms.length === 1, 'the room made by code');
    expect(list.rooms[0]).toMatchObject({ id: 'GONE', name: "Ann's room", host: 'Ann', mode: 'manual' });
  });

  it('names a room as asked, within bounds, and gives every room its own id', async () => {
    const server = await boot({ maxRoomCreatesPerMinute: 100, maxSocketsPerAddress: 100 });
    const list = await listener(server);
    const bad = await connect(server);
    expect(await bad.create('Ann', { roomName: 42 })).toEqual({ t: 'error', text: 'Bad room name.' });
    expect(server.roomCount()).toBe(0);
    const long = await host(server, 'Ann', { roomName: 'x'.repeat(LIMITS.maxRoomName + 1) });
    const blank = await host(server, 'Bea', { roomName: '   ' });
    const nameless = await host(server, '');
    await list.listed((rooms) => rooms.length === 3, 'three rooms');
    // A name that does not fit is not cut short: the room is called after its host instead.
    expect(list.rooms.map((r) => r.name)).toEqual(["Ann's room", "Bea's room", "Player 1's room"]);
    const ids = new Set([long.room, blank.room, nameless.room]);
    for (let i = 0; i < 30; i++) ids.add((await host(server, 'H' + i)).room);
    expect(ids.size).toBe(33);
    expect([...ids].every((id) => /^[A-Z]{4}$/.test(id))).toBe(true);
  });

  it('gets a player back into their seat after a reload, by seat key, in a waiting room and in a game', async () => {
    const server = await boot();
    const list = await listener(server);
    const ann = await host(server, 'Ann');
    const bob = await joiner(server, ann.room, 'Bob');
    // A reload in the waiting room: the old socket is replaced, the seat and its number stay.
    const reloaded = await joiner(server, ann.room, 'Bob', bob.seatKey);
    expect(reloaded).toMatchObject({ seat: 1, seatKey: bob.seatKey, room: ann.room });
    expect((await bob.closed()).code).toBe(4001);

    await startGame([ann, reloaded]);
    const hand = reloaded.view.hand;
    reloaded.ws.terminate();
    await list.listed((rooms) => rooms[0]?.seats[1]?.connected === false, 'Bob away');
    const again = await joiner(server, ann.room, 'Bob', bob.seatKey);
    expect(again.view.hand).toEqual(hand);
    await list.listed((rooms) => rooms[0]?.seats[1]?.connected === true, 'Bob back');
    // A stranger gets no seat in a started game, with or without someone else's name.
    const late = await connect(server);
    expect(await late.join(ann.room, 'Cy', undefined, { create: false })).toMatchObject({ t: 'error', text: expect.stringMatching(/already started/) });
    expect(list.rooms[0]!.seats).toHaveLength(2);
  });
});

describe('watching a free table', () => {
  it('shows watchers the table every player sees: no hand, no library, no face-down card, nothing a player looks at', async () => {
    const server = await boot({ rng: seeded(9) });
    const players = [await host(server, 'Ann')];
    for (const name of ['Bob', 'Cy', 'Di']) players.push(await joiner(server, players[0]!.room, name));
    const early = await watcher(server, players[0]!.room);
    expect(early.msgs.map((m) => m.t)).toEqual(['spectator', 'room', 'state']);
    expect(early.view).toMatchObject({ seat: -1, started: false, hand: [], looking: [] });
    await startGame(players);
    const late = await watcher(server, players[0]!.room);
    for (const p of players) await p.until(() => p.roomInfo.spectators === 2, 'two watching, as every player is told');
    await early.until(() => early.roomInfo.spectators === 2, 'the earlier watcher told of the later one');

    const [ann, bob] = [players[0]!, players[1]!];
    const shown = ann.view.hand[0]!;
    const hidden = ann.view.hand[1]!;
    const told = ann.view.hand[2]!;
    ann.send({ t: 'move', iid: shown.iid, to: 'battlefield' });
    ann.send({ t: 'move', iid: hidden.iid, to: 'battlefield', faceDown: true });
    ann.send({ t: 'reveal', iids: [told.iid] });
    ann.send({ t: 'look', n: 3 });
    await ann.until(() => ann.view.looking.length === 3, 'three cards looked at');
    bob.send({ t: 'draw', n: 2 });
    await bob.until(() => bob.view.hand.length === 9, "Bob's draw");
    await ann.sync([...players, early, late]);

    for (const w of [early, late]) {
      const view = w.view;
      expect(view).toMatchObject({ seat: -1, started: true, hand: [], looking: [] });
      expect(view.players.map((p) => p.handCount)).toEqual([5, 9, 7, 7]);
      const field = view.players[0]!.zones.battlefield;
      // (A card that changes zone gets a new id, so the cards are told apart by what they show.)
      expect(field.map((c) => [c.ref, c.faceDown])).toEqual([
        [shown.ref, false],
        [null, true],
      ]);
      expect(view.revealed).toEqual([{ owner: 0, card: expect.objectContaining({ ref: told.ref }) }]);
      expect(w.frames.join('\n')).not.toContain(hidden.ref!.name);
      // Of all 240 cards a watcher has been sent the names of exactly the two every player was shown.
      const named = new Set(w.frames.join('\n').match(/DECK\d-card-\d\d\d/g));
      expect([...named].sort()).toEqual([shown.ref!.name, told.ref!.name].sort());
      expect(w.msgs.every((m) => ['spectator', 'room', 'state', 'log', 'cue', 'clocks'].includes(m.t))).toBe(true);
      expect(w.frames.join('\n')).not.toContain(ann.seatKey);
    }
    // The log lines and the attack cue come to a watcher as they come to the players.
    expect(early.hasLog(/^The game starts\./)).toBe(true);
    const active = players[ann.view.turn!.activeSeat]!;
    active.send({ t: 'attack', seat: (active.seat + 1) % 4 });
    await late.until(() => late.of('cue').length === 1, 'the attack cue');
    expect(late.of('cue')[0]).toMatchObject({ cue: 'attack', from: active.seat });
  });

  it('lets a watcher do nothing but watch and leave: every action and chat is refused, to them alone', async () => {
    const server = await boot({ rng: seeded(3) });
    const ann = await host(server, 'Ann');
    const bob = await joiner(server, ann.room, 'Bob');
    await startGame([ann, bob]);
    const eve = await watcher(server, ann.room);
    const before = JSON.stringify(ann.view);
    const tries: Record<string, unknown>[] = [
      { t: 'chat', text: 'hello' },
      { t: 'draw', n: 1 },
      { t: 'life', delta: -5 },
      { t: 'move', iid: ann.view.hand[0]!.iid, to: 'graveyard' },
      { t: 'look', n: 'all' },
      { t: 'passTurn' },
      { t: 'undo' },
      { t: 'start' },
      { t: 'settings', startingLife: 1 },
      { t: 'deck', cards: [], commanders: [] },
      { t: 'join', room: ann.room, name: 'Ann', seatKey: ann.seatKey },
    ];
    const mark = eve.msgs.length;
    for (const msg of tries) eve.send(msg);
    await eve.until(() => eve.errorsSince(mark).length === tries.length, 'a refusal for each');
    expect(new Set(eve.errorsSince(mark))).toEqual(new Set(['Spectators can only watch.']));
    eve.send({ t: 'playmat', hideOthers: true }); // what a client sends after any join: ignored, not an error
    await ann.sync([ann, bob, eve]);
    expect(eve.errorsSince(mark)).toHaveLength(tries.length);
    expect(ann.errorsSince(0)).toEqual([]);
    expect(JSON.stringify({ ...ann.view, log: [] })).toBe(JSON.stringify({ ...(JSON.parse(before) as object), log: [] }));
    expect(ann.view.log.some((line) => line.includes('hello'))).toBe(false);
    expect(ann.view.players).toHaveLength(2);
  });

  it('takes at most ' + RULES_LIMITS.maxSpectators + ' watchers a room, and closes them when the room goes', async () => {
    const { server, clock } = await bootClocked({ maxSocketsPerAddress: 50 });
    const ann = await host(server, 'Ann');
    const watchers: TestClient[] = [];
    for (let i = 0; i < RULES_LIMITS.maxSpectators; i++) watchers.push(await watcher(server, ann.room));
    const extra = await connect(server);
    expect(await extra.watch(ann.room)).toEqual({ t: 'error', text: 'This room has as many spectators as it can take.' });
    await ann.until(() => ann.roomInfo.spectators === RULES_LIMITS.maxSpectators, 'the count');
    expect(server.stats()).toMatchObject({ rooms: 1, emptyRooms: 0 });

    // Watchers do not hold a room open: with its players gone it runs out as it always did.
    ann.ws.terminate();
    await eventually(() => server.stats().emptyRooms === 1, 'the room to be empty of players');
    clock.advance(MIN); // the seat's grace
    clock.advance(2 * MIN); // the empty lobby's lifetime
    for (const w of watchers) expect((await w.closed()).code).toBe(1000);
    expect(server.roomCount()).toBe(0);
  });
});

describe('limits with the room list', () => {
  it('does not close a connection that asked for the list for not joining, but still closes a silent one', async () => {
    const { server, clock } = await bootClocked({ joinTimeoutMs: 10_000 });
    const list = await listener(server);
    const silent = await connect(server);
    const refused = await listener(server);
    expect(await refused.join('GONE', 'Ann', undefined, { create: false })).toMatchObject({ t: 'error' });
    clock.advance(10_000);
    expect((await silent.closed()).code).toBe(4000);
    clock.advance(60 * MIN);
    const ann = await host(server, 'Ann');
    await list.listed((rooms) => rooms.length === 1, 'a room, an hour on');
    await refused.listed((rooms) => rooms.length === 1, 'the same for a listener whose join was refused');
    expect(list.rooms[0]!.id).toBe(ann.room);
    expect(list.closeInfo).toBeNull();
  });

  it('counts a created room against the rooms an address may make a minute and the rooms open at once', async () => {
    let now = 7_000_000;
    const server = await boot({ maxRoomCreatesPerMinute: 2, maxRooms: 3, now: () => now });
    await host(server, 'Ann');
    await seated(server, 'CODE', 'Bob'); // an older client's join makes a room too, and counts the same
    const c = await connect(server);
    expect(await c.create('Cy')).toMatchObject({ t: 'error', text: expect.stringMatching(/created too many rooms/i) });
    expect(server.roomCount()).toBe(2);
    now += 61_000;
    expect(await c.create('Cy')).toMatchObject({ t: 'seat', seat: 0 });
    const d = await connect(server);
    expect(await d.create('Di')).toMatchObject({ t: 'error', text: expect.stringMatching(/too many rooms open/i) });
    expect(server.roomCount()).toBe(3);
  });

  it('holds create and rooms to the message limits like any other message', async () => {
    const server = await boot({ maxMessageBytes: 2000 });
    const c = await connect(server);
    c.send({ t: 'create', name: 'Ann', roomName: 'x'.repeat(3000) });
    await c.until(() => c.msgs.length === 1, 'a refusal');
    expect(c.msgs[0]).toMatchObject({ t: 'error', text: expect.stringMatching(/too large/i) });
    c.send({ t: 'rooms', padding: 'x'.repeat(3000) });
    await c.until(() => c.msgs.length === 2, 'a second refusal');
    expect(c.msgs[1]).toMatchObject({ t: 'error', text: expect.stringMatching(/too large/i) });
    expect(server.roomCount()).toBe(0);
  });
});

// ---- a watcher's socket against the players' sockets ----------------------------------------------

/** Card names as testkit's deck() makes them. */
const CARD = /DECK\d-card-\d\d\d/g;
const namesIn = (text: string): string[] => text.match(CARD) ?? [];

describe('a watcher\'s socket, frame by frame', () => {
  const GAMES = 6;
  const STEPS = 40;

  it('is never sent a card name that some player has not been sent too, over ' + GAMES + ' random games of ' + STEPS + ' actions', async () => {
    const server = await boot({ rateLimit: { perSecond: 10_000, burst: 10_000 }, maxRoomCreatesPerMinute: 100, maxSocketsPerAddress: 100 });
    let scanned = 0;
    for (let game = 1; game <= GAMES; game++) {
      const pick = seeded(game * 31 + 7);
      const int = (n: number): number => Math.floor(pick() * n);
      const one = <T,>(xs: readonly T[]): T => xs[int(xs.length)]!;
      const players = [await host(server, 'P0')];
      for (let i = 1; i < 3; i++) players.push(await joiner(server, players[0]!.room, 'P' + i));
      const watchers = [await watcher(server, players[0]!.room)];
      await startGame(players);
      /** How many frames of each socket have been read. */
      const read = new Map<TestClient, number>();
      /** Every card name each player has ever been sent. */
      const known = players.map(() => new Set<string>());

      const check = (step: number, action: string): void => {
        players.forEach((p, seat) => {
          for (const frame of p.frames.slice(read.get(p) ?? 0)) for (const name of namesIn(frame)) known[seat]!.add(name);
          read.set(p, p.frames.length);
        });
        for (const w of watchers) {
          const from = read.get(w) ?? 0;
          read.set(w, w.frames.length);
          w.frames.slice(from).forEach((frame, i) => {
            scanned += 1;
            const msg = w.msgs[from + i] as AnyServerMsg;
            expect(['spectator', 'room', 'state', 'log', 'cue', 'clocks'], `game ${game} step ${step}`).toContain(msg.t);
            if (msg.t === 'state') expect(msg.view, `game ${game} step ${step}`).toMatchObject({ seat: -1, hand: [], looking: [] });
            for (const name of namesIn(frame)) {
              const hiddenFrom = known.findIndex((names) => !names.has(name));
              expect(hiddenFrom, `game ${game} step ${step} (${action}): the watcher was sent ${name}, which seat ${hiddenFrom} has never been shown`).toBe(-1);
            }
          });
        }
      };

      for (let step = 1; step <= STEPS; step++) {
        const seat = int(players.length);
        const p = players[seat]!;
        const me = p.view.players[seat]!;
        const own = [...p.view.hand, ...p.view.looking, ...me.zones.battlefield, ...me.zones.graveyard, ...me.zones.exile].map((c) => c.iid);
        const card = (): string => (own.length > 0 ? one(own) : 'none');
        const roll = int(20);
        let msg: Record<string, unknown>;
        if (roll === 0 && watchers.length < 3) {
          watchers.push(await watcher(server, players[0]!.room));
          msg = { t: 'chat', text: 'a watcher arrives' };
        } else if (roll < 7) msg = { t: 'move', iid: card(), to: one(['battlefield', 'graveyard', 'exile', 'hand', 'library']), ...(pick() < 0.4 ? { faceDown: true } : {}) };
        else if (roll < 9) msg = { t: 'draw', n: 1 + int(2) };
        else if (roll < 11) msg = { t: 'look', n: 1 + int(4) };
        else if (roll < 12) msg = { t: 'reveal', iids: [card()] };
        else if (roll < 13) msg = { t: 'hideRevealed' };
        else if (roll < 14) msg = { t: 'mill', n: 1 + int(2), to: 'graveyard' };
        else if (roll < 15) msg = { t: 'faceDown', iid: card(), down: pick() < 0.6 };
        else if (roll < 16) msg = { t: 'undo' };
        else if (roll < 17) msg = { t: 'mulligan' };
        else if (roll < 18) msg = { t: 'closeLook' };
        else if (roll < 19) msg = { t: 'shuffle' };
        else msg = { t: 'passTurn' };
        p.send(msg);
        // A chat after it: once everyone has that line, everyone has all the action caused.
        await p.sync([...players, ...watchers]);
        check(step, seat + ' ' + JSON.stringify(msg));
      }
      for (const c of [...players, ...watchers]) c.ws.terminate();
    }
    // The watchers really were sent frames, and some of them named cards.
    expect(scanned).toBeGreaterThan(GAMES * STEPS);
  }, 60_000);
});
