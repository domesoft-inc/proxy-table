// Turn structure (CR 500-514, 703, 103.8), driven through engine.apply with every module real.
import { describe, expect, it } from 'vitest';
import { openPrompts } from './agenda.js';
import * as engine from './engine.js';
import type { GameEvent } from './events.js';
import { advance } from './priority.js';
import type { ContinuousEffect, EffectDuration, GameState, ObjId, Step, Target } from './state.js';
import { isSummoningSick, STEPS, zoneList } from './state.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { basic, creature, expectInvariants, placed, scenario, type ScenarioOptions } from './testing/scenario.js';

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const striker = creature('Test Bear', '{1}{G}', 2, 2, { keywords: ['firstStrike'] });
const filler = (n: number) => Array.from({ length: n }, (_, i) => creature('Filler ' + i, '{1}', 1, 1));

/** A mid-game table where every seat stops in every step, with a driver for it. */
function table(opts: ScenarioOptions = {}) {
  const sc = scenario(opts);
  everyoneStopsEverywhere(sc.state);
  return {
    sc, d: driver(sc),
    /** What the active player declares when asked for attackers; null: nothing. */
    attacks: null as (() => { id: ObjId; target: Target }[]) | null,
    /** Every question the turn asked, as 'kind:seat', in order. */
    asked: [] as string[],
  };
}

/** One action: the answer to the question that waits (the default, or the scripted attack), else a pass by whoever has priority. */
function act(t: ReturnType<typeof table>, held: Step[] = []): GameEvent[] {
  const prompt = openPrompts(t.sc.state)[0];
  if (prompt) {
    t.asked.push(prompt.body.k + ':' + prompt.seat);
    const answer = prompt.body.k === 'attackers' && t.attacks ? { k: 'attackers' as const, attacks: t.attacks() } : prompt.default;
    return t.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer }).events;
  }
  const seat = t.sc.state.turn.priority;
  if (seat === null) throw new Error('nobody has priority in ' + t.sc.state.turn.step);
  if (!held.includes(t.sc.state.turn.step)) held.push(t.sc.state.turn.step);
  return t.d.pass(seat).events;
}

const stepsOf = (events: readonly GameEvent[]): Step[] => events.flatMap((ev) => (ev.e.k === 'step' ? [ev.e.step] : []));

/** Everybody passes, in priority order, until the turn number changes; returns the steps entered. */
function passThroughTurn(t: ReturnType<typeof table>): { steps: Step[]; held: Step[] } {
  const turn = t.sc.state.turn.number;
  const steps: Step[] = [];
  const held: Step[] = [];
  for (let i = 0; i < 200 && t.sc.state.turn.number === turn; i++) steps.push(...stepsOf(act(t, held)));
  return { steps, held };
}

const effect = (id: string, duration: EffectDuration, controller = 0): ContinuousEffect => ({
  id, layer: '7c', timestamp: 0, source: null, controller, affected: { locked: [] },
  modify: { k: 'addPT', power: 1, toughness: 1 }, cda: false, duration, createdTurn: 1, origin: 'resolved',
});

