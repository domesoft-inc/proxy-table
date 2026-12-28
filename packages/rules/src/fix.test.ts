// Manual corrections: every FixOp applied through zones, refusals only for what the fixer cannot
// see (or what does not exist), and fixFor's "Do it anyway" equivalents.
import { describe, expect, it, vi } from 'vitest';
import type { Action, FixOp } from './actions.js';
import { makePrompt } from './agenda.js';
import { applyFix, fixFor } from './fix.js';
import type { GameState } from './state.js';
import { task, zoneList } from './state.js';
import { commander, creature, expectInvariants, land, scenario, token, tokenDefOf } from './testing/scenario.js';
import type { Scenario } from './testing/scenario.js';


const c = (name: string, p = 2, t = 2) => creature(name, '{1}', p, t);

function table(): Scenario {
  const sc = scenario({
    players: 3,
    hands: [[c('Mine')], [c('Theirs')]],
    libraries: [[c('TopZero'), c('NextZero'), c('ThirdZero')], [c('TopOne'), c('NextOne')]],
    graveyards: [[c('Dead')]],
    battlefield: [[c('Ape', 3, 3), land('Grove', ['G'])], [c('Bat', 1, 1)], []],
    command: [[commander('Chief', '{W}', 2, 2)]],
  });
  return sc;
}

/** Applies a fix and checks the result, the public fix event and the invariants. */
function fix(sc: Scenario, seat: number, op: FixOp): void {
  const seq = sc.state.eventSeq;
  const r = applyFix(sc.state, sc.lib, seat, op);
  expect(r).toStrictEqual({ ok: true });
  const ev = sc.state.events.find((e) => e.seq === seq)!;
  expect(ev).toMatchObject({ vis: 'public', e: { k: 'fix', seat, op } });
  expectInvariants(sc.state, sc.lib);
}
const kinds = (state: GameState, from: number) => state.events.filter((e) => e.seq > from).map((e) => e.e.k);

