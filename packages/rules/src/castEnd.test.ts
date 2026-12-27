// How a cast ends (casting.endCast): finished, cancelled, or abandoned because what it was part of
// was taken away. Whatever the way out, nothing of it is left behind: no half-cast spell on the
// stack, no queued sub-step, no question, and the game goes on (CR 601.2, 608.2g, 734.1).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { Prompt } from './prompts.js';
import { halfCast, invariants, makeMoveRequest, task, type Seat, type ZoneName } from './state.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { basic, commander, type CardSpec } from './testing/scenario.js';

const forest = (name: string): CardSpec => basic('Forest', name);
const vanilla = (name: string): CardSpec => written(name, 'Creature — Beast', '{1}{G}', '', { pt: '2/2' });
const dart = (): CardSpec => written('Test Dart', 'Instant', '{R}', 'Test Dart deals 1 damage to target creature.');
const tumbler = (): CardSpec => written('Test Tumbler', 'Creature — Ogre', '{3}{R}', 'Cascade (When you cast this spell, exile cards from the top of your library until you exile a nonland card that costs less. You may cast it without paying its mana cost. Put the exiled cards on the bottom of your library in a random order.)', { pt: '3/3' });
const echo = (): CardSpec => written('Test Echo', 'Sorcery', '{1}{U}', 'Exile target instant card from your graveyard. You may cast it without paying its mana cost.');

/** Takes defaults (yes to a yes/no) and passes until done() holds. */
function until(t: PlayTable, done: () => boolean, max = 60): void {
  for (let i = 0; i < max && !done(); i++) {
    const state = t.sc.state;
    const prompt = state.pending?.prompts[0];
    if (prompt) {
      const fallback = defaultAnswer(state, t.sc.lib, prompt.seat);
      if (!fallback || fallback.t !== 'answer') throw new Error('no default for ' + prompt.title);
      t.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : fallback.answer });
    } else if (state.turn.priority !== null) t.d.pass(state.turn.priority);
    else throw new Error('nobody to act');
  }
  if (!done()) throw new Error('until: never got there');
}

const tonic = (): CardSpec => written('Test Tonic', 'Instant', '{G}', 'Kicker {2}\nYou gain 2 life. If this spell was kicked, you gain 5 life instead.');
const open = (t: PlayTable): Prompt | undefined => t.sc.state.pending?.prompts[0];
const yesNoText = (t: PlayTable): string => { const b = open(t)?.body; return b?.k === 'yesNo' ? b.text : ''; };

/** Nothing of a cast is left: no cast in progress, no task of one, no question, and whoever has priority may pass. */
function expectNoCast(t: PlayTable): void {
  const s = t.sc.state;
  expect(s.casting).toBeNull();
  expect(s.agenda.filter((x) => x.k === 'cast' || x.k === 'pay')).toStrictEqual([]);
  expect(s.pending).toBeNull();
  expect(invariants(s, t.sc.lib)).toStrictEqual([]);
  expect(s.turn.priority).not.toBeNull();
  t.d.pass(s.turn.priority!);
}

/** Seat 0 has cast Test Tumbler; its cascade trigger is resolving and is casting the card it found, which asks its first question. */
function cascading(found: CardSpec, asking: (t: PlayTable) => boolean, players = 2): PlayTable {
  const others = Array.from({ length: players - 1 }, (_x, i) => i);
  const t = playTable({
    players, hands: [[tumbler()], ...others.map(() => [])], battlefield: [[], [vanilla('Test Mite')], ...others.slice(1).map(() => [])],
    libraries: [[found, forest('Low Forest')], ...others.map((i) => [forest('Their Forest ' + i)])],
  });
  t.d.act(0, { t: 'cast', obj: t.sc.id('Test Tumbler'), face: 'front' });
  until(t, () => t.sc.state.casting?.nested === true && asking(t));
  return t;
}
const targeting = (t: PlayTable): boolean => open(t)?.body.k === 'targets';
const theTrigger = (t: PlayTable): string => t.sc.state.zones.stack.find((id) => t.sc.state.objects[id]?.stack?.kind === 'triggered')!;
const skipTrigger = (t: PlayTable, by: Seat) => t.d.act(by, { t: 'fix', op: { op: 'removeStackItem', obj: theTrigger(t), to: 'graveyard' } });

