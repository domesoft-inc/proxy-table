// Casting, activating, playing lands and cancelling (CR 601, 602, 116.2a, 305, 734), driven through engine.apply with every module real.
import { describe, expect, it } from 'vitest';
import { validateAnswer } from './answers.js';
import { checkAnswer, matchesFilter, targetReqs } from './casting.js';
import { chars } from './characteristics.js';
import { hashState } from './clone.js';
import * as engine from './engine.js';
import type { Action } from './actions.js';
import type { GameEvent } from './events.js';
import type { AbilityIR, ObjectFilter, StepIR, TargetReq } from './ir.js';
import { dataSpan, keywordAbility } from './ir.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameState, Seat, Target } from './state.js';
import { getObject, makeMoveRequest, stackTop } from './state.js';
import { costOf, driver, everyoneStopsEverywhere } from './testing/harness.js';
import {
  artifact, basic, commander, creature, instant, land, placed, planeswalker, scenario, sorcery, type CardSpec, type Scenario, type ScenarioOptions,
} from './testing/scenario.js';
import * as zones from './zones.js';

const targetCreature: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' };
const targetArtifact: TargetReq = { what: 'object', filter: { types: ['artifact'] }, min: 1, max: 1, text: 'target artifact' };
const anyTarget: TargetReq = { what: 'any', min: 1, max: 1, text: 'any target' };
const upToTwo: TargetReq = { what: 'object', filter: { types: ['creature'], controller: 'opponent' }, min: 0, max: 2, text: 'up to two target creatures you do not control' };

const spellText = (text: string, steps: StepIR[]): AbilityIR => ({ kind: 'spell', conf: 'understood', span: dataSpan(text), effect: { steps } });
const activated = (text: string, more: Partial<Extract<AbilityIR, { kind: 'activated' }>> = {}): AbilityIR => ({
  kind: 'activated', conf: 'understood', span: dataSpan(text), cost: { parts: [] }, effect: { steps: [] }, mana: false, timing: 'instant', ...more,
});

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ambusher = creature('Test Ambusher', '{2}{G}', 3, 3, { abilities: [keywordAbility('flash')] });
const trick = instant('Odd Trick', '{U}');
const rite = sorcery('Odd Rite', '{B}');
const relic = artifact('Test Relic', '{2}');
const chief = commander('Test Chief', '{2}{R}', 3, 3);
const blast = sorcery('X Blast', '{X}{R}', { abilities: [spellText('X Blast deals X damage to target creature.', [{ op: 'damage', n: { x: true }, to: { t: 'target', i: 0, req: targetCreature } }])] });
const choice = instant('Test Choice', '{1}{U}', { abilities: [spellText('Choose one: destroy target artifact; or draw a card.', [{
  op: 'modal', min: 1, max: 1,
  modes: [{ steps: [{ op: 'destroy', what: { t: 'target', i: 0, req: targetArtifact } }] }, { steps: [{ op: 'draw', who: 'you', n: 1 }] }],
}])] });
const volley = instant('Test Volley', '{R}', { abilities: [spellText('Tap up to two target creatures you do not control.', [{ op: 'tap', what: { t: 'target', i: 0, req: upToTwo } }])] });
const pinger = creature('Test Pinger', '{R}', 1, 1, { abilities: [activated('{T}: This deals 1 damage to any target.', { cost: { tap: true, parts: [] }, effect: { steps: [{ op: 'damage', n: 1, to: { t: 'target', i: 0, req: anyTarget } }] } })] });
const hasty = creature('Hasty Pinger', '{R}', 1, 1, { abilities: [keywordAbility('haste'), activated('{T}: Nothing.', { cost: { tap: true, parts: [] } })] });
const slowpoke = creature('Test Slowpoke', '{G}', 1, 1, { abilities: [activated('{1}: Nothing. Activate only as a sorcery.', { cost: costOf('{1}'), timing: 'sorcery' }), activated('{2}: Nothing. Activate only once each turn.', { cost: costOf('{2}'), limit: 'oncePerTurn' })] });
const walker = planeswalker('Test Walker', '{3}', 4, { abilities: [activated('+1: Nothing.', { loyalty: 1 }), activated('-2: Nothing.', { loyalty: -2 })] });

function table(opts: ScenarioOptions = {}) {
  const sc = scenario(opts);
  everyoneStopsEverywhere(sc.state);
  return { sc, d: driver(sc) };
}
/** The same, with mana of every colour floating for every seat: a cast is paid by the proposed plan. */
function funded(opts: ScenarioOptions = {}) {
  return table({ pools: Array.from({ length: opts.players ?? 2 }, () => 'WWUUBBRRGG'), ...opts });
}
/** Pays with the proposed plan when the cost is being asked for. */
function pay(t: T): void {
  const p = t.sc.state.pending?.prompts[0];
  if (p?.body.k === 'pay') t.d.answerDefault(p.seat);
}
type T = ReturnType<typeof table>;

const kinds = (events: readonly GameEvent[], k: string): GameEvent[] => events.filter((ev) => ev.e.k === k);
/** The state without what a cancel keeps: the version and the event history (events.ts, 'cancelled'). */
const snapshot = (state: GameState): string => hashState(state, ['v', 'events', 'eventSeq', 'triggerCursor']);
const prompt0 = (t: T): Prompt => {
  const p = t.sc.state.pending?.prompts[0];
  if (!p) throw new Error('no prompt is waiting');
  return p;
};
const answer = (t: T, seat: Seat, a: Answer) => t.d.act(seat, { t: 'answer', prompt: prompt0(t).id, answer: a });
const refuseAnswer = (t: T, seat: Seat, a: Answer) => t.d.refuse(seat, { t: 'answer', prompt: prompt0(t).id, answer: a });
/** Every prompt must carry a default the checker accepts (docs 2.4). */
const expectLegalDefault = (t: T): void => {
  for (const p of t.sc.state.pending?.prompts ?? []) expect(validateAnswer(t.sc.state, t.sc.lib, p, p.default), p.body.k + ' default').toBeNull();
};
function passAround(t: T): GameEvent[] {
  let events: GameEvent[] = [];
  const n = t.sc.state.players.filter((p) => p.status === 'playing').length;
  for (let i = 0; i < n; i++) events = t.d.pass(t.sc.state.turn.priority as Seat).events;
  return events;
}