describe('the steps of a turn (CR 500.1)', () => {
  it.each<[string, boolean, boolean, Step[]]>([
    ['no attackers: no blockers or damage steps (CR 508.8)', false, false,
      ['beginCombat', 'declareAttackers', 'endCombat', 'main2', 'end', 'cleanup', 'untap', 'upkeep', 'draw', 'main1']],
    ['attackers: one combat damage step (CR 510.4)', true, false,
      ['beginCombat', 'declareAttackers', 'declareBlockers', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup', 'untap', 'upkeep', 'draw', 'main1']],
    ['attackers and first strike: both damage steps', true, true,
      ['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup', 'untap', 'upkeep', 'draw', 'main1']],
  ])('%s', (_name, attack, firstStrike, expected) => {
    const t = table({ battlefield: [[firstStrike ? striker : bear], []], libraries: [filler(3), filler(3)] });
    if (attack) t.attacks = () => [{ id: t.sc.id('Test Bear'), target: { player: 1 } }];
    const { steps, held } = passThroughTurn(t);
    // From main1 of seat 0 to the untap step of seat 1, then on to seat 1's main phase.
    while (t.sc.state.turn.step !== 'main1') steps.push(...stepsOf(act(t)));
    expect(steps).toStrictEqual(expected);
    // CR 502.4, 514.3: nobody receives priority in the untap step or a quiet cleanup step.
    expect(held).not.toContain('untap');
    expect(held).not.toContain('cleanup');
    expect(t.sc.state.turn).toMatchObject({ active: 1, number: 4, step: 'main1', priority: 1 });
  });

  it('runs all thirteen steps in the order of STEPS when there is combat with first strike', () => {
    const t = table({ battlefield: [[striker], []], libraries: [filler(3), filler(3)], turn: { step: 'end', active: 1 } });
    t.attacks = () => [{ id: t.sc.id('Test Bear'), target: { player: 1 } }];
    // The end of seat 1's turn, then the whole of seat 0's.
    const steps = [...passThroughTurn(t).steps, ...passThroughTurn(t).steps];
    const start = steps.indexOf('untap');
    expect(steps.slice(start, start + STEPS.length)).toStrictEqual(STEPS);
    expect(steps[start + STEPS.length]).toBe('untap');
  });

  it('runs the combat tasks in order, with the defending players asked in APNAP order (CR 802.4)', () => {
    const wall = (name: string) => creature(name, '{W}', 0, 4);
    const t = table({ players: 4, battlefield: [[wall('West Wall')], [striker, creature('Second Bear', '{G}', 1, 1)], [wall('Idle Wall')], [wall('East Wall')]], turn: { active: 1 } });
    t.attacks = () => [{ id: t.sc.id('Test Bear'), target: { player: 0 } }, { id: t.sc.id('Second Bear'), target: { player: 3 } }];
    const { steps } = passThroughTurn(t);
    // Seat 2 is not attacked and is not asked; seat 3 comes before seat 0 in APNAP order from seat 1.
    expect(t.asked).toStrictEqual(['attackers:1', 'blockers:3', 'blockers:0']);
    expect(steps.slice(0, 5)).toStrictEqual(['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage']);
    // First strike damage, then regular damage (CR 510.4).
    expect(t.sc.state.players.map((p) => p.life)).toStrictEqual([38, 40, 40, 39]);
  });

  it('keeps turn.combat from the beginning of combat to the end of combat step (CR 506.1)', () => {
    const t = table({ battlefield: [[bear], []] });
    t.attacks = () => [{ id: t.sc.id('Test Bear'), target: { player: 1 } }];
    const seen: Partial<Record<Step, boolean>> = {};
    const turn = t.sc.state.turn.number;
    while (t.sc.state.turn.number === turn) {
      seen[t.sc.state.turn.step] = t.sc.state.turn.combat !== null;
      act(t);
    }
    expect(seen).toStrictEqual({ main1: false, beginCombat: true, declareAttackers: true, declareBlockers: true, combatDamage: true, endCombat: true, main2: false, end: false });
    expect(t.sc.state.turn.combat).toBeNull();
  });

  it('empties mana pools as every step ends (CR 500.5)', () => {
    const t = table({ pools: ['GG', 'R'] });
    t.d.pass(0);
    expect(t.sc.state.players.map((p) => p.pool.length)).toStrictEqual([2, 1]);
    t.d.pass(1);
    expect(t.sc.state.turn.step).toBe('beginCombat');
    expect(t.sc.state.players.map((p) => p.pool.length)).toStrictEqual([0, 0]);
  });
});

describe('turn order (CR 101.4, 500.7, 800.4k)', () => {
  it.each<[string, number, number[], number[]]>([
    ['two players', 2, [], [0, 1, 0, 1]],
    ['three players', 3, [], [0, 1, 2, 0]],
    ['four players', 4, [], [0, 1, 2, 3, 0]],
    ['four players, one eliminated', 4, [1], [0, 2, 3, 0, 2]],
    ['four players, two eliminated', 4, [1, 3], [0, 2, 0, 2]],
  ])('%s', (_name, players, out, order) => {
    const t = table({ players, libraries: Array.from({ length: players }, () => filler(4)) });
    for (const seat of out) Object.assign(t.sc.state.players[seat] as object, { status: 'lost', lossReason: 'life' });
    const active = [t.sc.state.turn.active];
    const numbers = [t.sc.state.turn.number];
    for (let i = 1; i < order.length; i++) {
      passThroughTurn(t);
      active.push(t.sc.state.turn.active);
      numbers.push(t.sc.state.turn.number);
    }
    expect(active).toStrictEqual(order);
    expect(numbers).toStrictEqual(order.map((_, i) => (numbers[0] as number) + i));
    expect(t.sc.state.players[t.sc.state.turn.active]?.lastTurn).toBe(t.sc.state.turn.number);
  });

  it('takes a waiting extra turn first, and skips one of a player who left', () => {
    const t = table({ players: 3, libraries: [filler(3), filler(3), filler(3)] });
    t.sc.state.turn.extraTurns = [1, 0];
    Object.assign(t.sc.state.players[1] as object, { status: 'left', lossReason: 'conceded' });
    passThroughTurn(t);
    expect(t.sc.state.turn).toMatchObject({ active: 0, extraTurns: [] });
    // One off the count of table turns for the extra turn.
    expect(t.sc.state.turn.offset).toBe(-1);
    passThroughTurn(t);
    // Given back as the seat of the player who left is passed by.
    expect(t.sc.state.turn.active).toBe(2);
    expect(t.sc.state.turn.offset).toBeUndefined();
  });

  it.each([
    ['on to the last player', 0, 3, 3],
    ['back to the one before', 1, 0, -1],
    ['from the last player on to the first', 3, 0, 1],
  ])('keeps the count of table turns when the turn is given by hand %s', (_name, from, to, offset) => {
    const t = table({ players: 4, libraries: Array.from({ length: 4 }, () => filler(4)) });
    for (let i = 0; i < from; i++) passThroughTurn(t);
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'main1', active: to } });
    expect(t.sc.state.turn.active).toBe(to);
    expect(t.sc.state.turn.offset).toBe(offset);
  });

  it('carries on the turn of a player who left, without an active player (CR 800.4j)', () => {
    const t = table({ players: 3, hands: [filler(9), [], []], libraries: [filler(2), filler(2), filler(2)], battlefield: [[placed(bear, { tapped: true })], [], []] });
    t.d.act(0, { t: 'concede' });
    expect(t.sc.state.turn).toMatchObject({ active: 0, step: 'main1', priority: 1 });
    const { steps } = passThroughTurn(t);
    expect(steps).toStrictEqual(['beginCombat', 'declareAttackers', 'endCombat', 'main2', 'end', 'cleanup', 'untap', 'upkeep']);
    // No attack declaration and no discard were asked of the player who left.
    expect(t.asked).toStrictEqual([]);
    expect(t.sc.state.turn.active).toBe(1);
  });
});

