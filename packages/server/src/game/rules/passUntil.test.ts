// The "pass until" buttons in a real room, against three computer players that cast, attack and pass at
// their own pace on the manual clock (what each interruption is: packages/rules passUntil.test.ts).
import { describe, expect, it } from 'vitest';
import type { SeatView, StopPrefs } from '@proxytable/rules';
import type { AnyClientMsg, AnyServerMsg } from '@proxytable/shared';
import { defaultMove, lastView, rulesCards, rulesDeck, rulesRegistry } from './testkit.js';

type Until = NonNullable<StopPrefs['passUntil']>;

function table(seed: number) {
  const { reg, clock } = rulesRegistry(seed);
  const room = reg.create('PASS', 'rules')!;
  const got: AnyServerMsg[] = [];
  const seat = room.game.join('Ann');
  if ('error' in seat) throw new Error(seat.error);
  room.attach(seat.seat, { send: (m) => void got.push(m), evict: () => {} });
  const say = (m: object): void => {
    room.game.applyMessage(0, m as AnyClientMsg);
    room.broadcast();
  };
  say({ t: 'settings', startingLife: 1000 });
  say({ t: 'rulesCards', cards: rulesCards('S0'), reset: true });
  say(rulesDeck('S0'));
  for (const s of [1, 2, 3]) {
    room.commandBot(0, { op: 'add' });
    room.commandBot(0, { op: 'give', seat: s, msg: { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } });
    room.commandBot(0, { op: 'give', seat: s, msg: rulesDeck('S' + s) });
  }
  expect(room.pressStart(0)).toBeNull();
  room.broadcast();
  const view = (): SeatView => lastView(got)!;
  const mine = (): boolean => view().waiting.some((w) => w.seat === 0);
  const me = () => view().players[0]!;
  /** Lets the computer players act until Ann is waited for or done() holds. */
  const wait = (done: () => boolean = () => false): void => {
    for (let i = 0; i < 5000 && !mine() && !done(); i++) clock.advance(100);
  };
  const go = (): void => say({ t: 'rules', action: defaultMove(view())!, v: view().v });
  const press = (until: Until, v = view().v): void => say({ t: 'rules', action: { t: 'setStops', stops: { ...me().stops!, passUntil: until } }, v });
  /** Ann's main phase of the first of her turns after turn `after`: from 4 on every computer player has something on the table (she only ever passes). */
  const toMyMain = (after: number): void => {
    for (let i = 0; i < 5000; i++) {
      const { turn } = view();
      if (mine() && turn.active === 0 && turn.number > after && turn.step === 'main1' && !view().myPrompt) {
        if (after >= 4) expect(new Set(view().battlefield.map((o) => o.controller)).size).toBe(3);
        return;
      }
      if (mine()) go();
      else clock.advance(100);
    }
    throw new Error('Ann never got to her main phase');
  };
  return { got, view, mine, me, wait, go, press, toMyMain, say, clock };
}

