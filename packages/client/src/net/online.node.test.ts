// The one end-to-end proof: the real server and players using the client's own connection and room
// client over real websockets. A TCP relay per player lets a test cut one line.
import { existsSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import type { CardRef, ClientMsg, PlayerView } from '@proxytable/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type RunningServer } from '../../../server/src/server.js';
import { DeckLoadError, loadIndex, type CardIndex } from '../data/cardIndex.js';
import { createMemoryStore } from '../data/kvStore.js';
import { createInlineParser } from '../data/workerParser.js';
import { dirFromFileList } from '../fs/fileListFolder.js';
import { fileListOf, nodeDir } from '../testing/nodeFs.js';
import { until } from '../testing/until.js';
import { deckChoice, summarizeDeck } from '../ui/lobbyModel.js';
import { connect, type SocketLike } from './connection.js';
import { createRoomClient, type DeckChoice } from './roomClient.js';
import { createSeatStore, memoryStrings, type StringStore } from './seatStore.js';

const cleanups: (() => void | Promise<void>)[] = [];
/** The room of the test: the first player creates it, and the id the server gave is where the others join. */
let roomId: string | null = null;
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  roomId = null;
});

async function boot(options: { seatGraceMs?: number } = {}): Promise<RunningServer & { url: string }> {
  const server = await startServer({ port: 0, host: '127.0.0.1', bookieZoneMs: 0, ...options });
  cleanups.push(() => server.close());
  return Object.assign(server, { url: `ws://127.0.0.1:${server.port}/ws` });
}