describe('applyFix: each op', () => {
  it('move: through zones.moveObject, so a zone event fires; to its owner\'s zone (CR 400.3)', () => {
    const sc = table();
    const seq = sc.state.eventSeq;
    fix(sc, 0, { op: 'move', obj: sc.id('Bat'), to: 'graveyard', pos: 'top', controller: null, tapped: false });
    expect(zoneList(sc.state, 'graveyard', 1).length).toBe(1);
    expect(kinds(sc.state, seq)).toStrictEqual(['zone']);
  });

  it('move: onto the battlefield under a controller, tapped; to the bottom of a library', () => {
    const sc = table();
    fix(sc, 0, { op: 'move', obj: sc.id('Mine'), to: 'battlefield', pos: 'top', controller: 2, tapped: true });
    expect(sc.find('Mine')).toMatchObject({ zone: 'battlefield', controller: 2, status: { tapped: true } });
    fix(sc, 0, { op: 'move', obj: sc.id('Dead'), to: 'library', pos: 'bottom', controller: null, tapped: false });
    expect(zoneList(sc.state, 'library', 0)[0]).toBe(sc.id('Dead'));
  });

  it('move: to the stack makes a spell to resolve by hand', () => {
    const sc = table();
    fix(sc, 0, { op: 'move', obj: sc.id('Mine'), to: 'stack', pos: 'top', controller: 0, tapped: false });
    expect(sc.find('Mine').stack).toMatchObject({ kind: 'spell', complete: true, confidence: 'none', castFrom: 'hand' });
  });

  it('move: a commander to a hand still asks its owner (CR 903.9b)', () => {
    const sc = table();
    fix(sc, 1, { op: 'move', obj: sc.id('Chief'), to: 'hand', pos: 'top', controller: null, tapped: false });
    expect(sc.find('Chief').zone).toBe('command');
    expect(sc.state.pending!.prompts[0]!.body.k).toBe('commanderToCommand');
  });

  it('tap and untap', () => {
    const sc = table();
    const seq = sc.state.eventSeq;
    fix(sc, 1, { op: 'tap', obj: sc.id('Ape'), tapped: true });
    expect(sc.find('Ape').status.tapped).toBe(true);
    fix(sc, 1, { op: 'tap', obj: sc.id('Ape'), tapped: true });
    fix(sc, 1, { op: 'tap', obj: sc.id('Ape'), tapped: false });
    expect(kinds(sc.state, seq).filter((k) => k !== 'fix')).toStrictEqual(['tap', 'untap']);
  });

  it.each<[string, number, Record<string, number>]>([['+1/+1', 2, { '+1/+1': 2 }], ['+1/+1', -5, {}], ['charge', 1, { charge: 1 }]])(
    'counters %s %i on a permanent', (kind, delta, after) => {
      const sc = table();
      fix(sc, 0, { op: 'counters', on: { obj: sc.id('Ape') }, kind, delta });
      expect(sc.find('Ape').counters).toStrictEqual(after);
    });

  it('counters on players: poison is the poison count (CR 122.1f), others are player counters', () => {
    const sc = table();
    fix(sc, 0, { op: 'counters', on: { player: 1 }, kind: 'poison', delta: 3 });
    fix(sc, 0, { op: 'counters', on: { player: 1 }, kind: 'energy', delta: 2 });
    fix(sc, 0, { op: 'counters', on: { player: 1 }, kind: 'energy', delta: -9 });
    expect(sc.state.players[1]).toMatchObject({ poison: 3, counters: {} });
    expect(sc.state.events.filter((e) => e.e.k === 'counters').map((e) => (e.e as { delta: number }).delta)).toStrictEqual([3, 2, -2]);
  });

  it('damage sets marked damage, without a damage event', () => {
    const sc = table();
    const seq = sc.state.eventSeq;
    fix(sc, 0, { op: 'damage', obj: sc.id('Ape'), set: 2 });
    expect(sc.find('Ape').damage).toBe(2);
    expect(kinds(sc.state, seq)).toStrictEqual([]);
  });

  it.each<[FixOp['op'], (sc: Scenario) => FixOp, object]>([
    ['pt', (sc) => ({ op: 'pt', obj: sc.id('Ape'), mode: 'add', power: 2, toughness: 1, until: 'endOfTurn' }), { layer: '7c', modify: { k: 'addPT', power: 2, toughness: 1 }, duration: 'untilEOT' }],
    ['pt', (sc) => ({ op: 'pt', obj: sc.id('Ape'), mode: 'set', power: 0, toughness: 1, until: 'permanent' }), { layer: '7b', modify: { k: 'setPT', power: 0, toughness: 1 }, duration: 'permanent' }],
    ['keyword', (sc) => ({ op: 'keyword', obj: sc.id('Ape'), kw: 'flying', grant: true, until: 'endOfTurn' }), { layer: '6', modify: { k: 'addAbilities', abilities: [{ kind: 'keyword', kw: 'flying' }] } }],
    ['keyword', (sc) => ({ op: 'keyword', obj: sc.id('Ape'), kw: 'trample', grant: false, until: 'permanent' }), { layer: '6', modify: { k: 'removeAbilities', which: ['trample'] } }],
    ['control', (sc) => ({ op: 'control', obj: sc.id('Ape'), to: 1, until: 'endOfTurn' }), { layer: '2', modify: { k: 'control', to: 1 } }],
  ])('%s becomes a continuous effect with origin fix', (_op, make, effect) => {
    const sc = table();
    sc.state.turn.number = 9;
    const op = make(sc);
    fix(sc, 2, op);
    expect(sc.state.effects).toHaveLength(1);
    expect(sc.state.effects[0]).toMatchObject({ ...effect, origin: 'fix', controller: 2, source: null, affected: { locked: [sc.id('Ape')] }, createdTurn: 9 });
  });

  it('control for good changes the controller, restarts summoning sickness and leaves combat (CR 302.6, 506.4)', () => {
    const sc = table();
    sc.state.turn.combat = { attackers: [{ id: sc.id('Ape'), target: { player: 1 }, defender: 1, blockedBy: [], blocked: false }], blockers: [], attackersDeclared: true, blockersDeclared: false, firstStrikeStep: false, dealtFirstStrike: [] };
    fix(sc, 0, { op: 'control', obj: sc.id('Ape'), to: 1, until: 'permanent' });
    expect(sc.find('Ape')).toMatchObject({ controller: 1, controlSinceTurn: sc.state.turn.number });
    expect(sc.state.turn.combat.attackers).toStrictEqual([]);
    expect(sc.state.events.at(-1)!.e).toMatchObject({ k: 'control', from: 0, to: 1 });
  });

  it('attach and detach', () => {
    const sc = table();
    fix(sc, 0, { op: 'attach', obj: sc.id('Grove'), to: { obj: sc.id('Bat') } });
    expect(sc.find('Grove').attachedTo).toStrictEqual({ obj: sc.id('Bat') });
    fix(sc, 0, { op: 'attach', obj: sc.id('Grove'), to: { player: 2 } });
    fix(sc, 0, { op: 'attach', obj: sc.id('Grove'), to: null });
    expect(sc.find('Grove').attachedTo).toBeNull();
  });

  it('transform turns a two-faced card over and keeps the object (CR 701.27)', () => {
    const sc = table();
    const id = sc.id('Ape');
    const card = sc.card('Ape');
    // Give the Ape a back face in a library of its own.
    const lib = { defs: { ...sc.lib.defs, [card.def]: { ...sc.lib.defs[card.def]!, faces: [sc.lib.defs[card.def]!.faces[0]!, { ...sc.lib.defs[card.def]!.faces[0]!, name: 'Ape Night' }] } } };
    expect(applyFix(sc.state, lib, 0, { op: 'transform', obj: id })).toStrictEqual({ ok: true });
    expect(sc.state.objects[id]!.face).toBe('back');
    expect(applyFix(sc.state, sc.lib, 0, { op: 'transform', obj: sc.id('Bat') })).toMatchObject({ ok: false, reason: 'That card has only one face.' });
  });

  it('duplicateToken makes one more of a token, colors and all, with no counters and untapped (CR 707.2)', () => {
    const sc = table();
    const values = { name: 'Moss', manaCost: [], colors: ['G', 'W'], supertypes: [], types: ['creature'], subtypes: ['Plant'], power: { n: 2, star: false }, toughness: { n: 3, star: false }, loyalty: null, abilities: [] };
    fix(sc, 0, { op: 'token', def: { values, def: null } as never, controller: 1, n: 1, tapped: true });
    const moss = () => Object.values(sc.state.objects).filter((o) => o.tokenDef?.values.name === 'Moss');
    const first = moss()[0]!;
    fix(sc, 0, { op: 'counters', on: { obj: first.id }, kind: '+1/+1', delta: 1 });
    fix(sc, 0, { op: 'duplicateToken', obj: first.id });
    const second = moss().find((o) => o.id !== first.id)!;
    expect(second).toMatchObject({ controller: 1, counters: {}, status: { tapped: false } });
    expect(second.tokenDef!.values).toEqual(first.tokenDef!.values);
    // For whoever controls it now, also when that is only until the end of the turn.
    fix(sc, 0, { op: 'control', obj: first.id, to: 0, until: 'endOfTurn' });
    fix(sc, 0, { op: 'duplicateToken', obj: first.id });
    expect(moss().find((o) => o.id !== first.id && o.id !== second.id)).toMatchObject({ controller: 0 });
    expect(applyFix(sc.state, sc.lib, 0, { op: 'duplicateToken', obj: sc.id('Bat') })).toMatchObject({ ok: false, reason: 'That is not a token.' });
  });

  it('removeFromCombat, addAttacker and addBlocker edit combat', () => {
    const sc = table();
    const [ape, bat] = [sc.id('Ape'), sc.id('Bat')];
    fix(sc, 0, { op: 'addAttacker', obj: ape, target: { player: 1 } });
    expect(sc.state.turn.combat!.attackers).toStrictEqual([{ id: ape, target: { player: 1 }, defender: 1, blockedBy: [], blocked: false }]);
    fix(sc, 1, { op: 'addBlocker', obj: bat, blocking: ape });
    expect(sc.state.turn.combat!.blockers).toStrictEqual([{ id: bat, blocking: [ape] }]);
    expect(sc.state.turn.combat!.attackers[0]).toMatchObject({ blockedBy: [bat], blocked: true });
    fix(sc, 1, { op: 'removeFromCombat', obj: bat });
    expect(sc.state.turn.combat!.blockers).toStrictEqual([]);
    expect(sc.state.turn.combat!.attackers[0]).toMatchObject({ blockedBy: [], blocked: true });
    expect(sc.state.events.filter((e) => e.e.k === 'attack' || e.e.k === 'block').length).toBe(2);
  });

  it('removeStackItem and addStackItem', () => {
    const sc = table();
    fix(sc, 1, { op: 'addStackItem', source: sc.id('Ape'), text: 'Ape does something.' });
    const item = sc.state.zones.stack[0]!;
    expect(sc.state.objects[item]).toMatchObject({ kind: 'ability', controller: 1, stack: { kind: 'manual', text: 'Ape does something.', confidence: 'none', complete: true } });
    fix(sc, 0, { op: 'removeStackItem', obj: item, to: 'graveyard' });
    expect(sc.state.zones.stack).toStrictEqual([]);
    fix(sc, 0, { op: 'addStackItem', source: null, text: 'A rule did something.' });
    expect(sc.state.objects[sc.state.zones.stack[0]!]!.stack!.source).toBeNull();
  });

  it('token creates n tokens for a player', () => {
    const sc = table();
    fix(sc, 0, { op: 'token', def: tokenDefOf(token('Imp', 1, 1)), controller: 2, n: 2, tapped: false });
    expect(Object.values(sc.state.objects).filter((o) => o.kind === 'token' && o.controller === 2)).toHaveLength(2);
  });

  it('life, commanderDamage and commanderCasts set numbers', () => {
    const sc = table();
    const chief = sc.card('Chief').key;
    fix(sc, 1, { op: 'life', seat: 1, set: 33 });
    expect(sc.state.players[1]!.life).toBe(33);
    expect(sc.state.events.filter((e) => e.e.k === 'life').map((e) => e.e)).toStrictEqual([{ k: 'life', seat: 1, delta: -7, cause: 'fix' }]);
    fix(sc, 1, { op: 'commanderDamage', seat: 2, card: chief, set: 14 });
    expect(sc.state.players[2]!.commanderDamage).toStrictEqual({ [chief]: 14 });
    fix(sc, 1, { op: 'commanderDamage', seat: 2, card: chief, set: 0 });
    expect(sc.state.players[2]!.commanderDamage).toStrictEqual({});
    fix(sc, 1, { op: 'commanderCasts', card: chief, set: 3 });
    expect(sc.card('Chief').castsFromCommand).toBe(3);
  });

  it('addMana adds unrestricted mana with no source', () => {
    const sc = table();
    fix(sc, 2, { op: 'addMana', seat: 0, mana: ['G', 'C'] });
    expect(sc.state.players[0]!.pool).toStrictEqual([
      { type: 'G', snow: false, source: null, restriction: null }, { type: 'C', snow: false, source: null, restriction: null },
    ]);
  });

  it('draw, mill and shuffle go through zones', () => {
    const sc = table();
    fix(sc, 2, { op: 'draw', seat: 1, n: 1 });
    expect(sc.find('TopOne').zone).toBe('hand');
    fix(sc, 2, { op: 'mill', seat: 0, n: 2 });
    expect(sc.find('TopZero').zone).toBe('graveyard');
    expect(sc.find('NextZero').zone).toBe('graveyard');
    const before = [...zoneList(sc.state, 'library', 1)];
    fix(sc, 2, { op: 'shuffle', seat: 1 });
    expect(zoneList(sc.state, 'library', 1)).not.toStrictEqual(before);
    expect(sc.state.events.at(-1)!.e.k).toBe('shuffle');
  });

  it('reveal shows your own hidden card to some seats or to all', () => {
    const sc = table();
    fix(sc, 0, { op: 'reveal', objs: [sc.id('Mine')], to: [2] });
    expect(sc.find('Mine').revealedTo).toStrictEqual([2]);
    fix(sc, 0, { op: 'reveal', objs: [sc.id('Mine')], to: [1] });
    expect(sc.find('Mine').revealedTo).toStrictEqual([1, 2]);
    fix(sc, 0, { op: 'reveal', objs: [sc.id('Mine'), sc.id('Ape')], to: 'all' });
    expect(sc.find('Mine').revealedTo).toBe('all');
  });

  it('look shows the top cards of your own library to you only', () => {
    const sc = table();
    fix(sc, 0, { op: 'look', seat: 0, n: 2 });
    expect(sc.find('TopZero').revealedTo).toStrictEqual([0]);
    expect(sc.find('NextZero').revealedTo).toStrictEqual([0]);
    expect(sc.find('ThirdZero').revealedTo).toStrictEqual([]);
    expect(sc.state.events.at(-1)).toMatchObject({ vis: [0], e: { k: 'reveal', to: [0] } });
  });

  it('setStep starts a step over, of another player\'s turn if asked; leaving combat ends it', () => {
    const sc = table();
    sc.state.turn.combat = { attackers: [], blockers: [], attackersDeclared: true, blockersDeclared: false, firstStrikeStep: false, dealtFirstStrike: [] };
    fix(sc, 0, { op: 'setStep', step: 'end', active: 2 });
    expect(sc.state.turn).toMatchObject({ step: 'end', active: 2, tbaDone: false, priority: null, combat: null, passes: [] });
    fix(sc, 0, { op: 'setStep', step: 'declareBlockers', active: null });
    expect(sc.state.turn.active).toBe(2);
  });

  it('setPriority gives or takes priority', () => {
    const sc = table();
    fix(sc, 0, { op: 'setPriority', seat: 2 });
    expect(sc.state.turn.priority).toBe(2);
    fix(sc, 0, { op: 'setPriority', seat: null });
    expect(sc.state.turn.priority).toBeNull();
  });

  it('reaskPrompt drops the waiting prompt and puts its task back a stage', () => {
    const sc = table();
    const p = makePrompt(sc.state, { seat: 1, title: 'choosing', body: { k: 'yesNo', text: 'Well?' }, default: { k: 'yesNo', yes: true } });
    sc.state.agenda.push({ ...task({ k: 'putTriggers', seats: [1] }), stage: 2 });
    sc.state.pending = { order: 'sequential', prompts: [p], answers: [null] };
    fix(sc, 0, { op: 'reaskPrompt' });
    expect(sc.state.pending).toBeNull();
    expect(sc.state.agenda).toStrictEqual([{ k: 'putTriggers', seats: [1], stage: 1, memo: {} }]);
  });

  it('endGame ends the game, a draw without winners (CR 104.4a)', () => {
    const sc = table();
    fix(sc, 1, { op: 'endGame', winners: [2, 0] });
    expect(sc.state).toMatchObject({ stage: 'over', result: { winners: [0, 2], draw: false } });
    const sc2 = table();
    fix(sc2, 1, { op: 'endGame', winners: [] });
    expect(sc2.state.result).toStrictEqual({ winners: [], draw: true });
  });
});

