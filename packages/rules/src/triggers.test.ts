import { describe, expect, it } from 'vitest';
import { openPrompts, recordAnswer } from './agenda.js';
import { emit } from './events.js';
import type { AbilityIR, ConditionIR, TriggerIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { Seat, TaskOf } from './state.js';
import { makeMoveRequest, task } from './state.js';
import { expectDefaultsValid } from './testing/harness.js';
import type { Scenario } from './testing/scenario.js';
import { artifact, creature, expectInvariants, placed, scenario } from './testing/scenario.js';
import * as triggers from './triggers.js';
import * as zones from './zones.js';


/** A triggered ability given as data. */
function trig(text: string, when: TriggerIR, ifCond?: ConditionIR): AbilityIR {
  return {
    kind: 'triggered', conf: 'understood', span: dataSpan(text), when, optional: false,
    effect: { steps: [{ op: 'manual', text }] }, ...(ifCond ? { ifCond } : {}),
  };
}

const bear = creature('Grove Bear', '{1}{G}', 2, 2);
const herald = creature('Bright Herald', '{1}{W}', 1, 1, { abilities: [trig('When this enters, something.', { ev: 'enters', filter: { nameIsSelf: true } })] });
const martyr = creature('Glad Martyr', '{B}', 1, 1, { abilities: [trig('When this dies, something.', { ev: 'dies', filter: { nameIsSelf: true } })] });
const mourner = creature('Grey Mourner', '{2}{B}', 2, 2, { abilities: [trig('Whenever another creature dies, something.', { ev: 'dies', filter: { types: ['creature'], other: true } })] });
const greeter = creature('Gate Greeter', '{2}{W}', 2, 2, { abilities: [trig('Whenever a creature enters, something.', { ev: 'enters', filter: { types: ['creature'] } })] });
const keeper = creature('Dawn Keeper', '{W}', 1, 1, { abilities: [trig('At the beginning of your upkeep, something.', { ev: 'step', step: 'upkeep', whose: 'your' })] });
const scribe = creature('Busy Scribe', '{U}', 1, 1, { abilities: [trig('Whenever you draw a card, something.', { ev: 'draws', whose: 'your' })] });
const tinker = creature('Odd Tinker', '{1}{R}', 1, 1, {
  abilities: [trig('At the beginning of your upkeep, if you control an artifact, something.', { ev: 'step', step: 'upkeep', whose: 'your' }, { c: 'controls', filter: { types: ['artifact'] } })],
});
const dreamer = creature('Hazy Dreamer', '{U}', 1, 1, {
  abilities: [trig('At the beginning of your upkeep, if the moon is full, something.', { ev: 'step', step: 'upkeep', whose: 'your' }, { c: 'manual', text: 'the moon is full' })],
});
const gear = artifact('Spare Gear', '{1}');

function check(sc: Scenario): void {
  expectInvariants(sc.state, sc.lib);
}

const stepEvent = (sc: Scenario, step: 'upkeep' | 'end', active: Seat): void => {
  emit(sc.state, 'public', { k: 'step', step, turn: sc.state.turn.number, active });
};

describe('collecting triggered abilities (CR 603.2)', () => {
  it('an enters ability triggers for its own entering, with "it" bound', () => {
    const sc = scenario({ hands: [[herald], []] });
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bright Herald'), 'battlefield', 'resolve'));
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
    check(sc);
    const t = sc.state.pendingTriggers[0]!;
    expect(t).toMatchObject({ controller: 0, source: sc.id('Bright Herald'), text: 'When this enters, something.', confidence: 'understood', delayed: null });
    expect(t.bindings.it).toStrictEqual({ obj: sc.id('Bright Herald') });
    expect(sc.state.triggerCursor).toBe(sc.state.eventSeq);
    expect(triggers.collect(sc.state, sc.lib)).toBe(0);
  });

  it('an enters ability of a creature that left again in the same batch still triggers, from its last known information', () => {
    const sc = scenario({ hands: [[herald], []] });
    const r = zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Bright Herald'), 'battlefield', 'resolve'));
    emit(sc.state, 'public', { k: 'life', seat: 1, delta: -1, cause: 'loss' });
    if (r.k !== 'moved' || r.obj === null) throw new Error('not moved');
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(r.obj, 'graveyard', 'sba'));
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
  });

  it('a dies ability looks back at the creature as it last existed (CR 603.10a)', () => {
    const sc = scenario({ battlefield: [[martyr], []] });
    const old = sc.id('Glad Martyr');
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(old, 'graveyard', 'destroy'));
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
    const t = sc.state.pendingTriggers[0]!;
    expect(t.source).toBe(old);
    expect(t.sourceLki?.zone).toBe('battlefield');
    expect(t.bindings.it).toStrictEqual({ obj: sc.id('Glad Martyr') });
    expect(t.bindings.itLki).toMatchObject({ lki: { id: old, name: 'Glad Martyr' } });
    check(sc);
  });

  it('a creature leaving to exile does not "die"', () => {
    const sc = scenario({ battlefield: [[martyr], []] });
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Glad Martyr'), 'exile', 'effect'));
    expect(triggers.collect(sc.state, sc.lib)).toBe(0);
  });

  it('creatures dying at the same time see each other die', () => {
    const sc = scenario({ battlefield: [[mourner, bear], []] });
    zones.moveObjects(sc.state, sc.lib, [makeMoveRequest(sc.id('Grey Mourner'), 'graveyard', 'sba'), makeMoveRequest(sc.id('Grove Bear'), 'graveyard', 'sba')]);
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
    expect(sc.state.pendingTriggers[0]?.bindings.itLki).toMatchObject({ lki: { name: 'Grove Bear' } });
  });

  it('a creature that died earlier does not see a later death', () => {
    const sc = scenario({ battlefield: [[mourner, bear], []] });
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Grey Mourner'), 'graveyard', 'sba'));
    emit(sc.state, 'public', { k: 'life', seat: 1, delta: -1, cause: 'loss' });
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Grove Bear'), 'graveyard', 'sba'));
    expect(triggers.collect(sc.state, sc.lib)).toBe(0);
  });

  it('a permanent that entered later does not see earlier events, but sees itself enter (CR 603.6a)', () => {
    const sc = scenario({ hands: [[bear, greeter], []] });
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Grove Bear'), 'battlefield', 'resolve'));
    zones.moveObject(sc.state, sc.lib, makeMoveRequest(sc.id('Gate Greeter'), 'battlefield', 'resolve'));
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
    expect(sc.state.pendingTriggers[0]?.bindings.it).toStrictEqual({ obj: sc.id('Gate Greeter') });
  });

  it.each<[string, Seat, number]>([['on its controller\'s upkeep', 0, 1], ['not on an opponent\'s upkeep', 1, 0]])('"at the beginning of your upkeep" triggers %s', (_label, active, n) => {
    const sc = scenario({ battlefield: [[keeper], []] });
    stepEvent(sc, 'upkeep', active);
    expect(triggers.collect(sc.state, sc.lib)).toBe(n);
  });

  it('triggers once per card drawn (CR 603.2c)', () => {
    const sc = scenario({ battlefield: [[scribe], []], libraries: [[bear, bear, bear], []] });
    zones.draw(sc.state, sc.lib, 0, 3);
    zones.draw(sc.state, sc.lib, 1, 1);
    expect(triggers.collect(sc.state, sc.lib)).toBe(3);
  });

  it.each<[string, boolean, number]>([['true', true, 1], ['false', false, 0]])('checks an intervening "if" when it triggers (CR 603.4): %s', (_label, withGear, n) => {
    const sc = scenario({ battlefield: [[tinker, ...(withGear ? [gear] : [])], []] });
    stepEvent(sc, 'upkeep', 0);
    expect(triggers.collect(sc.state, sc.lib)).toBe(n);
  });

  it('a condition the engine cannot read triggers and is marked partial', () => {
    const sc = scenario({ battlefield: [[dreamer], []] });
    stepEvent(sc, 'upkeep', 0);
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
    expect(sc.state.pendingTriggers[0]?.confidence).toBe('partial');
  });

  it('a delayed trigger fires once and is removed (CR 603.7b); one with a duration stays', () => {
    const sc = scenario({ players: 3 });
    const base = { created: 0, controller: 1, source: null, bindings: {}, duration: 'permanent' as const, confidence: 'none' as const, effect: { steps: [] } };
    sc.state.delayed.push(
      { ...base, id: 'd1', when: { ev: 'step', step: 'end' }, once: true, text: 'At the beginning of the next end step, something.' },
      { ...base, id: 'd2', when: { ev: 'step', step: 'end' }, once: false, text: 'At the beginning of each end step this turn, something.' },
    );
    stepEvent(sc, 'end', 0);
    stepEvent(sc, 'end', 0);
    expect(triggers.collect(sc.state, sc.lib)).toBe(3);
    expect(sc.state.pendingTriggers.map((t) => t.delayed)).toStrictEqual(['d1', 'd2', 'd2']);
    expect(sc.state.delayed.map((d) => d.id)).toStrictEqual(['d2']);
    check(sc);
  });

  it('the abilities of a player who left do not trigger (CR 800.4d)', () => {
    const sc = scenario({ players: 3, battlefield: [[], [keeper], []] });
    sc.state.players[1]!.status = 'left';
    sc.state.players[1]!.lossReason = 'conceded';
    stepEvent(sc, 'upkeep', 1);
    expect(triggers.collect(sc.state, sc.lib)).toBe(0);
  });

  it('matches combat-only damage triggers only on combat damage', () => {
    const striker = creature('Raid Hound', '{R}', 2, 2, { abilities: [trig('Whenever this deals combat damage to a player, something.', { ev: 'dealsDamage', filter: { nameIsSelf: true }, whose: 'opponent', combat: true })] });
    const sc = scenario({ battlefield: [[striker], []] });
    const src = sc.id('Raid Hound');
    emit(sc.state, 'public', { k: 'damage', src, to: { player: 1 }, n: 2, combat: false, commander: null });
    emit(sc.state, 'public', { k: 'damage', src, to: { player: 0 }, n: 2, combat: true, commander: null });
    emit(sc.state, 'public', { k: 'damage', src, to: { player: 1 }, n: 2, combat: true, commander: null });
    expect(triggers.collect(sc.state, sc.lib)).toBe(1);
    expect(sc.state.pendingTriggers[0]?.bindings).toMatchObject({ player: { player: 1 }, amount: { n: 2 } });
  });
});