/** Forwards to the server until `cut()`, which drops the line the way a lost network does. */
async function relay(port: number): Promise<{ url: string; cut(): void }> {
  const live = new Set<net.Socket>();
  const listener = net.createServer((client) => {
    const upstream = net.connect(port, '127.0.0.1');
    for (const [socket, other] of [[client, upstream], [upstream, client]] as const) {
      live.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => {
        live.delete(socket);
        other.destroy();
      });
    }
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
  const cut = () => {
    for (const socket of live) socket.destroy();
  };
  cleanups.push(() => {
    cut();
    listener.close();
  });
  return { url: `ws://127.0.0.1:${(listener.address() as net.AddressInfo).port}/ws`, cut };
}

function player(url: string, name: string, deck: DeckChoice | null, storage: StringStore = memoryStrings()) {
  const received: string[] = [];
  const sent: ClientMsg[] = [];
  const errors: string[] = [];
  let sockets = 0;
  const seats = createSeatStore(storage);
  const conn = connect(url, roomId ?? '', name, {
    seats,
    ...(roomId === null ? { create: { mode: 'manual' as const } } : {}),
    createSocket: (to) => {
      sockets += 1;
      const ws = new WebSocket(to);
      ws.addEventListener('message', (event) => received.push(String(event.data)));
      const send = ws.send.bind(ws);
      ws.send = (data) => {
        sent.push(JSON.parse(String(data)) as ClientMsg);
        send(data);
      };
      return ws as unknown as SocketLike;
    },
  });
  conn.onMessage((m) => {
    if (m.t === 'seat' && m.room) roomId = m.room;
  });
  const room = createRoomClient(conn, deck, seats);
  room.onError((text) => errors.push(text));
  cleanups.push(() => room.leave());
  return {
    conn,
    room,
    storage,
    received,
    sent,
    errors,
    get sockets() {
      return sockets;
    },
    get view(): PlayerView {
      return room.view!;
    },
    get me() {
      return room.view!.players[room.view!.seat]!;
    },
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Player = ReturnType<typeof player>;
const bothHaveDecks = (host: Player) => host.view.players.length === 2 && host.view.players.every((q) => q.hasDeck);
/** One readies up, and the other presses Start once the vote is in: the first to press it is told who is waited for. */
const startTogether = async (one: Player, other: Player): Promise<void> => {
  one.room.send({ t: 'ready', on: true });
  await until(() => other.room.info!.ready!.includes(one.view.seat), 'the ready vote');
  other.room.send({ t: 'start' });
};
const deckSends = (p: Player) => p.sent.filter((m) => m.t === 'deck');
const ref = (name: string): CardRef => ({ name, set: 'TST', num: '1' });
const deckFor = (who: string): DeckChoice => ({
  cards: [...Array.from({ length: 40 }, (_, i) => ref(`${who} Secret ${i}`)), ref(`${who} Boss`)],
  commanders: [ref(`${who} Boss`)],
});

describe('two players against the real server', () => {
  it('join, choose decks, start, draw, pass the turn, drop, return and get taken over', async () => {
    const server = await boot();
    const lineA = await relay(server.port);
    const lineB = await relay(server.port);
    const ann = player(lineA.url, 'Ann', deckFor('Ann'));
    await until(() => ann.view.players.length === 1, 'Ann to be seated');
    const bob = player(lineB.url, 'Bob', deckFor('Bob'));
    const both = [ann, bob];
    await until(() => both.every(bothHaveDecks), 'both decks');

    await startTogether(ann, bob);
    await until(() => both.every((p) => p.view.started), 'the game to start');
    expect(ann.view.hand).toHaveLength(7);
    expect(bob.view.hand).toHaveLength(7);
    expect(ann.me.zones.command.map((c) => c.ref?.name)).toEqual(['Ann Boss']);
    expect(ann.me.libraryCount).toBe(33);

    // Turn 1: the first player has no turn draw, but can draw by hand. Then the turn passes.
    const [first, second] = ann.view.turn!.activeSeat === ann.view.seat ? [ann, bob] : [bob, ann];
    first.room.send({ t: 'phase', phase: 'Draw' });
    first.room.send({ t: 'draw', n: 1 });
    await until(() => first.view.hand.length === 8, 'the drawn card');
    first.room.send({ t: 'passTurn' });
    await until(() => second.view.turn!.activeSeat === second.view.seat && second.view.hand.length === 8, 'the next turn');
    expect(second.view.turn).toMatchObject({ number: 2, phase: 'Main1' });

    // Hands and libraries never cross the wire to the other player.
    await until(() => bob.view.players[ann.view.seat]!.handCount === ann.view.hand.length, 'Bob to be up to date');
    expect(bob.received.join('\n')).not.toContain('Ann Secret');
    expect(ann.received.join('\n')).not.toContain('Bob Secret');

    // A card that is played becomes public.
    const played = ann.view.hand[0]!;
    ann.room.send({ t: 'move', iid: played.iid, to: 'battlefield' });
    await until(() => bob.view.players[ann.view.seat]!.zones.battlefield.length === 1, 'the played card');
    expect(bob.view.players[ann.view.seat]!.zones.battlefield[0]!.ref?.name).toBe(played.ref!.name);

    // Bob's line drops: same seat and same hand when it comes back.
    const bobHand = bob.view.hand;
    const bobSeat = bob.view.seat;
    const socketsBefore = bob.sockets;
    lineB.cut();
    await until(() => bob.room.status.state === 'waiting', 'Bob to notice');
    await until(() => ann.view.players[bobSeat]!.connected === false, 'Ann to see Bob gone');
    await until(() => bob.room.status.state === 'joined' && ann.view.players[bobSeat]!.connected, 'Bob to return');
    await until(() => bob.view.players[bobSeat]!.connected, 'Bob to have the new state');
    expect(bob.view.seat).toBe(bobSeat);
    expect(bob.view.hand).toEqual(bobHand);
    expect(bob.sockets).toBe(socketsBefore + 1);
    expect(deckSends(bob)).toHaveLength(1);
    expect(bob.errors).toEqual([]);

    // A second tab with Ann's seat key (a duplicated tab) takes the seat; the first one stays out.
    const annHand = ann.view.hand;
    const tab = player(lineA.url, 'Ann', deckFor('Ann'), ann.storage);
    await until(() => ann.room.status.state === 'taken-over' && tab.view.players.length === 2, 'the takeover');
    await sleep(1500);
    expect(ann.room.status).toEqual({ state: 'taken-over' });
    expect(ann.sockets).toBe(1);
    expect(tab.room.status).toEqual({ state: 'joined' });
    expect(tab.view.seat).toBe(ann.view.seat);
    expect(tab.view.hand).toEqual(annHand);
    expect(deckSends(tab)).toEqual([]);
    expect(tab.errors).toEqual([]);
  }, 30_000);

  it('leaving the lobby frees the seat, and leaving a game keeps it', async () => {
    const server = await boot();
    const { url } = server;
    const ann = player(url, 'Ann', deckFor('Ann'));
    await until(() => ann.view.players.length === 1, 'Ann to be seated');
    const storage = memoryStrings();
    const bob = player(url, 'Bob', deckFor('Bob'), storage);
    await until(() => ann.view.players.length === 2, 'Bob to be seated');
    await until(() => bob.view.players.length === 2, 'Bob to have a state');

    bob.room.leave();
    await until(() => ann.view.players.length === 1, 'the seat to be freed');
    // The client forgets its seat key when the server confirms; Ann may hear of the free seat first.
    await until(() => createSeatStore(storage).seatKey(roomId!) === undefined, 'Bob to forget the freed seat');

    const again = player(url, 'Bob', deckFor('Bob'), storage);
    await until(() => bothHaveDecks(ann), 'Bob back with a deck');
    await startTogether(ann, again);
    await until(() => ann.view.started && again.view.started, 'the start');

    again.room.leave();
    await until(() => ann.view.players[1]!.connected === false, 'Bob gone from the game');
    expect(createSeatStore(storage).seatKey(roomId!)).toBeDefined();
    const returned = player(url, 'Bob', null, storage);
    await until(() => returned.view.started && returned.view.hand.length === 7, 'Bob back in the game');
    expect(returned.view.seat).toBe(1);
    expect([ann.errors, returned.errors]).toEqual([[], []]);
  }, 20_000);

  it('a player back after their lobby seat was freed simply joins as new, deck and all', async () => {
    const server = await boot({ seatGraceMs: 100 });
    const lineB = await relay(server.port);
    const ann = player(server.url, 'Ann', deckFor('Ann'));
    await until(() => ann.view.players.length === 1, 'Ann to be seated');
    const bob = player(lineB.url, 'Bob', deckFor('Bob'));
    await until(() => bothHaveDecks(ann), 'both decks');

    // The first retry comes after 500 ms, long after the 100 ms this server holds a lobby seat.
    lineB.cut();
    await until(() => ann.view.players.length === 1, 'the seat to be freed');
    await until(() => bothHaveDecks(ann), 'Bob back with a deck');
    expect(ann.view.players[1]!.name).toBe('Bob');
    expect(bob.room.status).toEqual({ state: 'joined' });
    expect(deckSends(bob)).toHaveLength(2);
    expect(bob.errors).toEqual([]);
  }, 20_000);

  it('a newcomer to a started game is told why and is not retried', async () => {
    const server = await boot();
    const { url } = server;
    const ann = player(url, 'Ann', deckFor('Ann'));
    await until(() => ann.view.players[0]!.hasDeck, 'the deck');
    ann.room.send({ t: 'start' });
    await until(() => ann.view.started, 'the start');
    const late = player(url, 'Late', deckFor('Late'));
    await until(() => late.room.status.state === 'refused', 'the refusal');
    expect(late.errors).toEqual([
      'The game has already started and takes no new players. To get your seat back, join with the exact name you played as.',
    ]);
    await sleep(700);
    expect(late.sockets).toBe(1);
  }, 20_000);

  it('a new tab with no seat key and no deck gets the seat back by name', async () => {
    const server = await boot();
    const { url } = server;
    const ann = player(url, 'Ann', deckFor('Ann'));
    await until(() => ann.view.players.length === 1, 'Ann to be seated');
    const oldTab = memoryStrings();
    const bob = player(url, 'Bob', deckFor('Bob'), oldTab);
    await until(() => bothHaveDecks(ann), 'both decks');
    await startTogether(ann, bob);
    await until(() => ann.view.started && bob.view.started, 'the start');
    const hand = bob.view.hand;
    bob.room.leave(); // the tab is gone
    await until(() => ann.view.players[1]!.connected === false, 'Bob gone');

    const newTab = memoryStrings();
    const back = player(url, 'bob', null, newTab);
    await until(() => back.view.started && back.view.hand.length === 7, 'Bob back in the game');
    expect(back.view.seat).toBe(1);
    expect(back.view.hand).toEqual(hand);
    expect(createSeatStore(newTab).seatKey(roomId!)).toBeDefined();
    expect(createSeatStore(newTab).seatKey(roomId!)).not.toBe(createSeatStore(oldTab).seatKey(roomId!));
    expect(deckSends(back)).toEqual([]);
    expect(back.errors).toEqual([]);
  }, 20_000);
});

const realDir = process.env.COCKATRICE_DIR;

describe.skipIf(!realDir)('two players with the real decks (COCKATRICE_DIR)', () => {
  it('loads the real folder both ways and plays the first two decks it finds', async (ctx) => {
    const store = createMemoryStore();
    const deps = { store, parser: createInlineParser(), remote: null };
    const index: CardIndex = await loadIndex(nodeDir(realDir!), () => {}, deps);
    // A folder without tokens.xml is allowed: the app says so, and nothing else may be wrong.
    expect(index.warnings.filter((w) => !(!existsSync(join(realDir!, 'tokens.xml')) && /tokens\.xml/.test(w)))).toEqual([]);

    // The file-input route over the same folder reuses the saved parse and sees the same decks.
    const progress: string[] = [];
    const listed = await loadIndex(dirFromFileList(await fileListOf(realDir!)), (line) => progress.push(line), deps);
    expect(progress.filter((line) => line.startsWith('Parsing'))).toEqual([]);
    expect(listed.byName.size).toBe(index.byName.size);
    expect(await listed.listDecks()).toEqual(await index.listDecks());

    // The decks it can play: not empty and not over the size limit. Fewer than two is fine (one plays itself).
    const playable = [];
    for (const { file } of await listed.listDecks()) {
      try {
        playable.push(summarizeDeck(file, await listed.loadDeck(file), listed));
      } catch (error) {
        // A deck the lobby would refuse is not part of this game; anything else is a real failure.
        if (!(error instanceof DeckLoadError)) throw error;
      }
    }
    if (playable.length === 0) {
      index.dispose();
      listed.dispose();
      return ctx.skip();
    }
    for (const deck of playable) {
      if (deck.missing.length > 0) console.warn(`${deck.file}: ${deck.missing.length} card(s) are not in this Cockatrice database: ${deck.missing.join('; ')}`);
    }
    const first = playable[0]!;
    const second = playable[1] ?? first;

    const server = await boot();
    const { url } = server;
    const ann = player(url, 'Ann', deckChoice(first, first.commanderZone));
    await until(() => ann.view.players.length === 1, 'Ann to be seated');
    const bob = player(url, 'Bob', deckChoice(second, second.commanderZone));
    await until(() => bothHaveDecks(ann), 'both decks');
    await startTogether(ann, bob);
    await until(() => ann.view.started && bob.view.started, 'the start');

    expect(ann.me.libraryCount + ann.view.hand.length).toBe(first.cards.length - first.commanderZone.length);
    expect(bob.me.libraryCount + bob.view.hand.length).toBe(second.cards.length - second.commanderZone.length);
    expect(ann.me.zones.command.map((c) => c.ref?.name)).toEqual(first.commanderZone.map((c) => c.name));
    expect(bob.me.zones.command.map((c) => c.ref?.name)).toEqual(second.commanderZone.map((c) => c.name));
    for (const p of [ann, bob]) {
      for (const card of p.view.hand) {
        // A card this database does not have is still dealt; the table shows it as missing.
        const known = listed.findCard(card.ref!);
        if (known) expect(known.name).toBe(card.ref!.name);
      }
    }
    for (const p of [ann, bob]) {
      const upload = p.sent.find((m) => m.t === 'deck')!;
      expect(JSON.stringify(upload).length).toBeLessThan(64 * 1024);
      if (upload.t === 'deck') for (const card of upload.cards) expect(Object.keys(card).sort()).toEqual(['name', 'num', 'set']);
    }
    expect([ann.errors, bob.errors]).toEqual([[], []]);
    index.dispose();
    listed.dispose();
  }, 120_000);
});
