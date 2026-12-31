// Copies of spells, storm and token copies with exceptions (copies.ts, effects/copies.ts,
// copyKeywords.ts; CR 707.2, 707.9, 707.10, 702.40, 111.12), from invented card text to the table:
// each wording is written as rules text, compiled, and played through engine.apply.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import { describe as logLine } from './log.js';
import type { Prompt } from './prompts.js';
import type { GameObject, GameState, Seat } from './state.js';
import { aimAt, both, playTable, say, spellOf, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { basic, expectInvariants, sorcery, type CardSpec } from './testing/scenario.js';
import type { TargetReq } from './ir.js';
import { viewFor } from './view.js';

/** A written card every ability of which the engine carries out by itself. */
const vanilla = (name: string, type = 'Creature — Beast', cost = '{1}{G}', pt = '2/2'): CardSpec => written(name, type, cost, '', { pt });
const jab = (name = 'Test Jab'): CardSpec => readCard(name, 'Instant', '{R}', name + ' deals 1 damage to any target.');
const sip = (name = 'Test Sip'): CardSpec => readCard(name, 'Instant', '{U}', 'Draw a card.');
const deck = (n = 12, tag = ''): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + tag + i));
const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const NEW_TARGETS = 'choosing new targets for a copy';
/** Answers the question about a copy's targets, and no other targets question. */
const retarget = (...groups: (string | Seat)[][]): Chooser => (p, t) => (p.title === NEW_TARGETS ? aimAt(...groups)(p, t) : undefined);
/** Aims the spell being cast, not a copy. */
const aim = (...groups: (string | Seat)[][]): Chooser => (p, t) => (p.title === NEW_TARGETS ? undefined : aimAt(...groups)(p, t));
const copiesOnStack = (s: GameState): GameObject[] => s.zones.stack.map((id) => s.objects[id] as GameObject).filter((o) => o.kind === 'spellCopy');
/** Answers and passes until done says so. */
const playUntil = (t: PlayTable, done: (s: GameState) => boolean, choose: Chooser = () => undefined): GameEvent[] => {
  const events: GameEvent[] = [];
  for (let i = 0; i < 200; i++) {
    const state = t.sc.state;
    if (done(state)) return events;
    if (state.pending) {
      const seat = waitingOn(state)[0]?.seat as Seat;
      const fallback = defaultAnswer(state, t.sc.lib, seat);
      if (!fallback || fallback.t !== 'answer') throw new Error('no default');
      const prompt = state.pending.prompts.find((p) => p.id === fallback.prompt) as Prompt;
      t.asked.push(prompt);
      events.push(...t.d.act(seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? fallback.answer }).events);
      continue;
    }
    if (state.turn.priority === null) throw new Error('nobody has priority');
    events.push(...t.d.pass(state.turn.priority).events);
  }
  throw new Error('playUntil: did not get there');
};
const lines = (t: PlayTable, events: readonly GameEvent[]): string[] =>
  events.map((ev) => logLine(t.sc.state, t.sc.lib, ev, ['P0', 'P1', 'P2']) ?? '').filter((l) => l !== '');

