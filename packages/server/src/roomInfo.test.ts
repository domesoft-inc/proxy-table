// The standing `room` message: small, built once for everyone, and a computer player's deck is
// dressed by the room, so that nobody needs to be sent what it wears.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnyClientMsg, AnyServerMsg } from '@proxytable/shared';
import { lastView, rulesCards, rulesDeck, rulesRegistry } from './game/rules/testkit.js';
import { BotSeat } from './bot.js';
import type { Peer, Room } from './rooms.js';
import { spectate } from './testkit.js';

class Person implements Peer {
  readonly msgs: AnyServerMsg[] = [];
  constructor(readonly room: Room, name: string) {
    const joined = room.game.join(name);
    if ('error' in joined) throw new Error(joined.error);
    room.attach(joined.seat, this);
    room.broadcast();
  }
  send(m: AnyServerMsg): void {
    this.msgs.push(m);
  }
  evict(): void {}
  do(m: AnyClientMsg): void {
    this.room.game.applyMessage(this.room.seatOf(this), m);
    this.room.broadcast();
  }
  bot(m: Record<string, unknown>): string | null {
    const out = this.room.commandBot(this.room.seatOf(this), { t: 'bot', ...m });
    this.room.broadcast();
    return out;
  }
  get info(): Extract<AnyServerMsg, { t: 'room' }> {
    return this.msgs.filter((m): m is Extract<AnyServerMsg, { t: 'room' }> => m.t === 'room').at(-1)!;
  }
}

/** Ann and three computer players. */
function table(): { room: Room; ann: Person } {
  // Looks are drawn with the room's flavour chance: just under 1 is the top of every draw.
  const room = rulesRegistry(1, () => 0.999999).reg.create('RULE', 'rules')!;
  const ann = new Person(room, 'Ann');
  for (let i = 0; i < 3; i++) expect(ann.bot({ op: 'add' })).toBeNull();
  return { room, ann };
}

afterEach(() => vi.restoreAllMocks());

describe('the room message', () => {
  it('says how a computer player plays and talks, and nothing of a player level or belongings', () => {
    const { ann } = table();
    expect(ann.info.bots).toHaveLength(3);
    expect(ann.info.bots![0]).toEqual({ seat: 1, level: 'steady', quiet: false, open: true, persona: expect.any(String) });
    expect(JSON.stringify(ann.info).length).toBeLessThan(1000);
  });

  it('goes to each connection with the text the room has made of it, as the state does', () => {
    const { room, ann } = table();
    const texts: [string, string | undefined][] = [];
    const watcher: Peer = { send: (m, text) => void texts.push([JSON.stringify(m), text]), evict() {} };
    room.addSpectator(watcher);
    room.sendState(null, watcher);
    ann.do({ t: 'chat', text: 'hello' });
    const standing = texts.filter(([m]) => /^\{"t":"(state|room|rules)/.test(m));
    expect(standing.length).toBeGreaterThan(2);
    for (const [m, text] of standing) expect(text).toBe(m);
  });

  it('is put into text once for a broadcast, however many are connected, and sent to nobody when it has not changed', () => {
    const { room, ann } = table();
    const watchers = [spectate(room), spectate(room), spectate(room)];
    const sentBefore = [ann.msgs, ...watchers.map((w) => w.got)].map((list) => list.filter((m) => m.t === 'room').length);
    const real = JSON.stringify;
    let rooms = 0;
    vi.spyOn(JSON, 'stringify').mockImplementation((value: unknown, ...rest: unknown[]) => {
      if (typeof value === 'object' && value !== null && (value as { t?: unknown }).t === 'room') rooms += 1;
      return (real as (...args: unknown[]) => string)(value, ...rest);
    });
    ann.do({ t: 'chat', text: 'zz hello' });
    expect(rooms).toBeLessThanOrEqual(1);
    expect([ann.msgs, ...watchers.map((w) => w.got)].map((list) => list.filter((m) => m.t === 'room').length)).toEqual(sentBefore);
    // A change still reaches everyone.
    ann.bot({ op: 'set', seat: 1, quiet: true });
    for (const w of watchers) expect(w.of('room').at(-1)!.bots![0]).toMatchObject({ seat: 1, quiet: true });
  });
});

describe("a computer player's deck", () => {
  const deal = (ann: Person): void => {
    ann.do({ t: 'rulesCards', cards: rulesCards('S0'), reset: true });
    ann.do(rulesDeck('S0'));
    for (const seat of [1, 2, 3]) {
      expect(ann.bot({ op: 'give', seat, msg: { t: 'rulesCards', cards: rulesCards('S' + seat), reset: true } })).toBeNull();
      expect(ann.bot({ op: 'give', seat, msg: rulesDeck('S' + seat) })).toBeNull();
    }
  };
  /** How many cards the computer players are told they wear: a seat is sent the looks of its own command zone and hand. */
  const worn = (ann: Person, play: () => void): number => {
    const sent = vi.spyOn(BotSeat.prototype, 'send');
    play();
    expect(lastView(ann.msgs)).not.toBeNull();
    return sent.mock.calls.reduce((n, [m]) => n + (m.t === 'rulesView' ? Object.keys((m as { looks?: object }).looks ?? {}).length : 0), 0);
  };

  it('is dressed by the room', () => {
    const { ann } = table();
    deal(ann);
    const start = (): void => {
      ann.room.voteReady(0, true);
      ann.room.broadcast();
    };
    expect(worn(ann, start)).toBeGreaterThan(0);
  });

  it('stays gone once new card data has cleared it, whatever becomes of the cosmetics', () => {
    const { room, ann } = table();
    deal(ann);
    const has = (): boolean => room.game.viewFor(0).players[1]!.hasDeck;
    expect(has()).toBe(true);
    expect(ann.bot({ op: 'give', seat: 1, msg: { t: 'rulesCards', cards: rulesCards('S1'), reset: true } })).toBeNull();
    expect(has()).toBe(false);
    expect(ann.bot({ op: 'options', cosmetics: false })).toBeNull();
    expect(ann.bot({ op: 'options', cosmetics: true })).toBeNull();
    expect(has()).toBe(false);
  });

  it('wears nothing with cosmetics off, also when they are turned off after it was given', () => {
    const { ann } = table();
    deal(ann);
    expect(ann.bot({ op: 'options', cosmetics: false })).toBeNull();
    const start = (): void => {
      ann.room.voteReady(0, true);
      ann.room.broadcast();
    };
    expect(worn(ann, start)).toBe(0);
  });
});

describe('how evil a computer player\'s deck is', () => {
  it('is told to the room with its deck, changes with it, and goes when its cards are cleared', () => {
    const room = rulesRegistry(1).reg.create('EVIL', 'rules')!;
    const ann = new Person(room, 'Ann');
    const cards = { t: 'rulesCards', cards: rulesCards('S1'), reset: true };
    const give = (msg: object, evil?: number) => ann.bot({ op: 'give', seat: 1, msg, ...(evil === undefined ? {} : { evil }) });
    ann.bot({ op: 'add' });
    give(cards);
    expect(ann.info.evil).toEqual([]);
    expect(give(rulesDeck('S1'), 41.237)).toBeNull();
    expect(ann.info.evil).toEqual([[1, 41.24]]);
    give(rulesDeck('S1'), 7);
    expect(ann.info.evil).toEqual([[1, 7]]);
    // An older app of the host's does not say.
    give(rulesDeck('S1'));
    expect(ann.info.evil).toEqual([]);
    give(rulesDeck('S1'), 7);
    give(cards);
    expect(ann.info.evil).toEqual([]);
  });
});
