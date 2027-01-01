// Morph, megamorph and disguise (CR 702.37, 702.168, 708), read from invented card text and played.
// Who may know which card is face down is scanned after every action: in every view, in the events
// each viewer is sent and in the public log.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameEvent } from './events.js';
import { legalActions } from './index.js';
import { describe as logLine } from './log.js';
import type { GameState, Seat } from './state.js';
import { aimAt, countersOf, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const way = (re: RegExp): Chooser => (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);
const down = way(/face down/);
const up = way(/mana cost/);
const lurker = readCard('Test Lurker', 'Creature — Beast', '{4}{G}', 'Trample\nMorph {1}{G}\nWhen Test Lurker is turned face up, draw a card.', '5/4');
const giant = readCard('Test Giant', 'Creature — Giant', '{5}{G}', 'Megamorph {2}{G}', '4/4');
const spy = readCard('Test Spy', 'Creature — Human Detective', '{3}{U}', 'Flying\nDisguise {U}', '3/2');
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 2 damage to target creature.');

/** Whether anything seat (null: a spectator) was sent or shown since names the card. */
function watch(t: PlayTable, name: string): (seat: Seat | null) => boolean {
  const frames: { state: GameState; events: GameEvent[] }[] = [];
  const act = t.d.act;
  t.d.act = (seat, action) => { const r = act(seat, action); frames.push({ state: r.state, events: r.events }); return r; };
  return (seat) => frames.some(({ state, events }) => JSON.stringify(viewFor(state, t.sc.lib, seat)).includes(name)
    || JSON.stringify(eventsFor(state, t.sc.lib, seat, events)).includes(name)
    || (seat === null && events.some((e) => (logLine(state, t.sc.lib, e, ['P0', 'P1', 'P2']) ?? '').includes(name))));
}
const turnUpOf = (t: PlayTable, seat: Seat, id: string) => legalActions(t.sc.state, t.sc.lib, seat).filter((h) => h.action.t === 'activate' && h.obj === id && /^Turn it face up/.test(h.label));
const values = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.name, d.types, d.colors, d.manaValue, d.power, d.toughness, d.keywords]; };
const table = (cards: CardSpec[], pools = ['WWWUUUBBBRRRGGG', '', '']): PlayTable => playTable({ players: 3, hands: [cards, [bolt], []], pools, libraries: [[basic('Plains'), basic('Island')], [basic('Plains')], [basic('Plains')]] });

describe('reading', () => {
  it('reads the keyword with its cost, also one that is not mana, and the trigger', () => {
    expect(readings(written('Test A', 'Creature — Beast', '{4}', 'Morph—Pay 3 life.', { pt: '2/2' }))).toStrictEqual(['understood']);
    expect(readings(written('Test A', 'Creature — Beast', '{4}', 'Disguise {1}{W}, {T}', { pt: '2/2' }))).not.toContain('none');
  });
  it('does not take a morph without a cost, or other words about turning', () => {
    expect(readings(written('Test A', 'Creature — Beast', '{4}', 'Morph', { pt: '2/2' }))).not.toContain('understood');
    expect(readings(written('Test A', 'Creature — Beast', '{4}', 'When Test A is turned sideways, draw a card.', { pt: '2/2' }))).not.toContain('understood');
  });
});

