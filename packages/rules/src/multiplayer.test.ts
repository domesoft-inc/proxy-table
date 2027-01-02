import { describe, expect, it } from 'vitest';
import { ask, makePrompt } from './agenda.js';
import * as multiplayer from './multiplayer.js';
import type { GameObject, ObjId, PendingTrigger, Seat } from './state.js';
import { makeObject, makeStackData, stamp, task } from './state.js';
import type { Scenario } from './testing/scenario.js';
import { commander, creature, expectInvariants, instant, placed, scenario } from './testing/scenario.js';


const bear = creature('Grove Bear', '{1}{G}', 2, 2);
const giant = creature('Hill Giant', '{3}{R}', 5, 5);
const wall = creature('Stone Wall', '{2}{W}', 0, 5);
const rock = creature('Old Rock', '{2}', 2, 2);
const bolt = instant('Spark Shot', '{R}');
const captain = commander('Captain Vale', '{W}{U}', 3, 3);

function check(sc: Scenario): void {
  expectInvariants(sc.state, sc.lib);
}

/** Puts an object on the stack as test data: a card from a hand as a spell, or a new ability. */
function onStack(sc: Scenario, what: { card: GameObject; controller: Seat } | { ability: Seat }): ObjId {
  const s = sc.state;
  if ('ability' in what) {
    const id = 'oability' + s.zones.stack.length;
    const obj = makeObject({ id, kind: 'ability', owner: what.ability, controller: what.ability, zone: 'stack', timestamp: stamp(s) });
    obj.stack = makeStackData({ kind: 'activated', text: 'Something happens.', confidence: 'none', complete: true });
    s.objects[id] = obj;
    s.zones.stack.push(id);
    return id;
  }
  const obj = what.card;
  s.zones.hand[obj.owner] = s.zones.hand[obj.owner]!.filter((id) => id !== obj.id);
  obj.zone = 'stack';
  obj.controller = what.controller;
  obj.timestamp = stamp(s);
  obj.stack = makeStackData({ kind: 'spell', text: 'Spark Shot', confidence: 'none', complete: true, castFrom: 'hand' });
  s.zones.stack.push(obj.id);
  return obj.id;
}

function pendingTrigger(id: string, controller: Seat): PendingTrigger {
  return {
    id, controller, source: null, sourceLki: null, ability: null, abilityIndex: null, delayed: null, builtin: null,
    event: 0, bindings: {}, confidence: 'none', text: 'Something.',
  };
}

