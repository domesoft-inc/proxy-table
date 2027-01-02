// Playmats: sent to the other players only, never inside a state, within size, rate and memory limits.
import { describe, expect, it } from 'vitest';
import { PLAYMAT_LIMITS, type Playmat } from '@proxytable/shared';
import { animatedWebpUrl, gifUrl, pngUrl, webpUrl } from '../../shared/src/playmatSamples.js';
import { PlaymatBudget } from './playmats.js';
import { boot, connect, eventually, peer, registry, seated, type TestClient } from './testkit.js';

const preset: Playmat = { kind: 'preset', id: 'ember', fit: 'cover' };
const picture = (total = 64): Playmat => ({ kind: 'image', data: pngUrl(100, 100, total), fit: 'contain' });
const PICTURE = (picture(1000) as { data: string }).data.length;
/** `hideOthers: false` also asks for everyone else's mats. */
const mat = (c: TestClient, m: unknown, hideOthers = false) => c.send({ t: 'playmat', mat: m, hideOthers });
const mats = (c: TestClient) => c.of('playmat');

describe('playmats over websockets', () => {
  it('sends a change to the others only, and never inside a state', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    mat(a, null);
    mat(b, null);
    await b.sync();
    const big = picture(PLAYMAT_LIMITS.maxImageBytes); // far above the 64 KiB of other messages
    mat(a, big);
    await b.until(() => mats(b).length === 1, 'the mat');
    expect(mats(b)).toEqual([{ t: 'playmat', seat: 0, mat: big }]);
    await a.sync();
    await b.sync();
    expect(mats(a)).toEqual([]);
    expect(a.errorsSince()).toEqual([]);
    for (const c of [a, b]) for (const m of c.of('state')) expect(JSON.stringify(m)).not.toContain('data:image');
  });

  it('takes moving pictures up to 4 MB, and only moving ones above the still limit', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    mat(b, null);
    const image = (data: string): Playmat => ({ kind: 'image', data, fit: 'cover' });
    mat(a, image(gifUrl(100, 100, PLAYMAT_LIMITS.maxMovingBytes)));
    mat(a, image(animatedWebpUrl(100, 100, PLAYMAT_LIMITS.maxMovingBytes)));
    await b.until(() => mats(b).length === 2, 'both moving mats');
    mat(a, image(webpUrl(100, 100, PLAYMAT_LIMITS.maxImageBytes + 3)));
    mat(a, image(gifUrl(100, 100, PLAYMAT_LIMITS.maxMovingBytes + 3)));
    await a.until(() => a.errorsSince().length === 2, 'two refusals');
    await b.sync();
    expect(mats(b)).toHaveLength(2);
  });

  it('does not drop a joiner who is sent a table full of the largest mats', async () => {
    const server = await boot();
    const big: Playmat = { kind: 'image', data: gifUrl(100, 100, PLAYMAT_LIMITS.maxMovingBytes), fit: 'cover' };
    for (const name of ['Ann', 'Bob', 'Cat']) {
      const c = await seated(server, 'ABCD', name);
      mat(c, big, true);
      await c.sync();
    }
    const d = await seated(server, 'ABCD', 'Dan');
    mat(d, null);
    await d.until(() => mats(d).length === 3, 'all three mats');
  });

  it('gives late joiners and returning players every mat', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    mat(a, preset);
    await a.sync();
    const b = await seated(server, 'ABCD', 'Bob');
    mat(b, null);
    await b.until(() => mats(b).length === 1, 'the mat already there');
    b.ws.close();
    await b.closed();
    const back = await seated(server, 'ABCD', 'Bob', b.seatKey);
    mat(back, null);
    await back.until(() => mats(back).length === 1, 'the mat again');
    expect(mats(back)).toEqual([{ t: 'playmat', seat: 0, mat: preset }]);
  });

  it('keeps mats from a player who hides them, and sends them all when asked again', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    mat(b, null, true);
    mat(a, preset);
    await a.sync();
    await b.sync();
    expect(mats(b)).toEqual([]);
    b.send({ t: 'playmat', hideOthers: false });
    await b.until(() => mats(b).length === 1, 'the mat');
  });

  it('moves mats down with their seats in a lobby', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    const c = await seated(server, 'ABCD', 'Cat');
    mat(b, preset);
    mat(c, null);
    await c.sync();
    a.send({ t: 'leave' });
    await c.until(() => mats(c).some((m) => m.removed === true), 'the removal');
    expect(mats(c).at(-1)).toEqual({ t: 'playmat', seat: 0, mat: null, removed: true });
    const d = await seated(server, 'ABCD', 'Dan');
    mat(d, null);
    await d.until(() => mats(d).length === 1, 'the moved mat');
    expect(mats(d)).toEqual([{ t: 'playmat', seat: 0, mat: preset }]);
  });

  it('refuses bad mats, and messages over the limit, and keeps the good one', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    mat(b, null);
    mat(a, preset);
    await b.until(() => mats(b).length === 1, 'the mat');
    mat(a, { kind: 'image', data: 'data:image/png;base64,AAAA', fit: 'cover' });
    mat(a, { kind: 'preset', id: 'url(x)', fit: 'cover' });
    a.send({ t: 'playmat', mat: null });
    await a.until(() => a.errorsSince().length === 3, 'three refusals');
    await b.sync();
    expect(mats(b)).toHaveLength(1);

    // The larger size is for playmat messages only, and has its own limit.
    const filler = 'x'.repeat(70_000);
    a.send({ t: 'chat', text: filler });
    a.ws.send(`{"t":"playmat","hideOthers":false,"t":"chat","text":"${filler}"}`);
    a.ws.send(`{"t":"playmat","hideOthers":false,"mat":"${'x'.repeat(PLAYMAT_LIMITS.maxMessageBytes)}"}`);
    await a.until(() => a.errorsSince().length === 6, 'three more refusals');
    expect(a.errorsSince().slice(3)).toEqual(Array(3).fill(expect.stringMatching(/too large/i)));
  });

  it('limits how often one socket may change its mat', async () => {
    let time = 0;
    const a = await seated(await boot({ now: () => time }), 'ABCD', 'Ann');
    for (let i = 0; i < 9; i += 1) mat(a, preset);
    await a.until(() => a.errorsSince().length === 1, 'the limit');
    expect(a.errorsSince()).toEqual([expect.stringMatching(/playmat/i)]);
    time += 2000;
    mat(a, null);
    await a.sync();
    expect(a.errorsSince()).toHaveLength(1);
  });

  it('gives each room only its share of the picture memory', async () => {
    const server = await boot({ maxPlaymatBytesPerRoom: PICTURE + 10 });
    const a = await seated(server, 'AAAA', 'Ann');
    const b = await seated(server, 'AAAA', 'Bob');
    const c = await seated(server, 'CCCC', 'Cat');
    mat(a, picture(1000));
    await a.sync();
    mat(b, picture(1000));
    await b.until(() => b.errorsSince().length === 1, 'no room in this room');
    expect(b.errorsSince()).toEqual([expect.stringMatching(/this room/i)]);
    mat(c, picture(1000)); // another room has its own share
    await c.sync();
    expect(c.errorsSince()).toEqual([]);
    mat(a, preset); // Ann's picture gives its share back
    await a.sync();
    mat(b, picture(1000));
    await b.sync();
    expect(b.errorsSince()).toHaveLength(1);
  });

  it('bounds the picture memory of all rooms together, and holds none for a room nobody is in', async () => {
    const server = await boot({ maxPlaymatBytes: PICTURE + 10 });
    const a = await seated(server, 'AAAA', 'Ann');
    const b = await seated(server, 'BBBB', 'Bob');
    mat(a, picture(1000));
    await a.sync();
    mat(b, picture(1000));
    await b.until(() => b.errorsSince().length === 1, 'no room');
    expect(b.errorsSince()).toEqual([expect.stringMatching(/no room/)]);
    mat(b, preset);
    mat(a, null);
    await a.sync();
    mat(b, picture(1000));
    await b.sync();
    expect(b.errorsSince()).toHaveLength(1);

    // Bob's room empties: its picture is freed, and he sends his own again on return.
    b.ws.close();
    await eventually(() => server.stats().emptyRooms === 1, 'the room to be empty');
    const c = await seated(server, 'CCCC', 'Cat');
    mat(c, picture(1000));
    await c.sync();
    expect(c.errorsSince()).toEqual([]);
  });
});

