// Hostile or careless clients: bad frames, floods, too many sockets or rooms. None reaches the game.
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { PLAYMAT_LIMITS } from '@proxytable/shared';
import { boot, bootClocked, connect, eventually, seated, startedPair } from './testkit.js';

const tooManyRooms = { t: 'error', text: expect.stringMatching(/too many rooms/i) };

describe('bad input never reaches the game', () => {
  it('answers every bad or oversize frame with an error, keeps the socket, and hands none to the game', async () => {
    const server = await boot({ maxStrikes: 1000 });
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    await a.sync([a, b]);
    const [aMark, bMark] = [a.msgs.length, b.msgs.length];
    const junk = ['not json', '{"t":', '[]', '"join"', '42', 'null', 'true', '{}', '{"t":7}', '{"t":"__proto__"}', '{"t":"nonsense"}'];
    for (const text of junk) a.ws.send(text);
    a.ws.send(Buffer.from([1, 2, 3]));
    a.send({ t: 'chat', text: 'oversize but valid', pad: 'x'.repeat(70 * 1024) }); // over the 64 KB limit
    await a.sync([a, b]);
    expect(a.typesSince(aMark)).toEqual([...Array(junk.length + 2).fill('error'), 'log', 'state']);
    expect(a.errorsSince(aMark).at(-1)).toMatch(/too large/i);
    expect(a.ws.readyState).toBe(WebSocket.OPEN);
    // Bob got only the sync's own log line and state: anything that reaches the game is broadcast.
    expect(b.typesSince(bMark)).toEqual(['log', 'state']);
    expect(b.frames.join('\n')).not.toContain('oversize but valid');
  });

  it('lets a pick of cards from outside the game be larger, up to its own limit, and nothing else in its name', async () => {
    const a = await seated(await boot({ maxStrikes: 1000 }), 'ABCD', 'Ann');
    const mark = a.msgs.length;
    const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 'Test Card ' + i, text: 'x'.repeat(4000) }));
    a.send({ t: 'rulesOutside', prompt: 'p', picks: [], cards: cards(40), v: 1 });
    a.send({ t: 'rulesOutside', prompt: 'p', picks: [], cards: cards(70), v: 1 });
    a.ws.send(`{"t":"rulesOutside","t":"chat","text":"${'x'.repeat(70_000)}"}`);
    await a.until(() => a.errorsSince(mark).length === 3, 'three refusals');
    // The first reached the room, which is not a rules room; the others stopped at the door.
    expect(a.errorsSince(mark).map((e) => /too large/i.test(e))).toEqual([false, true, true]);
  });

  it('closes a socket that sends a frame far beyond the limit (1009)', async () => {
    const c = await connect(await boot());
    c.ws.send('x'.repeat(PLAYMAT_LIMITS.maxMessageBytes + 128 * 1024));
    expect((await c.closed()).code).toBe(1009);
  });

  it('rate limits per socket: extra messages get an error and are dropped', async () => {
    const { server, clock } = await bootClocked({ rateLimit: { perSecond: 1, burst: 3 }, maxStrikes: 1000 });
    const a = await seated(server, 'ABCD', 'Ann'); // one token spent, two left: the clock stands still
    const b = await seated(server, 'ABCD', 'Bob');
    const mark = a.msgs.length;
    for (let i = 0; i < 10; i++) a.send({ t: 'chat', text: `spam ${i}` });
    await a.until(() => a.errorsSince(mark).length === 8, 'rate limit errors');
    await b.until(() => b.of('log').filter((m) => /Ann: spam/.test(m.text)).length === 2, 'the two that fit');
    expect(a.errorsSince(mark).every((e) => /slow down/i.test(e))).toBe(true);
    clock.advance(1000); // one token back
    await a.sync(b);
    expect(a.errorsSince(mark)).toHaveLength(8);
  });

  it('counts every click of a very fast burst under the default limits', async () => {
    const { a, b } = await startedPair(await boot());
    const mark = a.msgs.length;
    for (let i = 0; i < 40; i++) a.send({ t: 'life', delta: -1 }); // far faster than anyone clicks
    await b.until(() => b.view.players[0]!.life === 0, 'all forty to arrive');
    expect(a.errorsSince(mark)).toEqual([]);
    expect(a.closeInfo).toBeNull();
  });

  it('closes a socket that keeps sending bad messages or floods (1008), and keeps its seat', async () => {
    const server = await boot({ maxStrikes: 3 });
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    for (let i = 0; i < 5; i++) a.ws.send('not json');
    expect((await a.closed()).code).toBe(1008);
    await b.until(() => b.view.players[0]!.connected === false, 'Ann shown disconnected');
    const back = await connect(server);
    expect(await back.join('ABCD', 'Ann', a.seatKey)).toMatchObject({ t: 'seat', seat: 0, seatKey: a.seatKey });

    const { server: strict } = await bootClocked({ rateLimit: { perSecond: 1, burst: 3 }, maxStrikes: 5 });
    const flood = await seated(strict, 'ABCD', 'Ann');
    for (let i = 0; i < 40; i++) flood.send({ t: 'chat', text: `flood ${i}` });
    expect((await flood.closed()).code).toBe(1008);
  });

  it('forgives old strikes: only sustained abuse closes the socket', async () => {
    const { server, clock } = await bootClocked({ maxStrikes: 3, strikeForgiveMs: 100 });
    const c = await connect(server);
    c.ws.send('not json');
    c.ws.send('not json'); // two strikes, one short of closing
    await c.until(() => c.msgs.length === 2, 'two errors');
    clock.advance(350); // both forgiven by now
    c.ws.send('not json');
    c.ws.send('not json');
    await c.until(() => c.msgs.length === 4, 'two more errors');
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
    for (let i = 0; i < 4; i++) c.ws.send('not json'); // a burst is not forgiven
    expect((await c.closed()).code).toBe(1008);
  });
});