describe('"pass until" against three computer players', () => {
  it.each([1, 2, 3])('until your turn: every halt is for something, and it lasts until the turn comes (seed %i)', (seed) => {
    const t = table(seed);
    t.toMyMain(4);
    const from = t.view().turn.number;
    t.press({ k: 'myTurn', turn: from });
    const reasons: string[] = [];
    for (let i = 0; i < 500; i++) {
      t.wait();
      if (t.view().turn.active === 0 && t.view().turn.number > from) break;
      expect(t.me().passStop).toBeDefined();
      expect(t.me().stops!.passUntil).toEqual({ k: 'myTurn', turn: from });
      reasons.push(t.me().passStop!.k);
      t.go();
    }
    expect(t.view().turn).toMatchObject({ number: from + 4, active: 0, step: 'main1' });
    expect(t.me().stops!.passUntil).toBeNull();
    expect(t.me().passStop).toEqual({ k: 'myTurn' });
    // The computer players did play: it went on after being held up.
    expect(reasons.length).toBeGreaterThan(1);
  });

  it('until something happens: stops at a spell, an attack, a question or her turn, never at lands, draws and steps', () => {
    const t = table(1);
    t.toMyMain(4);
    const reasons = new Set<string>();
    for (let i = 0; i < 20; i++) {
      t.press({ k: 'change', sinceSeq: 0 });
      t.wait();
      const why = t.me().passStop!;
      reasons.add(why.k);
      expect(t.me().stops!.passUntil).toBeNull();
      // Each reason is there on the table to see.
      if (why.k === 'spell') expect(t.view().stack[0]).toMatchObject({ kind: 'spell', controller: why.by });
      else if (why.k === 'attack') expect(t.view().combat!.attackers.some((a) => a.defender === 0)).toBe(true);
      else if (why.k === 'question') expect(t.view().myPrompt).not.toBeNull();
      else expect(why).toEqual({ k: 'myTurn' });
      if (t.view().myPrompt) t.go();
    }
    expect([...reasons].sort()).toEqual(['attack', 'myTurn', 'question', 'spell']);
  });

  it('a press chosen on a table that a computer player has just changed is taken, not refused', () => {
    const t = table(2);
    t.toMyMain(4);
    while (t.view().turn.active === 0) {
      if (t.mine()) t.go();
      else t.clock.advance(100);
    }
    t.wait(() => t.view().waiting[0]?.seat !== 0);
    const { v, turn } = t.view();
    while (t.view().v === v) t.clock.advance(50);
    const seen = t.got.length;
    t.press({ k: 'endOfTurn', turn: turn.number }, v);
    expect(t.got.slice(seen).filter((m) => m.t === 'rulesRefused')).toEqual([]);
    if (t.view().turn.number === turn.number) expect(t.me().stops!.passUntil).toEqual({ k: 'endOfTurn', turn: turn.number });
    // Any other action from an old table is refused as before.
    t.say({ t: 'rules', action: { t: 'pass' }, v });
    expect(t.got.at(-1)).toBeDefined();
    expect(t.got.slice(seen).some((m) => m.t === 'rulesRefused' && m.stale === true)).toBe(true);
  });

  it('a late press passes the spell it was pressed at; one from a table long gone is refused', () => {
    const t = table(1);
    t.toMyMain(4);
    t.press({ k: 'myTurn', turn: t.view().turn.number });
    // Bounded: the manual clock never lets a test time out by itself.
    for (let i = 0; i < 4000 && t.me().passStop?.k !== 'spell'; i++) {
      if (t.mine()) t.go();
      else t.clock.advance(100);
    }
    expect(t.me().passStop?.k).toBe('spell');
    const { v, turn, stack } = t.view();
    const stops = t.me().stops!;
    // Something that is no pass moves the version on: her own life total put right by hand, and back.
    const life = (set: number): void => t.say({ t: 'rules', action: { t: 'fix', op: { op: 'life', seat: 0, set } }, v: t.view().v });
    life(999);
    const seen = t.got.length;
    t.say({ t: 'rules', action: { t: 'setStops', stops: { ...stops, passUntil: { k: 'endOfTurn', turn: turn.number } } }, v });
    expect(t.got.slice(seen).filter((m) => m.t === 'rulesRefused')).toEqual([]);
    expect(t.view().waiting[0]?.seat).not.toBe(0);
    t.wait(() => !t.view().stack.some((x) => x.id === stack[0]!.id));
    expect(t.view().stack.some((x) => x.id === stack[0]!.id)).toBe(false);
    for (let i = 0; i < 40; i++) life(1000 + i);
    t.say({ t: 'rules', action: { t: 'setStops', stops: { ...stops, passUntil: { k: 'change', sinceSeq: 0 } } }, v });
    expect(t.got.some((m) => m.t === 'rulesRefused' && m.stale === true)).toBe(true);
  });

  it('undo takes the press back, with the passing it did', () => {
    const t = table(3);
    t.toMyMain(0);
    const { number } = t.view().turn;
    t.press({ k: 'endOfTurn', turn: number });
    expect(t.me().stops!.passUntil).not.toBeNull();
    t.say({ t: 'undo' });
    expect(t.view().turn).toMatchObject({ number, step: 'main1', priority: 0 });
    expect(t.me().stops!.passUntil).toBeNull();
  });
});