describe('beginning of the game and the first draw (CR 103.8)', () => {
  it.each<[string, number, Partial<GameState['settings']>, number]>([
    ['two players: the starting player skips the draw (CR 103.8a)', 2, {}, 0],
    ['four players: nobody skips (CR 103.8c)', 4, {}, 1],
    ['two players with the setting off', 2, { skipFirstDraw: false }, 1],
    ['three players with the setting on', 3, { skipFirstDraw: true }, 0],
  ])('%s', (_name, players, settings, drawn) => {
    const decks = Array.from({ length: players }, () => filler(12));
    const sc = scenario({ players, decks, draw: 7, settings });
    sc.state.turn.startingPlayer = 1;
    advance(sc.state, sc.lib);
    const d = driver(sc);
    d.run((s) => s.stage === 'playing' && s.turn.step === 'main1');
    expectInvariants(sc.state, sc.lib);
    expect(sc.state.turn).toMatchObject({ number: 1, active: 1, step: 'main1', priority: 1 });
    expect(sc.state.players[1]?.lastTurn).toBe(1);
    expect(zoneList(sc.state, 'hand', 1)).toHaveLength(7 + drawn);
    // The second turn always draws.
    d.run((s) => s.turn.number === 2 && s.turn.step === 'main1');
    expect(zoneList(sc.state, 'hand', sc.state.turn.active)).toHaveLength(8);
  });
});

