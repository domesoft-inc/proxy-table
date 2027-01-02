// A rules room over real WebSocket messages: create, card data, decks, start, mulligans and turns
// with 2 and 4 seats; refusals and "Do it anyway"; stale versions; undo; reconnect; the away timer;
// leaving; spectators; the compile report; the override file; limits. Invented cards only.
import { describe, expect, it } from 'vitest';
import type { Action, SeatView } from '@proxytable/rules';
import { APP_VERSION, RULES_LIMITS } from '@proxytable/shared';
import { defaultMove, rulesCards, rulesDeck, type RulesMsg } from './game/rules/testkit.js';
import { seeded } from './game/testkit.js';
import { boot, bootClocked, connect, type TestClient } from './testkit.js';
import type { RunningServer } from './server.js';

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan'];
/** No rate limit, and the server's randomness (seats, the engine's seed, so every deal) fixed per server. */
const fast = () => ({ rateLimit: { perSecond: 10_000, burst: 10_000 }, rng: seeded(11) });

const rules = (c: TestClient): RulesMsg[] => c.msgs as unknown as RulesMsg[];
function of<T extends RulesMsg['t']>(c: TestClient, t: T, since = 0): Extract<RulesMsg, { t: T }>[] {
  return rules(c).slice(since).filter((m): m is Extract<RulesMsg, { t: T }> => m.t === t);
}
/** The latest rulesView a client has. */
function rv(c: TestClient): { view: SeatView; v: number } {
  const m = of(c, 'rulesView').at(-1);
  if (!m) throw new Error('no rulesView yet');
  return m;
}

/** n seated clients in a new rules room (the first creates it), each with its invented deck. */
async function rulesRoom(server: RunningServer, n: number, room = 'RULE', settings: Record<string, unknown> = {}): Promise<TestClient[]> {
  const cs: TestClient[] = [];
  for (let i = 0; i < n; i++) {
    const c = await connect(server);
    const reply = await c.join(room, NAMES[i]!, undefined, i === 0 ? { mode: 'rules' } : {});
    if (reply.t !== 'seat') throw new Error('refused: ' + JSON.stringify(reply));
    cs.push(c);
  }
  if (Object.keys(settings).length > 0) cs[0]!.send({ t: 'settings', ...settings });
  for (const [i, c] of cs.entries()) {
    c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
    c.send(rulesDeck('S' + i));
  }
  for (const c of cs) await c.until(() => of(c, 'rulesSummary').at(-1)?.seats.every((s) => s.hasDeck) === true, 'every deck');
  return cs;
}

async function start(cs: TestClient[]): Promise<void> {
  for (const c of cs) c.send({ t: 'start' });
  for (const c of cs) await c.until(() => of(c, 'rulesView').length > 0, 'the first rulesView');
}

/**
 * Sends one engine action from a seat and waits until it is refused (the refusal is returned) or
 * every client has the next table version.
 */
async function act(cs: TestClient[], seat: number, action: Action, v?: number): Promise<Extract<RulesMsg, { t: 'rulesRefused' }> | null> {
  const c = cs[seat]!;
  const from = rv(c).v;
  const mark = c.msgs.length;
  c.send({ t: 'rules', action, v: v ?? from });
  await c.until(() => of(c, 'rulesRefused', mark).length > 0 || rv(c).v > from, 'an answer to ' + action.t);
  const refused = of(c, 'rulesRefused', mark)[0];
  if (refused) return refused;
  for (const x of cs) await x.until(() => rv(x).v > from, 'the next view');
  return null;
}

/** Plays every seat's default move until cond holds for seat 0's view. */
async function playUntil(cs: TestClient[], cond: (view: SeatView) => boolean, max = 400): Promise<void> {
  for (let i = 0; i < max; i++) {
    const view = rv(cs[0]!).view;
    if (cond(view)) return;
    const seat = view.waiting[0]?.seat;
    if (seat === undefined) throw new Error('nobody to wait for');
    const move = defaultMove(rv(cs[seat]!).view);
    if (!move) throw new Error('seat ' + seat + ' has nothing to do');
    const refused = await act(cs, seat, move);
    if (refused) throw new Error('default refused: ' + refused.reason);
  }
  throw new Error('condition not reached in ' + max + ' moves');
}

