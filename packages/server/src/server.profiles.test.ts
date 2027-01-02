// What players are told of a finished rules game, over real WebSocket messages: each seat its own
// result and nothing of anyone else's, spectators nothing, and again on coming back. Invented cards only.
import { describe, expect, it } from 'vitest';
import { NAME_PATTERN, rulesCards, rulesDeck } from './game/rules/testkit.js';
import { seeded } from './game/testkit.js';
import { boot, connect, eventually, type TestClient } from './testkit.js';
import type { RunningServer } from './server.js';

const fast = () => ({ rateLimit: { perSecond: 10_000, burst: 10_000 }, rng: seeded(11) });

const results = (c: TestClient) => c.of('gameResult');

/** A started rules game between Ann and Bob, with someone watching. */
async function game(server: RunningServer) {
  const ann = await connect(server);
  await ann.create('Ann', { mode: 'rules' });
  const bob = await connect(server);
  await bob.join(ann.room, 'Bob');
  const watcher = await connect(server);
  await watcher.watch(ann.room);
  for (const [i, c] of [ann, bob].entries()) {
    c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
    c.send(rulesDeck('S' + i));
  }
  await ann.until(() => ann.of('rulesSummary').at(-1)!.seats.filter((s) => s.hasDeck).length === 2, 'both decks');
  for (const p of [ann, bob]) p.send({ t: 'start' });
  await bob.until(() => bob.of('rulesView').length > 0, 'the game');
  return { ann, bob, watcher };
}

/** The player concedes, and `to` sees the game end. */
async function concede(c: TestClient, to: TestClient): Promise<void> {
  c.send({ t: 'rules', action: { t: 'concede' }, v: c.of('rulesView').at(-1)!.v });
  await to.until(() => (to.of('rulesView').at(-1)!.view as { result: unknown }).result !== null, 'the result');
}

