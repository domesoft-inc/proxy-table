// Combat (CR 506-511, 802) with the twelve Stage 1 keywords, driven task by task.
//
// Every neighbour is real. turn.ts and priority.ts are left out: the tests run the three combat
// tasks themselves and the state-based actions between the damage steps.
import { describe, expect, it } from 'vitest';
import { isWaiting, openPrompts, recordAnswer } from './agenda.js';
import * as combat from './combat.js';
import type { GameEvent } from './events.js';
import type { KeywordId } from './ir.js';
import type { Answer, Prompt } from './prompts.js';
import { isAnswerShape } from './prompts.js';
import type { CombatState, GameState, ObjId, Seat, Target, Task } from './state.js';
import { makeCombat, makeMoveRequest, task } from './state.js';
import type { CardLibrary } from './library.js';
import { performSBAs } from './sba.js';
import { moveObject } from './zones.js';
import { setKeywords } from './testing/harness.js';
import type { CardSpec, Placement, Scenario } from './testing/scenario.js';
import { artifact, commander, creature, expectInvariants, placed, planeswalker, scenario } from './testing/scenario.js';


// ---------------------------------------------------------------------------------------------
// Invented cards
// ---------------------------------------------------------------------------------------------

const vanilla = (name: string, p: number, t: number, keywords: KeywordId[] = []): CardSpec => creature(name, '{2}', p, t, { keywords });
const sick = (card: CardSpec): Placement => placed(card, { sick: true });
const tapped = (card: CardSpec): Placement => placed(card, { tapped: true });
const walker = (name: string, loyalty: number): Placement => placed(planeswalker(name, '{3}', loyalty), { counters: { loyalty } });

// ---------------------------------------------------------------------------------------------
// Driving the combat tasks without priority.ts
// ---------------------------------------------------------------------------------------------

function combatScenario(players: number, battlefield: Placement[][], active: Seat = 0, life?: number[]): Scenario {
  const sc = scenario({ players, battlefield, turn: { active, step: 'declareAttackers', priority: null }, ...(life ? { life } : {}) });
  sc.state.turn.combat = makeCombat();
  return sc;
}

const combatOf = (sc: Scenario): CombatState => {
  if (!sc.state.turn.combat) throw new Error('no combat');
  return sc.state.turn.combat;
};

/** Runs agenda tasks until a prompt waits or the agenda is empty, checking invariants after each. */
function run(sc: Scenario): void {
  for (let guard = 0; guard < 50 && !isWaiting(sc.state) && sc.state.agenda.length > 0; guard++) {
    const next = sc.state.agenda.pop() as Task;
    if (next.k !== 'declareAttackers' && next.k !== 'declareBlockers' && next.k !== 'combatDamage') throw new Error('unexpected task ' + next.k);
    combat.runTask(sc.state, sc.lib, next);
    expectInvariants(sc.state, sc.lib);
  }
}

function start(sc: Scenario, t: Task): void {
  sc.state.agenda.push(t);
  run(sc);
}

/** The open prompt; asserts that its default is a legal answer (docs 2.4: every default validates). */
function open(sc: Scenario): Prompt | null {
  const p = openPrompts(sc.state)[0] ?? null;
  if (p) {
    expect(isAnswerShape(p.body, p.default)).toBe(true);
    expect(combat.checkAnswer(sc.state, sc.lib, p, p.default)).toBeNull();
  }
  return p;
}

function must(sc: Scenario): Prompt {
  const p = open(sc);
  if (!p) throw new Error('expected a prompt');
  return p;
}

/** Why the answer would be refused, or null. */
function refusal(sc: Scenario, answer: Answer): string | null {
  const p = must(sc);
  expect(isAnswerShape(p.body, answer)).toBe(true);
  return combat.checkAnswer(sc.state, sc.lib, p, answer);
}

function answer(sc: Scenario, a: Answer): void {
  const p = must(sc);
  expect(isAnswerShape(p.body, a)).toBe(true);
  expect(combat.checkAnswer(sc.state, sc.lib, p, a)).toBeNull();
  expect(recordAnswer(sc.state, p.seat, p.id, a)).toBeNull();
  expectInvariants(sc.state, sc.lib);
  run(sc);
}

const P = (seat: Seat): Target => ({ player: seat });
const O = (id: ObjId): Target => ({ obj: id });

function attacksAnswer(sc: Scenario, attacks: [string, Target][]): Answer {
  return { k: 'attackers', attacks: attacks.map(([name, target]) => ({ id: sc.id(name, { zone: 'battlefield' }), target })) };
}

function declareAttacks(sc: Scenario, attacks: [string, Target][]): void {
  start(sc, task({ k: 'declareAttackers' }));
  if (attacks.length > 0) answer(sc, attacksAnswer(sc, attacks));
  else if (open(sc)) answer(sc, { k: 'attackers', attacks: [] });
}

function blocksAnswer(sc: Scenario, blocks: [string, string[]][]): Answer {
  return { k: 'blockers', blocks: blocks.map(([b, as]) => ({ id: sc.id(b, { zone: 'battlefield' }), attackers: as.map((a) => sc.id(a, { zone: 'battlefield' })) })) };
}

/** Blocks for each defending player by seat; seats asked are recorded in order. */
function declareBlocks(sc: Scenario, bySeat: Record<Seat, [string, string[]][]> = {}): Seat[] {
  start(sc, task({ k: 'declareBlockers', defenders: [] }));
  const asked: Seat[] = [];
  for (let p = open(sc); p; p = open(sc)) {
    asked.push(p.seat);
    answer(sc, blocksAnswer(sc, bySeat[p.seat] ?? []));
  }
  expect(combatOf(sc).blockersDeclared).toBe(true);
  return asked;
}

/** One combat damage step; choose answers an assignDamage prompt (default when it returns null). */
function damageStep(sc: Scenario, firstStrike: boolean, choose: (p: Prompt) => Answer | null = () => null): Prompt[] {
  start(sc, task({ k: 'combatDamage', firstStrike, phase: 'assign' }));
  const asked: Prompt[] = [];
  for (let p = open(sc); p; p = open(sc)) {
    asked.push(p);
    answer(sc, choose(p) ?? p.default);
  }
  return asked;
}

/** Both damage steps as turn.ts would run them, with stand-in SBAs after each. */
function damage(sc: Scenario, choose?: (p: Prompt) => Answer | null): Prompt[] {
  const asked: Prompt[] = [];
  if (combat.needsFirstStrikeStep(sc.state, sc.lib)) {
    asked.push(...damageStep(sc, true, choose));
    runSBAs(sc);
  }
  asked.push(...damageStep(sc, false, choose));
  runSBAs(sc);
  return asked;
}