/** A land in the seat's hand; drawn with a fix if the deal gave none, so no test leans on the shuffle. */
async function landInHand(cs: TestClient[], seat: number): Promise<SeatView['hand'][number]> {
  for (let i = 0; i < 30; i++) {
    const land = rv(cs[seat]!).view.hand.find((o) => o.def?.name.includes('L'));
    if (land) return land;
    const refused = await act(cs, seat, { t: 'fix', op: { op: 'draw', seat, n: 1 } });
    if (refused) throw new Error('draw fix refused: ' + refused.reason);
  }
  throw new Error('no land in 30 draws');
}

const inMain = (view: SeatView): boolean => view.stage === 'playing' && view.turn.step === 'main1' && view.turn.priority === view.turn.active;

describe('a rules room over WebSockets', () => {
  it('plays from create through decks, start, mulligans and a few turns with two seats', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2);
    expect(a!.view.settings).toMatchObject({ mode: 'rules', absentSeconds: 60, turnTimerSeconds: 0 });
    await start([a!, b!]);
    const view = rv(a!).view;
    expect(view.stage).toBe('mulligan');
    expect(view.hand).toHaveLength(7);
    expect(a!.view.log.some((l) => /^The game starts with the rules engine\. (Ann|Bob) goes first\.$/.test(l))).toBe(true);

    // The first player to decide takes a mulligan, then keeps and puts a card on the bottom.
    const first = view.waiting[0]!.seat;
    const c = [a!, b!][first]!;
    const prompt = rv(c).view.myPrompt!;
    expect(prompt.body.k).toBe('mulligan');
    expect(await act([a!, b!], first, { t: 'answer', prompt: prompt.id, answer: { k: 'mulligan', keep: false } })).toBeNull();
    await playUntil([a!, b!], (v) => v.stage === 'playing');
    for (const x of [a!, b!]) expect(x.view.log.filter((l) => /mulligan/i.test(l))).toHaveLength(1);
    expect(rv([a!, b!][first]!).view.hand).toHaveLength(6);
    await playUntil([a!, b!], (v) => v.turn.number >= 4);
    const views = [rv(a!).view, rv(b!).view];
    expect(views.map((v) => v.viewer)).toEqual([0, 1]);
    expect(views[0]!.v).toBe(views[1]!.v);
    // Each seat sees only its own hand; the other's is a count.
    expect(views[0]!.players[1]!.handCount).toBe(views[1]!.hand.length);
    expect(JSON.stringify(views[0])).not.toContain(views[1]!.hand[0]!.def!.name);
    // The events came with their public lines, which are also in the room log.
    const lines = of(a!, 'rulesEvents').flatMap((m) => m.lines);
    expect(lines).toContain('Turn 2 (' + NAMES[views[0]!.turn.active]! + '): draw step.');
    expect(a!.view.log.at(-1)).toBe(lines.at(-1));
  });

  it('times the longest turn by the server\'s clock, not the machine\'s', async () => {
    let now = 3_000_000;
    const server = await boot({ ...fast(), now: () => now });
    const [a, b] = await rulesRoom(server, 2);
    await start([a!, b!]);
    await playUntil([a!, b!], inMain);
    const active = rv(a!).view.turn.active;
    // The first turn began at the clock's time, and ends with the game 90 seconds on.
    now += 90_000;
    expect(await act([a!, b!], 1 - active, { t: 'concede' })).toBeNull();
    const c = [a!, b!][active]!;
    await c.until(() => c.of('gameResult').length > 0, 'the result');
    expect(c.of('gameResult')[0]!.stats.longestTurn).toBe(90);
  });

  it('plays a few turns with four seats', async () => {
    const server = await boot(fast());
    const cs = await rulesRoom(server, 4, 'QUAD');
    await start(cs);
    await playUntil(cs, (v) => v.turn.number >= 5, 800);
    const views = cs.map((c) => rv(c).view);
    expect(new Set(views.map((v) => v.v)).size).toBe(1);
    views.forEach((v, seat) => {
      expect(v.viewer).toBe(seat);
      for (const other of views) if (other !== v) expect(other.players[seat]!.handCount).toBe(v.hand.length);
    });
  });

  it('refuses only to the sender, with the fix that does it anyway; the fix is applied and logged for all', async () => {
    const server = await boot(fast());
    const cs = await rulesRoom(server, 2, 'FIXR');
    await start(cs);
    await playUntil(cs, inMain);
    const active = rv(cs[0]!).view.turn.active;
    const other = 1 - active;
    const land = await landInHand(cs, other);
    const marks = cs.map((c) => c.msgs.length);
    const refused = await act(cs, other, { t: 'playLand', obj: land.id, face: 'front' });
    expect(refused).toMatchObject({ t: 'rulesRefused', reason: expect.any(String), fix: { t: 'fix', op: expect.objectContaining({ obj: land.id }) } });
    await cs[active]!.sync(cs);
    expect(of(cs[active]!, 'rulesRefused', marks[active])).toEqual([]);
    expect(cs[active]!.frames.slice(marks[active]).join('\n')).not.toContain(refused!.reason);

    expect(await act(cs, other, refused!.fix!)).toBeNull();
    for (const c of cs) {
      const fixLines = of(c, 'rulesEvents', marks[cs.indexOf(c)]).filter((m) => m.events.some((e) => (e as { e: { k: string } }).e.k === 'fix'));
      expect(fixLines.length).toBe(1);
      expect(fixLines[0]!.lines.join(' ')).toContain(NAMES[other]!);
    }
    expect(rv(cs[active]!).view.battlefield.some((o) => o.id === land.id || o.def?.name === land.def!.name)).toBe(true);
  });

  it('refuses a stale v with the table as it is now', async () => {
    const server = await boot(fast());
    const cs = await rulesRoom(server, 2, 'STAL');
    await start(cs);
    await playUntil(cs, inMain);
    const seat = rv(cs[0]!).view.turn.active;
    const { v } = rv(cs[seat]!);
    const refused = await act(cs, seat, { t: 'pass' }, v - 1);
    expect(refused).toMatchObject({ stale: true, v, view: { v, viewer: seat } });
    expect(rv(cs[seat]!).v).toBe(v);
  });

  it('undoes the seat\'s own last action until another seat acts or something final happens', async () => {
    const server = await boot(fast());
    const cs = await rulesRoom(server, 2, 'UNDO');
    await start(cs);
    await playUntil(cs, inMain);
    const seat = rv(cs[0]!).view.turn.active;
    const other = 1 - seat;
    const me = cs[seat]!;
    const land = await landInHand(cs, seat);
    expect(await act(cs, seat, { t: 'playLand', obj: land.id, face: 'front' })).toBeNull();
    const after = rv(me).v;
    // The view says who may undo: the seat that acted, nobody else.
    expect([of(me, 'rulesView').at(-1)?.undo, of(cs[other]!, 'rulesView').at(-1)?.undo]).toEqual([true, false]);
    // Only the seat that acted may undo it.
    let mark = cs[other]!.msgs.length;
    cs[other]!.send({ t: 'undo' });
    await cs[other]!.until(() => cs[other]!.errorsSince(mark).length > 0, 'a refusal');
    expect(cs[other]!.errorsSince(mark)[0]).toMatch(/Nothing to undo/);

    mark = me.msgs.length;
    me.send({ t: 'undo' });
    for (const c of cs) await c.until(() => rv(c).v > after && of(c, 'rulesUndone').length > 0, 'the undo');
    expect(of(cs[other]!, 'rulesUndone').at(-1)).toEqual({ t: 'rulesUndone', seat, v: after + 1 });
    expect(rv(me).view.hand.some((o) => o.def?.name === land.def!.name)).toBe(true);
    expect(cs[other]!.view.log.at(-1)).toBe(NAMES[seat] + ' undoes their last action');
    expect(of(me, 'rulesView').at(-1)?.undo).toBe(false);
    // One step only.
    mark = me.msgs.length;
    me.send({ t: 'undo' });
    await me.until(() => me.errorsSince(mark).length > 0, 'a refusal');

    // A draw is final: nothing before it can be undone.
    expect(await act(cs, seat, { t: 'fix', op: { op: 'draw', seat, n: 1 } })).toBeNull();
    mark = me.msgs.length;
    me.send({ t: 'undo' });
    await me.until(() => me.errorsSince(mark).length > 0, 'a refusal');
    expect(me.errorsSince(mark)[0]).toMatch(/Nothing to undo/);
  });

  it('sends a reconnecting seat its view again', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2, 'BACK');
    await start([a!, b!]);
    await playUntil([a!, b!], (v) => v.stage === 'playing');
    const { v } = rv(b!);
    b!.ws.terminate();
    await a!.until(() => a!.view.players[1]!.connected === false, 'Bob gone');
    const again = await connect(server);
    expect(await again.join('BACK', 'Bob', b!.seatKey)).toMatchObject({ t: 'seat', seat: 1 });
    await again.until(() => of(again, 'rulesView').length > 0, 'the view');
    expect(again.msgs.map((m) => m.t)).toEqual(['seat', 'room', 'clocks', 'state', 'rulesSummary', 'rulesReport', 'rulesView']);
    expect(rv(again)).toMatchObject({ v, view: { viewer: 1, v } });
  });

  it('a seat that leaves concedes', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2, 'GONE');
    await start([a!, b!]);
    b!.send({ t: 'leave' });
    expect((await b!.closed()).code).toBe(1000);
    await a!.until(() => rv(a!).view.stage === 'over', 'the game to end');
    expect(rv(a!).view.result).toMatchObject({ winners: [0] });
    expect(a!.view.log).toContain('Bob left the game and conceded.');
    expect(a!.view.players[1]!.connected).toBe(false);
  });

  it('lets spectators watch a rules room, seeing what everyone sees', async () => {
    const server = await boot(fast());
    const cs = await rulesRoom(server, 2, 'WTCH');
    const nosy = await connect(server);
    expect(await nosy.join('NONE', '', undefined, { spectate: true })).toEqual({ t: 'error', text: 'That room is no longer open.' });
    expect(server.roomCount()).toBe(1); // watching never makes a room

    const watcher = await connect(server);
    watcher.send({ t: 'join', room: 'WTCH', name: '', spectate: true });
    await watcher.until(() => of(watcher, 'rulesSummary').length > 0, 'the summary');
    expect(watcher.msgs.map((m) => m.t)).toEqual(['spectator', 'room', 'state', 'rulesSummary']);
    expect(watcher.msgs[0]).toEqual({ t: 'spectator', room: 'WTCH' });
    expect(watcher.msgs[1]).toEqual({ t: 'room', version: APP_VERSION, id: 'WTCH', name: "Ann's room", mode: 'rules', spectators: 1, bots: [], ready: [], evil: [], botOptions: { personalities: true, chat: true, cosmetics: true }, booth: { on: false, clean: false } });
    await start(cs);
    await watcher.until(() => of(watcher, 'rulesView').length > 0, 'the view');
    await playUntil(cs, (v) => v.turn.number >= 2);
    await watcher.until(() => rv(watcher).v === rv(cs[0]!).v, 'the latest view');
    const view = rv(watcher).view;
    expect(view.viewer).toBeNull();
    expect(view.hand).toEqual([]);
    for (const c of cs) for (const o of rv(c).view.hand) expect(watcher.frames.join('\n')).not.toContain(o.id);
    expect(of(watcher, 'rulesEvents').every((m) => m.events.every((e) => (e as { vis: unknown }).vis === 'public'))).toBe(true);
    const mark = watcher.msgs.length;
    watcher.send({ t: 'chat', text: 'hi' });
    await watcher.until(() => watcher.errorsSince(mark).length > 0, 'a refusal');
    expect(watcher.errorsSince(mark)).toEqual(['Spectators can only watch.']);
  });

  it('is made from the room list, listed as a rules room with its turn, joined by three and watched', async () => {
    const server = await boot(fast());
    const list = await connect(server);
    await list.listen();
    const host = await connect(server);
    expect(await host.create('Ann', { mode: 'rules', roomName: 'Rules night' })).toMatchObject({ t: 'seat', seat: 0 });
    const cs = [host];
    for (const name of ['Bob', 'Cat']) {
      const c = await connect(server);
      expect(await c.join(host.room, name, undefined, { create: false })).toMatchObject({ t: 'seat', room: host.room });
      cs.push(c);
    }
    for (const [i, c] of cs.entries()) {
      c.send({ t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
      c.send(rulesDeck('S' + i));
    }
    for (const c of cs) await c.until(() => of(c, 'rulesSummary').at(-1)?.seats.every((s) => s.hasDeck) === true, 'every deck');
    const watcher = await connect(server);
    expect(await watcher.watch(host.room)).toEqual({ t: 'spectator', room: host.room });
    await list.listed((rooms) => rooms[0]?.spectators === 1, 'one watching');
    expect(list.rooms).toMatchObject([{ id: host.room, name: 'Rules night', mode: 'rules', host: 'Ann', started: false, spectators: 1 }]);
    expect(list.rooms[0]!.seats.map((s) => s.name)).toEqual(['Ann', 'Bob', 'Cat']);
    expect(list.rooms[0]).not.toHaveProperty('turn');
    for (const c of cs) expect(c.roomInfo).toEqual({ t: 'room', version: APP_VERSION, id: host.room, name: 'Rules night', mode: 'rules', spectators: 1, bots: [], ready: [], evil: [], botOptions: { personalities: true, chat: true, cosmetics: true }, booth: { on: false, clean: false } });

    await start(cs);
    await list.listed((rooms) => rooms[0]?.started === true, 'the start in the list');
    expect(list.rooms[0]).not.toHaveProperty('turn'); // the mulligans come before turn 1
    await playUntil(cs, (v) => v.turn.number >= 2);
    await list.listed((rooms) => rooms[0]?.turn === 2, 'turn 2 in the list');
    await watcher.until(() => rv(watcher).v === rv(cs[0]!).v, 'the latest view');
    expect(rv(watcher).view.viewer).toBeNull();
    // The list names players and counts, never a card: not a hand's, not a battlefield's.
    const listed = list.frames.join('\n');
    for (const c of cs) for (const o of [...rv(c).view.hand, ...rv(c).view.battlefield]) if (o.def) expect(listed).not.toContain(o.def.name);
    expect(list.msgs.every((m) => m.t === 'roomList')).toBe(true);

    // Leaving a rules game is conceding; the room stays listed, the seat shown as away.
    cs[2]!.send({ t: 'leave' });
    expect((await cs[2]!.closed()).code).toBe(1000);
    await list.listed((rooms) => rooms[0]?.seats[2]?.connected === false, 'Cat shown as away');
    expect(list.rooms[0]!.seats).toHaveLength(3);
  });

  it('reports to each owner how the engine reads their cards, and a summary to all', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2, 'READ');
    const report = of(a!, 'rulesReport').at(-1)!;
    expect(report).toMatchObject({ full: 39, partly: 0, none: 1 });
    expect(report.cards).toHaveLength(40);
    expect(report.cards.find((c) => c.name === 'S0U000')).toMatchObject({ reading: 'none', abilities: [{ conf: 'none', reads: null }] });
    expect(report.cards.find((c) => c.name === 'S0N001')).toMatchObject({ reading: 'full', abilities: [{ text: 'Trample', conf: 'understood' }] });
    // Nobody else's report, and none of its text, reaches another seat.
    expect(of(b!, 'rulesReport').every((m) => m.cards.every((c) => c.name.startsWith('S1')))).toBe(true);
    expect(b!.frames.join('\n')).not.toContain('S0U000');
    expect(of(b!, 'rulesSummary').at(-1)!.seats).toEqual([
      { seat: 0, name: 'Ann', hasDeck: true, cards: 40, full: 39, partly: 0, none: 1, warnings: 1 },
      { seat: 1, name: 'Bob', hasDeck: true, cards: 40, full: 39, partly: 0, none: 1, warnings: 1 },
    ]);
  });

  it('warns about a deck that is not a legal Commander deck, and still lets the game start', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2, 'WARN');
    const report = of(a!, 'rulesReport').at(-1)!;
    // The invented decks have 40 cards, not 100 (CR 903.5a).
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings![0]).toMatch(/40 cards.*exactly 100/);
    expect(of(b!, 'rulesReport').at(-1)!.warnings![0]).toMatch(/40 cards/);
    // Warnings go only to the deck's owner in the report; everyone gets the count.
    expect(of(a!, 'rulesSummary').at(-1)!.seats.map((s) => s.warnings)).toEqual([1, 1]);
    await start([a!, b!]);
    expect(rv(a!).view.stage).toBe('mulligan');
  });

  it('says for each card whether the game does all of it by itself', async () => {
    const server = await boot(fast());
    const c = await connect(server);
    await c.join('AUTO', 'Ann', undefined, { mode: 'rules' });
    const cards = [
      ...rulesCards('S0'),
      { name: 'S0V000', text: 'Whenever you cast a creature spell, it becomes a 3/3 green Elk creature.', typeLine: 'Creature — Beast', mainType: 'Creature', manaCost: '{2}', colors: [], colorIdentity: [], pt: '2/2', layout: 'normal', side: 'front' as const, isToken: false, related: [] },
    ];
    c.send({ t: 'rulesCards', cards, reset: true });
    const deck = rulesDeck('S0');
    c.send({ ...deck, cards: [...deck.cards, { name: 'S0V000', set: 'RUL', num: '1' }] });
    await c.until(() => of(c, 'rulesReport').length > 0, 'the report');
    const byName = (n: string) => of(c, 'rulesReport').at(-1)!.cards.find((x) => x.name === n)!;
    expect(byName('S0N001')).toMatchObject({ reading: 'full', automatic: true });
    expect(byName('S0L000')).toMatchObject({ automatic: true });
    expect(byName('S0U000')).toMatchObject({ reading: 'none', automatic: false });
    // Understood, but the table resolves it by hand: the engine changes permanents only, not spells.
    expect(byName('S0V000')).toMatchObject({ reading: 'full', automatic: false });
  });

  it('sends the setup events once, with log lines, and hides what a seat may not see', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2, 'SETU');
    const mark = [a!.msgs.length, b!.msgs.length];
    await start([a!, b!]);
    const first = [a!, b!].map((c, i) => of(c, 'rulesEvents', mark[i])[0]!);
    expect(first[0]!.events.length).toBeGreaterThan(0);
    expect(first[0]!.lines).toEqual(first[1]!.lines);
    // Events come before the first view; the opening draws name each seat's own cards only.
    for (const [i, c] of [a!, b!].entries()) {
      const types = rules(c).slice(mark[i]).map((m) => m.t);
      expect(types.indexOf('rulesEvents')).toBeLessThan(types.indexOf('rulesView'));
    }
    const own = (c: TestClient, other: string) => JSON.stringify(of(c, 'rulesEvents', 0)).includes(other);
    expect(own(a!, 'S1N0')).toBe(false);
    expect(own(b!, 'S0N0')).toBe(false);
    const ids = (c: TestClient) => rv(c).view.hand.map((o) => o.id);
    for (const id of ids(b!)) expect(JSON.stringify(of(a!, 'rulesEvents')) + JSON.stringify(of(a!, 'rulesView'))).not.toContain(id);
    const seatsSeen = a!.view.log.filter((l) => l.includes('draws seven'));
    expect(seatsSeen.length).toBeGreaterThan(0);
  });

  it('accepts a valid override file from the host and rejects a bad one, or one from anyone else', async () => {
    const server = await boot(fast());
    const [a, b] = await rulesRoom(server, 2, 'OVER');
    const answer = async (c: TestClient, file: unknown) => {
      const mark = c.msgs.length;
      c.send({ t: 'rulesOverrides', file });
      await c.until(() => of(c, 'rulesOverridesResult', mark).length > 0, 'the result');
      return of(c, 'rulesOverridesResult', mark)[0]!;
    };
    expect(await answer(a!, { version: 2 })).toMatchObject({ ok: false, messages: [expect.stringMatching(/version/)] });
    expect(await answer(b!, { version: 1 })).toMatchObject({ ok: false, messages: [expect.stringMatching(/host/)] });
    expect(await answer(a!, { version: 1, cards: { S0U000: { ignore: [1] } }, extra: true })).toMatchObject({ ok: true, messages: [expect.stringMatching(/extra/)] });
    await a!.until(() => of(a!, 'rulesReport').at(-1)!.none === 0, 'the report read again');
    expect(of(a!, 'rulesReport').at(-1)!.cards.find((c) => c.name === 'S0U000')).toMatchObject({ reading: 'full', abilities: [] });
    await b!.until(() => of(b!, 'rulesSummary').at(-1)!.overrides !== null, 'the summary');
    expect(of(b!, 'rulesSummary').at(-1)!.overrides).toEqual({ cards: 1, keywords: 0, typos: 0 });
    expect(b!.view.log.at(-1)).toBe('Ann set the card-reading file (1 cards, 0 keywords, 0 typos)');
    const big = { version: 1, typos: Object.fromEntries(Array.from({ length: 1500 }, (_, i) => ['w' + i, 'x'.repeat(30)])) };
    expect(await answer(a!, big)).toMatchObject({ ok: false, messages: [expect.stringMatching(/larger than/)] });
    await start([a!, b!]);
    expect(await answer(a!, null)).toMatchObject({ ok: false, messages: [expect.stringMatching(/before the game starts/)] });
  });

  it('holds card data to its limits and refuses a deck whose cards it has no data for', async () => {
    const server = await boot(fast());
    const a = await connect(server);
    await a.join('LIMT', 'Ann', undefined, { mode: 'rules' });
    const errorFor = async (msg: unknown) => {
      const mark = a.msgs.length;
      a.send(msg);
      await a.until(() => a.errorsSince(mark).length > 0, 'an error');
      return a.errorsSince(mark)[0];
    };
    const one = rulesCards('S0')[30]!;
    expect(await errorFor({ t: 'rulesCards', cards: [{ ...one, text: 'x'.repeat(RULES_LIMITS.maxCardText + 1) }] })).toBe('Card data entry 1 is malformed.');
    expect(await errorFor({ t: 'rulesCards', cards: [{ ...one, colors: 'G' }] })).toBe('Card data entry 1 is malformed.');
    const many = Array.from({ length: RULES_LIMITS.maxCardsPerSeat + 1 }, (_, i) => ({ name: 'C' + i, typeLine: 'Land' }));
    expect(await errorFor({ t: 'rulesCards', cards: many })).toMatch(/Too much card data/);
    expect(await errorFor(rulesDeck('S0'))).toMatch(/^No card data for 40 cards of this deck/);
    // A manual table's messages are not for a rules room.
    expect(await errorFor({ t: 'rules', action: { t: 'pass' }, v: 0 })).toBe('The game has not started yet.');
    expect(await errorFor({ t: 'start' })).toBe('A rules game needs 2 to 4 players.');
  });
});

