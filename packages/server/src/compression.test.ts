// Messages are compressed on the way (server.ts): a view of a full table is large and says the same words over and over.
import type { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { boot, connect, startedPair } from './testkit.js';

describe('compression', () => {
  it('is agreed on, and a long message comes through whole and smaller', async () => {
    const server = await boot();
    const { a } = await startedPair(server);
    // One watcher with compression and one without: both see the same, in the same order.
    const small = await connect(server, { perMessageDeflate: true });
    const plain = await connect(server);
    expect([small.ws.extensions, plain.ws.extensions]).toEqual([expect.stringContaining('permessage-deflate'), '']);
    for (const c of [small, plain]) await c.watch('ABCD');
    await a.sync([a, small, plain]);
    const [from, fromPlain] = [small.frames.length, plain.frames.length];
    for (let i = 0; i < 20; i++) a.send({ t: 'chat', text: 'line ' + i });
    await a.sync([a, small, plain]);
    expect(small.frames.slice(from)).toEqual(plain.frames.slice(fromPlain));
    expect(small.frames.some((f) => f.length > 1024)).toBe(true);
    const read = (c: typeof small): number => (c.ws as unknown as { _socket: Socket })._socket.bytesRead;
    expect(read(small)).toBeLessThan(read(plain));
  });

  it('is not forced on a client that does not offer it', async () => {
    const c = await connect(await boot());
    expect(c.ws.extensions).toBe('');
    c.send({ t: 'join', room: 'ABCD', name: 'Ann' });
    await c.until(() => c.msgs.some((m) => m.t === 'state'), 'the state');
  });

  it('does not let a small compressed message unpack past the limit (1009)', async () => {
    const c = await connect(await boot(), { perMessageDeflate: { threshold: 0 } });
    c.ws.send('x'.repeat(20 * 1024 * 1024));
    expect((await c.closed()).code).toBe(1009);
  });
});