/** The real state-based actions (CR 704.5g-h among them), once, as priority.ts would run them. */
function runSBAs(sc: Scenario): void {
  performSBAs(sc.state, sc.lib);
  expectInvariants(sc.state, sc.lib);
}

/** Takes a permanent off the battlefield through zones.ts. */
function leave(s: GameState, id: ObjId, lib: CardLibrary): void {
  moveObject(s, lib, makeMoveRequest(id, 'graveyard', 'effect'));
}

const life = (sc: Scenario, seat: Seat): number => sc.state.players[seat]?.life ?? NaN;
const onField = (sc: Scenario, name: string): boolean => sc.all(name, { zone: 'battlefield' }).length === 1;
const dmg = (sc: Scenario, name: string): number => sc.find(name, { zone: 'battlefield' }).damage;
const events = (sc: Scenario, k: GameEvent['e']['k']): GameEvent['e'][] => sc.state.events.map((e) => e.e).filter((e) => e.k === k);

// ---------------------------------------------------------------------------------------------
// Declaring attackers (CR 508.1, 302.6, 802)
// ---------------------------------------------------------------------------------------------

describe('attackOptions', () => {
  it.each<[string, Placement, boolean]>([
    ['an untapped creature', vanilla('Ox', 2, 2), true],
    ['a tapped creature', tapped(vanilla('Ox', 2, 2)), false],
    ['a summoning-sick creature', sick(vanilla('Ox', 2, 2)), false],
    ['a summoning-sick creature with haste', sick(vanilla('Ox', 2, 2, ['haste'])), true],
    ['a creature with defender', vanilla('Ox', 0, 4, ['defender']), false],
    ['a creature with defender and haste', sick(vanilla('Ox', 0, 4, ['defender', 'haste'])), false],
    ['a noncreature artifact', artifact('Ox', '{1}'), false],
  ])('%s: may attack %s', (_label, card, ok) => {
    const sc = combatScenario(2, [[card], []]);
    const options = combat.attackOptions(sc.state, sc.lib);
    expect(options.map((o) => o.id)).toStrictEqual(ok ? [sc.id('Ox')] : []);
    expectInvariants(sc.state, sc.lib);
  });

  it('offers each opponent and their planeswalkers, never the attacker or its own planeswalker (CR 802.2, 508.1b)', () => {
    const sc = combatScenario(3, [[vanilla('Ox', 2, 2), walker('Own Sage', 3)], [walker('Left Sage', 4)], [vanilla('Rival Ox', 2, 2)]]);
    const [option, ...rest] = combat.attackOptions(sc.state, sc.lib);
    expect(rest).toStrictEqual([]);
    expect(option?.id).toBe(sc.id('Ox'));
    expect(option?.targets).toStrictEqual([P(1), O(sc.id('Left Sage')), P(2)]);
  });

  it('lists only the active player\'s creatures', () => {
    const sc = combatScenario(2, [[], [vanilla('Rival Ox', 2, 2)]]);
    expect(combat.attackOptions(sc.state, sc.lib)).toStrictEqual([]);
  });
});

