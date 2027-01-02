// The loop shortcut in a room (rules/src/loops.ts): the others are asked, the rounds are played in parts
// on the room's clock, watchers see it, and the proposer's undo takes all of it back.
import { describe, expect, it } from 'vitest';
import { act, sit, spectate } from '../../testkit.js';
import { defaultMove, lastView, rulesCards, rulesDeck, rulesRegistry, type RulesMsg } from './testkit.js';

function looping(text = '{0}: You gain 1 life.', rounds = 3) {
  const { reg, clock } = rulesRegistry(5);
  const room = reg.create('LOOP', 'rules')!;
  const people = ['Ann', 'Bob', 'Cam'].map((name) => sit(room, name));
  for (const [s, p] of people.entries()) {
    const cards = rulesCards('S' + s).map((c) => (c.typeLine.includes('Creature') ? { ...c, text } : c));
    act(room, p, { t: 'rulesCards', cards, reset: true } as never);
    act(room, p, rulesDeck('S' + s));
  }
  act(room, people[0]!, { t: 'start' });
  const watcher = spectate(room);
  const does = (seat: number, action: unknown): void => act(room, people[seat]!, { t: 'rules', action, v: lastView(people[seat]!.got)!.v } as never);
  const view = (seat: number) => lastView(people[seat]!.got)!;
  for (const seat of [0, 1, 2]) does(seat, { t: 'answer', prompt: view(seat).myPrompt!.id, answer: { k: 'mulligan', keep: true } });
  const me = view(0).turn.active;
  const others = [0, 1, 2].filter((s) => s !== me);
  const advance = (done: () => boolean): void => {
    for (let i = 0; i < 60 && !done(); i++) {
      const seat = view(0).waiting[0]!.seat;
      does(seat, defaultMove(view(seat)));
    }
  };
  advance(() => view(me).turn.step === 'main1' && view(me).turn.priority === me && view(me).myPrompt === null);
  const mite = view(me).hand.find((o) => o.rules?.types.includes('creature'))!;
  does(me, { t: 'fix', op: { op: 'move', obj: mite.id, to: 'battlefield', pos: 'top', controller: me, tapped: false } });
  for (let i = 0; i < rounds; i++) {
    does(me, view(me).myActions.find((h) => h.action.t === 'activate')!.action);
    advance(() => view(me).stack.length === 0 && view(me).turn.priority === me && view(me).myPrompt === null);
  }
  const life = (): number => view(others[0]!).players[me]!.life;
  const agree = (seat: number, yes = true): void => does(seat, { t: 'answer', prompt: view(seat).myPrompt!.id, answer: { k: 'yesNo', yes } });
  return { room, clock, people, watcher, does, view, me, others, life, agree };
}