describe('game results', () => {
  it('tells each player exactly their own seat, once', async () => {
    const server = await boot(fast());
    const { ann, bob, watcher } = await game(server);
    expect([...results(ann), ...results(bob)]).toEqual([]);
    await concede(bob, ann);
    for (const p of [ann, bob]) await p.until(() => results(p).length > 0, 'a result');
    // Later traffic does not repeat it.
    ann.send({ t: 'chat', text: 'good game' });
    for (const c of [ann, bob, watcher]) await c.until(() => c.hasLog(/good game/) || c.frames.some((f) => f.includes('good game')), 'the chat');

    expect(results(ann)).toHaveLength(1);
    expect(results(bob)).toHaveLength(1);
    expect(results(ann)[0]).toMatchObject({ won: true, draw: false, players: 2, place: 1, unearned: 'short', deck: { name: 'S0K000' } });
    expect(results(bob)[0]).toMatchObject({ won: false, draw: false, players: 2, place: 2, deck: { name: 'S1K000' } });
    expect(results(ann)[0]!.gameId).toBe(results(bob)[0]!.gameId);
    expect(Object.keys(results(ann)[0]!).sort()).toEqual(['advanced', 'deck', 'draw', 'gameId', 'mvp', 'place', 'players', 'seconds', 'stats', 't', 'table', 'unearned', 'won']);
    // Commanders are public in the game itself; of the other seat's cards the result frames name nothing else.
    const sent = (c: TestClient) => c.frames.filter((f) => f.includes('"gameResult"')).join();
    const names = (c: TestClient) => [...new Set(sent(c).match(NAME_PATTERN))].sort();
    const commanderAnd = (c: TestClient, other: string) => names(c).filter((n) => n.startsWith(other));
    expect(commanderAnd(ann, 'S1')).toEqual(['S1K000']);
    expect(commanderAnd(bob, 'S0')).toEqual(['S0K000']);
    expect(results(bob)[0]!.table.map((p) => [p.name, p.deck, p.won, p.you])).toEqual([['Ann', 'S0K000', true, false], ['Bob', 'S1K000', false, true]]);
  });

  it('tells spectators nothing', async () => {
    const server = await boot(fast());
    const { ann, watcher } = await game(server);
    await concede(ann, watcher);
    const late = await connect(server);
    await late.watch(ann.room);
    expect([...results(watcher), ...results(late)]).toEqual([]);
  });

  it('tells who left with a bet how the game ended, at once or when they ask, also once the room is gone', async () => {
    const server = await boot(fast());
    const { ann, bob, watcher } = await game(server);
    const endings = (c: TestClient) => c.of('gameEnded');
    watcher.send({ t: 'leave' });
    const home = await connect(server);
    home.send({ t: 'rooms', bets: [ann.room, 'NONE', 7] });
    const other = await connect(server);
    await other.listen();
    await home.until(() => home.of('roomList').length > 0, 'the list');
    expect(endings(home)).toEqual([]);
    await concede(bob, ann);
    await home.until(() => endings(home).length > 0, 'the ending');
    expect(endings(home)).toMatchObject([{ room: ann.room, life: [40, 40], turns: 0, rows: [{ name: 'Ann', won: true }, { name: 'Bob', won: false }] }]);
    for (const p of [ann, bob]) p.send({ t: 'leave' });
    await eventually(() => server.roomCount() === 0, 'the room to go');
    const late = await connect(server);
    late.send({ t: 'rooms', bets: [ann.room] });
    await late.until(() => endings(late).length > 0, 'the ending');
    expect(endings(late)).toEqual(endings(home));
    expect([...endings(other), ...endings(ann)]).toEqual([]);
  });

  it('does not tell a watcher off for the level their app sends', async () => {
    const server = await boot(fast());
    const { watcher } = await game(server);
    watcher.send({ t: 'myLevel', level: 3 });
    watcher.send({ t: 'chat', text: 'hi' });
    await watcher.until(() => watcher.errorsSince().length > 0, 'the chat refused');
    expect(watcher.errorsSince()).toHaveLength(1);
  });

  it('tells a player again when they take their seat back, and one who was away at the end', async () => {
    const server = await boot(fast());
    const { ann, bob } = await game(server);
    bob.ws.terminate();
    await ann.until(() => ann.view.players[1]!.connected === false, 'Bob gone');
    ann.send({ t: 'rules', action: { t: 'concede' }, v: ann.of('rulesView').at(-1)!.v });
    await ann.until(() => results(ann).length > 0, 'a result');

    const back = await connect(server);
    await back.join(ann.room, 'Bob', bob.seatKey);
    await back.until(() => results(back).length > 0, 'the missed result');
    expect(results(back)).toEqual([expect.objectContaining({ gameId: results(ann)[0]!.gameId, won: true, deck: expect.objectContaining({ name: 'S1K000' }) })]);

    const again = await connect(server);
    await again.join(ann.room, 'Ann', ann.seatKey);
    await again.until(() => results(again).length > 0, 'the result again');
    const { table, ...rest } = results(ann)[0]!;
    expect(results(again)[0]).toEqual({ ...rest, table });
  });
});

