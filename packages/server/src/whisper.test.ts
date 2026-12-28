// A whisper reaches the one it is for and its sender, nobody else, and never the log.
import { describe, expect, it } from 'vitest';
import { boot, connect } from './testkit.js';

describe('whispers', () => {
  it('goes only to the two it concerns, from a player or a watcher', async () => {
    const server = await boot();
    const [ann, bob, cat] = [await connect(server), await connect(server), await connect(server)];
    await ann.join('WHIS', 'Ann');
    await bob.join('WHIS', 'Bob');
    await cat.join('WHIS', 'Cat');
    const eve = await connect(server);
    eve.send({ t: 'join', room: 'WHIS', name: 'Eve', spectate: true });
    ann.send({ t: 'whisper', to: 1, text: 'zz secret' });
    eve.send({ t: 'whisper', to: 1, text: 'zz hello' });
    const got = () => bob.msgs.filter((m) => m.t === 'whisper');
    await bob.until(() => got().length === 2, 'both whispers');
    await ann.until(() => ann.msgs.some((m) => m.t === 'whisper'), 'the echo');
    expect([...got()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([
      { t: 'whisper', from: 'Ann', to: 'Bob', text: 'zz secret' },
      { t: 'whisper', from: 'Eve (watching)', to: 'Bob', text: 'zz hello' },
    ]);
    // Something said aloud afterwards: once it is here, so is everything sent before it.
    bob.send({ t: 'chat', text: 'zz done' });
    await cat.until(() => JSON.stringify(cat.msgs).includes('zz done'), 'the chat line');
    expect(JSON.stringify(cat.msgs)).not.toMatch(/zz (secret|hello)/);
    await server.close();
  });
});