describe('a loop repeated in a room', () => {
  it('is agreed on, played on the clock in parts, seen by watchers, and undone in one go', () => {
    const t = looping();
    expect(t.life()).toBe(43);
    expect(t.view(t.others[0]!).loop).toBeUndefined();
    t.does(t.me, { t: 'loop', id: t.view(t.me).loop!.id, times: 200 });
    expect(lastView(t.watcher.got)!.myPrompt).toBeNull();
    for (const seat of t.others) t.agree(seat);
    expect(t.life()).toBeLessThan(243);
    t.clock.advance(60_000);
    expect(t.life()).toBe(243);
    expect(lastView(t.watcher.got)!.players[t.me]!.life).toBe(243);
    const lines = (t.people[t.others[0]!]!.got as RulesMsg[]).flatMap((m) => (m.t === 'rulesEvents' ? (m.lines ?? []) : []));
    expect(lines).toContain('The loop was repeated 200 times.');
    act(t.room, t.people[t.me]!, { t: 'undo' });
    expect(t.life()).toBe(43);
    expect(t.view(t.others[0]!).myPrompt).toBeNull();
    expect(t.view(t.me).loop).toBeDefined();
  });

  it('a great pile of triggers that is played in parts is taken back in one go too', () => {
    const t = looping("Whenever a token you control becomes tapped, put a +1/+1 counter on this creature. Then you gain life equal to this creature's power.\n{0}: Tap all tokens you control.", 0);
    const def = { values: { name: 'Newt', manaCost: [], colors: ['U'], supertypes: [], types: ['creature'], subtypes: ['Newt'], power: { n: 1, star: false }, toughness: { n: 1, star: false }, loyalty: null, abilities: [] }, def: null };
    for (let i = 0; i < 11; i++) t.does(t.me, { t: 'fix', op: { op: 'token', def, controller: t.me, n: 100, tapped: false } });
    t.does(t.me, t.view(t.me).myActions.find((h) => h.action.t === 'activate')!.action);
    const triggers = (): number => t.view(t.me).stack.reduce((n, s) => n + (s.kind === 'triggered' ? s.many ?? 1 : 0), 0);
    for (let i = 0; i < 60 && t.life() === 40; i++) {
      const seat = t.view(0).waiting[0]!.seat;
      if (triggers() > 0) expect(triggers()).toBe(1100);
      t.does(seat, defaultMove(t.view(seat)));
    }
    const last = t.others[1]!;
    t.clock.advance(60_000);
    expect(triggers()).toBe(0);
    expect(t.life()).toBeGreaterThan(1100 * 550);
    act(t.room, t.people[last]!, { t: 'undo' });
    expect([t.life(), triggers()]).toEqual([40, 1100]);
  }, 120_000);

  it('cannot be taken back once somebody said they can respond', () => {
    const t = looping();
    t.does(t.me, { t: 'loop', id: t.view(t.me).loop!.id, times: 200 });
    t.agree(t.others[0]!, false);
    const before = t.view(t.me).v;
    act(t.room, t.people[t.me]!, { t: 'undo' });
    expect(t.view(t.me).v).toBe(before);
    expect(t.life()).toBe(43);
  });

  it('can be taken back while it is played, which ends it', () => {
    const t = looping();
    t.does(t.me, { t: 'loop', id: t.view(t.me).loop!.id, times: 400 });
    for (const seat of t.others) t.agree(seat);
    act(t.room, t.people[t.me]!, { t: 'undo' });
    t.clock.advance(60_000);
    expect(t.life()).toBe(43);
    expect(t.view(t.me).turn.priority).toBe(t.me);
  });
});

describe('a fix while a loop is played', () => {
  it('is taken back by itself, and the loop can still be taken back after it', () => {
    const t = looping();
    t.does(t.me, { t: 'loop', id: t.view(t.me).loop!.id, times: 400 });
    for (const seat of t.others) t.agree(seat);
    const seat = t.others[0]!;
    t.does(seat, { t: 'fix', op: { op: 'life', seat, set: 7 } });
    expect(t.view(seat).players[seat]!.life).toBe(7);
    act(t.room, t.people[seat]!, { t: 'undo' });
    expect(t.view(seat).players[seat]!.life).toBe(40);
    t.clock.advance(60_000);
    expect(t.life()).toBe(443);
    act(t.room, t.people[t.me]!, { t: 'undo' });
    expect(t.life()).toBe(43);
  });
});

describe('a player\'s own stops', () => {
  it('are taken on whatever table there is: "pass until" is not lost to somebody faster', () => {
    const t = looping();
    const seat = t.others[1]!;
    const { v, players } = t.view(seat);
    t.does(t.me, { t: 'pass' });
    act(t.room, t.people[seat]!, { t: 'rules', v, action: { t: 'setStops', stops: { ...players[seat]!.stops, passUntil: { k: 'myTurn', turn: t.view(seat).turn.number } } } } as never);
    expect((t.people[seat]!.got as RulesMsg[]).some((m) => m.t === 'rulesRefused')).toBe(false);
    expect(t.view(seat).players[seat]!.stops!.passUntil).toMatchObject({ k: 'myTurn' });
  });
});

describe('stops changed while a loop is played', () => {
  it('are kept when the loop is taken back', () => {
    const t = looping();
    t.does(t.me, { t: 'loop', id: t.view(t.me).loop!.id, times: 400 });
    for (const seat of t.others) t.agree(seat);
    const seat = t.others[0]!;
    const before = t.view(seat).players[seat]!.stops!;
    const stops = { ...before, whenAttacked: !before.whenAttacked };
    t.does(seat, { t: 'setStops', stops });
    const set = t.view(seat).players[seat]!.stops;
    expect(set).not.toEqual(before);
    act(t.room, t.people[t.me]!, { t: 'undo' });
    expect(t.life()).toBe(43);
    expect(t.view(seat).players[seat]!.stops).toEqual(set);
  });
});
