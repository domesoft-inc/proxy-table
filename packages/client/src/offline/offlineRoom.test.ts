import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../../server/src/clock.js';
import type { ServerIn } from '../net/rulesTypes.js';
import { connectOffline } from './offlineRoom.js';

const settle = () => new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)));

describe('a room in the page', () => {
  it('seats its one player, adds a computer player, and says why it refuses', async () => {
    const conn = connectOffline('Ann', 'Ann vs. the computer', { timers: new ManualClock(), rng: () => 0.5 });
    const got: ServerIn[] = [];
    conn.onAnyMessage((m) => got.push(m));
    await settle();
    const last = <T extends ServerIn['t']>(t: T) => got.filter((m) => m.t === t).at(-1) as Extract<ServerIn, { t: T }> | undefined;
    expect(last('seat')?.seat).toBe(0);
    expect(last('state')?.view.players.map((p) => p.name)).toEqual(['Ann']);
    conn.send({ t: 'bot', op: 'add' });
    await settle();
    expect(last('state')?.view.players).toHaveLength(2);
    expect(last('room')?.name).toBe('Ann vs. the computer');
    conn.send({ t: 'bot', op: 'remove', seat: 0 });
    await settle();
    expect(last('error')?.text).toBeTruthy();
    conn.close();
    expect(conn.send({ t: 'start' })).toBe(false);
    expect(conn.status.state).toBe('closed');
  });
});