describe('putting triggers on the stack (CR 603.3b)', () => {
  /** n upkeep triggers for each seat, from that many Dawn Keepers. */
  function withTriggers(players: number, active: Seat, counts: number[]): Scenario {
    const sc = scenario({ players, turn: { active }, battlefield: counts.map((n) => Array.from({ length: n }, () => placed(keeper, {}))) });
    for (let seat = 0; seat < players; seat++) stepEvent(sc, 'upkeep', seat);
    triggers.collect(sc.state, sc.lib);
    check(sc);
    return sc;
  }

  function runPut(sc: Scenario): void {
    const t = sc.state.agenda.pop();
    if (!t || t.k !== 'putTriggers') throw new Error('expected putTriggers, found ' + t?.k);
    triggers.runTask(sc.state, sc.lib, t as TaskOf<'putTriggers'>);
    check(sc);
  }

  const stackControllers = (sc: Scenario): Seat[] => sc.state.zones.stack.map((id) => sc.state.objects[id]!.controller);

  it('two players with one trigger each: APNAP, no prompt', () => {
    const sc = withTriggers(2, 1, [1, 1]);
    expect(triggers.putPendingTriggers(sc.state, sc.lib)).toBe(true);
    check(sc);
    expect(sc.state.pending).toBeNull();
    // The active player's goes on first and resolves last.
    expect(stackControllers(sc)).toStrictEqual([1, 0]);
    expect(sc.state.pendingTriggers).toHaveLength(0);
    expect(sc.state.events.filter((e) => e.e.k === 'trigger')).toHaveLength(2);
    const top = sc.state.objects[sc.state.zones.stack[1]!]!;
    expect(top.stack).toMatchObject({ kind: 'triggered', text: 'At the beginning of your upkeep, something.' });
    expect(top.stack?.sourceLki?.name).toBe('Dawn Keeper');
    expect(triggers.putPendingTriggers(sc.state, sc.lib)).toBe(false);
  });

  it('three players: a player with two orders them, the default is the order they triggered', () => {
    const sc = withTriggers(3, 0, [1, 2, 0]);
    const mine = sc.state.pendingTriggers.filter((t) => t.controller === 1);
    const ids = mine.map((t) => t.id);
    const sources = mine.map((t) => t.source);
    expect(triggers.putPendingTriggers(sc.state, sc.lib)).toBe(true);
    check(sc);
    expect(stackControllers(sc)).toStrictEqual([0]);
    const p = openPrompts(sc.state, 1)[0]!;
    expect(p.body.k).toBe('orderTriggers');
    expect(p.default).toStrictEqual({ k: 'orderTriggers', order: ids });
    expectDefaultsValid(sc.state, sc.lib);
    expect(recordAnswer(sc.state, 1, p.id, p.default)).toBeNull();
    runPut(sc);
    expect(stackControllers(sc)).toStrictEqual([0, 1, 1]);
    // The first answered goes on first.
    expect(sc.state.zones.stack.slice(1).map((id) => sc.state.objects[id]!.stack?.source)).toStrictEqual(sources);
  });

  it('four players, two of them ordering: APNAP from the active player, each in the order chosen', () => {
    const sc = withTriggers(4, 2, [0, 3, 1, 2]);
    const sources = (seat: Seat): Record<string, string | null> =>
      Object.fromEntries(sc.state.pendingTriggers.filter((t) => t.controller === seat).map((t) => [t.id, t.source]));
    const s3 = sources(3);
    const s1 = sources(1);
    expect(triggers.putPendingTriggers(sc.state, sc.lib)).toBe(true);
    // Seat 2 (active) had one: on the stack already. Seat 3 is asked next.
    expect(stackControllers(sc)).toStrictEqual([2]);
    let p = openPrompts(sc.state)[0]!;
    expect(p.seat).toBe(3);
    expectDefaultsValid(sc.state, sc.lib);
    const reversed = [...Object.keys(s3)].reverse();
    expect(triggers.checkAnswer(sc.state, sc.lib, p, { k: 'orderTriggers', order: reversed.slice(1) })).toMatch(/each once/);
    expect(recordAnswer(sc.state, 3, p.id, { k: 'orderTriggers', order: reversed })).toBeNull();
    runPut(sc);
    // Seat 0 has none; seat 1 is asked.
    p = openPrompts(sc.state)[0]!;
    expect(p.seat).toBe(1);
    expectDefaultsValid(sc.state, sc.lib);
    const order1 = (p.default as { order: string[] }).order;
    expect(recordAnswer(sc.state, 1, p.id, p.default)).toBeNull();
    runPut(sc);
    expect(stackControllers(sc)).toStrictEqual([2, 3, 3, 1, 1, 1]);
    const stackSources = sc.state.zones.stack.map((id) => sc.state.objects[id]!.stack?.source);
    expect(stackSources.slice(1, 3)).toStrictEqual(reversed.map((id) => s3[id]));
    expect(stackSources.slice(3)).toStrictEqual(order1.map((id) => s1[id]));
    expect(sc.state.pendingTriggers).toHaveLength(0);
    expect(sc.state.agenda).toHaveLength(0);
  });

  it('waits while a state-based choice is queued, and drops triggers of players who left', () => {
    const sc = withTriggers(3, 0, [1, 1, 1]);
    sc.state.agenda.push(task({ k: 'sbaChoice', what: 'legend', objs: [] }));
    expect(triggers.putPendingTriggers(sc.state, sc.lib)).toBe(false);
    sc.state.agenda.pop();
    sc.state.players[2]!.status = 'lost';
    sc.state.players[2]!.lossReason = 'life';
    expect(triggers.putPendingTriggers(sc.state, sc.lib)).toBe(true);
    check(sc);
    expect(stackControllers(sc)).toStrictEqual([0, 1]);
  });
});