describe('a finished game\'s room', () => {
  it('is kept for a player whose connection dropped before the end, until they have their result', async () => {
    const server = await boot(fast());
    const ann = await connect(server);
    await ann.create('Ann', { mode: 'rules' });
    const bob = await connect(server);
    await bob.join(ann.room, 'Bob');
    const cat = await connect(server);
    await cat.join(ann.room, 'Cat');
    for (const [i, c] of [ann, bob, cat].entries()) {
      c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
      c.send(rulesDeck('S' + i));
    }
    await ann.until(() => ann.of('rulesSummary').at(-1)!.seats.filter((s) => s.hasDeck).length === 3, 'every deck');
    for (const p of [ann, bob, cat]) p.send({ t: 'start' });
    await cat.until(() => cat.of('rulesView').length > 0, 'the game');

    cat.ws.terminate();
    await ann.until(() => ann.view.players[2]!.connected === false, 'Cat gone');
    // The other two leave, which concedes: Cat has won, and nobody is connected.
    for (const c of [ann, bob]) {
      c.send({ t: 'leave' });
      expect((await c.closed()).code).toBe(1000);
    }
    expect(server.roomCount()).toBe(1);

    const back = await connect(server);
    expect(await back.join(ann.room, 'Cat', cat.seatKey, { create: false })).toMatchObject({ t: 'seat', seat: 2 });
    await back.until(() => results(back).length > 0, 'the missed result');
    expect(results(back)).toEqual([expect.objectContaining({ won: true, place: 1, players: 3 })]);
    // Bob's leaving ended the game, so he was told as he went. Ann conceded before the end: the room is still kept for her.
    expect(results(bob)).toHaveLength(1);
    expect(results(ann)).toEqual([]);
    back.ws.close();
    await back.closed();
    expect(server.roomCount()).toBe(1);
    const annBack = await connect(server);
    await annBack.join(ann.room, 'Ann', ann.seatKey, { create: false });
    await annBack.until(() => results(annBack).length > 0, 'the result of the game Ann left');
    expect(results(annBack)).toEqual([expect.objectContaining({ won: false, players: 3 })]);
    // Everyone told, there is nothing left to come back for.
    annBack.ws.close();
    await eventually(() => server.roomCount() === 0, 'the room to go');
  });

  it('leaves the list at once and is discarded when the last player leaves, each leaver told the result', async () => {
    const server = await boot(fast());
    const { ann, bob, watcher } = await game(server);
    const list = await connect(server);
    await list.listen();
    expect(list.rooms).toHaveLength(1);
    // Leaving concedes: the leaver is told its result before the socket closes.
    bob.send({ t: 'leave' });
    expect((await bob.closed()).code).toBe(1000);
    expect(results(bob)).toEqual([expect.objectContaining({ won: false })]);
    await list.listed((rooms) => rooms.length === 0, 'the finished game unlisted');
    expect(server.roomCount()).toBe(1); // Ann is still looking at the result
    ann.send({ t: 'leave' });
    expect((await ann.closed()).code).toBe(1000);
    expect((await watcher.closed()).code).toBe(1000);
    expect(server.roomCount()).toBe(0);
  });

  /** A started rules game of three, each with their own invented deck. */
  async function three(server: RunningServer) {
    const ann = await connect(server);
    await ann.create('Ann', { mode: 'rules' });
    const bob = await connect(server);
    await bob.join(ann.room, 'Bob');
    const cat = await connect(server);
    await cat.join(ann.room, 'Cat');
    for (const [i, c] of [ann, bob, cat].entries()) {
      c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
      c.send(rulesDeck('S' + i));
    }
    await ann.until(() => ann.of('rulesSummary').at(-1)!.seats.filter((s) => s.hasDeck).length === 3, 'every deck');
    for (const p of [ann, bob, cat]) p.send({ t: 'start' });
    await cat.until(() => cat.of('rulesView').length > 0, 'the game');
    return { ann, bob, cat };
  }

  it('is kept for a player who conceded before the end, who is told their loss once on coming back', async () => {
    const server = await boot(fast());
    const { ann, bob, cat } = await three(server);
    // Cat leaves on purpose, which concedes; the other two play on, so there is no result yet.
    cat.send({ t: 'leave' });
    expect((await cat.closed()).code).toBe(1000);
    expect(results(cat)).toEqual([]);
    await ann.until(() => ann.hasLog(/Cat left the game and conceded/), 'Cat conceding');
    await concede(bob, ann);
    for (const p of [ann, bob]) await p.until(() => results(p).length > 0, 'a result');
    // Both leave: nobody is connected, and Cat has not been told.
    for (const c of [ann, bob]) {
      c.send({ t: 'leave' });
      expect((await c.closed()).code).toBe(1000);
    }
    expect(server.roomCount()).toBe(1);

    const back = await connect(server);
    expect(await back.join(ann.room, 'Cat', cat.seatKey, { create: false })).toMatchObject({ t: 'seat', seat: 2 });
    await back.until(() => results(back).length > 0, 'the result of the game Cat left');
    expect(results(back)).toEqual([expect.objectContaining({ gameId: results(ann)[0]!.gameId, won: false, draw: false, players: 3, deck: expect.objectContaining({ name: 'S2K000' }) })]);
    expect(results(back)[0]!.place).toBeGreaterThan(1);
    // The same seat a second time is not told a second time on that connection, and the room has nothing left to wait for.
    back.send({ t: 'chat', text: 'thanks' });
    await back.until(() => back.hasLog(/thanks/) || back.frames.some((f) => f.includes('thanks')), 'the chat');
    expect(results(back)).toHaveLength(1);
    back.ws.close();
    await eventually(() => server.roomCount() === 0, 'the room to go');
  });

  it('tells a player who conceded and came back to watch, when the game ends', async () => {
    const server = await boot(fast());
    const { ann, bob, cat } = await three(server);
    cat.send({ t: 'leave' });
    expect((await cat.closed()).code).toBe(1000);
    const back = await connect(server);
    await back.join(ann.room, 'Cat', cat.seatKey, { create: false });
    expect(results(back)).toEqual([]);
    await concede(bob, ann);
    await back.until(() => results(back).length > 0, 'the result');
    expect(results(back)).toEqual([expect.objectContaining({ gameId: results(ann)[0]!.gameId, won: false, players: 3 })]);
    // Told already: with everyone gone the room is not kept for Cat.
    for (const c of [ann, bob, back]) {
      c.send({ t: 'leave' });
      expect((await c.closed()).code).toBe(1000);
    }
    expect(server.roomCount()).toBe(0);
  });
});