describe('declareAttackers', () => {
  it('declares none, without a prompt, when nothing can attack', () => {
    const sc = combatScenario(2, [[sick(vanilla('Ox', 2, 2))], []]);
    start(sc, task({ k: 'declareAttackers' }));
    expect(open(sc)).toBeNull();
    expect(combatOf(sc)).toMatchObject({ attackersDeclared: true, attackers: [] });
  });

  it('creates the combat if turn.ts has not', () => {
    const sc = combatScenario(2, [[vanilla('Ox', 2, 2)], []]);
    sc.state.turn.combat = null;
    declareAttacks(sc, [['Ox', P(1)]]);
    expect(combatOf(sc).attackers.map((a) => a.id)).toStrictEqual([sc.id('Ox')]);
  });

  it('taps attackers without vigilance and emits tap then attack events (CR 508.1f, 508.1k, 702.20b)', () => {
    const sc = combatScenario(2, [[vanilla('Ox', 2, 2), vanilla('Watcher', 2, 2, ['vigilance'])], []]);
    declareAttacks(sc, [['Ox', P(1)], ['Watcher', P(1)]]);
    expect(sc.find('Ox').status.tapped).toBe(true);
    expect(sc.find('Watcher').status.tapped).toBe(false);
    expect(events(sc, 'tap')).toStrictEqual([{ k: 'tap', obj: sc.id('Ox') }]);
    expect(events(sc, 'attack')).toStrictEqual([
      { k: 'attack', obj: sc.id('Ox'), target: P(1) },
      { k: 'attack', obj: sc.id('Watcher'), target: P(1) },
    ]);
    expect(combatOf(sc)).toMatchObject({ attackersDeclared: true });
    expect(combatOf(sc).attackers).toStrictEqual([
      { id: sc.id('Ox'), target: P(1), defender: 1, blockedBy: [], blocked: false },
      { id: sc.id('Watcher'), target: P(1), defender: 1, blockedBy: [], blocked: false },
    ]);
  });

  it('accepts the default: no attack', () => {
    const sc = combatScenario(2, [[vanilla('Ox', 2, 2)], []]);
    declareAttacks(sc, []);
    expect(combatOf(sc)).toMatchObject({ attackersDeclared: true, attackers: [] });
    expect(sc.find('Ox').status.tapped).toBe(false);
  });

  it.each<[string, (sc: Scenario) => Answer, RegExp]>([
    ['a summoning-sick creature', (sc) => attacksAnswer(sc, [['Sleepy', P(1)]]), /^Sleepy can't attack now/],
    ['a creature with defender', (sc) => attacksAnswer(sc, [['Wall', P(1)]]), /^Wall can't attack now/],
    ['a tapped creature', (sc) => attacksAnswer(sc, [['Tired', P(1)]]), /^Tired can't attack now/],
    ['an opponent\'s creature', (sc) => attacksAnswer(sc, [['Rival Ox', P(0)]]), /^Rival Ox can't attack now/],
    ['the same creature twice', (sc) => attacksAnswer(sc, [['Ox', P(1)], ['Ox', P(2)]]), /^Ox can attack only once/],
    ['its own controller', (sc) => attacksAnswer(sc, [['Ox', P(0)]]), /^Ox can attack only an opponent/],
    ['its own planeswalker', (sc) => attacksAnswer(sc, [['Ox', O(sc.id('Own Sage'))]]), /^Ox can attack only an opponent/],
    ['a creature, not a planeswalker', (sc) => attacksAnswer(sc, [['Ox', O(sc.id('Rival Ox'))]]), /^Ox can attack only an opponent/],
  ])('refuses attacking with %s', (_label, make, reason) => {
    const sc = combatScenario(3, [
      [vanilla('Ox', 2, 2), sick(vanilla('Sleepy', 2, 2)), vanilla('Wall', 0, 5, ['defender']), tapped(vanilla('Tired', 2, 2)), walker('Own Sage', 3)],
      [vanilla('Rival Ox', 2, 2)],
      [],
    ]);
    start(sc, task({ k: 'declareAttackers' }));
    expect(refusal(sc, make(sc))).toMatch(reason);
    expectInvariants(sc.state, sc.lib);
  });

  it('requires creatures listed as must to attack (CR 508.1d)', () => {
    const sc = combatScenario(2, [[vanilla('Ox', 2, 2)], []]);
    start(sc, task({ k: 'declareAttackers' }));
    const p = must(sc);
    const forced: Prompt = { ...p, body: { k: 'attackers', options: p.body.k === 'attackers' ? p.body.options : [], must: [sc.id('Ox')] } };
    expect(combat.checkAnswer(sc.state, sc.lib, forced, { k: 'attackers', attacks: [] })).toMatch(/^Ox attacks this combat if able/);
    expect(combat.checkAnswer(sc.state, sc.lib, forced, attacksAnswer(sc, [['Ox', P(1)]]))).toBeNull();
  });

  it('asks again if the board changed after the answer was checked', () => {
    const sc = combatScenario(2, [[vanilla('Ox', 2, 2)], []]);
    start(sc, task({ k: 'declareAttackers' }));
    const p = must(sc);
    expect(recordAnswer(sc.state, 0, p.id, attacksAnswer(sc, [['Ox', P(1)]]))).toBeNull();
    sc.find('Ox').status.tapped = true;   // a fix in between
    run(sc);
    expect(combatOf(sc).attackersDeclared).toBe(true);
    expect(combatOf(sc).attackers).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Declaring blockers (CR 509.1, 802.4)
// ---------------------------------------------------------------------------------------------

describe('blockOptions', () => {
  it.each<[string, KeywordId[], Placement, boolean]>([
    ['ground attacker, ground blocker', [], vanilla('Guard', 2, 2), true],
    ['flying attacker, ground blocker', ['flying'], vanilla('Guard', 2, 2), false],
    ['flying attacker, flying blocker', ['flying'], vanilla('Guard', 2, 2, ['flying']), true],
    ['flying attacker, reach blocker', ['flying'], vanilla('Guard', 2, 2, ['reach']), true],
    ['ground attacker, flying blocker', [], vanilla('Guard', 2, 2, ['flying']), true],
    ['ground attacker, tapped blocker', [], tapped(vanilla('Guard', 2, 2)), false],
    ['ground attacker, defender blocker', [], vanilla('Guard', 0, 4, ['defender']), true],
    ['ground attacker, summoning-sick blocker', [], sick(vanilla('Guard', 2, 2)), true],
    ['menace attacker, one possible blocker', ['menace'], vanilla('Guard', 2, 2), false],
  ])('%s', (_label, kws, guard, ok) => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2, kws)], [guard]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    const options = combat.blockOptions(sc.state, sc.lib, 1);
    expect(options).toStrictEqual(ok ? [{ id: sc.id('Guard'), canBlock: [sc.id('Raider')], maxBlocks: 1 }] : []);
  });

  it('offers only attackers of that player or their planeswalkers (CR 802.4a)', () => {
    const sc = combatScenario(3, [[vanilla('Raider', 2, 2), vanilla('Other', 2, 2), vanilla('Third', 2, 2)], [vanilla('Guard', 2, 2), walker('Sage', 3)], [vanilla('Far Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)], ['Other', P(2)], ['Third', O(sc.id('Sage'))]]);
    expect(combat.blockOptions(sc.state, sc.lib, 1)).toStrictEqual([{ id: sc.id('Guard'), canBlock: [sc.id('Raider'), sc.id('Third')], maxBlocks: 1 }]);
    expect(combat.blockOptions(sc.state, sc.lib, 2)).toStrictEqual([{ id: sc.id('Far Guard'), canBlock: [sc.id('Other')], maxBlocks: 1 }]);
    expect(combat.blockOptions(sc.state, sc.lib, 0)).toStrictEqual([]);
  });
});

describe('declareBlockers', () => {
  it('asks nobody when nothing can block, and marks blockers declared', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2, ['flying'])], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    expect(declareBlocks(sc)).toStrictEqual([]);
  });

  it('records blocks, marks the attacker blocked and emits block events (CR 509.1g-h)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2), vanilla('Free', 2, 2)], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)], ['Free', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']]] });
    const c = combatOf(sc);
    expect(c.blockers).toStrictEqual([{ id: sc.id('Guard'), blocking: [sc.id('Raider')] }]);
    expect(c.attackers.map((a) => [a.blocked, a.blockedBy])).toStrictEqual([[true, [sc.id('Guard')]], [false, []]]);
    expect(events(sc, 'block')).toStrictEqual([{ k: 'block', obj: sc.id('Guard'), attacker: sc.id('Raider') }]);
    expect(sc.find('Guard').status.tapped).toBe(false);
  });

  it.each<[string, KeywordId[], [string, string[]][], RegExp | null]>([
    ['menace with one blocker', ['menace'], [['Guard', ['Raider']]], /^Raider has menace: it can't be blocked except by 2 or more creatures\.$/],
    ['menace with two blockers', ['menace'], [['Guard', ['Raider']], ['Second', ['Raider']]], null],
    ['flying blocked by a ground creature', ['flying'], [['Guard', ['Raider']]], /^Guard can't block Raider \(it has flying/],
    ['flying blocked by reach', ['flying'], [['Spider', ['Raider']]], null],
    ['one creature blocking two attackers', [], [['Guard', ['Raider', 'Partner']]], /^Guard can't block more than 1 creature\.$/],
    ['a blocker listed twice', [], [['Guard', ['Raider']], ['Guard', ['Partner']]], /^Guard is listed twice\.$/],
    ['a blocker with no attacker', [], [['Guard', []]], /^Guard must block a creature/],
    ['an attacker as a blocker', [], [['Raider', ['Partner']]], /^Raider can't block: it must be an untapped creature you control\.$/],
    ['a tapped blocker', [], [['Sleeper', ['Raider']]], /^Sleeper can't block/],
  ])('%s', (_label, kws, blocks, reason) => {
    const sc = combatScenario(2, [
      [vanilla('Raider', 3, 3, kws), vanilla('Partner', 1, 1)],
      [vanilla('Guard', 2, 2), vanilla('Second', 2, 2), vanilla('Spider', 1, 3, ['reach']), tapped(vanilla('Sleeper', 2, 2))],
    ]);
    declareAttacks(sc, [['Raider', P(1)], ['Partner', P(1)]]);
    start(sc, task({ k: 'declareBlockers', defenders: [] }));
    const why = refusal(sc, blocksAnswer(sc, blocks));
    if (reason) expect(why).toMatch(reason);
    else expect(why).toBeNull();
    expectInvariants(sc.state, sc.lib);
  });

  it('a menace attacker blocked by one creature of each of two players is not legal for either (CR 802.4b)', () => {
    // Only one defending player is attacked by an attacker, so menace is always counted within one declaration.
    const sc = combatScenario(3, [[vanilla('Raider', 3, 3, ['menace'])], [vanilla('Guard', 2, 2), vanilla('Second', 2, 2)], [vanilla('Far Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    start(sc, task({ k: 'declareBlockers', defenders: [] }));
    expect(must(sc).seat).toBe(1);
    expect(combat.blockOptions(sc.state, sc.lib, 2)).toStrictEqual([]);
    expect(refusal(sc, blocksAnswer(sc, [['Guard', ['Raider']]]))).toMatch(/menace/);
  });

  it('uses the defenders turn.ts names, in APNAP order', () => {
    const sc = combatScenario(3, [[vanilla('A1', 2, 2), vanilla('A2', 2, 2)], [vanilla('G1', 2, 2)], [vanilla('G2', 2, 2)]]);
    declareAttacks(sc, [['A1', P(1)], ['A2', P(2)]]);
    start(sc, task({ k: 'declareBlockers', defenders: [2, 1] }));
    expect(must(sc).seat).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Combat damage, keyword by keyword (CR 510, 702)
// ---------------------------------------------------------------------------------------------

describe('combat damage basics', () => {
  it('an unblocked attacker damages the player it attacks (CR 510.1b, 120.3a)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 3, 3)], []]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc);
    expect(damage(sc)).toStrictEqual([]);
    expect(life(sc, 1)).toBe(37);
    expect(events(sc, 'damage')).toStrictEqual([{ k: 'damage', src: sc.id('Raider'), to: P(1), n: 3, combat: true, commander: null }]);
    expect(events(sc, 'life')).toStrictEqual([{ k: 'life', seat: 1, delta: -3, cause: 'damage' }]);
  });

  it('attacker and blocker damage each other at once, and only damage is marked (CR 510.2, 120.5)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 3)], [vanilla('Guard', 3, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']]] });
    damageStep(sc, false);
    expect([dmg(sc, 'Raider'), dmg(sc, 'Guard')]).toStrictEqual([3, 2]);
    expect(life(sc, 1)).toBe(40);
    runSBAs(sc);
    expect([onField(sc, 'Raider'), onField(sc, 'Guard')]).toStrictEqual([false, false]);
  });

  it('a creature with 0 power assigns no damage (CR 510.1a)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 0, 3)], []]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc);
    damage(sc);
    expect(events(sc, 'damage')).toStrictEqual([]);
  });

  it('no first-strike step without first strike or double strike (CR 510.4)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2)], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']]] });
    expect(combat.needsFirstStrikeStep(sc.state, sc.lib)).toBe(false);
  });
});

