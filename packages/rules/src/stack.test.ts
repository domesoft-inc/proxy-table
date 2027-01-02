// Resolving and removing stack objects (CR 405, 608, 701.6), driven through engine.apply with every module real.
import { describe, expect, it } from 'vitest';
import * as engine from './engine.js';
import type { GameEvent } from './events.js';
import type { AbilityIR, Confidence, TargetReq } from './ir.js';
import { dataSpan, keywordAbility } from './ir.js';
import { removeFromStack, resolveTop } from './stack.js';
import type { GameState, ObjId, Seat } from './state.js';
import { getObject, isSummoningSick, makeMoveRequest, stackTop, task } from './state.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { eventsOf as kinds } from './testing/play.js';
import { artifact, creature, instant, scenario, sorcery, type CardSpec, type ScenarioOptions } from './testing/scenario.js';
import * as zones from './zones.js';

const anyTarget: TargetReq = { what: 'any', min: 1, max: 1, text: 'any target' };
const targetCreature: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' };

const spellText = (text: string, conf: Confidence, steps: Extract<AbilityIR, { kind: 'spell' }>['effect']['steps'] = []): AbilityIR =>
  ({ kind: 'spell', conf, span: dataSpan(text), effect: { steps } });
const ability = (text: string, conf: Confidence, steps: Extract<AbilityIR, { kind: 'activated' }>['effect']['steps'] = []): AbilityIR =>
  ({ kind: 'activated', conf, span: dataSpan(text), cost: { parts: [] }, effect: { steps }, mana: false, timing: 'instant' });

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ambusher = creature('Test Ambusher', '{2}{G}', 3, 3, { abilities: [keywordAbility('flash')] });
const relic = artifact('Test Relic', '{2}');
const oddTrick = instant('Odd Trick', '{U}', { text: 'Do something the engine cannot read.' });
const blankRite = sorcery('Blank Rite', '{B}', { abilities: [spellText('Nothing happens.', 'understood')] });
const vagueRite = sorcery('Vague Rite', '{B}', { abilities: [spellText('Probably nothing happens.', 'partial')] });
const dart = instant('Test Dart', '{R}', { abilities: [spellText('Test Dart deals 1 damage to target creature.', 'understood', [{ op: 'damage', n: 1, to: { t: 'target', i: 0, req: targetCreature } }])] });
const pinger = creature('Test Pinger', '{R}', 1, 1, { abilities: [ability('{0}: This deals 1 damage to any target.', 'understood', [{ op: 'damage', n: 1, to: { t: 'target', i: 0, req: anyTarget } }])] });
const thinker = creature('Test Thinker', '{U}', 1, 1, { abilities: [ability('{0}: Probably nothing.', 'partial')] });

/** Every seat stops everywhere and has mana of every colour floating, so that a cast is paid by the proposed plan. */
function table(opts: ScenarioOptions = {}) {
  const sc = scenario({ pools: Array.from({ length: opts.players ?? 2 }, () => 'WWUUBBRRGG'), ...opts });
  everyoneStopsEverywhere(sc.state);
  return { sc, d: driver(sc) };
}
type T = ReturnType<typeof table>;

/** Everybody passes once, in priority order; returns the events of the last pass. */
function passAround(t: T): GameEvent[] {
  let events: GameEvent[] = [];
  const n = t.sc.state.players.filter((p) => p.status === 'playing').length;
  for (let i = 0; i < n; i++) events = t.d.pass(t.sc.state.turn.priority as Seat).events;
  return events;
}
/** Pays with the proposed plan when the cost is being asked for. */
const pay = (t: T): void => {
  const prompt = t.sc.state.pending?.prompts[0];
  if (prompt?.body.k === 'pay') t.d.answerDefault(prompt.seat);
};
const cast = (t: T, seat: Seat, name: string): ObjId => {
  t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  pay(t);
  return (stackTop(t.sc.state) as NonNullable<ReturnType<typeof stackTop>>).id;
};
/** Takes the default targets, then pays. */
const aim = (t: T, seat: Seat): void => {
  t.d.answerDefault(seat);
  pay(t);
};