describe('a player leaving the game (CR 800.4a)', () => {
  function table(): Scenario {
    const sc = scenario({
      players: 3,
      battlefield: [
        // Seat 0 owns the wall, which seat 1 controls (borrowed: it entered under seat 1).
        [placed(wall, { controller: 1 })],
        // Seat 1 owns the bear and the giant; seat 0 controls the giant.
        [bear, placed(giant, { controller: 0 })],
        // Seat 2 owns the rock; a control effect gives it to seat 1 (stolen).
        [rock],
      ],
      hands: [[bolt], [bolt], []],
      graveyards: [[], [creature('Lost Imp', '{B}', 1, 1)], []],
      libraries: [[], [creature('Deep Fish', '{U}', 1, 1)], []],
      command: [[], [captain], []],
    });
    sc.state.effects.push({
      id: 'esteal', layer: '2', timestamp: stamp(sc.state), source: null, controller: 1, affected: { locked: [sc.id('Old Rock')] },
      modify: { k: 'control', to: 1 }, cda: false, duration: 'permanent', createdTurn: 1, origin: 'resolved',
    });
    // Commander damage seat 1's commander dealt to seat 0 stays on the books.
    sc.state.players[0]!.commanderDamage[sc.card('Captain Vale').key] = 7;
    check(sc);
    return sc;
  }

  it('removes what they own, exiles what they still control, ends their control effects', () => {
    const sc = table();
    multiplayer.eliminate(sc.state, sc.lib, 1, 'life');
    check(sc);
    expect(sc.state.players[1]).toMatchObject({ status: 'lost', lossReason: 'life' });
    // Everything seat 1 owned has left the game, wherever it was.
    for (const name of ['Grove Bear', 'Hill Giant', 'Lost Imp', 'Deep Fish', 'Captain Vale']) {
      expect(sc.all(name, { owner: 1 }), name).toHaveLength(0);
      expect(sc.card(name, 1).obj, name).toBeNull();
    }
    expect(sc.all('Spark Shot', { owner: 1 })).toHaveLength(0);
    // Borrowed: seat 0's wall that seat 1 controlled is exiled.
    expect(sc.find('Stone Wall').zone).toBe('exile');
    // Stolen: the control effect ended, so the rock is seat 2's again and stays.
    expect(sc.state.effects).toHaveLength(0);
    expect(sc.find('Old Rock')).toMatchObject({ zone: 'battlefield', controller: 2 });
    expect(sc.state.players[0]!.commanderDamage[sc.card('Captain Vale', 1).key]).toBe(7);
    expect(sc.state.events.some((e) => e.e.k === 'lost' && e.e.seat === 1)).toBe(true);
    expect(sc.state.result).toBeNull();
  });

  it('their stack objects: abilities cease to exist, spells they own leave, spells they control are exiled', () => {
    const sc = table();
    const mineOwned = onStack(sc, { card: sc.find('Spark Shot', { owner: 1 }), controller: 1 });
    const borrowedSpell = onStack(sc, { card: sc.find('Spark Shot', { owner: 0 }), controller: 1 });
    const theirAbility = onStack(sc, { ability: 1 });
    const otherAbility = onStack(sc, { ability: 2 });
    check(sc);
    multiplayer.eliminate(sc.state, sc.lib, 1, 'conceded');
    check(sc);
    expect(sc.state.players[1]).toMatchObject({ status: 'left', lossReason: 'conceded' });
    expect(sc.state.objects[mineOwned]).toBeUndefined();
    expect(sc.state.objects[theirAbility]).toBeUndefined();
    expect(sc.state.objects[borrowedSpell]).toBeUndefined();
    expect(sc.find('Spark Shot', { owner: 0 }).zone).toBe('exile');
    expect(sc.state.zones.stack).toStrictEqual([otherAbility]);
  });

  it('drops their pending and delayed triggers and their extra turns (CR 800.4d, 800.4k)', () => {
    const sc = table();
    sc.state.pendingTriggers.push(pendingTrigger('t1', 1), pendingTrigger('t2', 2));
    sc.state.turn.extraTurns = [1, 2, 1];
    multiplayer.eliminate(sc.state, sc.lib, 1, 'poison');
    check(sc);
    expect(sc.state.pendingTriggers.map((t) => t.id)).toStrictEqual(['t2']);
    expect(sc.state.turn.extraTurns).toStrictEqual([2]);
  });

  it('removes their creatures from combat', () => {
    const sc = scenario({ players: 3, battlefield: [[bear], [giant], []] });
    sc.state.turn.combat = {
      attackers: [{ id: sc.id('Grove Bear'), target: { player: 1 }, defender: 1, blockedBy: [sc.id('Hill Giant')], blocked: true }],
      blockers: [{ id: sc.id('Hill Giant'), blocking: [sc.id('Grove Bear')] }],
      attackersDeclared: true, blockersDeclared: true, firstStrikeStep: false, dealtFirstStrike: [],
    };
    multiplayer.eliminate(sc.state, sc.lib, 1, 'life');
    check(sc);
    expect(sc.state.turn.combat?.blockers).toStrictEqual([]);
    expect(sc.state.turn.combat?.attackers[0]?.blockedBy).toStrictEqual([]);
    expect(sc.state.turn.combat?.attackers[0]?.blocked).toBe(true);
  });

  it('answers their open prompts with the default, so the waiting task can go on', () => {
    const sc = scenario({ players: 3 });
    const prompts = [0, 1, 2].map((seat) => makePrompt(sc.state, { seat, title: 'deciding', body: { k: 'yesNo', text: 'Well?' }, default: { k: 'yesNo', yes: false } }));
    ask(sc.state, prompts, task({ k: 'endStep' }));
    sc.state.pending!.answers[0] = { k: 'yesNo', yes: true };
    multiplayer.eliminate(sc.state, sc.lib, 1, 'left');
    check(sc);
    expect(sc.state.pending?.answers).toStrictEqual([{ k: 'yesNo', yes: true }, { k: 'yesNo', yes: false }, null]);
    expect(sc.state.agenda.map((t) => t.k)).toStrictEqual(['endStep']);
  });

  it('drops a cast in progress whose spell left with them', () => {
    const sc = scenario({ players: 3, hands: [[], [bolt], []], turn: { active: 1 } });
    const spell = onStack(sc, { card: sc.find('Spark Shot'), controller: 1 });
    sc.state.casting = { obj: spell, seat: 1, checkpoint: { ...sc.state, casting: null } };
    const p = makePrompt(sc.state, { seat: 1, title: 'paying', body: { k: 'pay', cost: { parts: [] }, plan: null }, default: { k: 'pay', plan: null } });
    sc.state.agenda.push(task({ k: 'cast', obj: spell, sub: 'finish' }));
    ask(sc.state, p, task({ k: 'pay', obj: spell, seat: 1, cost: { parts: [] } }));
    multiplayer.eliminate(sc.state, sc.lib, 1, 'conceded');
    check(sc);
    expect(sc.state.pending).toBeNull();
    expect(sc.state.agenda).toStrictEqual([]);
    expect(sc.state.casting).toBeNull();
  });
});

