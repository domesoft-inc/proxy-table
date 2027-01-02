import { PlaymatSocket } from './playmats.js';
// The computer player's chair: who may seat it, a whole game against it, what it is sent, that it
// never keeps a room open or earns anyone anything, and that it says and does nothing at an empty
// table. Invented cards only; time is a ManualClock.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apply, defaultAnswer, viewFor, waitingOn, type SeatView } from '@proxytable/rules';
import { scenario, sorcery } from '@proxytable/rules/testing';
import { PERSONAS, type Aim, type AnyClientMsg, type AnyServerMsg } from '@proxytable/shared';
import { BotSeat, BOT_NAME, BY_HAND_MS, botName, COLLEAGUES } from './bot.js';
import { defaultMove, lastView, NAME_PATTERN, rulesCards, rulesDeck, rulesRegistry } from './game/rules/testkit.js';
import type { Peer, Room, RoomRegistry } from './rooms.js';
import { drop, boot, connect, spectate } from './testkit.js';
import { seeded } from './game/testkit.js';
import { ManualClock } from './clock.js';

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

function table(seed = 1, flavor?: () => number): { reg: RoomRegistry; clock: ManualClock; room: Room; ann: Person } {
  const { reg, clock } = rulesRegistry(seed, flavor);
  const room = reg.create('RULE', 'rules')!;
  return { reg, clock, room, ann: new Person(room, 'Ann') };
}

