import { PlaymatSocket } from './playmats.js';
// The computer player's chair: who may seat it, a whole game against it, what it is sent, that it
// never keeps a room open or earns anyone anything, and that it says and does nothing at an empty
// table. Invented cards only; time is a ManualClock.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SeatView } from '@proxytable/rules';
import type { AnyClientMsg, AnyServerMsg } from '@proxytable/shared';
import { BotSeat, BOT_NAME, botName } from './bot.js';
import { defaultMove, lastView, NAME_PATTERN, rulesCards, rulesDeck, rulesRegistry } from './game/rules/testkit.js';
import type { Peer, Room, RoomRegistry } from './rooms.js';
import { boot, connect } from './testkit.js';
import { seeded } from './game/testkit.js';
import type { ManualClock } from './clock.js';

class Person implements Peer {
  readonly msgs: AnyServerMsg[] = [];
  constructor(readonly room: Room, readonly name: string) {
    const joined = room.game.join(name);
    if ('error' in joined) throw new Error(joined.error);
    room.attach(joined.seat, this);
    room.broadcast();
  }
  send(m: AnyServerMsg): void {
    this.msgs.push(m);
  }
  evict(): void {}
  get seat(): number {
    return this.room.seatOf(this);
  }
  get view(): SeatView {
    return lastView(this.msgs)!;
  }
  do(m: AnyClientMsg): void {
    this.room.game.applyMessage(this.seat, m);
    this.room.broadcast();
  }
  bot(m: Record<string, unknown>): string | null {
    const out = this.room.commandBot(this.seat, { t: 'bot', ...m });
    this.room.broadcast();
    return out;
  }
  of<T extends AnyServerMsg['t']>(t: T): Extract<AnyServerMsg, { t: T }>[] {
    return this.msgs.filter((m): m is Extract<AnyServerMsg, { t: T }> => m.t === t);
  }
  get log(): string[] {
    return this.of('state').at(-1)!.view.log;
  }
}

const cards = (tag: string, reset = true) => ({ t: 'rulesCards' as const, cards: rulesCards(tag), reset });

function table(seed = 1): { reg: RoomRegistry; clock: ManualClock; room: Room; ann: Person } {
  const { reg, clock } = rulesRegistry(seed);
  const room = reg.create('RULE', 'rules')!;
  return { reg, clock, room, ann: new Person(room, 'Ann') };
}

