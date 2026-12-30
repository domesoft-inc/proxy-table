// Priority and the driver loop (CR 117, 733), driven through engine.apply with every module real.
// The loop guard, which needs a loop no Stage 1 card can make, is in priority.loop.test.ts.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { dataSpan } from './ir.js';
import { givePriority, pass } from './priority.js';
import type { GameState, PendingTrigger, Seat } from './state.js';
import { defaultStops, task, yieldKey } from './state.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { basic, creature, instant, placed, scenario, type CardSpec, type ScenarioOptions } from './testing/scenario.js';

/** An instant the engine fully understands and that does nothing: it resolves by itself. */
const blank = (name: string): CardSpec =>
  instant(name, '{U}', { abilities: [{ kind: 'spell', conf: 'understood', span: dataSpan('Nothing happens.'), effect: { steps: [] } }] });

function table(opts: ScenarioOptions = {}, stopAll = true) {
  const sc = scenario(opts);
  if (stopAll) everyoneStopsEverywhere(sc.state);
  return { sc, d: driver(sc) };
}
type T = ReturnType<typeof table>;

/** Mana of every colour floating for every seat, so that a cast is paid by the proposed plan. */
const rich = (players: number): string[] => Array.from({ length: players }, () => 'WWUUBBRRGG');
/** Casts a card from hand and pays with the proposed plan. */
function cast(t: T, seat: Seat, name: string): void {
  t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  if (t.sc.state.pending?.prompts[0]?.body.k === 'pay') t.d.answerDefault(seat);
}

const out = (state: GameState, seat: Seat): void => {
  Object.assign(state.players[seat] as object, { status: 'lost', lossReason: 'life' });
};
const kinds = (events: readonly GameEvent[], k: string): GameEvent[] => events.filter((ev) => ev.e.k === k);
/** A trigger that waits to go on the stack, fully understood and doing nothing: it resolves by itself. */
const trigger = (id: string, controller: Seat, text = 'A test trigger.'): PendingTrigger => ({
  id, controller, source: null, sourceLki: null, abilityIndex: null, delayed: null, builtin: null, event: 0,
  ability: { kind: 'triggered', conf: 'understood', span: dataSpan(text), when: { ev: 'step' }, optional: false, effect: { steps: [] } },
  bindings: {}, confidence: 'understood', text,
});