describe('each keyword alone', () => {
  it('flying: unblockable by ground creatures, so it connects', () => {
    const sc = combatScenario(2, [[vanilla('Gull', 2, 1, ['flying'])], [vanilla('Guard', 5, 5)]]);
    declareAttacks(sc, [['Gull', P(1)]]);
    expect(declareBlocks(sc)).toStrictEqual([]);
    damage(sc);
    expect(life(sc, 1)).toBe(38);
  });

  it('reach: blocks a flyer', () => {
    const sc = combatScenario(2, [[vanilla('Gull', 2, 1, ['flying'])], [vanilla('Spider', 1, 3, ['reach'])]]);
    declareAttacks(sc, [['Gull', P(1)]]);
    declareBlocks(sc, { 1: [['Spider', ['Gull']]] });
    damage(sc);
    expect(onField(sc, 'Gull')).toBe(false);
    expect(dmg(sc, 'Spider')).toBe(2);
  });

  it('haste: attacks the turn it arrives', () => {
    const sc = combatScenario(2, [[sick(vanilla('Hare', 2, 1, ['haste']))], []]);
    declareAttacks(sc, [['Hare', P(1)]]);
    declareBlocks(sc);
    damage(sc);
    expect(life(sc, 1)).toBe(38);
  });

  it('vigilance: attacks without tapping', () => {
    const sc = combatScenario(2, [[vanilla('Watcher', 2, 2, ['vigilance'])], []]);
    declareAttacks(sc, [['Watcher', P(1)]]);
    expect(sc.find('Watcher').status.tapped).toBe(false);
  });

  it('defender: may block though it cannot attack', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2)], [vanilla('Wall', 0, 4, ['defender'])]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Wall', ['Raider']]] });
    damage(sc);
    expect(dmg(sc, 'Wall')).toBe(2);
    expect(dmg(sc, 'Raider')).toBe(0);
  });

  it('first strike: kills its blocker before the blocker deals damage (CR 702.7b)', () => {
    const sc = combatScenario(2, [[vanilla('Duelist', 2, 2, ['firstStrike'])], [vanilla('Guard', 3, 2)]]);
    declareAttacks(sc, [['Duelist', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Duelist']]] });
    expect(combat.needsFirstStrikeStep(sc.state, sc.lib)).toBe(true);
    damageStep(sc, true);
    expect(combatOf(sc)).toMatchObject({ firstStrikeStep: true, dealtFirstStrike: [sc.id('Duelist')] });
    expect(dmg(sc, 'Guard')).toBe(2);
    runSBAs(sc);
    damageStep(sc, false);
    expect(onField(sc, 'Guard')).toBe(false);
    expect(dmg(sc, 'Duelist')).toBe(0);
    expect(events(sc, 'damage')).toHaveLength(1);
  });

  it('first strike on a blocker: the attacker dies first', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 3, 2)], [vanilla('Fencer', 2, 2, ['firstStrike'])]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Fencer', ['Raider']]] });
    damage(sc);
    expect(onField(sc, 'Raider')).toBe(false);
    expect(dmg(sc, 'Fencer')).toBe(0);
  });

  it('double strike: deals damage in both steps (CR 702.4b)', () => {
    const sc = combatScenario(2, [[vanilla('Twinblade', 2, 2, ['doubleStrike'])], []]);
    declareAttacks(sc, [['Twinblade', P(1)]]);
    declareBlocks(sc);
    damage(sc);
    expect(life(sc, 1)).toBe(36);
    expect(events(sc, 'damage')).toHaveLength(2);
  });

  it('deathtouch: one damage is enough, and the creature is flagged for SBAs (CR 702.2b)', () => {
    const sc = combatScenario(2, [[vanilla('Viper', 1, 1, ['deathtouch'])], [vanilla('Giant', 5, 5)]]);
    declareAttacks(sc, [['Viper', P(1)]]);
    declareBlocks(sc, { 1: [['Giant', ['Viper']]] });
    damageStep(sc, false);
    expect(sc.find('Giant').deathtouched).toBe(true);
    expect(dmg(sc, 'Giant')).toBe(1);
    runSBAs(sc);
    expect([onField(sc, 'Viper'), onField(sc, 'Giant')]).toStrictEqual([false, false]);
  });

  it('lifelink: its controller gains what it deals (CR 702.15b)', () => {
    const sc = combatScenario(2, [[vanilla('Leech', 3, 3, ['lifelink'])], [vanilla('Guard', 1, 1)]], 0, [30, 40]);
    declareAttacks(sc, [['Leech', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Leech']]] });
    damage(sc);
    // All 3 to the only blocker: without trample there is no choice to make.
    expect(life(sc, 0)).toBe(33);
    expect(events(sc, 'life')).toStrictEqual([{ k: 'life', seat: 0, delta: 3, cause: 'gain' }]);
  });

  it('trample: lethal to the blocker, the rest to the player (CR 702.19b)', () => {
    const sc = combatScenario(2, [[vanilla('Rhino', 5, 5, ['trample'])], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Rhino', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Rhino']]] });
    const guard = sc.id('Guard');
    const asked = damage(sc);
    expect(asked.map((p) => p.body)).toStrictEqual([
      { k: 'assignDamage', source: sc.id('Rhino'), total: 5, recipients: [O(guard), P(1)], lethal: [2, 0], trample: true },
    ]);
    expect(asked[0]?.default).toStrictEqual({ k: 'assignDamage', amounts: [2, 3] });
    expect(life(sc, 1)).toBe(37);
    expect(onField(sc, 'Guard')).toBe(false);
  });

  it('trample: may put more than lethal on the blocker, never less before the player', () => {
    const sc = combatScenario(2, [[vanilla('Rhino', 5, 5, ['trample'])], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Rhino', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Rhino']]] });
    start(sc, task({ k: 'combatDamage', firstStrike: false, phase: 'assign' }));
    expect(refusal(sc, { k: 'assignDamage', amounts: [1, 4] })).toMatch(/^With trample, each blocker must be assigned lethal damage/);
    expect(refusal(sc, { k: 'assignDamage', amounts: [2, 2] })).toMatch(/^Assign exactly 5 damage/);
    answer(sc, { k: 'assignDamage', amounts: [5, 0] });
    expect(life(sc, 1)).toBe(40);
    expect(dmg(sc, 'Guard')).toBe(5);
  });

  it('trample without excess asks nothing', () => {
    const sc = combatScenario(2, [[vanilla('Rhino', 2, 5, ['trample'])], [vanilla('Guard', 2, 3)]]);
    declareAttacks(sc, [['Rhino', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Rhino']]] });
    expect(damage(sc)).toStrictEqual([]);
    expect(dmg(sc, 'Guard')).toBe(2);
  });

  it('menace: blocked by two creatures', () => {
    const sc = combatScenario(2, [[vanilla('Brute', 4, 4, ['menace'])], [vanilla('Guard', 2, 2), vanilla('Second', 2, 2)]]);
    declareAttacks(sc, [['Brute', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Brute']], ['Second', ['Brute']]] });
    damage(sc);
    expect([onField(sc, 'Brute'), onField(sc, 'Guard'), onField(sc, 'Second')]).toStrictEqual([false, false, false]);
  });

  it('indestructible: lethal damage is marked, the creature stays (CR 702.12b)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 4, 4)], [vanilla('Idol', 1, 2, ['indestructible'])]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Idol', ['Raider']]] });
    damage(sc);
    expect(dmg(sc, 'Idol')).toBe(4);
    expect(onField(sc, 'Idol')).toBe(true);
  });
});