describe('"Copy target instant or sorcery spell. You may choose new targets for the copy." (CR 707.10, 707.10c)', () => {
  const echo = readCard('Test Echo', 'Instant', '{R}{R}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');

  it('the copy is put on the stack above the spell, is shown as a copy, and is not cast', () => {
    const t = playTable({ hands: [[jab(), echo], []], libraries: [deck(), deck(12, 'b')] });
    const original = t.put(0, 'Test Jab', aimAt([1]));
    t.put(0, 'Test Echo', aimAt(['Test Jab']));
    const events = playUntil(t, (s) => copiesOnStack(s).length === 1 && !s.pending, retarget([0]));
    const [copy] = copiesOnStack(t.sc.state) as [GameObject];
    expectInvariants(t.sc.state, t.sc.lib);
    // On top of the spell it copies, controlled by the player who copied it, with the target chosen for it.
    expect(t.sc.state.zones.stack).toStrictEqual([original, copy.id]);
    expect(copy.controller).toBe(0);
    expect(copy.stack?.targets).toStrictEqual([[{ player: 0 }]]);
    expect(t.sc.state.objects[original]?.stack?.targets).toStrictEqual([[{ player: 1 }]]);
    // CR 707.10: created on the stack, not cast.
    expect(kinds(events, 'cast')).toHaveLength(0);
    expect(kinds(events, 'created')).toMatchObject([{ obj: copy.id, zone: 'stack', controller: 0 }]);
    expect(lines(t, events).some((l) => /copies Test Jab/.test(l))).toBe(true);
    // Every viewer is shown a copy with the name of what it copies.
    for (const v of [0, 1, null] as (Seat | null)[]) {
      const item = viewFor(t.sc.state, t.sc.lib, v).stack.find((x) => x.id === copy.id);
      expect(item).toMatchObject({ copy: true, kind: 'spell', source: { name: 'Test Jab' } });
    }
    expect(viewFor(t.sc.state, t.sc.lib, 1).stack.find((x) => x.id === original)?.copy).toBeUndefined();
    t.settle();
    // The copy dealt its damage to its own target and the original to its own; the copy is no card anywhere (CR 707.10a).
    expect([t.life(0), t.life(1)]).toStrictEqual([39, 39]);
    expect(t.sc.state.objects[copy.id]).toBeUndefined();
    expect(t.sc.state.zones.graveyard[0]?.map((id) => t.names([id])[0]).sort()).toStrictEqual(['Test Echo', 'Test Jab']);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('the targets are kept when the default is taken', () => {
    const t = playTable({ hands: [[jab(), echo], []], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Jab', aimAt([1]));
    t.cast(0, 'Test Echo', aim(['Test Jab']));
    expect(t.asked.some((p) => p.title === NEW_TARGETS)).toBe(true);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });

  it("an opponent's spell is copied for the player who copies it", () => {
    const t = playTable({ hands: [[echo], [jab()]], libraries: [deck(), deck(12, 'b')] });
    t.d.pass(0);
    t.put(1, 'Test Jab', aimAt([0]));
    t.d.pass(1);
    t.cast(0, 'Test Echo', both(retarget([1]), aim(['Test Jab'])));
    expect([t.life(0), t.life(1)]).toStrictEqual([39, 39]);
  });

  it('a copy that is countered ceases to exist (CR 707.10a)', () => {
    const no = readCard('Test No', 'Instant', '{U}{U}', 'Counter target spell.');
    const t = playTable({ hands: [[jab(), echo], [no]], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Jab', aimAt([1]));
    t.put(0, 'Test Echo', aimAt(['Test Jab']));
    playUntil(t, (s) => copiesOnStack(s).length === 1 && !s.pending && s.turn.priority === 1);
    const [copy] = copiesOnStack(t.sc.state) as [GameObject];
    t.cast(1, 'Test No', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: copy.id }]] } : undefined));
    expect(t.sc.state.objects[copy.id]).toBeUndefined();
    expect(t.life(1)).toBe(39);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('the copy has the X of the spell it copies (CR 707.10)', () => {
    const blast = readCard('Test Blast', 'Sorcery', '{X}{R}', 'Test Blast deals X damage to any target.');
    const t = playTable({ hands: [[blast, echo], []], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Blast', both(aimAt([1]), (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined)));
    t.cast(0, 'Test Echo', aim(['Test Blast']));
    expect(t.life(1)).toBe(34);
  });

  it('the copy has the mode chosen for the spell (CR 707.10)', () => {
    const fork = readCard('Test Fork', 'Instant', '{1}{R}', 'Choose one —\n• Test Fork deals 2 damage to any target.\n• You gain 5 life.');
    const t = playTable({ hands: [[fork, echo], []], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Fork', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    t.cast(0, 'Test Echo', aim(['Test Fork']));
    expect(t.asked.some((p) => p.body.k === 'modes')).toBe(false);
    expect(t.life(0)).toBe(50);
  });
});

describe('"Whenever you cast an instant or sorcery spell, copy that spell." (CR 707.10)', () => {
  const twin = readCard('Test Twincaster', 'Creature — Wizard', '{2}{U}', 'Whenever you cast an instant or sorcery spell, copy that spell. You may choose new targets for the copy.', '1/3');
  const watcher = readCard('Test Watcher', 'Creature — Bird', '{1}{W}', 'Whenever a player casts a spell, you gain 1 life.', '1/1');

  it('the copy resolves first; a "whenever a player casts" trigger sees one spell, not two (CR 707.10)', () => {
    const t = playTable({ hands: [[jab()], []], battlefield: [[twin], [watcher]], libraries: [deck(), deck(12, 'b')] });
    const events = t.cast(0, 'Test Jab', both(retarget([1]), aim([1])));
    expect(t.life(1)).toBe(40 - 2 + 1);
    expect(kinds(events, 'cast')).toHaveLength(1);
  });

  it('a copy of a permanent spell becomes a token as it resolves (CR 707.10f, 111.12)', () => {
    const mirror = readCard('Test Mirrorer', 'Enchantment', '{2}{G}', 'Whenever you cast a creature spell, copy that spell.');
    const elk = written('Test Elk', 'Creature — Elk', '{2}{G}', 'Vigilance', { pt: '3/3' });
    const t = playTable({ hands: [[elk], []], battlefield: [[mirror], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Elk');
    const elks = Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && chars(t.sc.state, t.sc.lib, o.id)?.name === 'Test Elk');
    expect(elks.map((o) => o.kind).sort()).toStrictEqual(['card', 'token']);
    const token = elks.find((o) => o.kind === 'token') as GameObject;
    const c = chars(t.sc.state, t.sc.lib, token.id);
    expect([c?.power, c?.toughness, c?.keywords.includes('vigilance'), c?.subtypes]).toStrictEqual([3, 3, true, ['Elk']]);
    expect(token.controller).toBe(0);
    // No spell copy is left anywhere.
    expect(Object.values(t.sc.state.objects).some((o) => o.kind === 'spellCopy')).toBe(false);
    expectInvariants(t.sc.state, t.sc.lib);
  });
});

describe('Storm (CR 702.40)', () => {
  const gale = readCard('Test Gale', 'Sorcery', '{1}{R}', 'Test Gale deals 1 damage to any target.\nStorm (When you cast this spell, copy it for each spell cast before it this turn. You may choose new targets for the copies.)');

  it('copies the spell once for each spell cast before it this turn, by any player', () => {
    const t = playTable({ hands: [[sip('Test Sip A'), gale], [sip('Test Sip B')]], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Sip A');
    t.d.pass(0);
    t.cast(1, 'Test Sip B');
    playUntil(t, (s) => s.turn.priority === 0 && !s.pending);
    const events = t.cast(0, 'Test Gale', both(retarget([1]), aim([1])));
    expect(t.life(1)).toBe(37);
    expect(kinds(events, 'created').filter((e) => 'zone' in e && e.zone === 'stack')).toHaveLength(2);
    expect(t.asked.filter((p) => p.title === NEW_TARGETS)).toHaveLength(2);
  });

  it('makes no copy when it is the first spell of the turn', () => {
    const t = playTable({ hands: [[gale], []], libraries: [deck(), deck(12, 'b')] });
    const events = t.cast(0, 'Test Gale', aim([1]));
    expect(t.life(1)).toBe(39);
    expect(kinds(events, 'created')).toHaveLength(0);
  });

  it('copies are not cast: a second storm spell counts the spells, not the copies (CR 707.10, 702.40a)', () => {
    const t = playTable({ hands: [[sip(), gale, readCard('Test Squall', 'Sorcery', '{U}', 'Storm\nYou gain 1 life.')], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Sip');
    t.cast(0, 'Test Gale', both(retarget([1]), aim([1])));
    expect(t.life(1)).toBe(38);
    // Two spells were cast before it (the copy of Test Gale is none): the spell and two copies.
    t.cast(0, 'Test Squall');
    expect(t.life(0)).toBe(43);
  });

  it('the count is of the moment the spell was cast: a spell cast in response adds nothing (CR 702.40a)', () => {
    const t = playTable({ hands: [[sip('Test Sip A'), sip('Test Sip B'), gale], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Sip A');
    t.put(0, 'Test Gale', aimAt([1]));
    // The storm trigger is on the stack; another spell is cast before it resolves.
    playUntil(t, (s) => s.zones.stack.length === 2 && s.turn.priority === 0 && !s.pending);
    t.cast(0, 'Test Sip B');
    t.settle(retarget([1]));
    expect(t.life(1)).toBe(38);
  });
});

describe('"When you cast this spell, copy it twice."', () => {
  it('two copies, with no question about targets when the text gives none', () => {
    const t = playTable({ hands: [[readCard('Test Tripler', 'Sorcery', '{2}{R}', 'When you cast this spell, copy it twice.\nTest Tripler deals 1 damage to any target.')], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Tripler', aim([1]));
    expect(t.life(1)).toBe(37);
    expect(t.asked.some((p) => p.title === NEW_TARGETS)).toBe(false);
  });
});

describe('new targets for a copy whose target is gone (CR 707.10c)', () => {
  const echo = readCard('Test Echo', 'Instant', '{U}{U}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');
  const mite = vanilla('Test Mite', 'Creature — Insect', '{G}', '1/1');
  const table = (): PlayTable => {
    const t = playTable({ hands: [[jab('Test Jab A'), jab('Test Jab B'), echo], []], battlefield: [[], [mite]], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Jab A', aimAt(['Test Mite']));
    t.put(0, 'Test Echo', aimAt(['Test Jab A']));
    t.put(0, 'Test Jab B', aimAt(['Test Mite']));
    // Test Jab B resolves: the creature the first spell aims at is dead when the copy is made.
    playUntil(t, (s) => s.zones.stack.length === 2 && !s.pending);
    expect(t.sc.find('Test Mite').zone).toBe('graveyard');
    return t;
  };

  it('the player may aim the copy at something legal; the target it has is offered as one that may stay', () => {
    const t = table();
    const jabB = Object.values(t.sc.state.objects).flatMap((o) => (o.stack ? o.stack.targets : []));
    t.settle(retarget([1]));
    const asked = t.asked.find((p) => p.title === NEW_TARGETS);
    expect(asked?.body.k === 'targets' && asked.body.now).toStrictEqual([jabB.find((l) => l.length === 1 && 'obj' in l[0]! && !t.sc.state.objects[l[0].obj])]);
    expect(t.life(1)).toBe(39);
  });

  it('or keeps it: the copy then does nothing (CR 115.7d, 608.2b)', () => {
    const t = table();
    t.settle();
    expect(t.asked.some((p) => p.title === NEW_TARGETS)).toBe(true);
    expect(t.life(1)).toBe(40);
    expect(Object.values(t.sc.state.objects).some((o) => o.kind === 'spellCopy')).toBe(false);
  });
});

describe('new targets for a copy when "another target" leaves no full choice (CR 707.10c, 115.3)', () => {
  const echo = readCard('Test Echo', 'Instant', '{U}{U}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');
  const mineReq: TargetReq = { what: 'object', filter: { types: ['creature'], controller: 'you' }, min: 1, max: 1, text: 'target creature you control' };
  const anotherReq: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, apart: true, text: 'another target creature' };
  const brawl = sorcery('Test Brawl', '{1}', { abilities: [spellOf('Target creature you control fights another target creature.', [{ op: 'fight', a: { t: 'target', i: 0, req: mineReq }, b: { t: 'target', i: 1, req: anotherReq } }])] });

  it('the copy keeps its targets and nobody is asked a question without an answer', () => {
    const t = playTable({ hands: [[brawl, echo, jab('Test Jab B')], []], battlefield: [[vanilla('Test Bear')], [vanilla('Test Mite', 'Creature — Insect', '{G}', '1/1')]], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Brawl', aimAt(['Test Bear'], ['Test Mite']));
    t.put(0, 'Test Echo', aimAt(['Test Brawl']));
    t.put(0, 'Test Jab B', aimAt(['Test Mite']));
    // Test Jab B resolves: one creature is left, which cannot be both targets of the copy.
    playUntil(t, (s) => s.zones.stack.length === 2 && !s.pending);
    expect(t.sc.find('Test Mite').zone).toBe('graveyard');
    t.settle(say(true));
    expect(t.asked.some((p) => p.title === NEW_TARGETS || p.title === 'deciding about the targets of a copy')).toBe(false);
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    expect(t.sc.find('Test Bear')).toMatchObject({ zone: 'battlefield', damage: 0 });
  });
});

describe('"that player may pay {2}. If the player does, they may copy this spell and may choose a new target for that copy. Otherwise, ..." (CR 707.10, 118.12)', () => {
  const dare = readCard('Test Dare', 'Sorcery', '{1}{R}', 'Test Dare deals 2 damage to target player. Then that player may pay {2}. If the player does, they may copy this spell and may choose a new target for that copy. Otherwise, Test Dare deals 2 damage to that player.');
  const pays = (seat: Seat): Chooser => (p) => (p.body.k === 'pay' && p.seat === seat ? { k: 'pay', plan: p.body.plan } : undefined);
  const yes = (seat: Seat): Chooser => (p) => (p.body.k === 'yesNo' && p.seat === seat ? { k: 'yesNo', yes: true } : undefined);

  it('the player who pays makes the copy, controls it and aims it; whoever does not pay takes the damage', () => {
    const t = playTable({ hands: [[dare], []], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Dare', aimAt([1]));
    playUntil(t, (s) => copiesOnStack(s).length === 1 && !s.pending, both(pays(1), yes(1), retarget([0])));
    const [copy] = copiesOnStack(t.sc.state) as [GameObject];
    expect(copy.controller).toBe(1);
    expect(copy.stack?.targets).toStrictEqual([[{ player: 0 }]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
    // The copy resolves: its target is asked in turn, does not pay, and takes the damage twice.
    t.settle();
    expect([t.life(0), t.life(1)]).toStrictEqual([36, 38]);
  });

  it('paying without copying is allowed; not paying costs 2 more', () => {
    const t = playTable({ hands: [[dare], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Dare', both(aimAt([1]), pays(1), (p) => (p.body.k === 'yesNo' && p.seat === 1 ? { k: 'yesNo', yes: p.title !== 'deciding whether to copy a spell' } : undefined)));
    expect(t.asked.map((p) => p.title)).toContain('deciding whether to copy a spell');
    expect(t.life(1)).toBe(38);
    expect(Object.values(t.sc.state.objects).some((o) => o.kind === 'spellCopy')).toBe(false);
    const u = playTable({ hands: [[dare], []], libraries: [deck(), deck(12, 'b')] });
    u.cast(0, 'Test Dare', aimAt([1]));
    expect(u.life(1)).toBe(36);
  });
});

describe('a token that is a copy, with exceptions (CR 707.9, 707.2)', () => {
  const queen = written('Test Queen', 'Legendary Creature — Elf Noble', '{2}{G}{G}', 'Vigilance\nWhenever Test Queen attacks, you gain 1 life.', { pt: '4/4' });
  const tokens = (t: PlayTable): GameObject[] => Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && o.kind === 'token');
  const of = (t: PlayTable, o: GameObject) => chars(t.sc.state, t.sc.lib, o.id);
  const card = (t: PlayTable, name: string): GameObject => {
    const found = Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && o.kind === 'card' && of(t, o).name === name);
    expect(found, name).toHaveLength(1);
    return found[0] as GameObject;
  };

  it('"except it isn\'t legendary": both stay (CR 704.5j does not apply)', () => {
    const t = playTable({ hands: [[readCard('Test Understudy', 'Sorcery', '{2}{U}', "Create a token that's a copy of target creature, except it isn't legendary.")], []], battlefield: [[queen], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Understudy', aimAt(['Test Queen']));
    const [token] = tokens(t) as [GameObject];
    const d = of(t, token);
    expect([d.name, d.supertypes, d.power, d.toughness, d.subtypes, d.keywords.includes('vigilance')]).toStrictEqual(['Test Queen', [], 4, 4, ['Elf', 'Noble'], true]);
    expect(d.abilities.some((a) => a.ir.kind === 'triggered')).toBe(true);
    expect(of(t, card(t, 'Test Queen')).supertypes).toStrictEqual(['legendary']);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('a plain copy of a legendary creature is legendary, and one of the two goes (CR 704.5j)', () => {
    const t = playTable({ hands: [[readCard('Test Double', 'Sorcery', '{2}{U}', "Create a token that's a copy of target creature.")], []], battlefield: [[queen], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Double', aimAt(['Test Queen']));
    const named = Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && of(t, o).name === 'Test Queen');
    expect(named).toHaveLength(1);
  });

  it('"except it\'s a 1/1": the exception is part of what a copy of the token copies (CR 707.9b)', () => {
    const t = playTable({
      hands: [[readCard('Test Miniature', 'Sorcery', '{1}{U}', "Create a token that's a copy of target creature you control, except it's a 1/1."), readCard('Test Double', 'Sorcery', '{2}{U}', "Create a token that's a copy of target creature.")], []],
      battlefield: [[vanilla('Test Ox', 'Creature — Ox', '{3}{G}', '4/4')], []], libraries: [deck(), deck(12, 'b')],
    });
    t.cast(0, 'Test Miniature', aimAt(['Test Ox']));
    const [small] = tokens(t) as [GameObject];
    expect([of(t, small).power, of(t, small).toughness, of(t, small).name]).toStrictEqual([1, 1, 'Test Ox']);
    t.cast(0, 'Test Double', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: small.id }]] } : undefined));
    expect(tokens(t).map((o) => [of(t, o).power, of(t, o).toughness])).toStrictEqual([[1, 1], [1, 1]]);
    expect(of(t, card(t, 'Test Ox')).power).toBe(4);
  });

  it('"except it has haste and it\'s an artifact in addition to its other types"', () => {
    const t = playTable({ hands: [[readCard('Test Automaton', 'Sorcery', '{3}{R}', "Create a token that's a copy of target creature, except it has haste and it's an artifact in addition to its other types.")], []], battlefield: [[vanilla('Test Ox', 'Creature — Ox', '{3}{G}', '4/4')], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Automaton', aimAt(['Test Ox']));
    const [token] = tokens(t) as [GameObject];
    expect([[...of(t, token).types].sort(), of(t, token).keywords.includes('haste'), of(t, token).subtypes]).toStrictEqual([['artifact', 'creature'], true, ['Ox']]);
    expect(of(t, card(t, 'Test Ox')).keywords.includes('haste')).toBe(false);
  });

  it('"create a token copy of that creature, except it\'s a Spirit in addition to its other types": of the creature as it last was', () => {
    const shrine = readCard('Test Shrine', 'Enchantment', '{2}{W}', "Whenever a nontoken creature you control dies, create a token copy of that creature, except it's a spirit in addition to its other types.");
    const t = playTable({ hands: [[jab()], []], battlefield: [[shrine, vanilla('Test Mite', 'Creature — Insect', '{G}', '1/1')], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Jab', aimAt(['Test Mite']));
    const [token] = tokens(t) as [GameObject];
    expect([of(t, token).name, of(t, token).subtypes, of(t, token).power]).toStrictEqual(['Test Mite', ['Insect', 'Spirit'], 1]);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('"When you cast this spell, create three tokens that are copies of this creature except they are not legendary": copies of the spell on the stack (CR 707.2)', () => {
    const coven = readCard('Test Coven', 'Legendary Creature — Human Warlock', '{3}{B}{B}', 'When you cast this spell, create three tokens that are copies of this creature except they are not legendary.\nMenace', '3/2');
    const t = playTable({ hands: [[coven], []], libraries: [deck(), deck(12, 'b')] });
    t.put(0, 'Test Coven');
    playUntil(t, (s) => s.zones.stack.length === 1 && !s.pending && tokens(t).length > 0);
    expect(tokens(t).map((o) => [of(t, o).name, of(t, o).supertypes, of(t, o).power, of(t, o).toughness, of(t, o).keywords.includes('menace')]))
      .toStrictEqual([1, 2, 3].map(() => ['Test Coven', [], 3, 2, true]));
    t.settle();
    // The card itself resolves and is legendary; the tokens made no copies of their own (they were not cast).
    expect(tokens(t)).toHaveLength(3);
    expect(of(t, card(t, 'Test Coven')).supertypes).toStrictEqual(['legendary']);
    expectInvariants(t.sc.state, t.sc.lib);
  });
});

describe('the copy of a spell with an exception (CR 707.9)', () => {
  const chief = () => written('Test Chief', 'Legendary Creature — Elf', '{G}', 'Trample', { pt: '3/3' });
  const board = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.types.includes('creature')).map((d) => [d.name, d.supertypes.includes('legendary'), d.power, [...d.subtypes].sort().join(' '), [...d.colors].join('')]);
  it('is no legend, so both stay', () => {
    const t = playTable({ hands: [[chief()], []], battlefield: [[readCard('Test Mirror', 'Artifact', '{3}', "Whenever you cast a creature spell, you may copy it, except the copy isn't legendary. Do this only once each turn. (The copy becomes a token.)")], []] });
    t.cast(0, 'Test Chief', say(true));
    expect(board(t)).toStrictEqual([['Test Chief', false, 3, 'Elf', 'G'], ['Test Chief', true, 3, 'Elf', 'G']]);
  });
  it('has another size, type or color, which its own copies have too (CR 707.3)', () => {
    const t = playTable({ hands: [[vanilla('Test Hog')], []], battlefield: [[readCard('Test Pool', 'Enchantment', '{3}', 'Whenever you cast an artifact or creature spell, copy it, except the copy is a 1/1 Fish creature in addition to its other types.')], []] });
    t.cast(0, 'Test Hog');
    expect(board(t)).toStrictEqual([['Test Hog', false, 1, 'Beast Fish', 'G'], ['Test Hog', false, 2, 'Beast', 'G']]);
  });
  it('is red whatever the spell is', () => {
    const t = playTable({ battlefield: [[readCard('Test Prism', 'Artifact', '{3}', 'Whenever you cast an instant spell, copy it, except the copy is red. You may choose new targets for the copy.')], []], hands: [[sip()], []], libraries: [deck(), []] });
    t.put(0, 'Test Sip');
    playUntil(t, (s) => copiesOnStack(s).length === 1 && !s.pending);
    expect(t.sc.state.zones.stack.map((id) => chars(t.sc.state, t.sc.lib, id).colors)).toStrictEqual([['U'], ['R']]);
  });
  it.each(["Whenever you cast a creature spell, copy it, except the copy has that name.", "Whenever you cast a creature spell, copy it, except the copy isn't blue.", "Copy it, except."])('is left by hand when the exception is not known: %s', (text) => {
    expect(written('Test Odd', 'Enchantment', '{1}', text).extra.every((a) => a.conf === 'understood')).toBe(false);
  });
});
