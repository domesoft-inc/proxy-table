import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../../server/src/clock.js';
import type { ServerIn } from '../net/rulesTypes.js';
import { defaultMove, lastView, rulesCards, rulesDeck } from '../../../server/src/game/rules/testkit.js';
import { seeded } from '../../../server/src/game/testkit.js';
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

  /** Ann with a deck and a computer player with its own; nothing started. */
  async function table(seed: number) {
    const clock = new ManualClock();
    const conn = connectOffline('Ann', 'Practice', { timers: clock, rng: seeded(seed) });
    const got: ServerIn[] = [];
    conn.onAnyMessage((m) => got.push(m));
    const all = <T extends ServerIn['t']>(t: T) => got.filter((m) => m.t === t) as Extract<ServerIn, { t: T }>[];
    const say = async (...ms: object[]) => {
      for (const m of ms) conn.send(m as never);
      await settle();
    };
    await settle();
    await say({ t: 'rulesCards', cards: rulesCards('S0'), reset: true }, rulesDeck('S0'), { t: 'bot', op: 'add' });
    await say({ t: 'bot', op: 'give', seat: 1, msg: { t: 'rulesCards', cards: rulesCards('S1'), reset: true } }, { t: 'bot', op: 'give', seat: 1, msg: rulesDeck('S1') });
    expect(all('error')).toEqual([]);
    return { clock, conn, got, all, say };
  }

  it('plays a whole game against the computer, and tells how it came out', async () => {
    const { clock, conn, got, all, say } = await table(2);
    await say({ t: 'start' });
    expect(all('state').at(-1)!.view.started).toBe(true);
    for (let i = 0; i < 6000 && all('botResult').length === 0; i++) {
      const view = lastView(got)!;
      const move = view.waiting.some((w) => w.seat === 0) ? defaultMove(view) : null;
      if (move) await say({ t: 'rules', action: move, v: view.v });
      else clock.advance(100);
    }
    expect(all('botResult').map((m) => m.result.won)).toEqual([false]);
    expect(all('tableReceipts').at(-1)!.rows).toHaveLength(2);
    expect(all('error')).toEqual([]);
    conn.close();
    expect(clock.pending).toBe(0);
  });

  it('answers as the server does: junk is refused, and nothing is said to watchers there cannot be', async () => {
    const { conn, all, say } = await table(1);
    const texts = () => all('error').map((m) => m.text);
    await say({ t: 'pov', seat: 'x' });
    expect(texts()).toEqual(['Malformed message.']);
    await say({ t: 'whisper', to: 1, text: 'psst' }, { t: 'shareDeck', to: 1, deck: { name: 'x', format: '', comments: '', entries: [] } });
    expect(texts().slice(1)).toEqual(['That player is not here to whisper to.', 'A computer player cannot be sent a deck list.']);
    const log = all('state').at(-1)!.view.log.length;
    await say({ t: 'share', on: true }, { t: 'point', aim: null }, { t: 'mirror', panels: [] }, { t: 'leave' });
    expect(texts()).toHaveLength(3);
    // The one new line is the chat, which still works: nothing of the above was said or ended the game.
    await say({ t: 'chat', text: 'hello' });
    expect(all('state').at(-1)!.view.log).toHaveLength(log + 1);
    conn.close();
  });
});