describe('passing priority (CR 117.3d, 117.4)', () => {
  it.each<[string, number, Seat[], Seat, Seat[]]>([
    ['two players', 2, [], 0, [0, 1]],
    ['three players', 3, [], 0, [0, 1, 2]],
    ['four players', 4, [], 0, [0, 1, 2, 3]],
    ['four players, the active one in the middle', 4, [], 2, [2, 3, 0, 1]],
    ['four players, one eliminated', 4, [2], 0, [0, 1, 3]],
    ['three players, one eliminated', 3, [1], 2, [2, 0]],
  ])('%s: everybody passing in turn order ends the step', (_name, players, gone, active, order) => {
    const t = table({ players, turn: { active } });
    for (const seat of gone) out(t.sc.state, seat);
    const holders: Seat[] = [];
    while (t.sc.state.turn.step === 'main1') {
      const seat = t.sc.state.turn.priority as Seat;
      holders.push(seat);
      // Nobody else may pass, and passing is all it takes.
      for (let other = 0; other < players; other++) {
        if (other !== seat && !gone.includes(other)) expect(t.d.refuse(other, { t: 'pass' })).toBe('You do not have priority.');
      }
      const r = t.d.pass(seat);
      expect(kinds(r.events, 'pass').map((ev) => (ev.e.k === 'pass' ? ev.e.seat : -1))).toStrictEqual([seat]);
    }
    expect(holders).toStrictEqual(order);
    // The next step began and the active player has priority again, with no passes recorded.
    expect(t.sc.state.turn).toMatchObject({ step: 'beginCombat', priority: active, passes: [], active });
  });

  it.each<[number, Seat[]]>([[2, []], [3, []], [4, []], [4, [1]]])('%i players (out: %j): all passing with a spell on the stack resolves it (CR 117.4, 405.5)', (players, gone) => {
    const hands = Array.from({ length: players }, (_, seat) => (seat === 0 ? [blank('Blank Trick')] : []));
    const t = table({ players, hands, pools: rich(players) });
    for (const seat of gone) out(t.sc.state, seat);
    cast(t, 0, 'Blank Trick');
    expect(t.sc.state.turn).toMatchObject({ priority: 0, passes: [] });
    const living = Array.from({ length: players }, (_, s) => s).filter((s) => !gone.includes(s));
    let last: GameEvent[] = [];
    for (const seat of living) {
      expect(t.sc.state.zones.stack).toHaveLength(1);
      expect(t.sc.state.turn.priority).toBe(seat);
      last = t.d.pass(seat).events;
    }
    expect(kinds(last, 'resolve')).toHaveLength(1);
    expect(t.sc.state.zones.stack).toHaveLength(0);
    // CR 117.3b: the active player gets priority; the step has not ended.
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 0, passes: [] });
    expect(t.sc.find('Blank Trick').zone).toBe('graveyard');
  });

  it('an action between passes starts the count again (CR 117.4 "in succession")', () => {
    const t = table({ players: 3, hands: [[blank('First Trick')], [blank('Second Trick')], []], pools: rich(3) });
    cast(t, 0, 'First Trick');
    t.d.pass(0);
    expect(t.sc.state.turn.passes).toStrictEqual([0]);
    cast(t, 1, 'Second Trick');
    // CR 117.3c: the caster has priority; the earlier pass no longer counts.
    expect(t.sc.state.turn).toMatchObject({ priority: 1, passes: [] });
    t.d.pass(1);
    t.d.pass(2);
    expect(t.sc.state.zones.stack).toHaveLength(2);
    const r = t.d.pass(0);
    // Last in, first out (CR 405.2, 608.1).
    expect(kinds(r.events, 'resolve')).toHaveLength(1);
    expect(t.sc.find('Second Trick').zone).toBe('graveyard');
    expect(t.sc.find('First Trick').zone).toBe('stack');
    expect(t.sc.state.turn.priority).toBe(0);
  });

  it('givePriority clears the passes, and goes to the next player when the seat has left (CR 800.4j)', () => {
    const { state } = scenario({ players: 3 });
    state.turn.passes = [0, 1];
    givePriority(state, 2);
    expect(state.turn).toMatchObject({ priority: 2, passes: [] });
    out(state, 0);
    givePriority(state, 0);
    expect(state.turn.priority).toBe(1);
    // It says nothing itself: advance emits 'priority' once, when the game stops at a holder.
    expect(state.events.some((ev) => ev.e.k === 'priority')).toBe(false);
  });

  it('pass() queues resolveTop or endStep when the last player passes', () => {
    const sc = scenario({ players: 2 });
    pass(sc.state, sc.lib, 0);
    expect(sc.state.turn).toMatchObject({ priority: 1, passes: [0] });
    expect(sc.state.agenda).toStrictEqual([]);
    pass(sc.state, sc.lib, 1);
    expect(sc.state.turn).toMatchObject({ priority: null, passes: [] });
    expect(sc.state.agenda).toStrictEqual([task({ k: 'endStep' })]);
  });

  it('a player who leaves while holding priority is passed over', () => {
    const t = table({ players: 3 });
    t.d.pass(0);
    const r = t.d.act(1, { t: 'concede' });
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 2, passes: [0] });
    expect(kinds(r.events, 'left')).toHaveLength(1);
    t.d.pass(2);
    expect(t.sc.state.turn).toMatchObject({ step: 'beginCombat', priority: 0 });
  });
});

describe('state-based actions and triggers before priority (CR 117.5)', () => {
  it('performs state-based actions, then puts the triggers they caused on the stack, before anybody gets priority', () => {
    const mourner = creature('Test Mourner', '{B}', 1, 1, {
      abilities: [{ kind: 'triggered', conf: 'understood', span: dataSpan('When this dies, nothing happens.'), when: { ev: 'dies', filter: { nameIsSelf: true } }, optional: false, effect: { steps: [] } }],
    });
    const t = table({ battlefield: [[], [placed(mourner, { damage: 1 })]] });
    const old = t.sc.id('Test Mourner');
    // Any action will do: the checks run before anybody gets priority again.
    const r = t.d.act(1, { t: 'setStops', stops: t.sc.state.players[1]!.stops });
    expect(r.events.map((ev) => ev.e.k)).toStrictEqual(['zone', 'trigger', 'priority']);
    expect(r.events[0]?.e).toMatchObject({ k: 'zone', old, cause: 'destroy', to: 'graveyard' });
    expect(t.sc.find('Test Mourner').zone).toBe('graveyard');
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(t.sc.state.objects[t.sc.state.zones.stack[0]!]).toMatchObject({ controller: 1, stack: { kind: 'triggered', source: old } });
    // Things happened, so the game says once more whom it waits for.
    expect(r.events.at(-1)?.e).toStrictEqual({ k: 'priority', seat: 0 });
    // It resolves by itself once both have passed.
    t.d.pass(0);
    expect(kinds(t.d.pass(1).events, 'resolve')).toHaveLength(1);
  });
});