describe('the away timer', () => {
  it('gives a disconnected seat its default after the room timeout, and never a present player\'s', async () => {
    const { server, clock } = await bootClocked(fast());
    const cs = await rulesRoom(server, 2, 'AWAY', { absentSeconds: 30 });
    await start(cs);
    const waited = rv(cs[0]!).view.waiting[0]!.seat;
    const present = cs[1 - waited]!;
    const { v } = rv(present);
    clock.advance(10 * 60_000); // the waited-on player is here: nothing happens
    await present.sync(cs);
    expect(rv(present).v).toBe(v);

    cs[waited]!.ws.terminate();
    await present.until(() => present.view.players[waited]!.connected === false, 'the disconnect');
    clock.advance(29_999);
    await present.sync();
    expect(rv(present).v).toBe(v);
    clock.advance(1);
    await present.until(() => rv(present).v > v, 'the default answer');
    expect(present.view.log.some((l) => l.startsWith(NAMES[waited] + ' is away: the game gave their default answer ('))).toBe(true);
  });

  it('with a turn timer, answers for a present player who takes too long', async () => {
    const { server, clock } = await bootClocked(fast());
    const cs = await rulesRoom(server, 2, 'TIMR', { turnTimerSeconds: 20 });
    await start(cs);
    const { v } = rv(cs[0]!);
    const waited = rv(cs[0]!).view.waiting[0]!.seat;
    clock.advance(19_999);
    await cs[0]!.sync(cs);
    expect(rv(cs[0]!).v).toBe(v);
    clock.advance(1);
    await cs[0]!.until(() => rv(cs[0]!).v > v, 'the default answer');
    expect(cs[0]!.view.log.some((l) => l.startsWith(NAMES[waited] + ' ran out of time'))).toBe(true);
  });

  it('lets a seated player answer for a disconnected one at once', async () => {
    const server = await boot(fast());
    const cs = await rulesRoom(server, 2, 'ACTF');
    await start(cs);
    const waited = rv(cs[0]!).view.waiting[0]!.seat;
    const other = cs[1 - waited]!;
    let mark = other.msgs.length;
    other.send({ t: 'rulesActFor', seat: waited });
    await other.until(() => other.errorsSince(mark).length > 0, 'a refusal');
    expect(other.errorsSince(mark)).toEqual(['You can only answer for a player who is disconnected.']);
    cs[waited]!.ws.terminate();
    await other.until(() => other.view.players[waited]!.connected === false, 'the disconnect');
    const { v } = rv(other);
    mark = other.msgs.length;
    other.send({ t: 'rulesActFor', seat: waited });
    await other.until(() => rv(other).v > v, 'the default answer');
    expect(other.view.log.some((l) => l.startsWith(NAMES[1 - waited] + ' answered for ' + NAMES[waited]))).toBe(true);
  });
});