describe('applyFix: refusals', () => {
  it.each<[string, number, (sc: Scenario) => FixOp, string]>([
    ['a card in another hand', 0, (sc) => ({ op: 'move', obj: sc.id('Theirs'), to: 'graveyard', pos: 'top', controller: null, tapped: false }), 'You cannot see that card.'],
    ['a card in your own library', 0, (sc) => ({ op: 'move', obj: sc.id('TopZero'), to: 'hand', pos: 'top', controller: null, tapped: false }), 'You cannot see that card.'],
    ['an id that names nothing', 0, () => ({ op: 'tap', obj: 'onothing', tapped: true }), 'You cannot see that card.'],
    ['a face-down permanent of another player', 0, (sc) => { sc.find('Bat').status.faceDown = true; return { op: 'reveal', objs: [sc.id('Bat')], to: 'all' }; }, 'You cannot see that card.'],
    ['revealing a card shown to you that is not yours', 0, (sc) => { sc.find('Theirs').revealedTo = [0]; return { op: 'reveal', objs: [sc.id('Theirs')], to: 'all' }; }, 'You can only reveal your own cards.'],
    ["looking at another player's library", 0, () => ({ op: 'look', seat: 1, n: 1 }), 'You may only look at your own library.'],
    ['a seat that does not exist', 0, () => ({ op: 'life', seat: 3, set: 1 }), 'There is no such player.'],
    ['a zone that does not exist', 0, (sc) => ({ op: 'move', obj: sc.id('Ape'), to: 'ante' as never, pos: 'top', controller: null, tapped: false }), 'There is no such zone.'],
    ['tapping a card not on the battlefield', 0, (sc) => ({ op: 'tap', obj: sc.id('Dead'), tapped: true }), 'That is not a permanent on the battlefield.'],
    ['attaching a permanent to itself', 0, (sc) => ({ op: 'attach', obj: sc.id('Ape'), to: { obj: sc.id('Ape') } }), 'Nothing can be attached to itself.'],
    ['a blocker for a creature not attacking', 1, (sc) => ({ op: 'addBlocker', obj: sc.id('Bat'), blocking: sc.id('Ape') }), 'That creature is not attacking.'],
    ['a malformed token', 0, () => ({ op: 'token', def: { values: { name: 5 }, def: null } as never, controller: 0, n: 1, tapped: false }), 'That token is not well formed.'],
    ['a token with an unreadable ability', 0, () => ({ op: 'token', def: { ...tokenDefOf(token('Imp', 1, 1)), values: { ...tokenDefOf(token('Imp', 1, 1)).values, abilities: [7] } } as never, controller: 0, n: 1, tapped: false }), 'That token is not well formed.'],
    ['attacking a card in a graveyard', 0, (sc) => ({ op: 'addAttacker', obj: sc.id('Ape'), target: { obj: sc.id('Dead') } }), 'That is not a permanent on the battlefield.'],
    ['a token of no real color', 0, () => ({ op: 'token', def: { ...tokenDefOf(token('Imp', 1, 1)), values: { ...tokenDefOf(token('Imp', 1, 1)).values, colors: ['C'] } } as never, controller: 0, n: 1, tapped: false }), 'That token is not well formed.'],
    ['too many tokens', 0, () => ({ op: 'token', def: tokenDefOf(token('Imp', 1, 1)), controller: 0, n: 1000, tapped: false }), 'That is not a number of tokens.'],
    ['a non-commander card key', 0, (sc) => ({ op: 'commanderCasts', card: sc.card('Ape').key, set: 1 }), 'That is not a commander.'],
    ['nothing to re-ask', 0, () => ({ op: 'reaskPrompt' }), 'No question is waiting.'],
    ['an unknown op', 0, () => ({ op: 'explode' } as never), 'That is not a fix the engine knows.'],
  ])('refuses %s', (_label, seat, make, reason) => {
    const sc = table();
    const op = make(sc);
    const seq = sc.state.eventSeq;
    expect(applyFix(sc.state, sc.lib, seat, op)).toStrictEqual({ ok: false, reason, fix: null });
    // Nothing happened, not even the log line.
    expect(sc.state.eventSeq).toBe(seq);
  });

  it('refuses a fixer who is not at the table', () => {
    const sc = table();
    expect(applyFix(sc.state, sc.lib, -1, { op: 'life', seat: 0, set: 1 })).toMatchObject({ ok: false });
  });

  it('allows what the rules forbid: a second land, an opponent\'s permanent, a card in your own hand', () => {
    const sc = table();
    fix(sc, 1, { op: 'tap', obj: sc.id('Ape'), tapped: true });
    fix(sc, 0, { op: 'move', obj: sc.id('Mine'), to: 'battlefield', pos: 'top', controller: null, tapped: false });
    // Looking at another library is fine when everyone may see those cards anyway.
    sc.find('TopOne').revealedTo = 'all';
    fix(sc, 0, { op: 'look', seat: 1, n: 1 });
  });
});