describe('connection and room limits', () => {
  it('caps open sockets and new rooms per TCP peer address, whatever X-Forwarded-For says', async () => {
    const server = await boot({ maxSocketsPerAddress: 2, maxRoomCreatesPerMinute: 1 });
    const forwarded = (ip: string) => ({ headers: { 'X-Forwarded-For': ip } });
    const [c1, c2, c3] = [await connect(server, forwarded('203.0.113.1')), await connect(server, forwarded('203.0.113.2')), await connect(server, forwarded('203.0.113.3'))];
    expect((await c3.closed()).code).toBe(1008); // all three are 127.0.0.1
    expect(c3.msgs).toEqual([{ t: 'error', text: expect.stringMatching(/too many connections/i) }]);
    expect(server.stats().sockets).toBe(2); // the refused socket was never counted
    expect(await c1.join('AAAA', 'Ann')).toMatchObject({ t: 'seat', seat: 0 });
    expect(await c2.join('BBBB', 'Bob')).toMatchObject({ t: 'error', text: expect.stringMatching(/created too many rooms/i) });
    expect(c2.ws.readyState).toBe(WebSocket.OPEN);
    c1.ws.close();
    await eventually(() => server.stats().sockets === 1, 'the first socket to be released');
    expect(await (await connect(server)).join('AAAA', 'Cy')).toMatchObject({ t: 'seat', seat: 1 });
  });

  it('caps room creations per address per minute, and recovers when the window passes', async () => {
    let now = 5_000_000;
    const server = await boot({ maxRoomCreatesPerMinute: 2, now: () => now });
    await seated(server, 'AAAA', 'Ann');
    await seated(server, 'BBBB', 'Bob');
    const c = await connect(server);
    expect(await c.join('CCCC', 'Cy')).toMatchObject({ t: 'error', text: expect.stringMatching(/created too many rooms/i) });
    expect(await c.join('AAAA', 'Cy')).toMatchObject({ t: 'seat', seat: 1 }); // joining is not creating
    expect(server.roomCount()).toBe(2);
    now += 61_000;
    expect(await (await connect(server)).join('CCCC', 'Di')).toMatchObject({ t: 'seat', seat: 0 });
    expect(server.roomCount()).toBe(3);
  });

  it('at maxRooms, refuses a new room while every room is in use, and evicts one everybody left', async () => {
    const server = await boot({ maxRooms: 2 });
    await seated(server, 'LONE', 'Ann');
    const { a, b } = await startedPair(server, 'GAME');
    const late = await connect(server);
    expect(await late.join('NEWW', 'Cy')).toMatchObject(tooManyRooms);
    expect(await (await connect(server)).join('LONE', 'Di')).toMatchObject({ t: 'seat', seat: 1 }); // an existing room still takes players
    expect(server.roomCount()).toBe(2);

    a.ws.close();
    b.ws.close();
    await eventually(() => server.stats().emptyRooms === 1, 'the game room to be empty');
    expect(await late.join('NEWW', 'Cy')).toMatchObject({ t: 'seat', seat: 0 });
    expect(server.stats()).toMatchObject({ rooms: 2, emptyRooms: 0 });
    // GAME went to make room: its old key starts nothing.
    expect(await (await connect(server)).join('GAME', 'Ann', a.seatKey)).toMatchObject(tooManyRooms);
  });
});
