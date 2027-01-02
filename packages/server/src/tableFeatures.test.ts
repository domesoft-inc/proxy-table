// Pinging a card, the monarch of a free table, and the time each player has taken.
import { describe, expect, it } from 'vitest';
import { RulesRoom } from './game/rules/host.js';
import { lastView, rulesCards, rulesDeck, rulesRegistry } from './game/rules/testkit.js';
import type { Room } from './rooms.js';
import { handleSeated } from './seated.js';
import { act, drop, namedDeck, peer, registry, sit, spectate } from './testkit.js';

type Got = { got: unknown[] };
const all = (p: Got, t: string): any[] => (p.got as any[]).filter((m) => m.t === t);
const last = (p: Got, t: string): any => all(p, t).at(-1);

/** As the server takes a message, the room's own ones included. */
const say = (room: Room, p: unknown, msg: Record<string, unknown> & { t: string }) => handleSeated(room, p as never, msg, { reply() {}, abuse() {} });

function started() {
  const { reg, clock } = registry();
  const room = reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  const watcher = spectate(room);
  act(room, ann, namedDeck('a'));
  act(room, bob, namedDeck('b'));
  act(room, ann, { t: 'start' });
  act(room, bob, { t: 'start' });
  const view = () => last(ann, 'state').view;
  const [first, second] = view().turn.activeSeat === 0 ? [ann, bob] : [bob, ann];
  const seat = view().turn.activeSeat as number;
  return { room, clock, ann, bob, watcher, view, first, second, seat };
}

const play = (t: ReturnType<typeof started>) => {
  const iid = last(t.ann, 'state').view.hand[0].iid as string;
  act(t.room, t.ann, { t: 'move', iid, to: 'battlefield' });
  return iid;
};

describe('pinging a card', () => {
  it('tells everyone which card, and writes it in the log', () => {
    const t = started();
    const iid = play(t);
    const name = t.view().players[0].zones.battlefield[0].ref.name as string;
    say(t.room, t.bob, { t: 'pingCard', iid });
    for (const p of [t.ann, t.bob, t.watcher]) expect(all(p, 'cue').filter((m) => m.cue === 'ping')).toEqual([{ t: 'cue', cue: 'ping', from: 1, iid }]);
    expect(t.view().log.at(-1)).toBe(`Bob pings ${name}`);
  });

  it('never names a face-down card, ignores a card that is not on the battlefield, and waits between pings', () => {
    const t = started();
    const iid = play(t);
    act(t.room, t.ann, { t: 'faceDown', iid, down: true });
    const down = last(t.ann, 'state').view.players[0].zones.battlefield[0].iid as string;
    say(t.room, t.bob, { t: 'pingCard', iid: down });
    expect(t.view().log.at(-1)).toBe('Bob pings a face-down card');
    say(t.room, t.bob, { t: 'pingCard', iid: down });
    say(t.room, t.ann, { t: 'pingCard', iid: last(t.ann, 'state').view.hand[0].iid });
    expect(all(t.ann, 'cue').filter((m) => m.cue === 'ping')).toHaveLength(1);
  });
});

describe('the monarch of a free table', () => {
  it('is taken, stolen and given up, and is in nobody\'s view until someone takes it', () => {
    const t = started();
    expect(t.view()).not.toHaveProperty('monarch');
    act(t.room, t.ann, { t: 'monarch', seat: 0 });
    expect(t.view().monarch).toBe(0);
    expect(t.view().log.at(-1)).toBe('Ann becomes the monarch');
    act(t.room, t.bob, { t: 'monarch', seat: 1 });
    expect(t.view().log.at(-1)).toBe('Bob takes the crown from Ann');
    expect(last(t.watcher, 'state').view.monarch).toBe(1);
    act(t.room, t.bob, { t: 'monarch', seat: null });
    expect(t.view()).not.toHaveProperty('monarch');
  });
});

describe('the time each player has taken', () => {
  it('runs for whoever\'s turn it is, and tells a late watcher what has run', () => {
    const t = started();
    const clocks = () => last(t.ann, 'clocks');
    expect(clocks().running).toEqual([t.seat]);
    t.clock.advance(30_000);
    act(t.room, t.first, { t: 'passTurn' });
    expect(clocks().ms[t.seat]).toBe(30_000);
    expect(clocks().running).toEqual([1 - t.seat]);
    t.clock.advance(5_000);
    const late = spectate(t.room);
    expect(last(late, 'clocks').ms[1 - t.seat]).toBe(5_000);
  });

  it('is not sent again while nothing changes', () => {
    const t = started();
    const before = all(t.ann, 'clocks').length;
    t.clock.advance(1_000);
    act(t.room, t.ann, { t: 'chat', text: 'hi' });
    expect(all(t.ann, 'clocks')).toHaveLength(before);
  });
});

