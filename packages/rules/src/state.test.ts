import { describe, expect, it } from 'vitest';
import { ask, makePrompt } from './agenda.js';
import { clone } from './clone.js';
import { emit } from './events.js';
import { keywordAbility } from './ir.js';
import {
  apnapOrder, attachmentsOf, cardOf, countersOn, defaultSettings, findObject, getObject, hasKeyword, hasSubtype, invariants,
  isCommander, isPermanent, isSummoningSick, libraryTop, livingSeats, makeObject, makeStackData, makeState, nextSeat, objectsIn,
  opponentsOf, permanentsOf, phaseOf, playerOf, stackTop, stamp, STEPS, task, zoneList, zoneOf,
  type Derived, type GameObject, type GameState,
} from './state.js';
import { seedFrom } from './rng.js';
import { artifact, basic, commander, creature, placed, scenario, token, type Scenario } from './testing/scenario.js';

const bear = creature('Bear', '{1}{G}', 2, 2);
const owl = creature('Owl', '{1}{U}', 1, 1, { keywords: ['flying'] });
const chief = commander('Chief', '{2}{G}', 3, 3);
const sword = artifact('Sword', '{2}', { subtypes: ['Equipment'] });

/** A mid-game table with something in every zone but the stack. */
function table(): Scenario {
  return scenario({
    players: 3,
    battlefield: [[bear, placed(sword, { attachedTo: 'Bear' }), basic('Forest')], [owl], [token('Sprite', 1, 1)]],
    hands: [[creature('Fox', '{R}', 1, 1)], [basic('Island')], []],
    libraries: [[basic('Forest', 'Top Forest'), creature('Elk', '{2}{G}', 3, 3)], [creature('Hawk', '{W}', 1, 1)], [creature('Wolf', '{G}', 2, 2)]],
    graveyards: [[creature('Rat', '{B}', 1, 1)], [], []],
    exile: [[], [creature('Imp', '{B}', 1, 1)], []],
    command: [[chief], [], []],
  });
}

/** The same table with a spell and an ability on the stack, placed by hand. */
function withStack(): Scenario {
  const sc = table();
  const s = sc.state;
  const fox = sc.find('Fox');
  zoneList(s, 'hand', 0).splice(0, 1);
  fox.zone = 'stack';
  fox.timestamp = stamp(s);
  fox.stack = makeStackData({ kind: 'spell', text: 'Fox', confidence: 'understood', castFrom: 'hand', complete: true });
  s.zones.stack.push(fox.id);
  const ability = makeObject({ id: 'oability001', kind: 'ability', owner: 1, zone: 'stack', timestamp: stamp(s) });
  ability.stack = makeStackData({ kind: 'triggered', text: 'When Owl hoots, nothing.', confidence: 'none', source: sc.id('Owl', { zone: 'battlefield' }) });
  s.objects[ability.id] = ability;
  s.zones.stack.push(ability.id);
  return sc;
}

describe('invariants: sound states', () => {
  it.each<[string, () => GameState]>([
    ['an empty new state', () => makeState(2, seedFrom([1]))],
    ['a four-player empty state', () => makeState(4, seedFrom([1]))],
    ['a mid-game scenario', () => table().state],
    ['a scenario with a stack', () => withStack().state],
    ['a start-of-game scenario', () => scenario({ players: 4, decks: [[chief, ...Array(20).fill(bear)], [owl], [], [bear]] }).state],
    ['a clone', () => clone(table().state)],
    ['a JSON round trip', () => JSON.parse(JSON.stringify(withStack().state)) as GameState],
  ])('%s', (_label, build) => {
    expect(invariants(build())).toStrictEqual([]);
  });

  it('accepts the library check when every def exists', () => {
    const sc = table();
    expect(invariants(sc.state, sc.lib)).toStrictEqual([]);
  });

  it('accepts a cast in progress: its object on the stack, not yet cast, and its sub-steps queued', () => {
    const sc = withStack();
    const s = sc.state;
    sc.find('Fox').stack!.complete = false;
    const checkpoint = clone(s);
    s.casting = { obj: sc.id('Fox'), seat: 0, checkpoint };
    s.agenda.push(task({ k: 'cast', obj: sc.id('Fox'), sub: 'finish' }), task({ k: 'pay', obj: sc.id('Fox'), seat: 0, cost: { parts: [] } }));
    expect(invariants(s, sc.lib)).toStrictEqual([]);
    // A payment alone is the costs module's own work, and no cast need be open for it.
    s.casting = null;
    s.agenda.shift();
    expect(invariants(s, sc.lib)).toStrictEqual([]);
  });

  it('accepts a waiting prompt, an event and combat', () => {
    const sc = table();
    const s = sc.state;
    ask(s, makePrompt(s, { seat: 1, title: 'choosing', body: { k: 'yesNo', text: 'Really?' }, default: { k: 'yesNo', yes: false } }), task({ k: 'endStep' }));
    emit(s, 'public', { k: 'step', step: 'main1', turn: 4, active: 0 });
    emit(s, [0], { k: 'draw', seat: 0, n: 1 });
    s.turn.combat = {
      attackers: [{ id: sc.id('Bear'), target: { player: 1 }, defender: 1, blockedBy: [sc.id('Owl', { zone: 'battlefield' })], blocked: true }],
      blockers: [{ id: sc.id('Owl', { zone: 'battlefield' }), blocking: [sc.id('Bear')] }],
      attackersDeclared: true, blockersDeclared: true, firstStrikeStep: false, dealtFirstStrike: [],
    };
    expect(invariants(s, sc.lib)).toStrictEqual([]);
  });
});