describe('fixFor: "Do it anyway"', () => {
  it.each<[string, (sc: Scenario) => Action, ((sc: Scenario) => FixOp) | null]>([
    ['a refused cast is a move to the stack', (sc) => ({ t: 'cast', obj: sc.id('Mine'), face: 'front' }), (sc) => ({ op: 'move', obj: sc.id('Mine'), to: 'stack', pos: 'top', controller: 0, tapped: false })],
    ['a refused land is a move to the battlefield', (sc) => ({ t: 'playLand', obj: sc.id('Mine'), face: 'front' }), (sc) => ({ op: 'move', obj: sc.id('Mine'), to: 'battlefield', pos: 'top', controller: 0, tapped: false })],
    ['a refused activation is a manual stack item', (sc) => ({ t: 'activate', obj: sc.id('Grove'), ability: 0 }), (sc) => ({ op: 'addStackItem', source: sc.id('Grove'), text: '{T}: Add {G}.' })],
    ['a refused mana ability is the mana', (sc) => ({ t: 'manaAbility', obj: sc.id('Grove'), ability: 0, choice: null }), () => ({ op: 'addMana', seat: 0, mana: ['G'] })],
    ['a cast of a card you cannot see has none', (sc) => ({ t: 'cast', obj: sc.id('Theirs'), face: 'front' }), null],
    ['pass has none', () => ({ t: 'pass' }), null],
    ['cancel has none', () => ({ t: 'cancel' }), null],
  ])('%s', (_label, action, expected) => {
    const sc = table();
    const got = fixFor(sc.state, sc.lib, 0, action(sc));
    expect(got).toStrictEqual(expected ? expected(sc) : null);
    if (got) {
      expect(applyFix(sc.state, sc.lib, 0, got)).toStrictEqual({ ok: true });
      expectInvariants(sc.state, sc.lib);
    }
  });

  it('a two-color mana ability takes the chosen color', () => {
    const sc = scenario({ battlefield: [[land('Fork', ['R', 'G'])]] });
    expect(fixFor(sc.state, sc.lib, 0, { t: 'manaAbility', obj: sc.id('Fork'), ability: 0, choice: 1 })).toStrictEqual({ op: 'addMana', seat: 0, mana: ['G'] });
  });
});