/** Ann with a deck, a computer player with its own, and the game started. */
function started(seed = 1, level = 'steady', open = true, flavor?: () => number): ReturnType<typeof table> {
  const t = table(seed, flavor);
  t.ann.do(cards('S0'));
  t.ann.do(rulesDeck('S0'));
  expect(t.ann.bot({ op: 'add', level })).toBeNull();
  expect(t.ann.bot({ op: 'give', seat: 1, msg: cards('S1') })).toBeNull();
  expect(t.ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') })).toBeNull();
  if (!open) expect(t.ann.bot({ op: 'set', seat: 1, open })).toBeNull();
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

describe('what it is asked to carry out by hand', () => {
  /** A table where seat 0 is asked to resolve its own unread sorcery by hand, as the view its seat is sent. */
  function askedByHand(name: string, text: string, id?: string): { view: SeatView; v: number } {
    const sc = scenario({ players: 2, hands: [[sorcery(name, '{G}', { text })], []], pools: ['G', ''] });
    let state = sc.state;
    const step = (seat: number, action: Parameters<typeof apply>[3]): void => {
      const r = apply(state, sc.lib, seat, action, state.v);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
    };
    step(0, { t: 'cast', obj: sc.id(name), face: 'front' });
    for (let i = 0; i < 40 && state.pending?.prompts[0]?.body.k !== 'resolveByHand'; i++) {
      const seat = waitingOn(state)[0]!.seat;
      step(seat, defaultAnswer(state, sc.lib, seat)!);
    }
    expect(state.pending?.prompts[0]).toMatchObject({ seat: 0, body: { k: 'resolveByHand' } });
    const view = viewFor(state, sc.lib, 0);
    if (id !== undefined && view.myPrompt) view.myPrompt.id = id;
    return { view, v: state.v };
  }
  function seat(quiet: boolean): { bot: BotSeat; clock: ManualClock; sent: AnyClientMsg[] } {
    const clock = new ManualClock();
    const sent: AnyClientMsg[] = [];
    const bot = new BotSeat({ level: 'steady', timers: clock, rng: () => 0.5, act: (m) => sent.push(m), giveUp: () => undefined, company: () => true });
    bot.quiet = quiet;
    return { bot, clock, sent };
  }

  it.each([[false], [true]])('says "done" without doing it, and says so in the chat with the card and its words (quiet: %s)', (quiet) => {
    const { bot, clock, sent } = seat(quiet);
    const first = askedByHand('Odd Rite', 'Each other player draws seven cards.');
    bot.send({ t: 'rulesView', view: first.view, v: first.v } as AnyServerMsg);
    clock.advance(BY_HAND_MS);
    expect(sent.filter((m) => m.t === 'rules')).toMatchObject([{ t: 'rules', action: { t: 'answer', answer: { k: 'resolveByHand', done: true } } }]);
    const said = sent.filter((m): m is Extract<AnyClientMsg, { t: 'chat' }> => m.t === 'chat').map((m) => m.text).filter((l) => l.includes('Odd Rite'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('"Each other player draws seven cards."');
    expect(said[0]).toMatch(/not carried out/);
    // The same card again later in the game: said again, never passed over.
    const again = askedByHand('Odd Rite', 'Each other player draws seven cards.', 'later');
    bot.send({ t: 'rulesView', view: again.view, v: first.v + 100 } as AnyServerMsg);
    clock.advance(5000);
    expect(sent.filter((m) => m.t === 'chat' && m.text.includes('Odd Rite'))).toHaveLength(2);
  });

  const done = (sent: AnyClientMsg[]) => sent.filter((m) => m.t === 'rules').length;
  const said = (sent: AnyClientMsg[]) => sent.filter((m) => m.t === 'chat' && m.text.includes('Odd Rite')).length;
  const asked = () => askedByHand('Odd Rite', 'Each other player draws seven cards.');

  it('says so at once and leaves the table a moment before "done"; each change of the board gives it anew', () => {
    const { bot, clock, sent } = seat(false);
    const { view, v } = asked();
    const show = (at: number) => bot.send({ t: 'rulesView', view, v: at } as AnyServerMsg);
    show(v);
    clock.advance(1000);
    expect([said(sent), done(sent)]).toEqual([1, 0]);
    clock.advance(BY_HAND_MS - 1500);
    show(v + 1);   // somebody made a fix
    clock.advance(BY_HAND_MS - 100);
    expect([said(sent), done(sent)]).toEqual([1, 0]);
    clock.advance(100);
    expect([said(sent), done(sent)]).toEqual([1, 1]);
  });

  it('the same table sent again, as after a line of chat, does not make the moment longer', () => {
    const { bot, clock, sent } = seat(false);
    const { view, v } = asked();
    for (let i = 0; i < 5; i++) {
      bot.send({ t: 'rulesView', view, v } as AnyServerMsg);
      clock.advance(BY_HAND_MS / 5);
    }
    expect(done(sent)).toBe(1);
  });

  it('refused, it answers again without another moment', () => {
    const { bot, clock, sent } = seat(false);
    const { view, v } = asked();
    bot.send({ t: 'rulesView', view, v } as AnyServerMsg);
    clock.advance(BY_HAND_MS);
    bot.send({ t: 'rulesRefused', reason: 'No.', v } as never);
    clock.advance(1000);
    expect([said(sent), done(sent)]).toEqual([1, 2]);
  });

  it('waits no longer than before over an answer that is not about a part by hand', () => {
    const { bot, clock, sent } = seat(false);
    const { view, v } = asked();
    const prompt = view.myPrompt!;
    const other = { ...view, myPrompt: { ...prompt, body: { k: 'yesNo', text: 'Draw a card?' }, default: { k: 'yesNo', yes: true } } } as unknown as SeatView;
    bot.send({ t: 'rulesView', view: other, v } as AnyServerMsg);
    clock.advance(1000);
    expect(done(sent)).toBe(1);
  });
});

describe('seating the computer player', () => {
  it('is seated by the host of a rules room, before the start, and by nobody else', () => {
    const { reg, room, ann } = table();
    const bob = new Person(room, 'Bob');
    expect(bob.bot({ op: 'add' })).toMatch(/Only the host/);
    expect(ann.bot({ op: 'add', level: 'wild' })).toBe('Unknown level.');
    expect(ann.bot({ op: 'add', level: 'gentle' })).toBeNull();
    expect(room.game.roster().map((s) => s.name)).toEqual(['Ann', 'Bob', BOT_NAME]);
    expect(bob.of('room').at(-1)!.bots).toMatchObject([{ seat: 2, level: 'gentle', quiet: false, open: true }]);
    expect(ann.bot({ op: 'set', seat: 2, level: 'steady', quiet: true })).toBeNull();
    expect(bob.of('room').at(-1)!.bots).toMatchObject([{ seat: 2, level: 'steady', quiet: true, open: true }]);
    expect(ann.bot({ op: 'set', seat: 1, level: 'gentle' })).toMatch(/no computer player in that seat/);
    expect(ann.bot({ op: 'remove', seat: 1 })).toMatch(/no computer player/);
    expect(ann.bot({ op: 'add' })).toBeNull();
    expect(COLLEAGUES).toContain(room.game.roster().at(-1)!.name);
    expect(ann.bot({ op: 'add' })).toBe('The room is full.');
    room.game.applyMessage(0, { t: 'settings', maxPlayers: 8 });
    for (let i = 0; i < 4; i++) expect(ann.bot({ op: 'add' })).toBeNull();
    expect(ann.bot({ op: 'add' })).toBe('The room is full.');
    expect(new Set(room.game.roster().map((s) => s.name)).size).toBe(8);
    for (let seat = 7; seat > 3; seat--) expect(ann.bot({ op: 'remove', seat })).toBeNull();
    expect(ann.bot({ op: 'remove', seat: 2 })).toBeNull();
    expect(ann.of('room').at(-1)!.bots).toMatchObject([{ seat: 2, level: 'steady', quiet: false, open: true }]);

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
    expect(botName(['Ann'])).toBe(BOT_NAME);
    expect(botName(['Ann', ' j.a.r.v.i.s. '])).toBe('Veronica');
    expect(botName([BOT_NAME, 'veronica'], () => 0.99)).toBe('F.R.I.D.A.Y.');
    expect(botName([BOT_NAME, ...COLLEAGUES])).toBe(BOT_NAME + ' II');
    const { ann, room } = table();
    ann.bot({ op: 'add' });
    expect(room.game.join(BOT_NAME)).toHaveProperty('error');
  });

  it('shows its hand to watchers unless the host says not to, and nobody else\'s to anyone', () => {
    const { room, ann } = started(1, 'steady', false);
    const watcher = spectate(room);
    room.pov.follow(watcher, 1);
    expect(watcher.of('pov').at(-1)).toMatchObject({ seat: 1, shared: false, hand: [], objects: [] });
    // Nothing said by the host: open.
    const second = started();
    const w2 = spectate(second.room);
    second.room.pov.follow(w2, 1);
    expect(w2.of('pov').at(-1)).toMatchObject({ seat: 1, shared: true });
    expect(w2.of('pov').at(-1)!.objects).toHaveLength(second.room.game.handOf(1).objects.length);
    expect(second.room.game.handOf(1).objects.length).toBeGreaterThan(0);
    second.room.pov.follow(w2, 0);
    expect(w2.of('pov').at(-1)).toMatchObject({ seat: 0, shared: false, hand: [], objects: [] });
    // The players are told that it is open, and are not sent it.
    expect(second.ann.of('room').at(-1)!.bots).toMatchObject([{ seat: 1, open: true }]);
    expect(second.ann.of('pov')).toEqual([]);
    expect(ann.of('pov')).toEqual([]);
  });

  it('keeps the open hand with the computer player when a seat before it is given up', () => {
    const { room, ann } = table();
    const bob = new Person(room, 'Bob');
    ann.bot({ op: 'add' });
    ann.bot({ op: 'set', seat: 2, open: true });
    room.vacate(bob);
    const cat = new Person(room, 'Cat');
    room.broadcast();
    const watcher = spectate(room);
    room.pov.follow(watcher, 1);
    expect(watcher.of('pov').at(-1)).toMatchObject({ shared: true });
    room.pov.follow(watcher, cat.seat);
    expect(watcher.of('pov').at(-1)).toMatchObject({ seat: cat.seat, shared: false });
  });

  it('has the mat its host lays, and keeps it when everyone reloads', () => {
    const { reg, room, ann } = table();
    const host = Object.assign(ann, { playmat: { wants: true, bucket: { take: () => true } } });
    const bob = Object.assign(new Person(room, 'Bob'), { playmat: { wants: true, bucket: { take: () => true } } });
    ann.bot({ op: 'add' });
    const mat = { kind: 'preset', id: 'ocean', fit: 'cover' };
    expect(room.layBotMat(host as never, 0, { seat: 2, mat })).toBeNull();
    for (const p of [ann, bob]) expect(p.of('playmat').at(-1)).toEqual({ t: 'playmat', seat: 2, mat });
    // Not for a person's seat, not from a guest, and not just anything.
    expect(room.layBotMat(host as never, 0, { seat: 1, mat })).not.toBeNull();
    expect(room.layBotMat(bob as never, 1, { seat: 2, mat: null })).not.toBeNull();
    expect(room.layBotMat(host as never, 0, { seat: 2, mat: { kind: 'image', data: 'https://x.test/a.png', fit: 'cover' } })).not.toBeNull();
    room.playmats.clear(room.botSeats);
    const cat = Object.assign(new Person(room, 'Cat'), { playmat: { wants: false, bucket: { take: () => true } } });
    room.playmats.watch(cat as never, { hideOthers: false });
    expect(cat.of('playmat')).toEqual([{ t: 'playmat', seat: 2, mat }]);
    reg.dispose();
  });

  it('can be the fourth at a table of three people', () => {
    const { room, ann } = table();
    for (const name of ['Bob', 'Cat']) new Person(room, name);
    expect(ann.bot({ op: 'add' })).toBeNull();
    expect(room.game.roster().map((s) => s.name)).toEqual(['Ann', 'Bob', 'Cat', BOT_NAME]);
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
    // Told once, for the record of the deck, in a message that pays nothing.
    expect(t.ann.of('botResult').map((m) => [m.result.won, m.result.players])).toEqual([[false, 2]]);
    expect(t.ann.log.some((l) => l.startsWith(BOT_NAME + ': '))).toBe(true);
    // Nothing it did was a fix by hand, and the clock never had to answer for it.
    expect(t.ann.log.filter((l) => /ran out of time|is away/.test(l))).toEqual([]);
  });

  it('is counted once when it ends, not again at every line of chat, and again when it ends anew', () => {
    const t = started(1, 'gentle');
    const count = vi.spyOn(t.room.game, 'count');
    drift(t, () => t.ann.view.waiting.some((w) => w.seat === t.ann.seat) && t.ann.view.turn.number > 0);
    const life = (set: number) => t.ann.do({ t: 'rules', action: { t: 'fix', op: { op: 'life', seat: 1, set } }, v: t.ann.view.v });
    life(0);
    expect(t.room.game.over).toBe(true);
    const once = count.mock.calls.length;
    expect(once).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) t.ann.do({ t: 'chat', text: 'gg' });
    expect(count).toHaveBeenCalledTimes(once);
    expect(t.ann.of('botResult')).toHaveLength(1);
    // The players take the ending back, and the game ends that way again: a new ending, told again.
    const verdict = vi.spyOn(t.room.game, 'verdict', 'get').mockReturnValue(null);
    t.ann.do({ t: 'chat', text: 'no, wait' });
    verdict.mockRestore();
    t.ann.do({ t: 'chat', text: 'gg' });
    expect(count.mock.calls.length).toBeGreaterThan(once);
    expect(t.ann.of('botResult')).toHaveLength(2);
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

  it('says so when nothing it tries is accepted and the game has no answer to give for it either', () => {
    const t = started(2);
    const bot = (t.room as unknown as { peers: Map<number, BotSeat> }).peers.get(1)!;
    // Neither is known to happen with the real engine; if it ever does, the table must not just sit there.
    const timeout = vi.spyOn(t.room.game, 'rulesTimeout').mockReturnValue(false);
    const stuck = () => t.ann.log.filter((l) => l.includes('is stuck'));
    for (let i = 0; i < 6; i++) bot.send({ t: 'rulesRefused', reason: 'No.', v: t.ann.view.v } as never);
    expect(stuck()).toEqual([]);
    t.clock.advance(2000);
    expect(timeout).toHaveBeenCalledWith(1, t.ann.view.v, true);
    expect(stuck()).toEqual([BOT_NAME + ' is stuck: the game accepts nothing it tries and has no default answer for it. Move the game on with a fix.']);
  });

  it('two people and a computer player finish a game, and it counts for the two people', () => {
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
    expect(t.ann.of('gameResult')).toEqual([expect.objectContaining({ won: false })]);
    expect(bob.of('gameResult')).toEqual([expect.objectContaining({ won: false })]);
    expect(t.ann.of('gameResult')[0]!.table).toHaveLength(3);
  });

  it('rings for a person the table has waited on for a good while, not again soon, and not when quiet', () => {
    const rings = (quiet: boolean): AnyServerMsg[] => {
      const t = started();
      // A rude one rings sooner and more: the personality drawn for the seat must not decide this test.
      const bot = (t.room as unknown as { peers: Map<number, BotSeat> }).peers.get(1)!;
      bot.persona = 'butler';
      if (quiet) bot.quiet = true;
      drift(t, () => t.ann.view.waiting.length === 1 && t.ann.view.waiting[0]!.seat === 0 && t.ann.view.turn.number > 0);
      t.clock.advance(30_000);
      expect(t.ann.of('cue')).toEqual([]);
      t.clock.advance(100_000);
      const soon = t.ann.of('cue');
      // Still nothing after a few minutes more: once again.
      t.clock.advance(200_000);
      expect(t.ann.of('cue')).toHaveLength(quiet ? 0 : 2);
      return soon;
    };
    expect(rings(false)).toEqual([{ t: 'cue', cue: 'ding', from: 1, to: 0, why: 'slow' }]);
    expect(rings(true)).toEqual([]);
  });
});

describe('a computer player who leaves', () => {
  it('takes with it everything it was about to say or do', () => {
    const t = started();
    // Between a remark it has thought of and the moment it says it, after chat it may answer.
    for (let i = 0; i < 10; i++) t.ann.do({ t: 'chat', text: 'hello J.A.R.V.I.S.' });
    expect(t.clock.pending).toBeGreaterThan(0);
    t.reg.discard(t.room);
    expect(t.clock.pending).toBe(0);
  });

  it('and one who stays has nothing left to say of what it has said', () => {
    const { bot, clock, sent } = talker();
    const say = (n: number) => bot.send({ t: 'state', view: { seat: 1, players: [{ name: 'Ann' }, { name: 'Bot' }], log: Array.from({ length: n }, (_, i) => 'Ann: hello Bot ' + i) } } as never);
    say(0);
    say(3);
    expect(clock.pending).toBe(3);
    clock.advance(10_000);
    expect(sent.filter((m) => m.t === 'chat')).toHaveLength(3);
    expect(clock.pending).toBe(0);
    say(4);
    bot.options = { ...bot.options, chat: false };
    clock.advance(10_000);
    // Bot chat was turned off before the line was said.
    expect(sent.filter((m) => m.t === 'chat')).toHaveLength(3);
  });

  function talker(): { bot: BotSeat; clock: ManualClock; sent: AnyClientMsg[] } {
    const clock = new ManualClock();
    const sent: AnyClientMsg[] = [];
    const bot = new BotSeat({ level: 'steady', timers: clock, rng: () => 0.5, chatter: () => 0.1, act: (m) => sent.push(m), giveUp: () => undefined, company: () => true });
    return { bot, clock, sent };
  }
});

describe('the end of a game with a computer player', () => {
  it('is told without a level or a receipt for it, and with nothing dealt or drawn on its behalf', () => {
    let draws = 0;
    // Just under 1 is the top of every draw. The count stands in for time: a challenge takes several.
    const { ann } = started(1, 'steady', true, () => {
      draws += 1;
      if (draws > 20_000) throw new Error('The end of the game is taking for ever.');
      return 0.999999;
    });
    const before = draws;
    ann.do({ t: 'rules', action: { t: 'fix', op: { op: 'endGame', winners: [1] } }, v: ann.view.v } as never);
    expect(draws - before).toBeLessThan(100);
    const { rows } = ann.of('tableReceipts').at(-1)!;
    expect(rows).toEqual([
      { seat: 0, name: 'Ann', level: 0, won: false, stats: expect.any(Object), advanced: expect.any(Object), seconds: expect.any(Number), byHand: true },
      { seat: 1, name: BOT_NAME, bot: true, won: true, stats: expect.any(Object), advanced: expect.any(Object), seconds: expect.any(Number), byHand: true },
    ]);
    expect(rows[1]).not.toHaveProperty('level');
    expect(rows[1]).not.toHaveProperty('receipt');
  });
});

describe('the personality of a computer player', () => {
  it('and all it says come from the room\'s own chance, so the same seed plays the same game', () => {
    const game = () => {
      const t = started(3);
      drift(t, () => t.ann.view.turn.number >= 12);
      return { bots: t.ann.of('room').at(-1)!.bots, said: t.ann.of('log').map((m) => m.text).filter((l) => l.startsWith(BOT_NAME + ': ')) };
    };
    const first = game();
    expect(first.said.length).toBeGreaterThan(1);
    expect(game()).toEqual(first);
  });

  it('is the one the host chooses, or drawn again', () => {
    const { ann } = table();
    expect(ann.bot({ op: 'add' })).toBeNull();
    const persona = () => ann.of('room').at(-1)!.bots![0]!.persona;
    const other = persona() === 'goblin' ? 'saint' : 'goblin';
    expect(ann.bot({ op: 'set', seat: 1, persona: other })).toBeNull();
    expect(persona()).toBe(other);
    expect(ann.bot({ op: 'set', seat: 1, persona: 'nobody' })).toBe('Unknown personality.');
    expect(persona()).toBe(other);
    expect(ann.bot({ op: 'set', seat: 1, persona: 'random' })).toBeNull();
    expect(PERSONAS.map((p) => p.id)).toContain(persona());
  });
});

describe('with "Bot chat" off', () => {
  it('a computer player rings nobody for being slow', () => {
    const t = table();
    t.ann.do(cards('S0'));
    t.ann.do(rulesDeck('S0'));
    expect(t.ann.bot({ op: 'add' })).toBeNull();
    expect(t.ann.bot({ op: 'give', seat: 1, msg: cards('S1') })).toBeNull();
    expect(t.ann.bot({ op: 'give', seat: 1, msg: rulesDeck('S1') })).toBeNull();
    expect(t.ann.bot({ op: 'options', chat: false, personalities: false })).toBeNull();
    t.ann.do({ t: 'start' });
    drift(t, () => t.ann.view.waiting.length === 1 && t.ann.view.waiting[0]!.seat === 0 && t.ann.view.turn.number > 0);
    t.clock.advance(400_000);
    expect(t.ann.of('cue')).toEqual([]);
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

it('refuses a deck list sent to a computer player', async () => {
  const server = await boot({ rateLimit: { perSecond: 10_000, burst: 10_000 }, rng: seeded(3) });
  const a = await connect(server);
  await a.create('Ann', { mode: 'rules' });
  a.send({ t: 'bot', op: 'add' });
  await a.until(() => a.view.players.length === 2, 'the computer player');
  const mark = a.msgs.length;
  a.send({ t: 'shareDeck', to: 1, deck: { name: 'Zz Deck', format: '', comments: '', entries: [{ name: 'Zz Card', set: 'ZZ', num: '7', count: 3, zone: 'main' }] } });
  await a.sync();
  expect(a.errorsSince(mark)).toEqual(['A computer player cannot be sent a deck list.']);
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

  it('is left no card in the air when the last player goes before the move is made', () => {
    const t = started();
    const seen: (Aim | undefined)[] = [];
    const watcher = { send: (m: AnyServerMsg) => void (m.t === 'cursors' && seen.push(m.cursors.find((c) => c.seat === 1)?.aim)), evict() {} };
    t.room.addSpectator(watcher);
    t.room.pov.follow(watcher, 1);
    drift(t, () => seen.at(-1)?.zone === 'hand');
    expect(seen.at(-1)?.zone).toBe('hand');
    drop(t.room, t.ann);
    t.clock.advance(20_000);
    expect(seen.at(-1)).toBeUndefined();
  });

  it('sees its pointer go to the card it is about to play, and carry it to the table first', () => {
    const t = started();
    const seen: { aim: Aim | undefined; inHand: string[] }[] = [];
    const inHand = (): string[] => t.room.game.handOf(1).objects.map((o) => o.id);
    const watcher = {
      send: (m: AnyServerMsg) => void (m.t === 'cursors' && seen.push({ aim: m.cursors.find((c) => c.seat === 1)?.aim, inHand: inHand() })),
      evict() {},
    };
    t.room.addSpectator(watcher);
    t.room.pov.follow(watcher, 1);
    const carried = () => seen.findIndex((x) => x.aim?.drag);
    drift(t, () => carried() >= 0);
    const at = carried();
    expect(at).toBeGreaterThan(0);
    const card = seen[at]!.aim!.drag!;
    expect(seen[at]!.aim).toMatchObject({ seat: 1, zone: 'battlefield' });
    // Still in its hand: the card moves only after the watcher has seen it carried.
    expect(seen[at]!.inHand).toContain(card);
    expect(seen.slice(0, at).some((x) => x.aim?.zone === 'hand' && x.aim.iid === card)).toBe(true);
    drift(t, () => !inHand().includes(card));
    expect(inHand()).not.toContain(card);
  });
});
