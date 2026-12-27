// Everything the server does on a clock: join timeouts, pings, lobby seat grace, room lifetimes and
// shutdown. All on a ManualClock, so no test depends on how busy the machine is.
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { bootClocked, connect, deck, eventually, MIN, request, seated, startedPair } from './testkit.js';

describe('server timers', () => {
  it('closes a socket not seated within joinTimeoutMs (4000); a refused join gets a fresh window', async () => {
    const { server, clock } = await bootClocked({ joinTimeoutMs: 10_000 });
    const idle = await connect(server);
    const stuck = await connect(server);
    const retry = await connect(server);
    const joined = await seated(server, 'ABCD', 'Ann');
    expect(await stuck.join('ab1d', 'Bob')).toMatchObject({ t: 'error' }); // a refusal does not stop the clock
    clock.advance(9_000);
    expect(await retry.join('ab1d', 'Cy')).toMatchObject({ t: 'error' });
    clock.advance(1_000 - 1);
    // Still open: the server still answers it (a closing socket's messages are ignored).
    idle.send({ t: 'draw', n: 1 });
    await idle.until(() => idle.msgs.length === 1, 'an answer');
    expect(idle.closeInfo).toBeNull();

    clock.advance(1);
    expect((await idle.closed()).code).toBe(4000);
    expect((await stuck.closed()).code).toBe(4000);
    expect(idle.msgs.at(-1)).toMatchObject({ t: 'error', text: expect.stringMatching(/join/i) });
    clock.advance(8_000); // 9 s after its refusal
    expect(await retry.join('ABCD', 'Cy')).toMatchObject({ t: 'seat', seat: 1 });
    clock.advance(10 * 10_000);
    await joined.sync([joined, retry]);
    expect([joined.ws.readyState, retry.ws.readyState]).toEqual([WebSocket.OPEN, WebSocket.OPEN]); // the join cancelled their timers
    await eventually(() => server.stats().sockets === 2, 'the unseated sockets to be gone');
  });

  it('terminates a client that stops answering pings and shows its seat as disconnected', async () => {
    const { server, clock } = await bootClocked({ pingIntervalMs: 30_000 });
    const mute = await connect(server, { autoPong: false });
    await mute.join('ABCD', 'Ann');
    const live = await seated(server, 'ABCD', 'Bob');

    const pinged = new Promise((resolve) => live.ws.once('ping', resolve));
    clock.advance(30_000); // every socket is pinged
    await pinged;
    // The live client answered with a pong at once. The server's answer to a ping of its own, sent
    // after that pong, proves the server has read the pong (a ping does not count as being alive).
    await new Promise((resolve) => {
      live.ws.once('pong', resolve);
      live.ws.ping();
    });
    expect(mute.closeInfo).toBeNull();

    clock.advance(30_000); // the silent one missed a whole interval
    expect((await mute.closed()).code).toBe(1006);
    await live.until(() => live.view.players[0]!.connected === false, 'the silent client dropped');
    expect(live.view.players[1]!.connected).toBe(true);
    expect(live.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('frees a lobby seat whose socket closed, after seatGraceMs', async () => {
    const { server, clock } = await bootClocked({ seatGraceMs: 60_000 });
    const a = await seated(server, 'ROOM', 'Ann');
    const b = await seated(server, 'ROOM', 'Bob');
    b.ws.close();
    await a.until(() => a.view.players[1]?.connected === false, 'Bob shown as disconnected');
    clock.advance(60_000 - 1);
    await a.sync();
    expect(a.view.players).toHaveLength(2);
    clock.advance(1);
    await a.until(() => a.view.players.length === 1, "Bob's seat freed");
    expect(a.hasLog('Bob left')).toBe(true);
  });

  it('deletes an empty lobby, one-seat game and game after their own TTLs, only once nobody is connected', async () => {
    const { server, clock } = await bootClocked({ roomTtlMs: 30 * MIN, unstartedRoomTtlMs: 2 * MIN, soloRoomTtlMs: 5 * MIN });
    const { a, b } = await startedPair(server, 'GAME');
    const lobby = await seated(server, 'LOBB', 'Cy');
    const solo = await seated(server, 'SOLO', 'Di');
    solo.send(deck('DELTA'));
    solo.send({ t: 'start' });
    await solo.until(() => solo.view.started, 'the solo start');
    a.ws.close(); // Bob is still there
    await b.until(() => b.view.players[0]!.connected === false, 'Ann shown as disconnected');
    clock.advance(60 * MIN);
    expect(server.roomCount()).toBe(3);

    for (const c of [b, lobby, solo]) c.ws.close();
    await eventually(() => server.stats().emptyRooms === 3, 'every room to be empty');
    clock.advance(MIN - 1);
    expect(server.roomCount()).toBe(3);
    clock.advance(1);
    expect(server.roomCount()).toBe(2); // the lobby went: its seat's countdown left it with nobody
    clock.advance(4 * MIN);
    expect(server.roomCount()).toBe(1); // the one-seat game went

    // The game is still there: a player who comes back stops its clock.
    const back = await connect(server);
    expect(await back.join('GAME', 'Ann', a.seatKey)).toMatchObject({ t: 'seat', seat: 0, seatKey: a.seatKey });
    clock.advance(60 * MIN);
    expect(server.roomCount()).toBe(1);
    back.ws.close();
    await eventually(() => server.stats().emptyRooms === 1, 'the game to be empty again');
    clock.advance(30 * MIN - 1);
    expect(server.roomCount()).toBe(1);
    clock.advance(1);
    expect(server.roomCount()).toBe(0);

    // The same code then starts a fresh room, where the old seat key means nothing.
    const again = await connect(server);
    const reply = await again.join('GAME', 'Ann', a.seatKey);
    expect(reply).toMatchObject({ t: 'seat', seat: 0 });
    expect(again.seatKey).not.toBe(a.seatKey);
    expect(again.view.started).toBe(false);
  });

  it('keeps a started game for five minutes with nobody connected, unless told otherwise', async () => {
    const { server, clock } = await bootClocked();
    const { a, b } = await startedPair(server, 'GAME');
    a.ws.close();
    b.ws.close();
    await eventually(() => server.stats().emptyRooms === 1, 'the game to be empty');
    // A connection that blips, or a laptop that sleeps for a minute, loses nothing.
    clock.advance(MIN);
    const back = await connect(server);
    expect(await back.join('GAME', 'Ann', a.seatKey)).toMatchObject({ t: 'seat', seat: 0, seatKey: a.seatKey });
    expect(back.view.started).toBe(true);
    back.ws.close();
    await eventually(() => server.stats().emptyRooms === 1, 'the game to be empty again');
    clock.advance(5 * MIN - 1);
    expect(server.roomCount()).toBe(1);
    clock.advance(1);
    expect(server.roomCount()).toBe(0);
  });

  it('caps the lobby and one-seat lifetimes at roomTtlMs', async () => {
    const { server, clock } = await bootClocked({ roomTtlMs: MIN }); // the defaults are 2 and 5 minutes
    const lobby = await seated(server, 'LOBB', 'Ann');
    const solo = await seated(server, 'SOLO', 'Di');
    solo.send(deck('DELTA'));
    solo.send({ t: 'start' });
    await solo.until(() => solo.view.started, 'the solo start');
    lobby.ws.close();
    solo.ws.close();
    await eventually(() => server.stats().emptyRooms === 2, 'both rooms to be empty');
    clock.advance(MIN - 1);
    expect(server.roomCount()).toBe(2);
    clock.advance(1);
    expect(server.roomCount()).toBe(0);
  });

  it('close() leaves no timer behind, disconnects clients (1001), frees the port and may be called twice', async () => {
    const { server, clock } = await bootClocked({ pingIntervalMs: 30_000 });
    await connect(server); // never joins: its join timer is running
    const a = await seated(server, 'ABCD', 'Ann');
    await seated(server, 'ABCD', 'Bob');
    expect(clock.pending).toBeGreaterThan(0);
    await server.close();
    expect(clock.pending).toBe(0);
    expect((await a.closed()).code).toBe(1001);
    await expect(request(server.port, '/')).rejects.toThrow();
    await server.close();
  });
});

describe('rooms nobody is left in', () => {
  it('discards a started free-table game at once when every player leaves', async () => {
    const { server, clock } = await bootClocked();
    const { a, b } = await startedPair(server);
    for (const c of [a, b]) {
      c.send({ t: 'leave' });
      expect((await c.closed()).code).toBe(1000);
    }
    expect(server.roomCount()).toBe(0);
    clock.advance(0);
  });

  it('by default keeps a game everyone only dropped from for five minutes, one seat or more', async () => {
    const { server, clock } = await bootClocked();
    const { a, b } = await startedPair(server, 'GAME');
    const solo = await seated(server, 'SOLO', 'Di');
    solo.send(deck('DELTA'));
    solo.send({ t: 'start' });
    await solo.until(() => solo.view.started, 'the solo start');
    for (const c of [a, b, solo]) c.ws.terminate();
    await eventually(() => server.stats().emptyRooms === 2, 'both rooms to be empty');
    clock.advance(5 * MIN - 1);
    expect(server.roomCount()).toBe(2);
    clock.advance(1);
    expect(server.roomCount()).toBe(0);
  });
});