describe('resolving (CR 608)', () => {
  it.each<[string, CardSpec]>([['a creature', bear], ['an artifact', relic]])('%s spell enters the battlefield under its controller (CR 608.3)', (_name, card) => {
    const t = table({ hands: [[card], []] });
    const id = cast(t, 0, card.card.name);
    const events = passAround(t);
    expect(kinds(events, 'resolve').map((ev) => ev.e)).toStrictEqual([{ k: 'resolve', obj: id }]);
    const perm = t.sc.find(card.card.name);
    expect(perm).toMatchObject({ zone: 'battlefield', controller: 0, stack: null });
    expect(isSummoningSick(t.sc.state, perm)).toBe(true);
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    // CR 117.3b.
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 0, passes: [] });
    expect(t.sc.state.pending).toBeNull();
  });

  it('after resolving, the ACTIVE player gets priority, not the caster (CR 117.3b)', () => {
    const t = table({ players: 3, hands: [[], [], [ambusher]] });
    t.d.pass(0);
    t.d.pass(1);
    cast(t, 2, 'Test Ambusher');
    expect(t.sc.state.turn.priority).toBe(2);
    t.d.pass(2);
    t.d.pass(0);
    t.d.pass(1);
    expect(t.sc.find('Test Ambusher')).toMatchObject({ zone: 'battlefield', controller: 2 });
    expect(t.sc.state.turn).toMatchObject({ priority: 0, active: 0 });
  });

  it('an instant the engine cannot read is resolved by hand, then goes to its owner\'s graveyard (docs 2.6, CR 608.2n)', () => {
    const t = table({ hands: [[], [oddTrick]] });
    t.d.pass(0);
    const id = cast(t, 1, 'Odd Trick');
    t.d.pass(1);
    const events = t.d.pass(0).events;
    expect(kinds(events, 'resolve')).toHaveLength(0);
    const prompt = t.sc.state.pending?.prompts[0];
    expect(prompt).toMatchObject({
      seat: 1, for: id, title: 'resolving by hand', private: false,
      body: { k: 'resolveByHand', obj: id, text: 'Do something the engine cannot read.' }, default: { k: 'resolveByHand', done: true },
    });
    expect(engine.waitingOn(t.sc.state)).toStrictEqual([{ seat: 1, what: 'resolving by hand' }]);
    // Nobody has priority while it resolves (CR 117.2e); the spell is still on the stack.
    expect(t.d.refuse(0, { t: 'pass' })).toBe('The game is waiting for a decision first.');
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt!.id, answer: { k: 'resolveByHand', done: true } })).toBe('That question is for another player.');
    expect(t.sc.find('Odd Trick').zone).toBe('stack');
    // A fix while it waits is fine (that is how the text is carried out).
    t.d.act(1, { t: 'fix', op: { op: 'life', seat: 0, set: 37 } });
    const done = t.d.answerDefault(1);
    expect(kinds(done.events, 'resolve').map((ev) => ev.e)).toStrictEqual([{ k: 'resolve', obj: id }]);
    expect(t.sc.find('Odd Trick')).toMatchObject({ zone: 'graveyard', owner: 1 });
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.sc.state.players[0]?.life).toBe(37);
  });

  it('a spell with nothing to carry out, fully understood, resolves by itself', () => {
    const t = table({ hands: [[blankRite], []] });
    cast(t, 0, 'Blank Rite');
    const events = passAround(t);
    expect(kinds(events, 'resolve')).toHaveLength(1);
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.find('Blank Rite').zone).toBe('graveyard');
  });

  it('an understood effect is carried out by the engine: nobody is asked anything', () => {
    const t = table({ hands: [[dart], []], battlefield: [[], [bear]] });
    cast(t, 0, 'Test Dart');
    aim(t, 0);
    const events = passAround(t);
    expect(t.sc.state.pending).toBeNull();
    expect(kinds(events, 'damage').map((ev) => ev.e)).toMatchObject([{ to: { obj: t.sc.id('Test Bear') }, n: 1, combat: false }]);
    expect(t.sc.find('Test Bear').damage).toBe(1);
    expect(t.sc.find('Test Dart').zone).toBe('graveyard');
  });

  it.each<[string, CardSpec, boolean, boolean | null, string[]]>([
    ['a partly understood spell asks to confirm the reading; Apply resolves it', vagueRite, false, true, ['confirmReading']],
    ['declining the reading resolves it by hand instead', vagueRite, false, false, ['confirmReading', 'resolveByHand']],
    ['the room setting "trust partly understood readings" skips the question', vagueRite, true, null, []],
  ])('%s', (_name, card, trustPartial, apply, asked) => {
    const t = table({ hands: [[card], []], settings: { trustPartial } });
    const id = cast(t, 0, card.card.name);
    passAround(t);
    const seen: string[] = [];
    while (t.sc.state.pending) {
      const prompt = t.sc.state.pending.prompts[0]!;
      seen.push(prompt.body.k);
      expect(prompt).toMatchObject({ seat: 0, for: id });
      if (prompt.body.k === 'confirmReading') {
        expect(prompt.body.explained).toBe('Probably nothing happens.');
        t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'confirmReading', apply: apply === true } });
      } else {
        t.d.answerDefault(0);
      }
    }
    expect(seen).toStrictEqual(asked);
    expect(t.sc.find(card.card.name).zone).toBe('graveyard');
    expect(t.sc.state.turn.priority).toBe(0);
  });

  it('an activated ability resolves and ceases to exist (CR 608.2n); a partial one asks first', () => {
    const t = table({ battlefield: [[thinker], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Thinker'), ability: 0 });
    const id = stackTop(t.sc.state)!.id;
    expect(getObject(t.sc.state, id)).toMatchObject({ kind: 'ability', controller: 0, stack: { kind: 'activated', complete: true, source: t.sc.id('Test Thinker') } });
    passAround(t);
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('confirmReading');
    const r = t.d.answerDefault(0);
    expect(kinds(r.events, 'resolve').map((ev) => ev.e)).toStrictEqual([{ k: 'resolve', obj: id }]);
    expect(t.sc.state.objects[id]).toBeUndefined();
    expect(t.sc.state.zones.stack).toStrictEqual([]);
  });

  it('a manual stack item resolves by hand and then is gone', () => {
    const t = table();
    const id = zones.createStackAbility(t.sc.state, t.sc.lib, { kind: 'manual', controller: 1, source: null, ability: null, abilityIndex: null, text: 'Typed by a player.', confidence: 'none', bindings: {}, sourceLki: null });
    passAround(t);
    expect(t.sc.state.pending?.prompts[0]).toMatchObject({ seat: 1, body: { k: 'resolveByHand', obj: id, text: 'Typed by a player.' } });
    t.d.answerDefault(1);
    expect(t.sc.state.objects[id]).toBeUndefined();
  });

  it('if the object leaves the stack while its prompt waits, Done just hands priority back', () => {
    const t = table({ hands: [[oddTrick], []] });
    const id = cast(t, 0, 'Odd Trick');
    passAround(t);
    t.d.act(1, { t: 'fix', op: { op: 'removeStackItem', obj: id, to: 'exile' } });
    expect(t.sc.find('Odd Trick').zone).toBe('exile');
    const r = t.d.answerDefault(0);
    expect(kinds(r.events, 'resolve')).toHaveLength(0);
    expect(t.sc.state.turn).toMatchObject({ priority: 0, step: 'main1' });
  });

  it('resolveTop with an empty stack gives the active player priority', () => {
    const sc = scenario({ turn: { priority: null } });
    resolveTop(sc.state, sc.lib, task({ k: 'resolveTop', phase: 'check', step: 0 }));
    expect(sc.state.turn.priority).toBe(0);
  });
});

describe('targets on resolution (CR 608.2b)', () => {
  const gone = (t: T, name: string): void => {
    zones.moveObject(t.sc.state, t.sc.lib, makeMoveRequest(t.sc.id(name), 'graveyard', 'destroy'));
  };

  it('a spell whose only target is gone does not resolve: it is put into the graveyard', () => {
    const t = table({ hands: [[dart], []], battlefield: [[], [bear]] });
    const id = cast(t, 0, 'Test Dart');
    aim(t, 0);
    expect(getObject(t.sc.state, id).stack?.targets).toStrictEqual([[{ obj: t.sc.id('Test Bear') }]]);
    gone(t, 'Test Bear');
    const events = passAround(t);
    expect(kinds(events, 'fizzled').map((ev) => ev.e)).toStrictEqual([{ k: 'fizzled', obj: id }]);
    expect(kinds(events, 'resolve')).toHaveLength(0);
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.find('Test Dart').zone).toBe('graveyard');
    expect(t.sc.state.turn.priority).toBe(0);
  });

  it('an ability whose only target is a player who left is removed from the stack', () => {
    const t = table({ players: 3, battlefield: [[pinger], [], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Pinger'), ability: 0 });
    const prompt = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ player: 2 }]] } });
    pay(t);
    const id = stackTop(t.sc.state)!.id;
    t.d.act(2, { t: 'concede' });
    const events = passAround(t);
    expect(kinds(events, 'fizzled')).toHaveLength(1);
    expect(t.sc.state.objects[id]).toBeUndefined();
  });

  it.each<[string, (state: GameState) => void]>([
    ['the target is still there', () => {}],
    ['the target changed in a way targeting does not look at (damage)', (s) => { for (const o of Object.values(s.objects)) if (o.zone === 'battlefield') o.damage = 1; }],
  ])('resolves when %s', (_name, change) => {
    const t = table({ hands: [[dart], []], battlefield: [[], [bear]] });
    cast(t, 0, 'Test Dart');
    aim(t, 0);
    change(t.sc.state);
    const events = passAround(t);
    expect(kinds(events, 'fizzled')).toHaveLength(0);
    expect(kinds(events, 'resolve')).toHaveLength(1);
    expect(kinds(events, 'damage')).toHaveLength(1);
  });

  it('the same card back on the battlefield is a new object, not the target (CR 400.7)', () => {
    const t = table({ hands: [[dart], []], battlefield: [[], [bear]] });
    cast(t, 0, 'Test Dart');
    aim(t, 0);
    const bearId = t.sc.id('Test Bear');
    const moved = zones.moveObject(t.sc.state, t.sc.lib, makeMoveRequest(bearId, 'exile', 'effect'));
    if (moved.k === 'moved' && moved.obj) zones.moveObject(t.sc.state, t.sc.lib, makeMoveRequest(moved.obj, 'battlefield', 'effect'));
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    expect(kinds(passAround(t), 'fizzled')).toHaveLength(1);
  });
});