describe('keywords that interact', () => {
  it('first strike + deathtouch: kills a large blocker unharmed', () => {
    const sc = combatScenario(2, [[vanilla('Assassin', 1, 1, ['firstStrike', 'deathtouch'])], [vanilla('Giant', 6, 6)]]);
    declareAttacks(sc, [['Assassin', P(1)]]);
    declareBlocks(sc, { 1: [['Giant', ['Assassin']]] });
    damage(sc);
    expect(onField(sc, 'Giant')).toBe(false);
    expect(dmg(sc, 'Assassin')).toBe(0);
  });

  it('trample + deathtouch: one damage is lethal, the rest tramples over (CR 702.2c)', () => {
    const sc = combatScenario(2, [[vanilla('Stinger', 4, 4, ['trample', 'deathtouch'])], [vanilla('Guard', 1, 5)]]);
    declareAttacks(sc, [['Stinger', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Stinger']]] });
    const [p] = damage(sc);
    expect(p?.body).toMatchObject({ lethal: [1, 0], trample: true });
    expect(p?.default).toStrictEqual({ k: 'assignDamage', amounts: [1, 3] });
    expect(life(sc, 1)).toBe(37);
    expect(onField(sc, 'Guard')).toBe(false);
  });

  it('double strike + lifelink: gains life in each step, as separate events', () => {
    const sc = combatScenario(2, [[vanilla('Paladin', 3, 3, ['doubleStrike', 'lifelink'])], []], 0, [20, 40]);
    declareAttacks(sc, [['Paladin', P(1)]]);
    declareBlocks(sc);
    damage(sc);
    expect([life(sc, 0), life(sc, 1)]).toStrictEqual([26, 34]);
    expect(events(sc, 'life').filter((e) => e.k === 'life' && e.cause === 'gain')).toHaveLength(2);
  });

  it('double strike + trample: when the blocker dies first, the second strike all goes to the player (CR 702.19d)', () => {
    const sc = combatScenario(2, [[vanilla('Charger', 4, 4, ['doubleStrike', 'trample'])], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Charger', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Charger']]] });
    const asked = damage(sc);
    expect(asked).toHaveLength(1);
    expect(life(sc, 1)).toBe(34);
    expect(combatOf(sc).attackers[0]?.blocked).toBe(true);
  });

  it('double strike + trample: damage marked in the first step counts toward lethal in the second', () => {
    const sc = combatScenario(2, [[vanilla('Charger', 3, 3, ['doubleStrike', 'trample'])], [vanilla('Wall', 0, 4)]]);
    declareAttacks(sc, [['Charger', P(1)]]);
    declareBlocks(sc, { 1: [['Wall', ['Charger']]] });
    const asked = damage(sc);
    expect(asked.map((p) => p.body.k === 'assignDamage' && p.body.lethal)).toStrictEqual([[1, 0]]);
    expect(life(sc, 1)).toBe(38);
    expect(onField(sc, 'Wall')).toBe(false);
  });

  it('menace with one blocker is refused; the default (no block) stands', () => {
    const sc = combatScenario(2, [[vanilla('Brute', 4, 4, ['menace'])], [vanilla('Guard', 2, 2), vanilla('Second', 2, 2)]]);
    declareAttacks(sc, [['Brute', P(1)]]);
    start(sc, task({ k: 'declareBlockers', defenders: [] }));
    expect(refusal(sc, blocksAnswer(sc, [['Guard', ['Brute']]]))).toMatch(/menace/);
    answer(sc, must(sc).default);
    damage(sc);
    expect(life(sc, 1)).toBe(36);
  });

  it('flying vs reach and flying: both may block a flyer, a ground creature not', () => {
    const sc = combatScenario(2, [[vanilla('Gull', 2, 2, ['flying'])], [vanilla('Spider', 1, 3, ['reach']), vanilla('Hawk', 1, 1, ['flying']), vanilla('Guard', 3, 3)]]);
    declareAttacks(sc, [['Gull', P(1)]]);
    expect(combat.blockOptions(sc.state, sc.lib, 1).map((o) => o.id)).toStrictEqual([sc.id('Spider'), sc.id('Hawk')]);
  });

  it('vigilance + defender: a defender never attacks, vigilance or not', () => {
    const sc = combatScenario(2, [[vanilla('Sentry', 1, 4, ['vigilance', 'defender'])], []]);
    expect(combat.attackOptions(sc.state, sc.lib)).toStrictEqual([]);
  });

  it('haste does not untap: a tapped creature with haste cannot attack', () => {
    const sc = combatScenario(2, [[placed(vanilla('Hare', 2, 1, ['haste']), { tapped: true, sick: true })], []]);
    expect(combat.attackOptions(sc.state, sc.lib)).toStrictEqual([]);
  });

  it('first strike removed after the first step: no second strike (CR 702.7c)', () => {
    const sc = combatScenario(2, [[vanilla('Duelist', 2, 2, ['firstStrike'])], []]);
    declareAttacks(sc, [['Duelist', P(1)]]);
    declareBlocks(sc);
    damageStep(sc, true);
    setKeywords(sc.state, sc.id('Duelist'), []);
    damageStep(sc, false);
    expect(life(sc, 1)).toBe(38);
  });

  it('double strike gained after the first step: strikes again (CR 702.4d)', () => {
    const sc = combatScenario(2, [[vanilla('Duelist', 2, 2, ['firstStrike'])], []]);
    declareAttacks(sc, [['Duelist', P(1)]]);
    declareBlocks(sc);
    damageStep(sc, true);
    setKeywords(sc.state, sc.id('Duelist'), ['firstStrike', 'doubleStrike']);
    damageStep(sc, false);
    expect(life(sc, 1)).toBe(36);
  });

  it('first strike gained after the first step: a creature without it still deals regular damage (CR 702.7c)', () => {
    const sc = combatScenario(2, [[vanilla('Duelist', 2, 2, ['firstStrike']), vanilla('Raider', 3, 3)], []]);
    declareAttacks(sc, [['Duelist', P(1)], ['Raider', P(1)]]);
    declareBlocks(sc);
    damageStep(sc, true);
    setKeywords(sc.state, sc.id('Raider'), ['firstStrike']);
    damageStep(sc, false);
    expect(life(sc, 1)).toBe(35);
  });
});