describe('cast face down', () => {
  it('is a 2/2 without a name for {3}, on the stack and on the battlefield, and turned up later for its morph cost', () => {
    const t = table([lurker]);
    const id = t.put(0, 'Test Lurker', down);
    expect(chars(t.sc.state, t.sc.lib, id)).toMatchObject({ name: '', types: ['creature'], manaValue: 0, power: 2, toughness: 2, faceDown: true });
    expect(t.sc.state.players[0]?.pool.length).toBe(12);
    t.settle();
    expect(values(t, 'Test Lurker')).toStrictEqual(['', ['creature'], [], 0, 2, 2, []]);
    const perm = t.sc.id('Test Lurker');
    const hand = t.hand(0).length;
    const act = turnUpOf(t, 0, perm)[0];
    expect(act?.label).toContain('{1}{G}');
    t.d.act(0, act?.action as never);
    while (t.sc.state.casting) { const p = t.sc.state.pending?.prompts[0]; if (!p) break; t.d.act(0, { t: 'answer', prompt: p.id, answer: p.default as never }); }
    // Turned up without the stack: only what triggers waits there.
    expect(values(t, 'Test Lurker')).toStrictEqual(['Test Lurker', ['creature'], ['G'], 5, 5, 4, ['trample', 'morph']]);
    expect(t.sc.id('Test Lurker')).toBe(perm);
    t.settle();
    expect([t.hand(0).length - hand, t.sc.state.players[0]?.pool.length]).toStrictEqual([1, 10]);
  });
  it('cast face up it is the ordinary spell for its mana cost, and nothing can be turned', () => {
    const t = table([lurker]);
    t.cast(0, 'Test Lurker', up);
    expect(values(t, 'Test Lurker').slice(0, 6)).toStrictEqual(['Test Lurker', ['creature'], ['G'], 5, 5, 4]);
    expect(t.sc.state.players[0]?.pool.length).toBe(10);
    expect(turnUpOf(t, 0, t.sc.id('Test Lurker'))).toStrictEqual([]);
  });
  it('is offered when only the {3} can be paid, and then nothing is asked', () => {
    const t = table([lurker], ['RRR', '', '']);
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(true);
    const five = table([readCard('Test Dear', 'Creature — Beast', '{4}{G}', 'Morph {G}', '5/4')], ['GGG', '', '']);
    // Both ways are open; the one that can be paid is suggested, which is also what the computer player takes.
    five.cast(0, 'Test Dear');
    expect(five.sc.find('Test Dear').status.faceDown).toBe(true);
    const poor = table([lurker], ['RR', '', '']);
    expect(legalActions(poor.sc.state, poor.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(false);
  });
  it('has the timing of a creature spell though the card has flash', () => {
    const quick = readCard('Test Quick', 'Creature — Beast', '{1}{G}', 'Flash\nMorph {G}', '2/1');
    const t = table([quick]);
    t.put(0, 'Test Quick', up);
    expect(t.asked.length).toBe(0);
    t.settle();
    // With a spell on the stack only the way with flash is left: no question.
    const zap = readCard('Test Zap', 'Instant', '{R}', 'Test Zap deals 1 damage to target creature.');
    const t2 = table([quick, zap, creature('Test Ox', '{1}', 2, 4)]);
    t2.cast(0, 'Test Ox');
    t2.put(0, 'Test Zap', aimAt(['Test Ox']));
    t2.put(0, 'Test Quick', down);
    expect(t2.sc.state.objects[t2.sc.state.zones.stack.at(-1) as string]?.status.faceDown).toBe(false);
  });
  it('counts as a creature spell without colour for what others say of spells', () => {
    const watcher = readCard('Test Watcher', 'Creature — Elf', '{1}', 'Whenever you cast a green spell, you gain 3 life.\nWhenever you cast a creature spell, you gain 1 life.', '1/1');
    const t = playTable({ players: 2, hands: [[lurker], []], battlefield: [[watcher], []] });
    const before = t.life(0);
    t.cast(0, 'Test Lurker', down);
    expect(t.life(0) - before).toBe(1);
  });
  it('a land with morph is played, or cast face down', () => {
    const cave = readCard('Test Cave', 'Land', '', '{T}: Add {C}.\nMorph {2}');
    const t = table([cave]);
    expect(legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.obj === t.sc.id('Test Cave')).map((h) => h.action.t).sort()).toStrictEqual(['cast', 'playLand']);
    t.cast(0, 'Test Cave');
    expect(values(t, 'Test Cave')).toStrictEqual(['', ['creature'], [], 0, 2, 2, []]);
  });
});

describe('megamorph and disguise', () => {
  it('megamorph puts a +1/+1 counter on it as it is turned up', () => {
    const t = table([giant]);
    t.cast(0, 'Test Giant', down);
    t.d.act(0, turnUpOf(t, 0, t.sc.id('Test Giant'))[0]?.action as never);
    t.settle();
    expect([countersOf(t, 'Test Giant'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Giant')).power]).toStrictEqual([1, 5]);
  });
  it('disguise has ward {2} while it is face down only', () => {
    const t = table([spy], ['WWWUUU', 'R', '']);
    t.cast(0, 'Test Spy', down);
    expect(values(t, 'Test Spy')).toStrictEqual(['', ['creature'], [], 0, 2, 2, ['ward']]);
    t.d.pass(0);
    // Its opponent cannot pay the {2}: the spell is countered.
    const spyId = t.sc.id('Test Spy');
    t.cast(1, 'Test Bolt', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spyId }]] } : undefined));
    expect(t.sc.find('Test Spy').zone).toBe('battlefield');
    expect(t.sc.find('Test Bolt').zone).toBe('graveyard');
    t.d.act(0, turnUpOf(t, 0, t.sc.id('Test Spy'))[0]?.action as never);
    t.settle();
    expect(values(t, 'Test Spy').slice(4)).toStrictEqual([3, 2, ['flying', 'disguise']]);
  });
});

describe('hidden information (CR 708.5, 708.9)', () => {
  it('nobody else learns which card it is, from the question how to cast it to the battlefield', () => {
    const t = table([lurker]);
    const seen = watch(t, 'Test Lurker');
    t.cast(0, 'Test Lurker', down);
    expect([seen(0), seen(1), seen(2), seen(null)]).toStrictEqual([true, false, false, false]);
    t.d.pass(0);
    expect(turnUpOf(t, 1, t.sc.id('Test Lurker'))).toStrictEqual([]);
    expect(seen(1)).toBe(false);
  });
  it('taken back, it was seen by nobody', () => {
    const t = table([lurker]);
    const seen = watch(t, 'Test Lurker');
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Lurker'), face: 'front' });
    t.d.act(0, { t: 'cancel' });
    expect([seen(1), seen(null), t.sc.find('Test Lurker').zone]).toStrictEqual([false, false, 'hand']);
  });
  it('it is shown as it leaves the battlefield, also to a hand', () => {
    const bounce = readCard('Test Gust', 'Instant', '{U}', 'Return target creature to its owner\'s hand.');
    const t = playTable({ players: 3, hands: [[lurker, bounce], [], []] });
    const seen = watch(t, 'Test Lurker');
    t.cast(0, 'Test Lurker', down);
    expect(seen(1)).toBe(false);
    const id = t.sc.id('Test Lurker');
    t.cast(0, 'Test Gust', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    expect([t.sc.find('Test Lurker').zone, seen(1), seen(null)]).toStrictEqual(['hand', true, true]);
  });
  it('it is shown when the game ends', () => {
    const t = playTable({ hands: [[lurker], []] });
    t.cast(0, 'Test Lurker', down);
    const seen = watch(t, 'Test Lurker');
    t.d.act(1, { t: 'concede' });
    expect(seen(1)).toBe(true);
  });
});