describe('skipping a trigger that is in the middle of casting a spell', () => {
  it('ends the cast too: the half-cast spell leaves the stack and passing is possible', () => {
    const t = cascading(dart(), targeting);
    const dartId = t.sc.state.casting!.obj;
    const { events } = skipTrigger(t, 1);
    // The spell with cascade is all that is left on the stack, and the active player has priority (CR 117.3b).
    expect(t.d.act(0, { t: 'pass' }).ok).toBe(true);
    expect(t.sc.state.casting).toBeNull();
    expect(t.sc.state.objects[dartId]).toBeUndefined();
    expect(t.names(t.sc.state.zones.stack)).toStrictEqual(['Test Tumbler']);
    // The cast was taken back (CR 734.1), and the table is told so, as for a cancel.
    expect(events.filter((ev) => ev.e.k === 'cancelled').map((ev) => ev.e)).toStrictEqual([{ k: 'cancelled', seat: 0, obj: dartId }]);
    // What the trigger had already done stays: the card it found is still exiled.
    expect(t.sc.find('Test Dart').zone).toBe('exile');
    t.settle();
    expect(t.sc.find('Test Tumbler').zone).toBe('battlefield');
    expect(t.sc.find('Test Mite').zone).toBe('battlefield');
  });

  it('whatever the cast was asking: the kicker, then the payment, with nothing spent', () => {
    for (const kicked of [false, true]) {
      const t = cascading(tonic(), (x) => /^Kicker:/.test(yesNoText(x)));
      const pool = t.sc.state.players[0]!.pool.length;
      if (kicked) {
        t.d.act(0, { t: 'answer', prompt: open(t)!.id, answer: { k: 'yesNo', yes: true } });
        expect(open(t)?.body.k).toBe('pay');
      }
      skipTrigger(t, 0);
      expectNoCast(t);
      expect(t.sc.state.players[0]!.pool.length).toBe(pool);
      expect(t.sc.find('Test Tonic').zone).toBe('exile');
      expect(t.life(0)).toBe(40);
    }
  });

  it('the cast that suspend makes when the last time counter comes off (CR 702.62a)', () => {
    const jab = written('Test Jab', 'Sorcery', '{3}{R}', 'Test Jab deals 2 damage to target creature.\nSuspend 1—{R}');
    const deck = (who: string): CardSpec[] => Array.from({ length: 8 }, (_x, i) => forest(who + ' Forest ' + i));
    const t = playTable({ hands: [[jab], []], battlefield: [[], [vanilla('Test Mite')]], libraries: [deck('My'), deck('Their')] });
    const suspend = chars(t.sc.state, t.sc.lib, t.sc.id('Test Jab')).abilities.findIndex((a) => a.ir.kind === 'activated' && a.origin.k === 'rule' && a.origin.rule === 'suspend');
    // The special action is a cast of its own kind, and ends as one (CR 116.2f).
    t.activate(0, 'Test Jab', suspend);
    expect(t.sc.find('Test Jab')).toMatchObject({ zone: 'exile', counters: { time: 1 } });
    expectNoCast(t);
    t.d.run((s) => s.casting?.nested === true, 2000);
    expect(open(t)?.body.k).toBe('targets');
    skipTrigger(t, 1);
    expectNoCast(t);
    expect(t.sc.find('Test Jab')).toMatchObject({ zone: 'exile', counters: {} });
    expect(t.sc.find('Test Mite').zone).toBe('battlefield');
  });
});