// ---------------------------------------------------------------------------------------------
// Several blockers and the assignment defaults (CR 510.1c-d)
// ---------------------------------------------------------------------------------------------

describe('several blockers', () => {
  const twoBlocks = (attacker: CardSpec, b1: Placement, b2: Placement): Scenario => {
    const sc = combatScenario(2, [[attacker], [b1, b2]]);
    declareAttacks(sc, [[attacker.card.name, P(1)]]);
    const n1 = 'spec' in b1 ? b1.spec.card.name : b1.card.name;
    const n2 = 'spec' in b2 ? b2.spec.card.name : b2.card.name;
    declareBlocks(sc, { 1: [[n1, [attacker.card.name]], [n2, [attacker.card.name]]] });
    return sc;
  };

  it.each<[string, CardSpec, Placement, Placement, number[], number[]]>([
    ['enough for both', vanilla('Raider', 5, 5), vanilla('First', 2, 2), vanilla('Second', 3, 3), [2, 3], [2, 3]],
    ['short: the rest to the last', vanilla('Raider', 4, 5), vanilla('First', 3, 3), vanilla('Second', 3, 3), [3, 3], [3, 1]],
    ['excess: the rest to the last', vanilla('Raider', 7, 7), vanilla('First', 2, 2), vanilla('Second', 2, 2), [2, 2], [2, 5]],
    ['damage already marked lowers lethal', vanilla('Raider', 4, 5), placed(vanilla('First', 3, 3), { damage: 2 }), vanilla('Second', 3, 3), [1, 3], [1, 3]],
    ['deathtouch makes 1 lethal', vanilla('Raider', 3, 5, ['deathtouch']), vanilla('First', 4, 4), vanilla('Second', 4, 4), [1, 1], [1, 2]],
  ])('%s', (_label, attacker, b1, b2, lethal, amounts) => {
    const sc = twoBlocks(attacker, b1, b2);
    const raider = sc.id('Raider');
    const [p, ...rest] = damage(sc);
    expect(rest).toStrictEqual([]);
    expect(p?.seat).toBe(0);
    expect(p?.for).toBe(raider);
    expect(p?.body).toMatchObject({ k: 'assignDamage', lethal, trample: false });
    expect(p?.default).toStrictEqual({ k: 'assignDamage', amounts });
  });

  it('any split among blockers is legal without trample, all to one included (CR 510.1c)', () => {
    const sc = twoBlocks(vanilla('Raider', 4, 9), vanilla('First', 2, 2), vanilla('Second', 3, 3));
    start(sc, task({ k: 'combatDamage', firstStrike: false, phase: 'assign' }));
    expect(refusal(sc, { k: 'assignDamage', amounts: [0, 4] })).toBeNull();
    expect(refusal(sc, { k: 'assignDamage', amounts: [1, 3] })).toBeNull();
    expect(refusal(sc, { k: 'assignDamage', amounts: [3, 3] })).toMatch(/^Assign exactly 4 damage/);
    answer(sc, { k: 'assignDamage', amounts: [0, 4] });
    expect([dmg(sc, 'First'), dmg(sc, 'Second'), dmg(sc, 'Raider')]).toStrictEqual([0, 4, 5]);
  });

  it('trample over two blockers: every blocker needs lethal before the player gets any', () => {
    const sc = twoBlocks(vanilla('Raider', 6, 9, ['trample']), vanilla('First', 2, 2), vanilla('Second', 2, 2));
    start(sc, task({ k: 'combatDamage', firstStrike: false, phase: 'assign' }));
    expect(must(sc).default).toStrictEqual({ k: 'assignDamage', amounts: [2, 2, 2] });
    expect(refusal(sc, { k: 'assignDamage', amounts: [3, 1, 2] })).toMatch(/trample/);
    expect(refusal(sc, { k: 'assignDamage', amounts: [3, 3, 0] })).toBeNull();
    answer(sc, { k: 'assignDamage', amounts: [2, 2, 2] });
    expect(life(sc, 1)).toBe(38);
  });

  it('the attacker asks first, then the blocker controller (CR 510.1, 802.5)', () => {
    // A blocker that blocks two attackers is not something Stage 1 offers; set it up directly.
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2), vanilla('Partner', 2, 2)], [vanilla('Hydra', 3, 9), vanilla('Guard', 1, 1)]]);
    declareAttacks(sc, [['Raider', P(1)], ['Partner', P(1)]]);
    const c = combatOf(sc);
    const [r, pa, hy, gu] = [sc.id('Raider'), sc.id('Partner'), sc.id('Hydra'), sc.id('Guard')];
    c.blockers.push({ id: hy, blocking: [r, pa] }, { id: gu, blocking: [r] });
    Object.assign(c.attackers[0] as object, { blocked: true, blockedBy: [hy, gu] });
    Object.assign(c.attackers[1] as object, { blocked: true, blockedBy: [hy] });
    c.blockersDeclared = true;
    expectInvariants(sc.state, sc.lib);
    const asked = damage(sc);
    expect(asked.map((p) => [p.seat, p.for])).toStrictEqual([[0, r], [1, hy]]);
    expect(asked[1]?.body).toMatchObject({ recipients: [O(r), O(pa)], lethal: [2, 2], trample: false });
    expect(asked[1]?.default).toStrictEqual({ k: 'assignDamage', amounts: [2, 1] });
  });
});