describe('when a spell may be cast (CR 117.1a, 307.1, 702.8a, 903.8)', () => {
  type Case = [string, ScenarioOptions, Seat, (sc: Scenario) => Action, string | null];
  const castOf = (name: string, where?: { zone?: 'hand' | 'command' | 'battlefield'; owner?: Seat }, face: 'front' | 'back' = 'front') =>
    (sc: Scenario): Action => ({ t: 'cast', obj: sc.id(name, where), face });

  it.each<Case>([
    ['a creature in your own main phase with an empty stack', { hands: [[bear], []] }, 0, castOf('Test Bear'), null],
    ['a creature in your second main phase', { hands: [[bear], []], turn: { step: 'main2' } }, 0, castOf('Test Bear'), null],
    ['a sorcery on another player\'s turn', { hands: [[], [rite]], turn: { priority: 1 } }, 1, castOf('Odd Rite'), 'You can cast Odd Rite only on your own turn.'],
    ['a creature in your upkeep', { hands: [[bear], []], turn: { step: 'upkeep' } }, 0, castOf('Test Bear'), 'You can cast Test Bear only during a main phase.'],
    ['an artifact in the combat phase', { hands: [[relic], []], turn: { step: 'declareBlockers' } }, 0, castOf('Test Relic'), 'You can cast Test Relic only during a main phase.'],
    ['an instant on another player\'s turn', { hands: [[], [trick]], turn: { priority: 1 } }, 1, castOf('Odd Trick'), null],
    ['an instant in the end step', { hands: [[trick], []], turn: { step: 'end' } }, 0, castOf('Odd Trick'), null],
    ['a creature with flash on another player\'s turn', { hands: [[], [ambusher]], turn: { priority: 1 } }, 1, castOf('Test Ambusher'), null],
    ['without priority', { hands: [[], [trick]] }, 1, castOf('Odd Trick'), 'You do not have priority.'],
    ['a card in another player\'s hand', { hands: [[], [trick]] }, 0, castOf('Odd Trick'), 'That is not a card you can cast.'],
    ['a card on the battlefield', { battlefield: [[bear], []] }, 0, castOf('Test Bear'), 'You can cast a card only from your hand, or your commander from the command zone.'],
    ['a land', { hands: [[basic('Forest')], []] }, 0, castOf('Forest'), 'A land is played, not cast.'],
    ['the back face of a card that has none', { hands: [[bear], []] }, 0, castOf('Test Bear', undefined, 'back'), 'That card has no such face.'],
    ['your commander from the command zone', { command: [[chief], []] }, 0, castOf('Test Chief'), null],
    ['a card in the command zone that is not a commander', { command: [[bear], []] }, 0, castOf('Test Bear'), 'You can cast a card only from your hand, or your commander from the command zone.'],
    ['another player\'s commander', { command: [[], [chief]] }, 0, castOf('Test Chief'), 'That is not a card you can cast.'],
    ['something that does not exist', {}, 0, () => ({ t: 'cast', obj: 'nothing', face: 'front' }), 'That is not a card you can cast.'],
    ['before the game has begun', { decks: [[bear], [bear]], draw: 1 }, 0, castOf('Test Bear', { owner: 0 }), 'The game is not being played right now.'],
  ])('%s', (_name, opts, seat, action, reason) => {
    const t = table(opts);
    const before = snapshot(t.sc.state);
    if (reason === null) {
      t.d.act(seat, action(t.sc));
      expect(t.sc.state.zones.stack).toHaveLength(1);
    } else {
      expect(t.d.refuse(seat, action(t.sc))).toBe(reason);
      expect(snapshot(t.sc.state)).toBe(before);
    }
  });

  it('a sorcery-speed spell needs an empty stack; an instant does not', () => {
    const t = funded({ hands: [[trick, bear, instant('Second Trick', '{U}')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Odd Trick'), face: 'front' });
    pay(t);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' })).toBe('You can cast Test Bear only while the stack is empty.');
    t.d.act(0, { t: 'cast', obj: t.sc.id('Second Trick'), face: 'front' });
    pay(t);
    expect(t.sc.state.zones.stack).toHaveLength(2);
  });
});

describe('casting a spell from announcement to resolution (CR 601.2)', () => {
  it('moves the card to the stack, takes the payment, becomes cast, resolves', () => {
    const t = table({ hands: [[bear], []], battlefield: [[basic('Forest'), basic('Forest', 'Second Forest')], []] });
    const card = t.sc.id('Test Bear');

    // CR 601.2a: announced, on the stack, not yet cast.
    const begun = t.d.act(0, { t: 'cast', obj: card, face: 'front' });
    const spell = stackTop(t.sc.state)!;
    expect(kinds(begun.events, 'zone').map((ev) => ev.e)).toMatchObject([{ from: 'hand', to: 'stack', old: card, new: spell.id, cause: 'cast' }]);
    expect(kinds(begun.events, 'cast')).toHaveLength(0);
    expect(begun.final).toBe(false);
    expect(spell).toMatchObject({ zone: 'stack', controller: 0, stack: { kind: 'spell', complete: false, castFrom: 'hand', confidence: 'understood', targets: [], x: null } });
    expect(t.sc.state.casting).toMatchObject({ obj: spell.id, seat: 0 });
    expect(t.sc.state.casting?.checkpoint.casting).toBeNull();

    // CR 601.2f-h: the total cost is asked for; meanwhile only mana abilities and cancel.
    expect(prompt0(t)).toMatchObject({ seat: 0, for: spell.id, body: { k: 'pay', cost: { mana: [{ kind: 'generic', n: 1 }, { kind: 'color', c: 'G' }], parts: [] } } });
    expectLegalDefault(t);
    expect(engine.waitingOn(t.sc.state)).toStrictEqual([{ seat: 0, what: 'paying a cost' }]);
    expect(engine.legalActions(t.sc.state, t.sc.lib, 0).map((h) => h.action.t).sort()).toStrictEqual(['cancel', 'manaAbility', 'manaAbility']);
    expect(engine.legalActions(t.sc.state, t.sc.lib, 1)).toStrictEqual([]);
    expect(t.d.refuse(0, { t: 'pass' })).toBe('Finish or cancel what you are casting first.');
    expect(t.d.refuse(1, { t: 'pass' })).toBe('Another player is in the middle of casting.');
    expect(t.d.refuse(0, { t: 'playLand', obj: card, face: 'front' })).toBe('Finish or cancel what you are casting first.');
    expect(t.d.refuse(1, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null })).toBe('The game is waiting for a decision first.');

    // CR 605.3a: mana abilities while paying.
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Second Forest'), ability: 0, choice: null });
    expect(t.sc.state.players[0]?.pool.map((m) => m.type)).toStrictEqual(['G', 'G']);
    expect(t.sc.state.pending).not.toBeNull();

    // CR 601.2h-i: paid, cast, and the caster has priority (CR 117.3c).
    const paid = answer(t, 0, { k: 'pay', plan: null });
    expect(kinds(paid.events, 'cast').map((ev) => ev.e)).toStrictEqual([{ k: 'cast', obj: spell.id, controller: 0 }]);
    expect(getObject(t.sc.state, spell.id).stack).toMatchObject({ complete: true, paid: { mana: [{ type: 'G' }, { type: 'G' }] } });
    expect(t.sc.state).toMatchObject({ casting: null, pending: null, agenda: [] });
    expect(t.sc.state.turn).toMatchObject({ priority: 0, passes: [] });
    expect(t.sc.state.players[0]?.pool).toStrictEqual([]);

    // CR 608.3: everybody passes and it enters the battlefield.
    const resolved = passAround(t);
    expect(kinds(resolved, 'resolve')).toHaveLength(1);
    expect(t.sc.find('Test Bear')).toMatchObject({ zone: 'battlefield', controller: 0 });
  });

  it('counts casts of a commander from the command zone and adds the tax to the total cost (CR 903.8)', () => {
    const t = funded({ command: [[chief], []] });
    const costNow = () => (prompt0(t).body.k === 'pay' ? (prompt0(t).body as Extract<Prompt['body'], { k: 'pay' }>).cost.mana : null);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Chief'), face: 'front' });
    expect(stackTop(t.sc.state)?.stack?.castFrom).toBe('command');
    expect(costNow()).toStrictEqual([{ kind: 'generic', n: 2 }, { kind: 'color', c: 'R' }]);
    // Not counted until it is cast.
    expect(t.sc.card('Test Chief').castsFromCommand).toBe(0);
    pay(t);
    expect(t.sc.card('Test Chief').castsFromCommand).toBe(1);
    passAround(t);
    // Back to the command zone (the commander rule itself is commander.ts and zones.ts).
    zones.moveObject(t.sc.state, t.sc.lib, makeMoveRequest(t.sc.id('Test Chief'), 'command', 'effect'));

    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Chief'), face: 'front' });
    expect(costNow()).toStrictEqual([{ kind: 'generic', n: 4 }, { kind: 'color', c: 'R' }]);
    // A cancelled cast does not count (CR 734.1).
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.card('Test Chief').castsFromCommand).toBe(1);
    expect(t.sc.find('Test Chief').zone).toBe('command');
  });

  it('a cast from hand never counts for the tax', () => {
    const t = table({ hands: [[chief], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Chief'), face: 'front' });
    expect(t.sc.card('Test Chief').castsFromCommand).toBe(0);
  });
});

describe('X, modes and targets (CR 601.2b-c, 107.3, 115)', () => {
  it('asks for X, then for targets among the legal candidates only', () => {
    const t = funded({ hands: [[blast], []], battlefield: [[bear, basic('Forest')], [creature('Their Bear', '{G}', 2, 2), relic]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('X Blast'), face: 'front' });
    expect(prompt0(t)).toMatchObject({ seat: 0, title: 'choosing a value for X', body: { k: 'x', max: 10 }, default: { k: 'x', x: 0 } });
    expectLegalDefault(t);
    answer(t, 0, { k: 'x', x: 3 });

    const mine = t.sc.id('Test Bear');
    const theirs = t.sc.id('Their Bear');
    expect(prompt0(t)).toMatchObject({ seat: 0, title: 'choosing targets', body: { k: 'targets', reqs: [targetCreature], legal: [[{ obj: mine }, { obj: theirs }]] }, default: { k: 'targets', chosen: [[{ obj: mine }]] } });
    expectLegalDefault(t);
    expect(refuseAnswer(t, 0, { k: 'targets', chosen: [[{ obj: t.sc.id('Test Relic') }]] })).toBe('That is not a legal target for target creature.');
    expect(refuseAnswer(t, 0, { k: 'targets', chosen: [[{ player: 1 }]] })).toBe('That is not a legal target for target creature.');
    expect(refuseAnswer(t, 0, { k: 'targets', chosen: [[]] })).toBe('Choose 1 target for target creature.');
    expect(refuseAnswer(t, 0, { k: 'targets', chosen: [[{ obj: mine }, { obj: theirs }]] })).toBe('Choose 1 target for target creature.');
    expect(refuseAnswer(t, 1, { k: 'targets', chosen: [[{ obj: theirs }]] })).toBe('That question is for another player.');

    answer(t, 0, { k: 'targets', chosen: [[{ obj: theirs }]] });
    // CR 601.2f: X is part of the total cost.
    expect(prompt0(t).body).toMatchObject({ k: 'pay', cost: { mana: [{ kind: 'generic', n: 3 }, { kind: 'color', c: 'R' }] } });
    const done = t.d.answerDefault(0);
    expect(kinds(done.events, 'cast')).toHaveLength(1);
    expect(stackTop(t.sc.state)?.stack?.paid?.mana).toHaveLength(4);
    expect(stackTop(t.sc.state)?.stack).toMatchObject({ x: 3, targets: [[{ obj: theirs }]], complete: true });
  });

  it.each<[string, Target[], string | null]>([
    ['no target, for "up to two"', [], null],
    ['two targets', ['a', 'b'].map((n) => ({ obj: n })), null],
    ['the same target twice (CR 115.3)', ['a', 'a'].map((n) => ({ obj: n })), 'Choose each target only once for up to two target creatures you do not control.'],
    ['your own creature, which the description excludes', [{ obj: 'mine' }], 'That is not a legal target for up to two target creatures you do not control.'],
    ['three targets', ['a', 'b', 'c'].map((n) => ({ obj: n })), 'Choose 0 to 2 targets for up to two target creatures you do not control.'],
  ])('up to two targets: %s', (_name, picks, reason) => {
    const t = table({ hands: [[volley], []], battlefield: [[bear], [creature('A', '{G}', 1, 1), creature('B', '{G}', 1, 1), creature('C', '{G}', 1, 1)]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Volley'), face: 'front' });
    const ids: Record<string, string> = { a: t.sc.id('A'), b: t.sc.id('B'), c: t.sc.id('C'), mine: t.sc.id('Test Bear') };
    const chosen = [picks.map((p) => ('obj' in p ? { obj: ids[p.obj] as string } : p))];
    expect(prompt0(t).default).toStrictEqual({ k: 'targets', chosen: [[]] });
    expectLegalDefault(t);
    if (reason === null) {
      answer(t, 0, { k: 'targets', chosen });
      expect(stackTop(t.sc.state)?.stack?.targets).toStrictEqual(chosen);
    } else {
      expect(refuseAnswer(t, 0, { k: 'targets', chosen })).toBe(reason);
    }
  });

  it('"any target" offers creatures, planeswalkers and players, not other permanents (CR 115.4)', () => {
    const t = table({ players: 3, battlefield: [[placed(pinger, {}), basic('Forest')], [placed(walker, { counters: { loyalty: 4 } }), relic], []] });
    Object.assign(t.sc.state.players[2] as object, { status: 'lost', lossReason: 'life' });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Pinger'), ability: 0 });
    const body = prompt0(t).body as Extract<Prompt['body'], { k: 'targets' }>;
    expect(body.legal).toStrictEqual([[{ obj: t.sc.id('Test Pinger') }, { obj: t.sc.id('Test Walker') }, { player: 0 }, { player: 1 }]]);
    expectLegalDefault(t);
  });

  it('a spell with no legal target cannot be cast: refused, nothing changes (CR 601.2c, 734.1)', () => {
    const t = table({ hands: [[blast], []], battlefield: [[basic('Forest')], [relic]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('X Blast'), face: 'front' });
    const before = snapshot(t.sc.state);
    const v = t.sc.state.v;
    expect(refuseAnswer(t, 0, { k: 'x', x: 0 })).toBe('With that choice there is no legal target, so it cannot be cast.');
    expect(snapshot(t.sc.state)).toBe(before);
    expect(t.sc.state.v).toBe(v);
    // The way out is to cancel.
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('X Blast').zone).toBe('hand');

    const none = funded({ hands: [[volley, instant('Test Dart', '{R}', { abilities: [spellText('Deals 1 damage to target creature.', [{ op: 'damage', n: 1, to: { t: 'target', i: 0, req: targetCreature } }])] })], []] });
    const start = snapshot(none.sc.state);
    expect(none.d.refuse(0, { t: 'cast', obj: none.sc.id('Test Dart'), face: 'front' })).toBe('There is no legal target for that.');
    expect(snapshot(none.sc.state)).toBe(start);
    // "Up to two" needs none: it can be cast with no target at all.
    none.d.act(0, { t: 'cast', obj: none.sc.id('Test Volley'), face: 'front' });
    none.d.answerDefault(0);
    pay(none);
    expect(stackTop(none.sc.state)?.stack).toMatchObject({ complete: true, targets: [[]] });
  });

  it('a modal spell asks for its modes first and wants targets only for the chosen ones (CR 601.2b, 700.2)', () => {
    const t = funded({ hands: [[choice], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Choice'), face: 'front' });
    expect(prompt0(t)).toMatchObject({ title: 'choosing modes', body: { k: 'modes', min: 1, max: 1, texts: ['Destroy target artifact. (nothing to target)', 'Draw a card.'] }, default: { k: 'modes', modes: [1] } });
    // The suggestion is the mode that can be carried through: there is no artifact for the first.
    expectLegalDefault(t);
    expect(refuseAnswer(t, 0, { k: 'modes', modes: [0, 1] })).toBe('Choose 1 to 1 modes.');
    // There is no artifact to destroy: that mode cannot be chosen, and the prompt is still there.
    expect(refuseAnswer(t, 0, { k: 'modes', modes: [0] })).toBe('With that choice there is no legal target, so it cannot be cast.');
    expect(prompt0(t).body.k).toBe('modes');
    answer(t, 0, { k: 'modes', modes: [1] });
    const r = t.d.answerDefault(0);
    expect(kinds(r.events, 'cast')).toHaveLength(1);
    expect(stackTop(t.sc.state)?.stack).toMatchObject({ modes: [1], targets: [], complete: true });
  });

  it('the chosen mode decides the targets', () => {
    const t = table({ hands: [[choice], []], battlefield: [[], [relic]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Choice'), face: 'front' });
    t.d.answerDefault(0);
    expect(prompt0(t)).toMatchObject({ body: { k: 'targets', reqs: [targetArtifact], legal: [[{ obj: t.sc.id('Test Relic') }]] } });
    t.d.answerDefault(0);
    expect(stackTop(t.sc.state)?.stack).toMatchObject({ modes: [0], targets: [[{ obj: t.sc.id('Test Relic') }]] });
  });

  it('targetReqs lists requirements by index, once each', () => {
    const steps: StepIR[] = [
      { op: 'damage', n: 1, to: { t: 'target', i: 1, req: anyTarget } },
      { op: 'fight', a: { t: 'target', i: 0, req: targetCreature }, b: { t: 'target', i: 1, req: anyTarget } },
      { op: 'may', who: 'you', body: { steps: [{ op: 'destroy', what: { t: 'target', i: 2, req: targetArtifact } }] } },
    ];
    expect(targetReqs(steps, [])).toStrictEqual([targetCreature, anyTarget, targetArtifact]);
    expect(targetReqs([], [])).toStrictEqual([]);
  });

  it.each<[string, ObjectFilter, string[]]>([
    ['creatures', { types: ['creature'] }, ['Test Bear', 'Their Flyer', 'Token Thing']],
    ['creatures you control', { types: ['creature'], controller: 'you' }, ['Test Bear']],
    ['tapped permanents', { tapped: true }, ['Their Flyer']],
    ['artifacts or lands', { types: ['artifact', 'land'] }, ['Forest', 'Test Relic']],
    ['creatures with flying', { keyword: 'flying' }, ['Their Flyer']],
    ['nontoken creatures', { types: ['creature'], token: false }, ['Test Bear', 'Their Flyer']],
    ['power 3 or greater', { power: ['>=', 3] }, ['Their Flyer']],
    ['mana value 2', { manaValue: ['=', 2] }, ['Test Bear', 'Test Relic']],
    ['green permanents', { colors: ['G'] }, ['Test Bear']],
    ['colorless nonland permanents', { colorless: true, not: { types: ['land'] } }, ['Test Relic', 'Token Thing']],
    ['Bears', { subtypes: ['bear'] }, ['Test Bear']],
    ['basic permanents', { supertypes: ['basic'] }, ['Forest']],
    ['another permanent', { other: true, controller: 'you' }, ['Forest']],
    ['by name', { name: 'test relic' }, ['Test Relic']],
    ['cards in graveyards', { zone: 'graveyard' }, ['Odd Trick']],
  ])('matchesFilter: %s', (_name, filter, names) => {
    const sc = scenario({
      battlefield: [
        [creature('Test Bear', '{1}{G}', 2, 2, { subtypes: ['Bear'] }), basic('Forest')],
        [placed(creature('Their Flyer', '{2}{U}', 3, 3, { keywords: ['flying'] }), { tapped: true }), relic, { ...creature('Token Thing', '', 1, 1), card: { ...creature('Token Thing', '', 1, 1).card, isToken: true } }],
      ],
      graveyards: [[trick], []],
    });
    const source = sc.id('Test Bear');
    const all = [...sc.state.zones.battlefield, ...sc.state.zones.graveyard.flat()];
    const matched = all.map((id) => chars(sc.state, sc.lib, id)).filter((d) => matchesFilter(sc.state, d, filter, 0, source)).map((d) => d.name);
    expect(matched.sort()).toStrictEqual(names);
  });
});

describe('cancelling (CR 734.1)', () => {
  it('restores exactly the state from before the cast, mana abilities included', () => {
    const t = table({ hands: [[bear, trick], []], battlefield: [[basic('Forest'), land('Twin Peaks', ['R', 'G'])], []], pools: ['U', ''] });
    const before = snapshot(t.sc.state);
    const v = t.sc.state.v;
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Twin Peaks'), ability: 0, choice: 1 });
    expect(t.sc.state.players[0]?.pool.map((m) => m.type)).toStrictEqual(['U', 'G', 'G']);
    expect(snapshot(t.sc.state)).not.toBe(before);
    expect(t.d.refuse(1, { t: 'cancel' })).toBe('You are not casting or activating anything.');
    const seq = t.sc.state.eventSeq;
    const spell = stackTop(t.sc.state)!.id;

    const r = t.d.act(0, { t: 'cancel' });
    expect(snapshot(t.sc.state)).toBe(before);
    expect(t.sc.state.v).toBe(v + 4);
    // The undone events are not taken back; one 'cancelled' follows them, and no seq is reused.
    expect(r.events.map((ev) => ev.e)).toStrictEqual([{ k: 'cancelled', seat: 0, obj: spell }]);
    expect(r.events[0]?.seq).toBe(seq);
    expect(t.sc.state.eventSeq).toBe(seq + 1);
    expect(t.sc.state.triggerCursor).toBe(seq + 1);
    expect(r.final).toBe(false);
    expect(t.sc.find('Test Bear').zone).toBe('hand');
    expect(t.sc.find('Forest').status.tapped).toBe(false);
    expect(t.sc.state).toMatchObject({ casting: null, pending: null, agenda: [] });
    // CR 734.2: the player still has priority and can do something else, or the same again.
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.d.refuse(0, { t: 'cancel' })).toBe('You are not casting or activating anything.');
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' });
  });

  it.each<[string, CardSpec, number]>([
    ['from the X prompt', blast, 0],
    ['from the targets prompt', blast, 1],
  ])('%s', (_name, card, answers) => {
    const t = table({ hands: [[card], []], battlefield: [[bear], []] });
    const before = snapshot(t.sc.state);
    t.d.act(0, { t: 'cast', obj: t.sc.id(card.card.name), face: 'front' });
    for (let i = 0; i < answers; i++) t.d.answerDefault(0);
    t.d.act(0, { t: 'cancel' });
    expect(snapshot(t.sc.state)).toBe(before);
  });

  it('cancelling an activation takes the ability off the stack again', () => {
    const t = table({ battlefield: [[pinger], []] });
    const before = snapshot(t.sc.state);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Pinger'), ability: 0 });
    expect(t.sc.state.zones.stack).toHaveLength(1);
    t.d.act(0, { t: 'cancel' });
    expect(snapshot(t.sc.state)).toBe(before);
  });

  it('a cost that cannot be paid leaves cancel as the default way on (CR 601.2h)', () => {
    const t = table({ hands: [[bear], []] });
    const before = snapshot(t.sc.state);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' });
    // No proposal: there is no way to pay. Answering anyway pays nothing and asks again.
    expect(prompt0(t)).toMatchObject({ body: { k: 'pay', plan: null }, default: { k: 'pay', plan: null } });
    expectLegalDefault(t);
    const asked = prompt0(t).id;
    answer(t, 0, { k: 'pay', plan: null });
    expect(prompt0(t)).toMatchObject({ body: { k: 'pay', plan: null } });
    expect(prompt0(t).id).not.toBe(asked);
    expect(t.sc.state.players[0]?.pool).toStrictEqual([]);
    expect(engine.defaultAnswer(t.sc.state, t.sc.lib, 0)).toStrictEqual({ t: 'cancel' });
    t.d.run((s) => s.pending === null, 1);
    expect(snapshot(t.sc.state)).toBe(before);
  });

  it('keeps stop settings changed during the cast, and a player who conceded stays out', () => {
    const t = table({ players: 3, hands: [[bear], [], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' });
    const stops = { ...t.sc.state.players[1]!.stops, own: [], opponents: [] };
    t.d.act(1, { t: 'setStops', stops });
    t.d.act(2, { t: 'concede' });
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.state.players[1]?.stops).toStrictEqual(stops);
    expect(t.sc.state.players[2]?.status).toBe('left');
    expect(t.sc.find('Test Bear').zone).toBe('hand');
  });

  it('a caster who concedes takes the cast with them', () => {
    const t = table({ players: 3, hands: [[bear], [], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' });
    t.d.act(0, { t: 'concede' });
    expect(t.sc.state).toMatchObject({ casting: null, pending: null });
    expect(t.sc.state.agenda.filter((x) => x.k === 'cast' || x.k === 'pay')).toStrictEqual([]);
    expect(t.sc.state.turn.priority).toBe(1);
  });
});

describe('playing a land (CR 116.2a, 305.1-305.3)', () => {
  type Case = [string, ScenarioOptions, Seat, string, string | null];
  it.each<Case>([
    ['in your main phase', { hands: [[basic('Forest')], []] }, 0, 'Forest', null],
    ['in your second main phase', { hands: [[basic('Forest')], []], turn: { step: 'main2' } }, 0, 'Forest', null],
    ['on another player\'s turn', { hands: [[], [basic('Forest')]], turn: { priority: 1 } }, 1, 'Forest', 'You can play a land only on your own turn.'],
    ['in the combat phase', { hands: [[basic('Forest')], []], turn: { step: 'beginCombat' } }, 0, 'Forest', 'You can play a land only during a main phase.'],
    ['in the upkeep', { hands: [[basic('Forest')], []], turn: { step: 'upkeep' } }, 0, 'Forest', 'You can play a land only during a main phase.'],
    ['without priority', { hands: [[], [basic('Forest')]] }, 1, 'Forest', 'You do not have priority.'],
    ['a card that is not a land', { hands: [[bear], []] }, 0, 'Test Bear', 'Test Bear is not a land.'],
    ['a land that is not in your hand', { battlefield: [[basic('Forest')], []] }, 0, 'Forest', 'You can play a land only from your hand.'],
    ['another player\'s land', { hands: [[], [basic('Forest')]] }, 0, 'Forest', 'You can play a land only from your hand.'],
  ])('%s', (_name, opts, seat, name, reason) => {
    const t = table(opts);
    const before = snapshot(t.sc.state);
    const action: Action = { t: 'playLand', obj: t.sc.id(name), face: 'front' };
    if (reason !== null) {
      expect(t.d.refuse(seat, action)).toBe(reason);
      expect(snapshot(t.sc.state)).toBe(before);
      return;
    }
    t.sc.state.turn.passes = [1];
    const r = t.d.act(seat, action);
    const played = t.sc.find(name);
    expect(played).toMatchObject({ zone: 'battlefield', controller: seat });
    expect(kinds(r.events, 'landPlayed').map((ev) => ev.e)).toStrictEqual([{ k: 'landPlayed', obj: played.id, seat }]);
    expect(t.sc.state.players[seat]).toMatchObject({ landsPlayed: 1, landDrops: 1 });
    // It never uses the stack, and the player keeps priority (CR 305.1, 117.3c).
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    expect(t.sc.state.turn).toMatchObject({ priority: seat, passes: [] });
    expect(r.final).toBe(false);
  });

  it('one land a turn, more with more land drops, and again next turn (CR 305.2)', () => {
    const t = table({ hands: [[basic('Forest', 'F1'), basic('Forest', 'F2'), basic('Forest', 'F3'), basic('Forest', 'F4')], []], libraries: [[bear, bear], [bear, bear]] });
    const play = (name: string): Action => ({ t: 'playLand', obj: t.sc.id(name), face: 'front' });
    t.d.act(0, play('F1'));
    expect(t.d.refuse(0, play('F2'))).toBe('You have already played a land this turn.');
    (t.sc.state.players[0] as GameState['players'][number]).landDrops = 2;
    t.d.act(0, play('F2'));
    expect(t.d.refuse(0, play('F3'))).toBe('You have already played a land this turn.');
    expect(t.sc.state.players[0]?.landsPlayed).toBe(2);
    // Round the table and back to seat 0's main phase.
    t.d.run((s) => s.turn.active === 1);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect(t.sc.state.players[0]?.landsPlayed).toBe(0);
    t.d.act(0, play('F3'));
  });

  it('not while a spell is on the stack', () => {
    const t = funded({ hands: [[basic('Forest'), trick], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Odd Trick'), face: 'front' });
    pay(t);
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' })).toBe('You can play a land only while the stack is empty.');
  });
});

describe('activating an ability (CR 602)', () => {
  type Case = [string, ScenarioOptions, Seat, string, number, string | null];
  it.each<Case>([
    ['a {T} ability of a creature that has been there', { battlefield: [[pinger], []] }, 0, 'Test Pinger', 0, null],
    ['a {T} ability of a creature that just arrived (CR 302.6)', { battlefield: [[placed(pinger, { sick: true })], []] }, 0, 'Test Pinger', 0, 'Test Pinger has summoning sickness: it came under your control this turn.'],
    ['the same with haste (CR 702.10)', { battlefield: [[placed(hasty, { sick: true })], []] }, 0, 'Hasty Pinger', 1, null],
    ['a {T} ability of a tapped permanent', { battlefield: [[placed(pinger, { tapped: true })], []] }, 0, 'Test Pinger', 0, 'Test Pinger is already tapped.'],
    ['an ability of a permanent you do not control', { battlefield: [[], [pinger]] }, 0, 'Test Pinger', 0, 'You do not control that.'],
    ['on another player\'s turn, at instant speed', { battlefield: [[], [pinger]], turn: { priority: 1 } }, 1, 'Test Pinger', 0, null],
    ['without priority', { battlefield: [[], [pinger]] }, 1, 'Test Pinger', 0, 'You do not have priority.'],
    ['an index that is not an ability', { battlefield: [[pinger], []] }, 0, 'Test Pinger', 5, 'That is not an ability you can activate.'],
    ['a keyword, which is not activated', { battlefield: [[hasty], []] }, 0, 'Hasty Pinger', 0, 'That is not an ability you can activate.'],
    ['a mana ability', { battlefield: [[basic('Forest')], []] }, 0, 'Forest', 0, 'A mana ability does not use the stack: activate it as a mana ability.'],
    ['a sorcery-speed ability in your main phase', { battlefield: [[slowpoke], []] }, 0, 'Test Slowpoke', 0, null],
    ['a sorcery-speed ability in your end step (CR 602.5d)', { battlefield: [[slowpoke], []], turn: { step: 'end' } }, 0, 'Test Slowpoke', 0, 'You can activate that only during a main phase.'],
    ['a sorcery-speed ability on another turn', { battlefield: [[], [slowpoke]], turn: { priority: 1 } }, 1, 'Test Slowpoke', 0, 'You can activate that only on your own turn.'],
    ['a loyalty ability on another turn (CR 606.3)', { battlefield: [[], [placed(walker, { counters: { loyalty: 4 } })]], turn: { priority: 1 } }, 1, 'Test Walker', 0, 'You can activate that only on your own turn.'],
    ['an ability of a card in hand', { hands: [[pinger], []] }, 0, 'Test Pinger', 0, 'That ability cannot be activated from there.'],
  ])('%s', (_name, opts, seat, name, index, reason) => {
    const t = table(opts);
    const before = snapshot(t.sc.state);
    const action: Action = { t: 'activate', obj: t.sc.id(name), ability: index };
    if (reason !== null) {
      expect(t.d.refuse(seat, action)).toBe(reason);
      expect(snapshot(t.sc.state)).toBe(before);
    } else {
      t.d.act(seat, action);
      expect(stackTop(t.sc.state)).toMatchObject({ kind: 'ability', controller: seat, stack: { kind: 'activated', source: t.sc.id(name), abilityIndex: index } });
    }
  });

  it('from announcement to resolution: targets, activated, carried out, gone', () => {
    const t = table({ battlefield: [[pinger], [bear]] });
    const source = t.sc.id('Test Pinger');
    const begun = t.d.act(0, { t: 'activate', obj: source, ability: 0 });
    const id = stackTop(t.sc.state)!.id;
    expect(kinds(begun.events, 'activate')).toHaveLength(0);
    expect(t.sc.state.casting).toMatchObject({ obj: id, seat: 0 });
    expectLegalDefault(t);
    const done = answer(t, 0, { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear') }]] });
    expect(kinds(done.events, 'activate').map((ev) => ev.e)).toStrictEqual([{ k: 'activate', obj: id, controller: 0 }]);
    expect(getObject(t.sc.state, id).stack).toMatchObject({ complete: true, text: '{T}: This deals 1 damage to any target.', sourceLki: { name: 'Test Pinger' }, ability: { kind: 'activated' } });
    expect(t.sc.state.turn.priority).toBe(0);
    passAround(t);
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.find('Test Bear').damage).toBe(1);
    expect(t.sc.state.objects[id]).toBeUndefined();
  });

  it('a once-per-turn ability, once each turn (CR 602.5b)', () => {
    const t = funded({ battlefield: [[slowpoke, basic('Forest'), basic('Forest', 'Second Forest')], []], libraries: [[bear, bear], [bear, bear]] });
    const action = (): Action => ({ t: 'activate', obj: t.sc.id('Test Slowpoke'), ability: 1 });
    t.d.act(0, action());
    pay(t);
    expect(t.sc.find('Test Slowpoke').usedAbilities).toStrictEqual([1]);
    expect(t.d.refuse(0, action())).toBe('That ability can be activated only once each turn.');
    // The other ability is not limited by it.
    passAround(t);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Slowpoke'), ability: 0 });
    pay(t);
    passAround(t);
    t.d.run((s) => s.turn.active === 1);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    t.d.act(0, action());
    pay(t);
    expect(t.sc.find('Test Slowpoke').usedAbilities).toStrictEqual([1]);
  });

  it('one loyalty ability of a planeswalker each turn (CR 606.3)', () => {
    const t = table({ battlefield: [[placed(walker, { counters: { loyalty: 4 } })], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Walker'), ability: 0 });
    passAround(t);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Walker'), ability: 1 })).toBe('A loyalty ability of Test Walker was already activated this turn.');
  });

  it('a cancelled activation does not use up the once-per-turn limit', () => {
    const t = table({ battlefield: [[slowpoke], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Slowpoke'), ability: 1 });
    expect(prompt0(t).body).toMatchObject({ k: 'pay', cost: { mana: [{ kind: 'generic', n: 2 }], parts: [] } });
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('Test Slowpoke').usedAbilities).toStrictEqual([]);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Slowpoke'), ability: 1 });
  });
});

describe('legalActions', () => {
  const list = (t: T, seat: Seat): string[] =>
    engine.legalActions(t.sc.state, t.sc.lib, seat).map((h) => h.action.t + ':' + (h.obj === null ? '' : chars(t.sc.state, t.sc.lib, h.obj).name) + ':' + h.label).sort();
  const full: ScenarioOptions = {
    pools: ['UGGRRR', 'U'],
    hands: [[bear, basic('Forest'), trick], [trick, bear]],
    battlefield: [[land('Twin Peaks', ['R', 'G']), pinger, placed(basic('Island'), { tapped: true })], [basic('Mountain')]],
    command: [[chief], []],
  };

  it('lists pass, lands, spells, abilities and mana abilities for the player with priority', () => {
    const t = table(full);
    expect(list(t, 0)).toStrictEqual([
      'activate:Test Pinger:{T}: This deals 1 damage to any target.',
      'cast:Odd Trick:Cast', 'cast:Test Bear:Cast', 'cast:Test Chief:Cast',
      'manaAbility:Twin Peaks:Add {G}', 'manaAbility:Twin Peaks:Add {R}',
      'pass::Pass', 'playLand:Forest:Play',
    ]);
    expect(list(t, 1)).toStrictEqual([]);
  });

  it('leaves out what the quick affordability check rules out', () => {
    // One land and no floating mana: nothing in hand or the command zone can be paid for.
    const t = table({ ...full, pools: ['', ''] });
    expect(list(t, 0)).toStrictEqual([
      'activate:Test Pinger:{T}: This deals 1 damage to any target.',
      'manaAbility:Twin Peaks:Add {G}', 'manaAbility:Twin Peaks:Add {R}', 'pass::Pass', 'playLand:Forest:Play',
    ]);
  });

  it('on another player\'s turn: instants and instant-speed abilities only', () => {
    const t = table(full);
    t.d.pass(0);
    expect(list(t, 1)).toStrictEqual(['cast:Odd Trick:Cast', 'manaAbility:Mountain:{T}: Add {R}.', 'pass::Pass']);
  });

  it('every listed action is accepted', () => {
    const t = table(full);
    for (const hint of engine.legalActions(t.sc.state, t.sc.lib, 0)) {
      const r = engine.apply(t.sc.state, t.sc.lib, 0, hint.action, t.sc.state.v);
      expect(r.ok, hint.label).toBe(true);
    }
  });

  it('nothing for a player who is out, or when the game is over', () => {
    const t = table(full);
    t.d.act(0, { t: 'concede' });
    expect(t.sc.state.stage).toBe('over');
    expect(list(t, 0)).toStrictEqual([]);
    expect(list(t, 1)).toStrictEqual([]);
  });
});

describe('checkAnswer', () => {
  it('only judges targets prompts', () => {
    const sc = scenario();
    const p: Prompt = { id: 'p1', seat: 0, for: null, title: '', body: { k: 'yesNo', text: '' }, default: { k: 'yesNo', yes: true }, private: false };
    expect(checkAnswer(sc.state, sc.lib, p, { k: 'yesNo', yes: false })).toBeNull();
  });

  it('refuses when the spell is gone', () => {
    const sc = scenario();
    const p: Prompt = { id: 'p1', seat: 0, for: 'gone', title: '', body: { k: 'targets', reqs: [anyTarget], legal: [[{ player: 1 }]] }, default: { k: 'targets', chosen: [[{ player: 1 }]] }, private: false };
    expect(checkAnswer(sc.state, sc.lib, p, p.default)).toBe('The spell or ability is no longer on the stack.');
  });

  it('refuses a target that was offered but has stopped being legal', () => {
    const t = table({ hands: [[blast], []], battlefield: [[], [bear]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('X Blast'), face: 'front' });
    t.d.answerDefault(0);
    const bearId = t.sc.id('Test Bear');
    zones.moveObject(t.sc.state, t.sc.lib, makeMoveRequest(bearId, 'graveyard', 'destroy'));
    expect(refuseAnswer(t, 0, { k: 'targets', chosen: [[{ obj: bearId }]] })).toBe('That is not a legal target for target creature.');
  });
});