/** Ann with a deck, a computer player with its own, and the game started. */
function started(seed = 1, level = 'steady'): ReturnType<typeof table> {
  const t = table(seed);
  t.ann.do(cards('S0'));
  t.ann.do(rulesDeck('S0'));
  expect(t.ann.bot({ op: 'add', level })).toBeNull();
  expect(t.ann.bot({ op: 'give', seat: 1, msg: cards('S1') })).toBeNull();
  expect(t.ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') })).toBeNull();
  t.ann.do({ t: 'start' });
  return t;
}

/** Ann does the least she can, and time goes on, until cond holds or nothing more happens. */
function drift({ ann, clock }: { ann: Person; clock: ManualClock }, cond: () => boolean, max = 4000): void {
  for (let i = 0; i < max && !cond(); i++) {
    const move = ann.view.waiting.some((w) => w.seat === ann.seat) ? defaultMove(ann.view) : null;
    if (move) ann.do({ t: 'rules', action: move, v: ann.view.v });
    else clock.advance(100);
  }
}

afterEach(() => vi.restoreAllMocks());

describe('seating the computer player', () => {
  it('is seated by the host of a rules room, before the start, and by nobody else', () => {
    const { reg, room, ann } = table();
    const bob = new Person(room, 'Bob');
    expect(bob.bot({ op: 'add' })).toMatch(/Only the host/);
    expect(ann.bot({ op: 'add', level: 'wild' })).toBe('Unknown level.');
    expect(ann.bot({ op: 'add', level: 'gentle' })).toBeNull();
    expect(room.game.roster().map((s) => s.name)).toEqual(['Ann', 'Bob', BOT_NAME]);
    expect(bob.of('room').at(-1)!.bots).toEqual([{ seat: 2, level: 'gentle', quiet: false }]);
    expect(ann.bot({ op: 'set', seat: 2, level: 'steady', quiet: true })).toBeNull();
    expect(bob.of('room').at(-1)!.bots).toEqual([{ seat: 2, level: 'steady', quiet: true }]);
    expect(ann.bot({ op: 'set', seat: 1, level: 'gentle' })).toMatch(/no computer player in that seat/);
    expect(ann.bot({ op: 'remove', seat: 1 })).toMatch(/no computer player/);
    expect(ann.bot({ op: 'add' })).toBeNull();
    expect(room.game.roster().at(-1)!.name).toBe(BOT_NAME + ' II');
    expect(ann.bot({ op: 'add' })).toBe('The room is full.');
    expect(ann.bot({ op: 'remove', seat: 2 })).toBeNull();
    expect(ann.of('room').at(-1)!.bots).toEqual([{ seat: 2, level: 'steady', quiet: false }]);

    const manual = reg.create('FREE', 'manual')!;
    const cat = new Person(manual, 'Cat');
    expect(cat.bot({ op: 'add' })).toMatch(/rules engine/);
    expect(cat.of('room').at(-1)).not.toHaveProperty('bots');
  });

  it('checks its deck like anyone\'s and tells the host what is wrong', () => {
    const { ann, room } = table();
    ann.bot({ op: 'add' });
    expect(ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') })).toMatch(/No card data/);
    expect(ann.bot({ op: 'give', seat: 1, msg: { t: 'chat', text: 'I am a person' } })).toBe('Malformed message.');
    expect(ann.bot({ op: 'give', seat: 0, msg: rulesDeck('S1') })).toMatch(/no computer player/);
    expect(ann.bot({ op: 'give', seat: 1, msg: { t: 'rulesCards', cards: [{ name: 7 }] } })).toMatch(/malformed/);
    expect(room.game.viewFor(0).players[1]!.hasDeck).toBe(false);
    expect(ann.bot({ op: 'give', seat: 1, msg: cards('S1') })).toBeNull();
    expect(ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') })).toBeNull();
    expect(room.game.viewFor(0).players[1]!.hasDeck).toBe(true);
  });

  it('never takes a person\'s name, or lets them take its own', () => {
    expect(botName(['Ann', ' j.a.r.v.i.s. '])).toBe(BOT_NAME + ' II');
    const { ann, room } = table();
    ann.bot({ op: 'add' });
    expect(room.game.join(BOT_NAME)).toHaveProperty('error');
  });

  it('goes when its host goes, rather than become the host', () => {
    const { reg, room, ann } = table();
    ann.bot({ op: 'add' });
    const bob = new Person(room, 'Bob');
    room.vacate(ann);
    room.broadcast();
    expect(room.game.roster().map((s) => s.name)).toEqual(['Bob']);
    expect(bob.seat).toBe(0);
    room.commandBot(0, { t: 'bot', op: 'add' });
    room.vacate(bob);
    reg.release(room);
    expect(reg.size).toBe(0);
  });
});

describe('a game against it', () => {
  it.each([[1, 'gentle'], [2, 'steady'], [3, 'steady']])('is played to the end by the rules and pays nobody (seed %i, %s)', (seed, level) => {
    const t = started(seed, level);
    drift(t, () => t.room.game.over);
    expect(t.room.game.over).toBe(true);
    expect(t.ann.view.result!.winners).toEqual([1]);
    t.clock.advance(5000);
    expect(t.ann.of('gameResult')).toEqual([]);
    expect(t.ann.log.some((l) => l.startsWith(BOT_NAME + ': '))).toBe(true);
    // Nothing it did was a fix by hand, and the clock never had to answer for it.
    expect(t.ann.log.filter((l) => /ran out of time|is away/.test(l))).toEqual([]);
  });

  it('is sent its own seat\'s view and no more than that seat may see', () => {
    const seen: { seat: number; view: SeatView; open: string }[] = [];
    const real = BotSeat.prototype.send;
    let room: Room | null = null;
    vi.spyOn(BotSeat.prototype, 'send').mockImplementation(function (this: BotSeat, m: AnyServerMsg) {
      if (m.t === 'rulesView' && room) seen.push({ seat: room.seatOf(this as unknown as Peer), view: structuredClone(m.view) as SeatView, open: JSON.stringify(room.game.standing(null)) });
      real.call(this, m);
    });
    const t = table(5);
    room = t.room;
    t.ann.do(cards('S0'));
    t.ann.do(rulesDeck('S0'));
    t.ann.bot({ op: 'add' });
    t.ann.bot({ op: 'give', seat: 1, msg: cards('S1') });
    t.ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') });
    t.ann.do({ t: 'start' });
    drift(t, () => (t.ann.view.turn.number ?? 0) >= 9);
    expect(seen.length).toBeGreaterThan(20);
    for (const { seat, view, open } of seen) {
      expect(view.viewer).toBe(seat);
      const theirs = new Set((JSON.stringify(view).match(NAME_PATTERN) ?? []).filter((n) => n.startsWith('S0')));
      for (const n of theirs) expect(open).toContain(n);
    }
  });

  it('says only what everyone can see: no card of its hand is in its remarks', () => {
    const t = started(7);
    drift(t, () => t.room.game.over);
    const said = t.ann.log.filter((l) => l.startsWith(BOT_NAME + ': ')).join(' ');
    const open = JSON.stringify(t.room.game.standing(null));
    for (const n of said.match(NAME_PATTERN) ?? []) expect(open).toContain(n);
  });

  it('keeps its remarks to itself when asked', () => {
    const t = table(3);
    t.ann.do(cards('S0'));
    t.ann.do(rulesDeck('S0'));
    t.ann.bot({ op: 'add' });
    t.ann.bot({ op: 'set', seat: 1, quiet: true });
    t.ann.bot({ op: 'give', seat: 1, msg: cards('S1') });
    t.ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') });
    t.ann.do({ t: 'start' });
    drift(t, () => (t.ann.view.turn.number ?? 0) >= 6);
    expect(t.ann.log.filter((l) => l.startsWith(BOT_NAME + ': '))).toEqual([]);
  });

  it('waits at an empty table, plays on when somebody is back, and does not keep the room open', () => {
    const t = started(4);
    drift(t, () => (t.ann.view.turn.number ?? 0) >= 3);
    const seat = t.ann.seat;
    t.room.detach(seat, t.ann);
    t.room.game.disconnect(seat);
    t.room.broadcast();
    t.reg.release(t.room);
    expect(t.room.connected).toBe(0);
    expect(t.reg.list()).toEqual([]);
    const v = (t.room.game.standing(null).find((m) => m.t === 'rulesView') as { v: number }).v;
    t.clock.advance(60_000);
    expect((t.room.game.standing(null).find((m) => m.t === 'rulesView') as { v: number }).v).toBe(v);

    const back = new Person(t.room, 'Ann');
    t.reg.activate(t.room);
    drift({ ann: back, clock: t.clock }, () => (back.view.turn.number ?? 0) >= 6);
    expect(back.view.turn.number).toBeGreaterThanOrEqual(6);

    t.room.detach(back.seat, back);
    t.room.game.disconnect(0);
    t.room.broadcast();
    t.reg.release(t.room);
    t.clock.advance(31 * 60_000);
    expect(t.reg.size).toBe(0);
    expect(t.clock.pending).toBe(0);
  });

  it('two people and a computer player finish a game, and it is still practice', () => {
    const t = table(6);
    const bob = new Person(t.room, 'Bob');
    for (const [p, tag] of [[t.ann, 'S0'], [bob, 'S1']] as const) {
      p.do(cards(tag));
      p.do(rulesDeck(tag));
    }
    t.ann.bot({ op: 'add' });
    t.ann.bot({ op: 'give', seat: 2, msg: cards('S2') });
    t.ann.bot({ op: 'give', seat: 2, msg: rulesDeck('S2') });
    t.ann.do({ t: 'start' });
    for (let i = 0; i < 8000 && !t.room.game.over; i++) {
      const who = [t.ann, bob].find((p) => p.view.waiting.some((w) => w.seat === p.seat));
      const move = who && defaultMove(who.view);
      if (move) who.do({ t: 'rules', action: move, v: who.view.v });
      else t.clock.advance(100);
    }
    expect(t.ann.view.result?.winners).toEqual([2]);
    expect([...t.ann.of('gameResult'), ...bob.of('gameResult')]).toEqual([]);
  });
});

it('works over a real connection, for the host only', async () => {
  const server = await boot({ rateLimit: { perSecond: 10_000, burst: 10_000 }, rng: seeded(3) });
  const a = await connect(server);
  await a.create('Ann', { mode: 'rules' });
  a.send(cards('S0'));
  a.send(rulesDeck('S0'));
  a.send({ t: 'bot', op: 'add' });
  a.send({ t: 'bot', op: 'give', seat: 1, msg: cards('S1') });
  a.send({ t: 'bot', op: 'give', seat: 1, msg: rulesDeck('S1') });
  await a.until(() => a.view.players.length === 2 && a.view.players.every((p) => p.hasDeck), 'both decks');
  a.send({ t: 'start' });
  await a.until(() => a.view.log.some((l) => l.startsWith(BOT_NAME + ': ')), 'its greeting');
  const b = await connect(server);
  await b.watch(a.room);
  b.send({ t: 'bot', op: 'add' });
  await b.until(() => b.msgs.some((m) => m.t === 'error' && /only watch/.test(m.text)), 'the refusal');
  a.ws.terminate();
});

describe('a watcher of the computer player', () => {
  it('sees its hand, and its mat', () => {
    const t = started();
    const got: AnyServerMsg[] = [];
    const watcher = { send: (m: AnyServerMsg) => void got.push(m), evict() {}, playmat: new PlaymatSocket(() => 0) };
    t.room.addSpectator(watcher);
    expect(t.room.playmats.watch(watcher, { hideOthers: false })).toBeNull();
    t.room.pov.follow(watcher, 1);
    const pov = got.flatMap((m) => (m.t === 'pov' ? [m] : [])).at(-1)!;
    expect(pov.shared).toBe(true);
    expect(pov.objects.length).toBeGreaterThan(0);
    expect(got.some((m) => m.t === 'playmat' && m.seat === 1 && m.mat?.kind === 'preset')).toBe(true);
  });
});