// ---------------------------------------------------------------------------------------------
// Several defending players and planeswalkers (CR 802)
// ---------------------------------------------------------------------------------------------

describe('attacking several players and a planeswalker', () => {
  it('3 players: two players and a planeswalker in one combat', () => {
    const sc = combatScenario(3, [
      [vanilla('North', 2, 2), vanilla('South', 3, 3), vanilla('Seeker', 4, 4, ['flying'])],
      [vanilla('Guard One', 1, 1)],
      [walker('Sage', 5), vanilla('Guard Two', 2, 4)],
    ]);
    const sage = sc.id('Sage');
    declareAttacks(sc, [['North', P(1)], ['South', P(2)], ['Seeker', O(sage)]]);
    const asked = declareBlocks(sc, { 1: [['Guard One', ['North']]], 2: [['Guard Two', ['South']]] });
    expect(asked).toStrictEqual([1, 2]);
    damage(sc);
    expect([life(sc, 1), life(sc, 2)]).toStrictEqual([40, 40]);
    expect(sc.find('Sage').counters).toStrictEqual({ loyalty: 1 });
    expect(events(sc, 'counters')).toStrictEqual([{ k: 'counters', on: O(sage), kind: 'loyalty', delta: -4 }]);
    expect(onField(sc, 'Guard One')).toBe(false);
    expect(dmg(sc, 'Guard Two')).toBe(3);
  });

  it('4 players, seat 2 active: defenders declare in APNAP order from the active player', () => {
    const sc = combatScenario(4, [
      [vanilla('West Guard', 1, 1)],
      [walker('Elder', 3), vanilla('North Guard', 1, 1)],
      [vanilla('A', 2, 2), vanilla('B', 2, 2), vanilla('C', 5, 5, ['trample'])],
      [vanilla('East Guard', 1, 1)],
    ], 2);
    const elder = sc.id('Elder');
    declareAttacks(sc, [['A', P(3)], ['B', P(0)], ['C', O(elder)]]);
    const asked = declareBlocks(sc, { 1: [['North Guard', ['C']]] });
    expect(asked).toStrictEqual([3, 0, 1]);
    const northGuard = sc.id('North Guard');
    const prompts = damage(sc);
    // C tramples over its blocker onto the planeswalker it attacks, never the player (CR 702.19f).
    expect(prompts.map((p) => p.body)).toStrictEqual([
      { k: 'assignDamage', source: sc.id('C'), total: 5, recipients: [O(northGuard), O(elder)], lethal: [1, 3], trample: true },
    ]);
    expect([life(sc, 0), life(sc, 1), life(sc, 3)]).toStrictEqual([38, 40, 38]);
    // No loyalty left: the real state-based actions put it into the graveyard (CR 704.5i).
    expect(sc.find('Elder').zone).toBe('graveyard');
  });

  it('an attacker whose planeswalker left attacks nothing: no damage, but its old defender may still block (CR 506.4c)', () => {
    const sc = combatScenario(3, [[vanilla('Raider', 3, 3), vanilla('Rhino', 4, 4, ['trample'])], [walker('Sage', 2), vanilla('Guard', 1, 1)], []]);
    const sage = sc.id('Sage');
    declareAttacks(sc, [['Raider', O(sage)], ['Rhino', O(sage)]]);
    leave(sc.state, sage, sc.lib);
    expectInvariants(sc.state, sc.lib);
    expect(combatOf(sc).attackers.map((a) => [a.target, a.defender])).toStrictEqual([[null, 1], [null, 1]]);
    expect(declareBlocks(sc, { 1: [['Guard', ['Rhino']]] })).toStrictEqual([1]);
    expect(damage(sc)).toStrictEqual([]);
    expect(life(sc, 1)).toBe(40);
    expect(onField(sc, 'Guard')).toBe(false);
    expect(events(sc, 'damage').map((e) => e.k === 'damage' && e.n)).toStrictEqual([4, 1]);
  });
});

// ---------------------------------------------------------------------------------------------
// Commander damage (CR 903.10a)
// ---------------------------------------------------------------------------------------------