describe('invariants: each kind of breakage is reported', () => {
  type Break = (s: GameState, sc: Scenario) => void;
  const obj = (sc: Scenario, name: string): GameObject => sc.find(name);

  it.each<[string, Break, RegExp]>([
    // Each object in exactly one zone.
    ['an object listed in two zones', (s, sc) => { s.zones.exile.push(sc.id('Bear')); }, /is in two places: battlefield and exile/],
    ['an object listed twice in one zone', (s, sc) => { s.zones.battlefield.push(sc.id('Bear')); }, /in two places/],
    ['an object in no zone', (s, sc) => { s.zones.battlefield.splice(s.zones.battlefield.indexOf(sc.id('Bear')), 1); }, /is in no zone/],
    ['a zone listing a missing object', (s) => { s.zones.exile.push('onothing000'); }, /exile lists missing object onothing000/],
    ['an object whose zone field disagrees', (_s, sc) => { obj(sc, 'Bear').zone = 'exile'; }, /listed in battlefield but says zone exile/],
    ['a card in another player\'s hand', (s) => { zoneList(s, 'hand', 0).push(zoneList(s, 'hand', 1).pop()!); }, /owned by seat 1 is in hand\[0\]/],
    ['a per-player zone with too few lists', (s) => { s.zones.graveyard.pop(); }, /zones\.graveyard has 2 lists for 3 seats/],
    // Ids consistent.
    ['an object under the wrong key', (s, sc) => { obj(sc, 'Bear').id = 'oother00000'; void s; }, /objects\[.*\]\.id is oother00000/],
    ['a card under the wrong key', (s, sc) => { sc.card('Bear', 0).key = 'kother00000'; void s; }, /cards\[.*\]\.key is kother00000/],
    ['an object naming a missing card', (_s, sc) => { obj(sc, 'Bear').card = 'knothing000'; }, /names missing card knothing000/],
    ['a card pointing at another object', (_s, sc) => { sc.card('Bear', 0).obj = sc.id('Owl', { zone: 'battlefield' }); }, /does not represent it/],
    ['a card pointing at nothing while its object lives', (_s, sc) => { sc.card('Bear', 0).obj = null; }, /card .* points at null, but object/],
    ['a card and its object with different owners', (_s, sc) => { sc.card('Imp').owner = 0; }, /disagree about the owner/],
    ['a card object without a card', (_s, sc) => { obj(sc, 'Bear').card = null; }, /of kind card has card null/],
    ['a token without a definition', (_s, sc) => { obj(sc, 'Sprite').tokenDef = null; }, /of kind token lacks a tokenDef/],
    ['a card with a token definition', (_s, sc) => { obj(sc, 'Bear').tokenDef = obj(sc, 'Sprite').tokenDef; }, /of kind card has a tokenDef/],
    ['an unknown def, when the library is given', (_s, sc) => { sc.card('Bear', 0).def = '0/nothing'; }, /unknown def 0\/nothing/],
    ['two effects with one id', (s) => {
      const effect = { id: 'e1', layer: '7c' as const, timestamp: 0, source: null, controller: 0, affected: { locked: [] }, modify: { k: 'switchPT' as const }, cda: false, duration: 'untilEOT' as const, createdTurn: 1, origin: 'fix' as const };
      s.effects.push(effect, { ...effect });
    }, /two effects share the id e1/],
    // Stack.
    ['a stack object without stack data', (s) => { getObject(s, s.zones.stack[0]!).stack = null; }, /in stack lacks stack data/],
    ['stack data off the stack', (_s, sc) => { obj(sc, 'Bear').stack = makeStackData({ kind: 'spell', text: '', confidence: 'none' }); }, /in battlefield has stack data/],
    ['a stack out of order', (s) => { s.zones.stack.reverse(); }, /stack is out of order/],
    ['an ability off the stack', (s) => {
      const id = s.zones.stack.pop()!;
      getObject(s, id).zone = 'exile';
      getObject(s, id).stack = null;
      s.zones.exile.push(id);
    }, /ability .* is in exile, not on the stack/],
    ['a spell that is an ability object', (s) => { getObject(s, s.zones.stack[1]!).stack!.kind = 'spell'; }, /is a spell of kind ability/],
    ['a stack target out of range', (s) => { getObject(s, s.zones.stack[0]!).stack!.targets = [[{ player: 7 }]]; }, /targets seat 7 out of range/],
    ['a timestamp from the future', (s, sc) => { obj(sc, 'Bear').timestamp = s.nextTimestamp; }, /timestamp .* is not below nextTimestamp/],
    // Players in range.
    ['too few players', (s) => { s.seats = 1; }, /seats is 1, not 2\.\.4/],
    ['a players array of the wrong length', (s) => { s.players.pop(); }, /players has 2 entries for 3 seats/],
    ['a player in the wrong seat', (s) => { s.players[1]!.seat = 2; }, /players\[1\]\.seat is 2/],
    ['an owner out of range', (_s, sc) => { obj(sc, 'Imp').owner = 5; }, /owner 5 is out of range/],
    ['a controller out of range', (_s, sc) => { obj(sc, 'Bear').controller = -1; }, /controller -1 is out of range/],
    ['a controller other than the owner outside battlefield and stack', (_s, sc) => { obj(sc, 'Rat').controller = 2; }, /in graveyard has a controller other than its owner/],
    ['an active player out of range', (s) => { s.turn.active = 3; }, /turn\.active 3 is out of range/],
    ['priority out of range', (s) => { s.turn.priority = 9; }, /turn\.priority 9 is out of range/],
    ['priority with a player who is out', (s) => { s.players[0]!.status = 'lost'; s.players[0]!.lossReason = 'life'; }, /turn\.priority is with seat 0, who is out/],
    ['a pass by a seat out of range', (s) => { s.turn.passes = [0, 4]; }, /turn\.passes/],
    ['the same seat passing twice', (s) => { s.turn.passes = [1, 1]; }, /turn\.passes/],
    ['an unknown step', (s) => { (s.turn as { step: string }).step = 'lunch'; }, /turn\.step is lunch/],
    ['a status that disagrees with the loss reason', (s) => { s.players[2]!.lossReason = 'poison'; }, /status playing disagrees with lossReason/],
    ['fractional life', (s) => { s.players[1]!.life = 39.5; }, /life is not a whole number/],
    ['a negative count', (s) => { s.players[1]!.landsPlayed = -1; }, /negative or fractional count/],
    ['commander damage from an unknown card', (s) => { s.players[1]!.commanderDamage.knothing000 = 3; }, /commander damage from unknown card/],
    ['a revealed-to seat out of range', (_s, sc) => { obj(sc, 'Island').revealedTo = [0, 6]; }, /revealed to a seat out of range/],
    ['a prompt for a seat out of range', (s) => {
      ask(s, makePrompt(s, { seat: 8, title: '', body: { k: 'yesNo', text: '' }, default: { k: 'yesNo', yes: true } }), task({ k: 'endStep' }));
    }, /prompt .* is for seat 8 out of range/],
    ['a result naming a seat out of range', (s) => { s.stage = 'over'; s.result = { winners: [3], draw: false }; }, /result names a seat out of range/],
    // Battlefield-only state, counters, attachments, combat.
    ['a tapped card in hand', (_s, sc) => { obj(sc, 'Island').status.tapped = true; }, /is tapped in hand/],
    ['damage in a graveyard', (_s, sc) => { obj(sc, 'Rat').damage = 2; }, /has damage in graveyard/],
    ['negative damage', (_s, sc) => { obj(sc, 'Bear').damage = -1; }, /damage is -1/],
    ['a zero counter entry', (_s, sc) => { obj(sc, 'Bear').counters['+1/+1'] = 0; }, /has 0 \+1\/\+1 counters/],
    ['a fractional counter', (_s, sc) => { obj(sc, 'Bear').counters.charge = 1.5; }, /has 1\.5 charge counters/],
    ['attached to itself', (_s, sc) => { obj(sc, 'Sword').attachedTo = { obj: sc.id('Sword') }; }, /attached to itself/],
    ['attached to a missing object', (_s, sc) => { obj(sc, 'Sword').attachedTo = { obj: 'onothing000' }; }, /attachedTo names missing object/],
    ['attached to something off the battlefield', (_s, sc) => { obj(sc, 'Sword').attachedTo = { obj: sc.id('Rat') }; }, /attached to something off the battlefield/],
    ['attached to a seat out of range', (_s, sc) => { obj(sc, 'Sword').attachedTo = { player: 4 }; }, /attachedTo names seat 4 out of range/],
    ['an attacker that is not on the battlefield', (s, sc) => {
      s.turn.combat = { attackers: [{ id: sc.id('Rat'), target: { player: 1 }, defender: 1, blockedBy: [], blocked: false }], blockers: [], attackersDeclared: true, blockersDeclared: false, firstStrikeStep: false, dealtFirstStrike: [] };
    }, /combat lists .* not on the battlefield/],
    ['a blocker blocking a non-attacker', (s, sc) => {
      s.turn.combat = { attackers: [], blockers: [{ id: sc.id('Owl', { zone: 'battlefield' }), blocking: [sc.id('Bear')] }], attackersDeclared: true, blockersDeclared: true, firstStrikeStep: false, dealtFirstStrike: [] };
    }, /which is not attacking/],
    // Prompts, events, game.
    ['prompts with the wrong number of answers', (s) => {
      ask(s, makePrompt(s, { seat: 1, title: '', body: { k: 'yesNo', text: '' }, default: { k: 'yesNo', yes: true } }), task({ k: 'endStep' }));
      s.pending!.answers.push(null);
    }, /pending has 2 answers for 1 prompts/],
    ['prompts with no task to take the answers', (s) => {
      ask(s, makePrompt(s, { seat: 1, title: '', body: { k: 'yesNo', text: '' }, default: { k: 'yesNo', yes: true } }), task({ k: 'endStep' }));
      s.agenda = [];
    }, /no task on the agenda/],
    ['events out of order', (s) => { emit(s, 'public', { k: 'pass', seat: 0 }); emit(s, 'public', { k: 'pass', seat: 1 }); s.events.reverse(); }, /events are out of order/],
    ['an event beyond eventSeq', (s) => { emit(s, 'public', { k: 'pass', seat: 0 }); s.eventSeq = 0; }, /eventSeq 0 is not above the last event 0/],
    ['a trigger cursor beyond eventSeq', (s) => { s.triggerCursor = 5; }, /triggerCursor 5 is beyond eventSeq 0/],
    ['an event visible to a seat out of range', (s) => { emit(s, [5], { k: 'pass', seat: 0 }); }, /visible to a seat out of range/],
    ['a nested cast checkpoint', (s) => {
      const inner = clone(s);
      inner.casting = { obj: 'x', seat: 0, checkpoint: clone(s) };
      s.casting = { obj: 'x', seat: 0, checkpoint: inner };
    }, /casting\.checkpoint is nested/],
    // A cast in progress and its queued sub-steps go together (CR 601.2).
    ['a cast with none of its sub-steps queued', (s, sc) => {
      obj(sc, 'Fox').stack!.complete = false;
      s.casting = { obj: sc.id('Fox'), seat: 0, checkpoint: clone(s) };
    }, /casting names .*, but none of its sub-steps is queued/],
    ['a cast of something that is not on the stack', (s, sc) => {
      s.casting = { obj: sc.id('Bear'), seat: 0, checkpoint: clone(s) };
      s.agenda.push(task({ k: 'cast', obj: sc.id('Bear'), sub: 'modes' }));
    }, /casting names .*, which is not on the stack/],
    ['a cast of a spell that has already been cast', (s, sc) => {
      s.casting = { obj: sc.id('Fox'), seat: 0, checkpoint: clone(s) };
      s.agenda.push(task({ k: 'cast', obj: sc.id('Fox'), sub: 'finish' }));
    }, /casting names .*, which has already been cast/],
    ['a casting sub-step left behind by a cast that is over', (s, sc) => { s.agenda.push(task({ k: 'cast', obj: sc.id('Fox'), sub: 'finish' })); }, /a casting sub-step is queued for .*, which is not being cast/],
    ['a question of a cast that is over', (s, sc) => { s.agenda.push({ k: 'custom', module: 'casting', name: 'kicker', stage: 0, memo: { obj: sc.id('Fox') } }); }, /a casting sub-step is queued for .*, which is not being cast/],
    ['a result while still playing', (s) => { s.result = { winners: [0], draw: false }; }, /stage playing disagrees with result/],
    ['a fractional version', (s) => { s.v = 0.5; }, /v is 0\.5/],
    // JSON only.
    ['an undefined field', (_s, sc) => { (obj(sc, 'Bear') as { card: unknown }).card = undefined; }, /not plain JSON: .*card is undefined/],
    ['a Set in state', (s) => { (s.turn as { passes: unknown }).passes = new Set([0]); }, /not plain JSON: \$\.turn\.passes is a Set/],
    ['a Map in state', (s) => { (s as { objects: unknown }).objects = new Map(); }, /not plain JSON: \$\.objects is a Map/],
    ['NaN life', (s) => { s.players[0]!.life = Number.NaN; }, /not plain JSON: \$\.players\[0\]\.life is NaN/],
  ])('%s', (_label, breakIt, message) => {
    const sc = withStack();
    expect(invariants(sc.state, sc.lib)).toStrictEqual([]);
    breakIt(sc.state, sc);
    const found = invariants(sc.state, sc.lib);
    expect(found.join('\n')).toMatch(message);
  });
});