describe('turn-based actions (CR 703.4)', () => {
  it('untaps the active player\'s permanents only, and ends summoning sickness (CR 502.3, 302.6)', () => {
    const t = table({
      battlefield: [[placed(creature('Mine', '{G}', 1, 1), { tapped: true })], [placed(bear, { tapped: true, sick: true }), placed(basic('Forest'), { tapped: true })]],
      libraries: [filler(2), filler(2)],
      turn: { step: 'end' },
    });
    expect(isSummoningSick(t.sc.state, t.sc.find('Test Bear'))).toBe(true);
    const events = [...t.d.pass(0).events, ...t.d.pass(1).events];
    expect(t.sc.state.turn).toMatchObject({ active: 1, step: 'upkeep' });
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    expect(t.sc.find('Forest').status.tapped).toBe(false);
    expect(t.sc.find('Mine').status.tapped).toBe(true);
    expect(events.filter((ev) => ev.e.k === 'untap')).toHaveLength(2);
    expect(isSummoningSick(t.sc.state, t.sc.find('Test Bear'))).toBe(false);
  });

  it('draws a card in the draw step, which makes the action final (CR 504.1)', () => {
    const t = table({ libraries: [filler(2), filler(2)], turn: { step: 'upkeep' } });
    expect(t.d.pass(0).final).toBe(false);
    const r = t.d.pass(1);
    expect(t.sc.state.turn.step).toBe('draw');
    expect(r.final).toBe(true);
    expect(zoneList(t.sc.state, 'hand', 0)).toHaveLength(1);
    expect(r.events.some((ev) => ev.e.k === 'draw' && ev.e.seat === 0 && ev.e.n === 1)).toBe(true);
  });

  it('resets the land drop and once-per-turn abilities at the start of a turn (CR 305.2, 602.5b)', () => {
    const t = table({ battlefield: [[bear], []], libraries: [filler(2), filler(2)], turn: { step: 'end' } });
    (t.sc.state.players[0] as GameState['players'][number]).landsPlayed = 1;
    t.sc.find('Test Bear').usedAbilities = [0];
    t.d.pass(0);
    t.d.pass(1);
    expect(t.sc.state.players[0]?.landsPlayed).toBe(0);
    expect(t.sc.find('Test Bear').usedAbilities).toStrictEqual([]);
  });
});