describe('removeFromStack (CR 701.6, 608.2b)', () => {
  it.each<['countered' | 'fizzled' | 'fix', 'graveyard' | 'exile' | 'hand', string | null]>([
    ['countered', 'graveyard', 'countered'],
    ['fizzled', 'graveyard', 'fizzled'],
    ['fix', 'exile', null],
    ['countered', 'exile', 'countered'],
  ])('%s to %s', (how, to, event) => {
    const t = table({ hands: [[bear], []] });
    const id = cast(t, 0, 'Test Bear');
    const seq = t.sc.state.eventSeq;
    removeFromStack(t.sc.state, t.sc.lib, id, how, to);
    expect(t.sc.find('Test Bear').zone).toBe(to);
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    const after = t.sc.state.events.filter((ev) => ev.seq >= seq).map((ev) => ev.e.k);
    expect(after).toStrictEqual(event === null ? ['zone'] : ['zone', event]);
  });

  it('an ability just ceases to exist', () => {
    const t = table({ battlefield: [[thinker], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Thinker'), ability: 0 });
    const id = stackTop(t.sc.state)!.id;
    removeFromStack(t.sc.state, t.sc.lib, id, 'countered', 'graveyard');
    expect(t.sc.state.objects[id]).toBeUndefined();
    expect(t.sc.state.zones.graveyard.flat()).toStrictEqual([]);
  });

  it('throws for an object that is not on the stack (a bug in the caller)', () => {
    const t = table({ battlefield: [[bear], []] });
    expect(() => removeFromStack(t.sc.state, t.sc.lib, t.sc.id('Test Bear'), 'countered', 'graveyard')).toThrow(/not on the stack/);
    expect(() => removeFromStack(t.sc.state, t.sc.lib, 'nothing', 'countered', 'graveyard')).toThrow(/no object/);
  });

  it('taking away a spell that is still being cast drops the rest of the cast', () => {
    const t = table({ hands: [[bear], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' });
    const id = stackTop(t.sc.state)!.id;
    expect(t.sc.state.casting?.obj).toBe(id);
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('pay');
    t.d.act(1, { t: 'fix', op: { op: 'removeStackItem', obj: id, to: 'graveyard' } });
    expect(t.sc.state).toMatchObject({ casting: null, pending: null, agenda: [] });
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    // The caster still has priority and the game goes on.
    t.d.pass(0);
    t.d.pass(1);
    expect(t.sc.state.turn.step).toBe('beginCombat');
  });
});