describe('player ids', () => {
  const ANN = 'a'.repeat(32);
  const BOB = 'b'.repeat(32);

  it('puts the ids sent on create and join in the finished game, also after a rejoin without one', async () => {
    const server = await boot(fast());
    const ann = await connect(server);
    await ann.create('Ann', { mode: 'rules', playerId: ANN });
    const first = await connect(server);
    const seat = await first.join(ann.room, 'Bob', undefined, { playerId: BOB });
    expect(seat.t).toBe('seat');
    const bob = await connect(server);
    await bob.join(ann.room, 'Bobby', (seat as { seatKey: string }).seatKey);
    for (const [i, c] of [ann, bob].entries()) {
      c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
      c.send(rulesDeck('S' + i));
    }
    await ann.until(() => ann.of('rulesSummary').at(-1)!.seats.filter((s) => s.hasDeck).length === 2, 'both decks');
    for (const p of [ann, bob]) p.send({ t: 'start' });
    await bob.until(() => bob.of('rulesView').length > 0, 'the game');
    await concede(bob, ann);
    await ann.until(() => results(ann).length > 0, 'a result');
    expect(results(ann)[0]!.table.map((p) => [p.name, p.playerId])).toEqual([['Ann', ANN], ['Bobby', BOB]]);
  });

  it('seats a player whose id is not one, and records none', async () => {
    const server = await boot(fast());
    const ann = await connect(server);
    expect((await ann.create('Ann', { mode: 'rules', playerId: '<b>' })).t).toBe('seat');
    const bob = await connect(server);
    expect((await bob.join(ann.room, 'Bob', undefined, { playerId: 5 })).t).toBe('seat');
    for (const [i, c] of [ann, bob].entries()) {
      c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
      c.send(rulesDeck('S' + i));
    }
    await ann.until(() => ann.of('rulesSummary').at(-1)!.seats.filter((s) => s.hasDeck).length === 2, 'both decks');
    for (const p of [ann, bob]) p.send({ t: 'start' });
    await bob.until(() => bob.of('rulesView').length > 0, 'the game');
    await concede(bob, ann);
    await ann.until(() => results(ann).length > 0, 'a result');
    expect(results(ann)[0]!.table.map((p) => p.playerId)).toEqual([undefined, undefined]);
  });
});

describe('a seat at a game table', () => {
  it('is left when its connection goes to the card rooms', async () => {
    const server = await boot(fast());
    const ann = await connect(server);
    const bob = await connect(server);
    const send = (c: typeof ann, m: object) => c.send({ t: 'duel', ...m } as never);
    const frame = (c: typeof ann) => c.frames.filter((f) => f.includes('duelTable"')).at(-1);
    send(ann, { a: 'open', game: 'battleship', name: 'Ann', key: 'k', playerId: 'a'.repeat(32) });
    await ann.until(() => !!frame(ann), 'the table');
    send(bob, { a: 'sit', table: JSON.parse(frame(ann)!).id, name: 'Bob', key: 'k', playerId: 'b'.repeat(32) });
    await bob.until(() => !!frame(bob), 'the seat');
    expect(JSON.parse(frame(bob)!).players[0].here).toBe(true);
    ann.send({ t: 'rooms' });
    await bob.until(() => JSON.parse(frame(bob)!).players[0].here === false, 'the seat left');
  });
});