describe('the cleanup step (CR 514)', () => {
  const toCleanup = (t: ReturnType<typeof table>) => {
    t.d.pass(0);
    return t.d.pass(1);
  };

  it('asks the active player to discard to hand size, privately, with a legal default (CR 514.1)', () => {
    const t = table({ hands: [filler(9), filler(9)], libraries: [filler(2), filler(2)], turn: { step: 'end' } });
    toCleanup(t);
    expect(t.sc.state.turn.step).toBe('cleanup');
    const prompt = t.sc.state.pending?.prompts[0];
    expect(prompt).toMatchObject({ seat: 0, private: true, body: { k: 'chooseObjects', min: 2, max: 2 } });
    expect(engine.waitingOn(t.sc.state)).toStrictEqual([{ seat: 0, what: 'discarding to hand size' }]);
    const hand = zoneList(t.sc.state, 'hand', 0);
    // Too few, too many, a card that is not in the hand, the wrong player.
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt!.id, answer: { k: 'chooseObjects', objs: hand.slice(0, 1) } })).toMatch(/Choose 2/);
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt!.id, answer: { k: 'chooseObjects', objs: hand.slice(0, 3) } })).toMatch(/Choose 2/);
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt!.id, answer: { k: 'chooseObjects', objs: [hand[0]!, zoneList(t.sc.state, 'hand', 1)[0]!] } })).toMatch(/Choose from the choices shown/);
    expect(t.d.refuse(1, { t: 'answer', prompt: prompt!.id, answer: prompt!.default })).toBe('That question is for another player.');
    const chosen = [hand[3]!, hand[8]!];
    const r = t.d.act(0, { t: 'answer', prompt: prompt!.id, answer: { k: 'chooseObjects', objs: chosen } });
    expect(zoneList(t.sc.state, 'hand', 0)).toHaveLength(7);
    expect(zoneList(t.sc.state, 'graveyard', 0)).toHaveLength(2);
    expect(r.events.filter((ev) => ev.e.k === 'zone' && ev.e.cause === 'discard').map((ev) => (ev.e.k === 'zone' ? ev.e.old : ''))).toStrictEqual(chosen);
    // The step ended by itself and the next turn began: the other player is not asked.
    expect(t.sc.state.turn).toMatchObject({ active: 1, step: 'upkeep' });
    expect(zoneList(t.sc.state, 'hand', 1)).toHaveLength(9);
  });

  it('the default discards down to exactly the maximum', () => {
    const t = table({ hands: [filler(11), []], libraries: [filler(2), filler(2)], turn: { step: 'end' } });
    toCleanup(t);
    t.d.answerDefault(0);
    expect(zoneList(t.sc.state, 'hand', 0)).toHaveLength(7);
  });

  it.each<[string, number | null, number]>([
    ['no maximum hand size: no discard (CR 402.2)', null, 9],
    ['a larger maximum', 10, 9],
    ['exactly at the maximum', 9, 9],
  ])('%s', (_name, max, kept) => {
    const t = table({ hands: [filler(9), []], libraries: [filler(2), filler(2)], turn: { step: 'end' } });
    (t.sc.state.players[0] as GameState['players'][number]).maxHandSize = max;
    toCleanup(t);
    expect(t.sc.state.turn.active).toBe(1);
    expect(zoneList(t.sc.state, 'hand', 0)).toHaveLength(kept);
  });

  it('removes damage and ends "until end of turn" effects (CR 514.2), and other durations on time', () => {
    const t = table({ battlefield: [[placed(bear, { damage: 1 })], [placed(creature('Other', '{G}', 3, 3), { damage: 2 })]], libraries: [filler(2), filler(2)], turn: { step: 'main2' } });
    const s = t.sc.state;
    s.effects = [
      effect('eot', 'untilEOT'), effect('forever', 'permanent'), effect('thisStep', { untilStep: 'main2', turn: s.turn.number }),
      effect('nextEnd', { untilStep: 'end', turn: s.turn.number }), effect('myNext', 'untilYourNextTurn', 0), effect('theirNext', 'untilYourNextTurn', 1),
    ];
    const ids = () => t.sc.state.effects.map((e) => e.id);
    t.d.pass(0);
    t.d.pass(1);
    expect(t.sc.state.turn.step).toBe('end');
    expect(ids()).toStrictEqual(['eot', 'forever', 'nextEnd', 'myNext', 'theirNext']);
    expect(t.sc.find('Test Bear').damage).toBe(1);
    t.d.pass(0);
    t.d.pass(1);
    // Through cleanup into seat 1's turn.
    expect(t.sc.state.turn).toMatchObject({ active: 1, step: 'upkeep' });
    expect(ids()).toStrictEqual(['forever', 'myNext']);
    expect(t.sc.find('Test Bear').damage).toBe(0);
    expect(t.sc.find('Other').damage).toBe(0);
    passThroughTurn(t);
    expect(t.sc.state.turn.active).toBe(0);
    expect(ids()).toStrictEqual(['forever']);
  });

  it('gives priority in cleanup when a state-based action happens there, then repeats the step (CR 514.3a)', () => {
    // Kept alive by an "until end of turn" effect: when that ends in cleanup, its toughness is 0
    // and a state-based action puts it into the graveyard (CR 704.5f).
    const t = table({ battlefield: [[placed(bear, { counters: { '-1/-1': 2 } })], []], libraries: [filler(2), filler(2)], turn: { step: 'end' } });
    t.sc.state.effects.push({ ...effect('prop', 'untilEOT'), createdTurn: t.sc.state.turn.number, affected: { locked: [t.sc.id('Test Bear')] }, modify: { k: 'addPT', power: 2, toughness: 2 } });
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    const events = toCleanup(t).events;
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.state.turn).toMatchObject({ step: 'cleanup', priority: 0, extraCleanup: true, active: 0 });
    events.push(...t.d.pass(0).events, ...t.d.pass(1).events);
    // A second cleanup step, quiet this time, and then the next turn.
    expect(stepsOf(events)).toStrictEqual(['cleanup', 'cleanup', 'untap', 'upkeep']);
    expect(t.sc.state.turn).toMatchObject({ active: 1, extraCleanup: false });
  });
});