describe('commander damage', () => {
  it('is tallied per commander card, for combat damage to players only', () => {
    const sc = combatScenario(3, [[commander('Captain', '{2}{R}', 5, 5, { keywords: ['doubleStrike'] }), vanilla('Mate', 2, 2)], [vanilla('Guard', 1, 1)], [walker('Sage', 9)]]);
    const key = sc.card('Captain').key;
    sc.state.players[1]!.commanderDamage[key] = 10;
    declareAttacks(sc, [['Captain', P(1)], ['Mate', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Mate']]] });
    damage(sc);
    expect(sc.state.players[1]?.commanderDamage).toStrictEqual({ [key]: 20 });
    expect(life(sc, 1)).toBe(30);
    const toPlayer = events(sc, 'damage').filter((e) => e.k === 'damage' && 'player' in e.to);
    expect(toPlayer.map((e) => e.k === 'damage' && e.commander)).toStrictEqual([key, key]);
  });

  it('is not tallied for damage to creatures or planeswalkers', () => {
    const sc = combatScenario(2, [[commander('Captain', '{2}{R}', 3, 3), commander('Chief', '{2}{W}', 2, 2)], [vanilla('Guard', 1, 1), walker('Sage', 9)]]);
    declareAttacks(sc, [['Captain', P(1)], ['Chief', O(sc.id('Sage'))]]);
    declareBlocks(sc, { 1: [['Guard', ['Captain']]] });
    damage(sc);
    expect(sc.state.players[1]?.commanderDamage).toStrictEqual({});
    expect(events(sc, 'damage').every((e) => e.k === 'damage' && e.commander === null)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Leaving combat (CR 506.4)
// ---------------------------------------------------------------------------------------------

describe('removeFromCombat', () => {
  it('a blocker removed before damage: the attacker stays blocked and deals nothing (CR 509.1h, 510.1c)', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 3, 3)], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']]] });
    leave(sc.state, sc.id('Guard'), sc.lib);
    expectInvariants(sc.state, sc.lib);
    expect(combatOf(sc).attackers[0]).toMatchObject({ blocked: true, blockedBy: [] });
    damage(sc);
    expect(life(sc, 1)).toBe(40);
    expect(events(sc, 'damage')).toStrictEqual([]);
  });

  it('a blocker removed before damage: a trampler deals all its damage to the player (CR 702.19d)', () => {
    const sc = combatScenario(2, [[vanilla('Rhino', 3, 3, ['trample'])], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Rhino', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Rhino']]] });
    leave(sc.state, sc.id('Guard'), sc.lib);
    expect(damage(sc)).toStrictEqual([]);
    expect(life(sc, 1)).toBe(37);
  });

  it('one of two blockers removed: all damage to the other, no prompt', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 5, 5)], [vanilla('Guard', 2, 2), vanilla('Second', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']], ['Second', ['Raider']]] });
    leave(sc.state, sc.id('Guard'), sc.lib);
    expect(damage(sc)).toStrictEqual([]);
    expect(onField(sc, 'Second')).toBe(false);
    expect(dmg(sc, 'Raider')).toBe(2);
  });

  it('an attacker removed: its blocker deals no damage and stays a blocker', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 3, 3)], [vanilla('Guard', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']]] });
    leave(sc.state, sc.id('Raider'), sc.lib);
    expect(combatOf(sc).blockers).toStrictEqual([{ id: sc.id('Guard'), blocking: [] }]);
    damage(sc);
    expect(events(sc, 'damage')).toStrictEqual([]);
  });

  it('is safe outside combat and for objects not in combat', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 3, 3)], []]);
    sc.state.turn.combat = null;
    combat.removeFromCombat(sc.state, sc.id('Raider'));
    sc.state.turn.combat = makeCombat();
    combat.removeFromCombat(sc.state, sc.id('Raider'));
    combat.removeFromCombat(sc.state, 'no-such-id');
    expect(sc.state.turn.combat).toStrictEqual(makeCombat());
    expectInvariants(sc.state, sc.lib);
  });
});

// ---------------------------------------------------------------------------------------------
// Prompts and the dispatcher
// ---------------------------------------------------------------------------------------------

describe('prompts', () => {
  it('every default validates, in a combat that asks all three kinds', () => {
    const sc = combatScenario(3, [
      [vanilla('Raider', 5, 5, ['trample']), vanilla('Brute', 4, 4, ['menace'])],
      [vanilla('Guard', 2, 2), vanilla('Second', 2, 2)],
      [vanilla('Far Guard', 2, 2)],
    ]);
    start(sc, task({ k: 'declareAttackers' }));
    const kinds: string[] = [];
    for (let p = open(sc); p; p = open(sc)) {   // open() checks each default
      kinds.push(p.body.k);
      if (p.body.k === 'attackers') answer(sc, attacksAnswer(sc, [['Raider', P(1)], ['Brute', P(2)]]));
      else answer(sc, p.default);
    }
    start(sc, task({ k: 'declareBlockers', defenders: [] }));
    for (let p = open(sc); p; p = open(sc)) {
      kinds.push(p.body.k);
      answer(sc, p.seat === 1 ? blocksAnswer(sc, [['Guard', ['Raider']], ['Second', ['Raider']]]) : p.default);
    }
    for (let p = open(sc) ?? (start(sc, task({ k: 'combatDamage', firstStrike: false, phase: 'assign' })), open(sc)); p; p = open(sc)) {
      kinds.push(p.body.k);
      answer(sc, p.default);
    }
    expect(kinds).toStrictEqual(['attackers', 'blockers', 'assignDamage']);
    expect(life(sc, 1)).toBe(39);
    expect(life(sc, 2)).toBe(36);
  });

  it('phase deal uses the defaults without asking', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 5, 5)], [vanilla('Guard', 2, 2), vanilla('Second', 2, 2)]]);
    declareAttacks(sc, [['Raider', P(1)]]);
    declareBlocks(sc, { 1: [['Guard', ['Raider']], ['Second', ['Raider']]] });
    start(sc, task({ k: 'combatDamage', firstStrike: false, phase: 'deal' }));
    expect(open(sc)).toBeNull();
    expect([dmg(sc, 'Guard'), dmg(sc, 'Second')]).toStrictEqual([2, 3]);
  });

  it('checkAnswer leaves other prompt kinds alone', () => {
    const sc = combatScenario(2, [[], []]);
    const p: Prompt = { id: 'p1', seat: 0, for: null, title: 't', body: { k: 'yesNo', text: 'ok?' }, default: { k: 'yesNo', yes: true }, private: false };
    expect(combat.checkAnswer(sc.state, sc.lib, p, { k: 'yesNo', yes: false })).toBeNull();
  });

  it('checkAnswer does not change the state', () => {
    const sc = combatScenario(2, [[vanilla('Raider', 2, 2)], [vanilla('Guard', 2, 2)]]);
    start(sc, task({ k: 'declareAttackers' }));
    const before = JSON.stringify(sc.state);
    refusal(sc, attacksAnswer(sc, [['Raider', P(0)]]));
    refusal(sc, attacksAnswer(sc, [['Raider', P(1)]]));
    expect(JSON.stringify(sc.state)).toBe(before);
  });
});