describe('the spell or ability being cast is taken away', () => {
  it('off the stack, while an effect is casting it: the effect goes on without it', () => {
    const t = cascading(dart(), targeting);
    t.d.act(1, { t: 'fix', op: { op: 'removeStackItem', obj: t.sc.state.casting!.obj, to: 'graveyard' } });
    expect(t.names(t.sc.state.zones.stack)).toStrictEqual(['Test Tumbler']);
    expect(t.sc.find('Test Dart').zone).toBe('graveyard');
    expectNoCast(t);
  });

  it('moved by hand, while an effect is casting it', () => {
    const t = cascading(dart(), targeting);
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.state.casting!.obj, to: 'hand', pos: 'top', controller: null, tapped: false } });
    expect(t.names(t.sc.state.zones.stack)).toStrictEqual(['Test Tumbler']);
    expect(t.sc.find('Test Dart').zone).toBe('hand');
    expectNoCast(t);
  });

  it.each([['choosing its targets', dart, 'targets'], ['paying for it', () => vanilla('Test Cub'), 'pay']] as const)('moved by hand while its caster is %s', (_what, card, asked) => {
    const t = playTable({ hands: [[card()], []], battlefield: [[], [vanilla('Test Mite')]], libraries: [[forest('Low Forest')], [forest('Their Forest')]] });
    const name = t.names(t.hand(0))[0]!;
    t.d.act(0, { t: 'cast', obj: t.sc.id(name), face: 'front' });
    expect(open(t)?.body.k).toBe(asked);
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.state.casting!.obj, to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    expect(t.sc.find(name).zone).toBe('graveyard');
    expectNoCast(t);
  });

  // CR 903.9b: a commander that would go to a hand or library waits where it is for its owner's
  // choice. Its cast ends when the fix is made, not when the choice is: nothing is paid meanwhile.
  describe.each(['removeStackItem', 'move'] as const)('a commander taken off the stack by "%s" while it is being cast', (how) => {
    const start = (to: ZoneName): PlayTable => {
      const t = playTable({ command: [[commander('Test Chief', '{2}{R}', 3, 3)], []], libraries: [[forest('Low Forest')], [forest('Their Forest')]] });
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Chief'), face: 'front' });
      expect(open(t)?.body.k).toBe('pay');
      const obj = t.sc.state.casting!.obj;
      t.d.act(1, { t: 'fix', op: how === 'move' ? { op: 'move', obj, to, pos: 'top', controller: null, tapped: false } : { op: 'removeStackItem', obj, to } });
      return t;
    };

    it.each([['hand', true], ['hand', false], ['library', true], ['library', false]] as const)('to the %s (command zone instead: %s): the cast is over at once and only its owner is asked', (to, toCommand) => {
      const t = start(to);
      const s = t.sc.state;
      const pool = s.players[0]!.pool.length;
      // The cast has ended: nothing to pay, nothing to cancel, and the one question is the owner's.
      expect(s.casting).toBeNull();
      expect(s.agenda.filter((x) => x.k === 'cast' || x.k === 'pay')).toStrictEqual([]);
      expect(s.pending?.prompts.map((p) => [p.seat, p.body.k])).toStrictEqual([[0, 'commanderToCommand']]);
      expect(t.d.refuse(0, { t: 'cancel' })).toMatch(/not casting/);
      t.d.act(0, { t: 'answer', prompt: open(t)!.id, answer: { k: 'commanderToCommand', move: toCommand } });
      expect(t.sc.state.zones.stack).toStrictEqual([]);
      expect(t.sc.find('Test Chief').zone).toBe(toCommand ? 'command' : to);
      // It was never cast: nothing was spent and the commander tax has not grown (CR 903.8).
      expect(t.sc.state.players[0]!.pool.length).toBe(pool);
      expect(Object.values(t.sc.state.cards).find((c) => c.commander)?.castsFromCommand).toBe(0);
      expectNoCast(t);
    });

    it('and the table can go on correcting while its owner is asked', () => {
      const t = start('hand');
      t.d.act(1, { t: 'fix', op: { op: 'setStep', step: 'end', active: null } });
      const chief = t.sc.state.zones.stack[0]!;
      t.d.act(1, { t: 'fix', op: { op: 'removeStackItem', obj: chief, to: 'exile' } });
      expect(t.sc.state.zones.stack).toStrictEqual([]);
      t.settle();
      expect(t.sc.state.casting).toBeNull();
      expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);
      expect(waitingOn(t.sc.state).length).toBeGreaterThan(0);
    });
  });

  it('a spell left on the stack half cast with nothing to take it away is still reported (state.halfCast)', () => {
    const t = playTable({ command: [[commander('Test Chief', '{2}{R}', 3, 3)], []], libraries: [[forest('Low Forest')], [forest('Their Forest')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Chief'), face: 'front' });
    const s = clone(t.sc.state);
    const obj = s.casting!.obj;
    expect(halfCast(s)).toStrictEqual([]);
    s.casting = null;
    expect(halfCast(s)).toStrictEqual([obj]);
    // A queued move that takes it off the stack is what makes the difference, not one to the stack.
    s.agenda.push(task({ k: 'move', req: makeMoveRequest(obj, 'stack', 'fix') }));
    expect(halfCast(s)).toStrictEqual([obj]);
    s.agenda.push(task({ k: 'move', req: makeMoveRequest(obj, 'hand', 'fix') }));
    expect(halfCast(s)).toStrictEqual([]);
  });

  it('an ability taken off the stack while it is being activated', () => {
    const idol = written('Test Idol', 'Artifact', '{1}', '{2}: You gain 1 life.');
    const t = playTable({ battlefield: [[idol], []], libraries: [[forest('Low Forest')], [forest('Their Forest')]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Idol'), ability: 0 });
    expect(open(t)?.body.k).toBe('pay');
    t.d.act(0, { t: 'fix', op: { op: 'removeStackItem', obj: t.sc.state.casting!.obj, to: 'graveyard' } });
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    expectNoCast(t);
    expect(t.life(0)).toBe(40);
  });
});

describe('what a cast is part of changes, and the cast goes on', () => {
  it('the spell whose effect is casting it is taken off the stack: the cast can still be finished', () => {
    const t = playTable({ hands: [[echo()], []], graveyards: [[dart()], []], battlefield: [[], [vanilla('Test Mite')]], libraries: [[forest('Low Forest')], [forest('Their Forest')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Echo'), face: 'front' });
    until(t, () => t.sc.state.casting?.nested === true && targeting(t));
    t.d.act(1, { t: 'fix', op: { op: 'removeStackItem', obj: t.sc.id('Test Echo'), to: 'graveyard' } });
    expect(t.sc.state.casting).not.toBeNull();
    expect(targeting(t)).toBe(true);
    until(t, () => t.sc.state.casting === null);
    expect(t.names(t.sc.state.zones.stack)).toStrictEqual(['Test Dart']);
    t.settle();
    expect(t.sc.find('Test Dart').zone).toBe('graveyard');
    expectNoCast(t);
  });

  it('the turn is moved to another step by hand: the question stays open and the cast can be finished or cancelled', () => {
    for (const cancel of [false, true]) {
      const t = playTable({ hands: [[dart()], []], battlefield: [[], [vanilla('Test Mite')]], libraries: [[forest('Low Forest')], [forest('Their Forest')]] });
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Dart'), face: 'front' });
      t.d.act(1, { t: 'fix', op: { op: 'setStep', step: 'end', active: null } });
      expect(t.sc.state.casting).not.toBeNull();
      expect(targeting(t)).toBe(true);
      if (cancel) {
        t.d.act(0, { t: 'cancel' });
        expect(t.sc.find('Test Dart').zone).toBe('hand');
      } else {
        until(t, () => t.sc.state.casting === null);
        expect(t.names(t.sc.state.zones.stack)).toStrictEqual(['Test Dart']);
        t.settle();
      }
      expectNoCast(t);
    }
  });

  it('cancelled by its caster while an effect is casting it: the effect goes on as though it had not been cast', () => {
    const t = cascading(dart(), targeting);
    t.d.act(0, { t: 'cancel' });
    expect(t.names(t.sc.state.zones.stack)).toStrictEqual(['Test Tumbler']);
    expect(t.sc.find('Test Dart').zone).toBe('library');
    expectNoCast(t);
  });
});

describe('the caster leaves the game in the middle of a cast', () => {
  it.each([['choosing targets for a spell an effect is casting', dart, targeting], ['being asked about the kicker of one', tonic, (x: PlayTable) => /^Kicker:/.test(yesNoText(x))]] as const)('while %s', (_what, card, asking) => {
    const t = cascading(card(), asking, 3);
    t.d.act(0, { t: 'concede' });
    expect(t.sc.state.players[0]?.status).toBe('left');
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    expectNoCast(t);
  });

  it('while being asked about the kicker of a spell cast from the hand', () => {
    const t = playTable({ players: 3, hands: [[tonic()], [], []], libraries: [[forest('Low Forest')], [forest('Forest B')], [forest('Forest C')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Tonic'), face: 'front' });
    expect(yesNoText(t)).toMatch(/^Kicker:/);
    t.d.act(0, { t: 'concede' });
    expectNoCast(t);
  });
});