describe('accessors', () => {
  it('find objects and say where they are', () => {
    const sc = table();
    const s = sc.state;
    const b = sc.find('Bear', { zone: 'battlefield' });
    expect(findObject(s, b.id)).toBe(b);
    expect(getObject(s, b.id)).toBe(b);
    expect(findObject(s, 'onothing000')).toBeUndefined();
    expect(findObject(s, 'constructor')).toBeUndefined();
    expect(() => getObject(s, 'onothing000')).toThrow(/no object/);
    expect(zoneOf(s, b.id)).toStrictEqual({ zone: 'battlefield', seat: null });
    expect(zoneOf(s, sc.id('Fox'))).toStrictEqual({ zone: 'hand', seat: 0 });
    expect(zoneOf(s, sc.id('Imp'))).toStrictEqual({ zone: 'exile', seat: null });
    expect(zoneOf(s, 'onothing000')).toBeNull();
  });

  it('list zones, per seat or all together', () => {
    const sc = table();
    const s = sc.state;
    expect(objectsIn(s, 'battlefield')).toHaveLength(5);
    expect(objectsIn(s, 'hand', 0).map((o) => o.id)).toStrictEqual([sc.id('Fox')]);
    expect(objectsIn(s, 'hand')).toHaveLength(2);
    expect(objectsIn(s, 'library', 2)).toHaveLength(1);
    expect(() => zoneList(s, 'hand')).toThrow(/needs a seat/);
    expect(() => zoneList(s, 'hand', 3)).toThrow(/needs a seat/);
    expect(zoneList(s, 'battlefield')).toBe(s.zones.battlefield);
    expect(permanentsOf(s, 0).map((o) => sc.lib.defs[cardOf(s, o)!.def]!.name)).toStrictEqual(['Bear', 'Sword', 'Forest']);
    expect(permanentsOf(s, 2)).toHaveLength(1);
  });

  it('know the top of a library and of the stack', () => {
    const sc = withStack();
    const s = sc.state;
    expect(libraryTop(s, 0)).toBe(sc.find('Top Forest'));
    expect(libraryTop(scenario().state, 1)).toBeNull();
    expect(stackTop(s)?.kind).toBe('ability');
    expect(stackTop(table().state)).toBeNull();
  });

  it('know permanents, commanders, attachments and counters', () => {
    const sc = table();
    const s = sc.state;
    expect(isPermanent(sc.find('Bear', { zone: 'battlefield' }))).toBe(true);
    expect(isPermanent(sc.find('Fox'))).toBe(false);
    expect(isCommander(s, sc.find('Chief'))).toBe(true);
    expect(isCommander(s, sc.find('Fox'))).toBe(false);
    expect(isCommander(s, sc.find('Sprite'))).toBe(false);
    expect(cardOf(s, sc.find('Sprite'))).toBeNull();
    const b = sc.find('Bear', { zone: 'battlefield' });
    expect(attachmentsOf(s, { obj: b.id })).toStrictEqual([sc.find('Sword')]);
    expect(attachmentsOf(s, { player: 0 })).toStrictEqual([]);
    b.counters['+1/+1'] = 2;
    expect(countersOn(b, '+1/+1')).toBe(2);
    expect(countersOn(b, 'charge')).toBe(0);
    expect(countersOn(b, 'toString')).toBe(0);
  });

  it('go round the table in turn order, skipping players who are out', () => {
    const s = makeState(4, seedFrom([1]));
    s.turn.active = 2;
    expect(apnapOrder(s)).toStrictEqual([2, 3, 0, 1]);
    expect(apnapOrder(s, 0)).toStrictEqual([0, 1, 2, 3]);
    expect(nextSeat(s, 3)).toBe(0);
    expect(opponentsOf(s, 1)).toStrictEqual([2, 3, 0]);
    s.players[3]!.status = 'left';
    s.players[0]!.status = 'lost';
    expect(livingSeats(s)).toStrictEqual([1, 2]);
    expect(apnapOrder(s)).toStrictEqual([2, 1]);
    expect(nextSeat(s, 2)).toBe(1);
    expect(nextSeat(s, 1)).toBe(2);
    expect(opponentsOf(s, 1)).toStrictEqual([2]);
    s.players[2]!.status = 'lost';
    expect(nextSeat(s, 1)).toBe(1);
    expect(() => playerOf(s, 4)).toThrow(/no seat/);
    expect(playerOf(s, 1).seat).toBe(1);
  });

  // CR 302.6: sick unless controlled continuously since the controller's most recent turn began.
  it.each<[string, number, number, boolean]>([
    ['placed by a scenario (always controlled)', -1, 5, false],
    ['entered on an earlier turn', 3, 5, false],
    ['entered during the controller\'s current turn', 5, 5, true],
    ['entered on an opponent\'s turn after the controller\'s last one', 6, 5, true],
    ['the controller has had no turn yet', 0, 0, true],
  ])('summoning sickness: %s', (_label, controlSinceTurn, lastTurn, sick) => {
    const sc = table();
    const b = sc.find('Bear', { zone: 'battlefield' });
    b.controlSinceTurn = controlSinceTurn;
    sc.state.players[0]!.lastTurn = lastTurn;
    expect(isSummoningSick(sc.state, b)).toBe(sick);
  });

  it('answer questions about derived characteristics', () => {
    const d = { keywords: ['flying'], subtypes: ['Bird', 'Time Lord'] } as unknown as Derived;
    expect(hasKeyword(d, 'flying')).toBe(true);
    expect(hasKeyword(d, 'reach')).toBe(false);
    expect(hasSubtype(d, 'bird')).toBe(true);
    expect(hasSubtype(d, 'time lord')).toBe(true);
    expect(hasSubtype(d, 'Lord')).toBe(false);
    expect(keywordAbility('flying').kw).toBe('flying');
  });

  it('put every step in a phase (CR 500.1)', () => {
    expect(STEPS.map(phaseOf)).toStrictEqual([
      'beginning', 'beginning', 'beginning', 'main1', 'combat', 'combat', 'combat', 'combat', 'combat', 'combat', 'main2', 'ending', 'ending',
    ]);
  });

  it('hand out rising timestamps', () => {
    const s = makeState(2, seedFrom([1]));
    const a = stamp(s);
    const b = stamp(s);
    expect(b).toBe(a + 1);
    expect(s.nextTimestamp).toBe(b + 1);
  });

  it('set the Commander defaults by player count (CR 903.7, 103.5c, 103.8a)', () => {
    expect(defaultSettings(2)).toMatchObject({ startingLife: 40, freeFirstMulligan: false, skipFirstDraw: true, commanderDamageLoss: 21 });
    expect(defaultSettings(4)).toMatchObject({ freeFirstMulligan: true, skipFirstDraw: false });
  });
});