describe('priority when a player leaves (CR 800.4a, 800.4j)', () => {
  it.each<[string, { active: Seat; priority: Seat; passes: Seat[]; stack: boolean; leaves: Seat }, { priority: Seat | null; passes: Seat[]; task: string | null }]>([
    ['the holder leaves: the next player gets priority', { active: 0, priority: 1, passes: [0], stack: false, leaves: 1 }, { priority: 2, passes: [0], task: null }],
    ['the holder leaves after everyone else passed, stack empty: the step ends', { active: 0, priority: 3, passes: [0, 1, 2], stack: false, leaves: 3 }, { priority: null, passes: [], task: 'endStep' }],
    ['the holder leaves after everyone else passed, with a stack: the top resolves', { active: 0, priority: 3, passes: [0, 1, 2], stack: true, leaves: 3 }, { priority: null, passes: [], task: 'resolveTop' }],
    ['a player who passed leaves: their pass no longer counts', { active: 0, priority: 2, passes: [0, 1], stack: false, leaves: 1 }, { priority: 2, passes: [0], task: null }],
    ['the active player leaves holding priority: their turn goes on, the next player gets priority', { active: 0, priority: 0, passes: [], stack: false, leaves: 0 }, { priority: 1, passes: [], task: null }],
  ])('%s', (_label, given, expected) => {
    const sc = scenario({ players: 4, turn: { active: given.active, priority: given.priority } });
    sc.state.turn.passes = [...given.passes];
    if (given.stack) onStack(sc, { ability: 1 });
    multiplayer.eliminate(sc.state, sc.lib, given.leaves, 'conceded');
    check(sc);
    expect(sc.state.turn.priority).toBe(expected.priority);
    expect(sc.state.turn.passes).toStrictEqual(expected.passes);
    expect(sc.state.turn.active).toBe(given.active);
    expect(sc.state.agenda.at(-1)?.k ?? null).toBe(expected.task);
  });
});

describe('conceding (CR 104.3a) and the end of the game (CR 104.2a, 104.4a)', () => {
  it('a concession in a two-player game ends it', () => {
    const sc = scenario({ battlefield: [[bear], [giant]] });
    expect(multiplayer.concede(sc.state, sc.lib, 0)).toStrictEqual({ ok: true });
    check(sc);
    expect(sc.state.result).toStrictEqual({ winners: [1], draw: false });
    expect(sc.state.stage).toBe('over');
    expect(sc.state.turn.priority).toBeNull();
    const kinds = sc.state.events.map((e) => e.e.k);
    expect(kinds[0]).toBe('left');
    expect(kinds.at(-1)).toBe('gameOver');
  });

  it('the game goes on while two are left, and ends with the last', () => {
    const sc = scenario({ players: 4 });
    multiplayer.concede(sc.state, sc.lib, 2);
    multiplayer.eliminate(sc.state, sc.lib, 0, 'life');
    check(sc);
    expect(sc.state.result).toBeNull();
    multiplayer.eliminate(sc.state, sc.lib, 3, 'commanderDamage');
    check(sc);
    expect(sc.state.result).toStrictEqual({ winners: [1], draw: false });
  });

  it('everyone left losing at once is a draw', () => {
    const sc = scenario({ players: 3 });
    multiplayer.concede(sc.state, sc.lib, 0);
    multiplayer.eliminatePlayers(sc.state, sc.lib, [{ seat: 1, why: 'life' }, { seat: 2, why: 'poison' }]);
    check(sc);
    expect(sc.state.result).toStrictEqual({ winners: [], draw: true });
    expect(sc.state.events.filter((e) => e.e.k === 'gameOver')).toHaveLength(1);
  });

  it.each<[string, (sc: Scenario) => void]>([
    ['a player already out', (sc) => { multiplayer.concede(sc.state, sc.lib, 1); }],
    ['a game that is over', (sc) => { multiplayer.concede(sc.state, sc.lib, 1); multiplayer.concede(sc.state, sc.lib, 2); }],
  ])('refuses a concession from %s', (_label, before) => {
    const sc = scenario({ players: 3 });
    before(sc);
    const seat = sc.state.result ? 0 : 1;
    const out = multiplayer.concede(sc.state, sc.lib, seat);
    expect(out.ok).toBe(false);
  });

  it('checkGameEnd does nothing while two or more are playing, or twice', () => {
    const sc = scenario({ players: 3 });
    multiplayer.checkGameEnd(sc.state);
    expect(sc.state.result).toBeNull();
    sc.state.players[0]!.status = 'lost';
    sc.state.players[0]!.lossReason = 'life';
    sc.state.players[1]!.status = 'lost';
    sc.state.players[1]!.lossReason = 'life';
    multiplayer.checkGameEnd(sc.state);
    multiplayer.checkGameEnd(sc.state);
    check(sc);
    expect(sc.state.result).toStrictEqual({ winners: [2], draw: false });
    expect(sc.state.events.filter((e) => e.e.k === 'gameOver')).toHaveLength(1);
  });
});