describe('a player coming back to an empty room', () => {
  it('is told the clocks are running again', () => {
    const t = started();
    t.room.removeSpectator(t.watcher as never);
    drop(t.room, t.ann);
    drop(t.room, t.bob);
    // As the server takes a join: the state first, then everyone else.
    const joined = t.room.game.join('Ann', t.ann.seatKey);
    if ('error' in joined) throw new Error(joined.error);
    const back = peer();
    t.room.attach(joined.seat, back);
    t.room.sendState(joined.seat, back);
    t.room.broadcast(back);
    expect(last(back, 'clocks').running).toEqual([t.seat]);
  });
});

describe('pinging a card in a rules game', () => {
  it('tells everyone which card, and writes it in the log', () => {
    const { reg } = rulesRegistry();
    const room = reg.create('RULE', 'rules')!;
    const seats = ['Ann', 'Bob'].map((name) => sit(room, name));
    seats.forEach((p, i) => {
      say(room, p, { t: 'rulesCards', cards: rulesCards('S' + i), reset: true });
      act(room, p, rulesDeck('S' + i));
    });
    for (const p of seats) act(room, p, { t: 'start' });
    const [ann, bob] = seats as [(typeof seats)[0], (typeof seats)[0]];
    const before = lastView(ann.got)!;
    const card = before.hand[0]!;
    say(room, ann, { t: 'rules', action: { t: 'fix', op: { op: 'move', obj: card.id, to: 'battlefield', pos: 'top', controller: null, tapped: false } }, v: before.v });
    const onField = lastView(ann.got)!.battlefield[0]!;
    say(room, bob, { t: 'pingCard', iid: onField.id });
    for (const p of seats) expect(all(p, 'cue').filter((m) => m.cue === 'ping')).toEqual([{ t: 'cue', cue: 'ping', from: 1, iid: onField.id }]);
    expect(JSON.stringify(ann.got.slice(-4))).toContain(`Bob pings ${card.def!.name}`);
  });
});

describe('the name a pinged card goes by in a rules game', () => {
  it('is that of what a copy copies, and is not told of a face-down card', () => {
    const battlefield = [
      { id: 'a', faceDown: false, def: { name: 'Test Shifter' }, rules: { name: 'Test Bear', copy: true } },
      { id: 'b', faceDown: false, def: { name: 'Test One // Test Two' }, rules: { name: 'Test One' } },
      { id: 'c', faceDown: true, def: null, rules: { name: '', copy: true } },
    ];
    const room = { game: {}, viewMsg: () => ({ view: { battlefield } }) };
    const named = (id: string) => RulesRoom.prototype.boardName.call(room as never, id);
    expect(['a', 'b', 'c', 'd'].map(named)).toEqual(['Test Bear', 'Test One // Test Two', 'a face-down card', null]);
  });
});

describe('splitting a pile', () => {
  it('shows to the other players, to watchers and to whoever comes later', () => {
    const t = started();
    expect(all(t.watcher, 'piles')).toHaveLength(0);
    const [a, b, c] = [play(t), play(t), play(t)];
    say(t.room, t.ann, { t: 'piles', fanned: [a, b], stacked: [c] });
    for (const p of [t.bob, t.watcher, spectate(t.room)]) expect(last(p, 'piles').seats).toEqual([{ seat: 0, fanned: [a, b], stacked: [c] }]);
  });

  it('forgets cards that have left the battlefield, and comes after the view it arranges', () => {
    const t = started();
    const iid = play(t);
    say(t.room, t.ann, { t: 'piles', fanned: [iid], stacked: [] });
    const late = spectate(t.room);
    const order = (late.got as any[]).map((m) => m.t);
    expect(order.indexOf('piles')).toBeGreaterThan(order.indexOf('state'));
    act(t.room, t.ann, { t: 'move', iid, to: 'graveyard' });
    expect(last(spectate(t.room), 'piles').seats).toEqual([{ seat: 0, fanned: [], stacked: [] }]);
  });

  it('gives whoever comes back the new cards before how they are fanned', () => {
    const t = started();
    const { seatKey } = t.bob;
    drop(t.room, t.bob);
    const iids = [play(t), play(t)];
    say(t.room, t.ann, { t: 'piles', fanned: iids, stacked: [] });
    const joined = t.room.game.join('Bob', seatKey);
    if ('error' in joined) throw new Error(joined.error);
    const back = peer();
    t.room.attach(joined.seat, back);
    t.room.sendState(joined.seat, back);
    t.room.broadcast(back);
    const order = (back.got as any[]).map((m) => m.t);
    expect(order.indexOf('piles')).toBeGreaterThan(order.indexOf('state'));
    expect(last(back, 'state').view.players[0].zones.battlefield.map((c: { iid: string }) => c.iid)).toEqual(iids);
    expect(last(back, 'piles').seats).toEqual([{ seat: 0, fanned: iids, stacked: [] }]);
  });

  it('takes only a list of card ids', () => {
    const t = started();
    say(t.room, t.ann, { t: 'piles', fanned: 'a', stacked: [] });
    say(t.room, t.ann, { t: 'piles', fanned: [{}], stacked: [] });
    say(t.room, t.ann, { t: 'piles', fanned: ['x'.repeat(65)], stacked: [] });
    expect(all(t.bob, 'piles')).toHaveLength(0);
  });
});