describe('auto-passing by stops (CR 733.1)', () => {
  const defaults = (opts: ScenarioOptions = {}) => table({ libraries: [[], []].map(() => Array.from({ length: 5 }, (_, i) => creature('Filler ' + i, '{1}', 1, 1))), ...opts }, false);

  it('with the default stops a turn takes four passes: main, attackers, second main, the opponent\'s end step', () => {
    const t = defaults();
    const stops: [Seat, string][] = [];
    const turn = t.sc.state.turn.number;
    while (t.sc.state.turn.number === turn) {
      const seat = t.sc.state.turn.priority as Seat;
      stops.push([seat, t.sc.state.turn.step]);
      t.d.pass(seat);
    }
    expect(stops).toStrictEqual([[0, 'main1'], [0, 'declareAttackers'], [0, 'main2'], [1, 'end']]);
    expect(t.sc.state.turn).toMatchObject({ active: 1, step: 'main1', priority: 1 });
  });

  it('leaves no pass or priority events for automatic passes, and one priority event where the game stops', () => {
    const t = defaults();
    const r = t.d.pass(0);
    // Seat 0 passed by hand; seat 1 passed by itself, then both through the beginning of combat.
    expect(kinds(r.events, 'pass').map((ev) => ev.e)).toStrictEqual([{ k: 'pass', seat: 0 }]);
    expect(t.sc.state.turn).toMatchObject({ step: 'declareAttackers', priority: 0 });
    expect(kinds(r.events, 'priority').map((ev) => ev.e)).toStrictEqual([{ k: 'priority', seat: 0 }]);
    expect(r.events.at(-1)?.e).toStrictEqual({ k: 'priority', seat: 0 });
  });

  it.each<[string, boolean, Seat | null]>([
    ['stops for an opponent\'s spell by default', true, 1],
    ['passes it by when the stop is off', false, null],
  ])('%s', (_name, onOpponentStack, holder) => {
    const t = defaults({ hands: [[blank('Blank Trick')], []], pools: rich(2) });
    (t.sc.state.players[1] as GameState['players'][number]).stops.onOpponentStack = onOpponentStack;
    cast(t, 0, 'Blank Trick');
    // The caster keeps priority with their own spell on top (CR 117.3c): no automatic pass.
    expect(t.sc.state.turn.priority).toBe(0);
    t.d.pass(0);
    if (holder === null) {
      expect(t.sc.state.zones.stack).toHaveLength(0);
      expect(t.sc.state.turn.priority).toBe(0);
    } else {
      expect(t.sc.state.zones.stack).toHaveLength(1);
      expect(t.sc.state.turn.priority).toBe(holder);
    }
  });

  it('"pass until end of turn" skips every stop of that turn and then ends', () => {
    const t = defaults();
    const turn = t.sc.state.turn.number;
    t.d.act(0, { t: 'setStops', stops: { ...defaultStops(), passUntil: { k: 'endOfTurn', turn } } });
    // Seat 0 passed all the way; seat 1 stops at seat 0's end step as usual.
    expect(t.sc.state.turn).toMatchObject({ number: turn, step: 'end', priority: 1 });
    t.d.pass(1);
    expect(t.sc.state.turn).toMatchObject({ number: turn + 1, step: 'main1', priority: 1 });
    t.d.run((s) => s.turn.step === 'end');
    // Seat 0's own stop in an opponent's end step works again, and the setting is gone.
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.sc.state.players[0]?.stops.passUntil).toBeNull();
  });

  it('"pass until your turn" skips the rest of this turn and the others\' turns, then ends', () => {
    const t = defaults();
    const turn = t.sc.state.turn.number;
    t.d.act(0, { t: 'setStops', stops: { ...defaultStops(), opponents: ['main1', 'end'], passUntil: { k: 'myTurn', turn } } });
    t.d.run((s) => s.turn.priority === 0);
    // Not stopped in seat 1's turn despite the stops there: the next time seat 0 is asked is its own turn.
    expect(t.sc.state.turn).toMatchObject({ number: turn + 2, active: 0 });
    expect(t.sc.state.players[0]?.stops.passUntil).toBeNull();
  });

  it('"pass until your turn" lets you answer what is on the stack once your turn has begun', () => {
    const t = table({ hands: [[blank('Nothing')], []], manaPool: rich(2) }, false);
    const turn = t.sc.state.turn.number;
    (t.sc.state.players[0] as GameState['players'][number]).stops = { ...defaultStops(), passUntil: { k: 'myTurn', turn: turn - 1 } };
    cast(t, 0, 'Nothing');
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.sc.state.players[0]?.stops.passUntil).toBeNull();
  });

  it('"pass until something changes" passes until an event the seat can see, other than passing itself', () => {
    const t = defaults({ hands: [[basic('Forest')], []], turn: { step: 'main2' } });
    (t.sc.state.players[1] as GameState['players'][number]).stops = { ...defaultStops(), opponents: ['main2', 'end'], passUntil: { k: 'change', sinceSeq: t.sc.state.eventSeq } };
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    t.d.pass(0);
    // The land was a change: seat 1 stops here (its main2 stop) and the setting is cleared.
    expect(t.sc.state.turn).toMatchObject({ step: 'main2', priority: 1 });
    expect(t.sc.state.players[1]?.stops.passUntil).toBeNull();
  });

  it('"pass until something changes" keeps passing through quiet steps', () => {
    const t = defaults({ turn: { step: 'main2' } });
    (t.sc.state.players[1] as GameState['players'][number]).stops = { ...defaultStops(), passUntil: { k: 'change', sinceSeq: t.sc.state.eventSeq } };
    t.d.pass(0);
    // Not stopped at seat 0's end step: the first change is seat 1's own untap and draw.
    expect(t.sc.state.turn.active).toBe(1);
  });

  it('a yield passes an ability by, for that player only', () => {
    const t = defaults({ players: 3 });
    for (const seat of [1, 2]) (t.sc.state.players[seat] as GameState['players'][number]).stops.onOpponentStack = true;
    (t.sc.state.players[2] as GameState['players'][number]).yields = [yieldKey(null, null, 'A test trigger.')];
    t.sc.state.pendingTriggers.push(trigger('t1', 0));
    t.d.pass(0);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(t.sc.state.turn.priority).toBe(1);
    const r = t.d.pass(1);
    // Seat 2 yielded: the trigger resolved without asking it.
    expect(kinds(r.events, 'resolve')).toHaveLength(1);
  });

  it.each<[string, CardSpec[], boolean, boolean, Seat]>([
    ['skipWhenNothingToDo passes a stop with an empty hand', [], true, true, 0],
    ['but not with a spell it could cast', [blank('Blank Trick')], true, true, 1],
    ['it passes when that spell cannot be paid for', [blank('Blank Trick')], true, false, 0],
    ['and with the option off the stop always holds', [], false, true, 1],
  ])('%s', (_name, hand, skip, canPay, holder) => {
    const t = defaults({ hands: [[], hand], battlefield: [[], canPay ? [basic('Island')] : []], turn: { step: 'main2', active: 1, priority: 0 } });
    (t.sc.state.players[1] as GameState['players'][number]).stops = { ...defaultStops(), own: ['end'], skipWhenNothingToDo: skip };
    t.d.pass(0);
    // Seat 1 stops in its own end step, unless it opted in and has nothing to do; then seat 0's stop there is next.
    expect(t.sc.state.turn).toMatchObject({ step: 'end', active: 1, priority: holder });
  });
});

describe('tasks', () => {
  it('a task no module owns is a bug: the action is refused and nothing changes', () => {
    const t = table();
    t.sc.state.agenda.push(task({ k: 'custom', module: 'nowhere', name: 'x' }));
    const before = JSON.stringify(t.sc.state);
    expect(t.d.refuse(0, { t: 'fix', op: { op: 'life', seat: 0, set: 40 } })).toMatch(/could not be applied.*no module runs the task custom of nowhere/);
    expect(JSON.stringify(t.sc.state)).toBe(before);
  });
});