describe('playmat memory', () => {
  it('is returned when the last connection leaves a room, and when a room is dropped', () => {
    const playmatBudget = new PlaymatBudget();
    const { reg } = registry({ playmatBudget });
    const holder = Object.assign(peer(), { playmat: { wants: false, bucket: { take: () => true } } });
    const send = (room: ReturnType<typeof reg.create>) => room!.playmats.receive(0, holder as never, { hideOthers: false, mat: picture() });

    const left = reg.create('AAAA')!;
    left.game.join('Ann');
    left.attach(0, holder);
    send(left);
    expect(playmatBudget.used).toBeGreaterThan(0);
    left.detach(0, holder);
    reg.release(left);
    expect(playmatBudget.used).toBe(0);

    const dropped = reg.create('BBBB')!;
    send(dropped);
    expect(playmatBudget.used).toBeGreaterThan(0);
    reg.discard(dropped);
    expect(playmatBudget.used).toBe(0);
  });
});

describe('playmats and spectators', () => {
  it('sends a watcher every mat, and the changes after, and never takes one from a watcher', async () => {
    const server = await boot();
    const a = await seated(server, 'ABCD', 'Ann');
    mat(a, preset);
    await a.sync();
    const w = await connect(server);
    await w.watch('ABCD');
    mat(w, picture());
    await w.until(() => mats(w).length === 1, 'the mat already there');
    expect(mats(w)).toEqual([{ t: 'playmat', seat: 0, mat: preset }]);
    const next = picture(128);
    mat(a, next);
    await w.until(() => mats(w).length === 2, 'the new mat');
    expect(mats(w).at(-1)).toEqual({ t: 'playmat', seat: 0, mat: next });
    await a.sync();
    expect(mats(a)).toEqual([]);
    expect(w.errorsSince()).toEqual([]);
  });
});
