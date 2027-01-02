// The "pass until" buttons (StopPrefs.passUntil, passing.ts), as a player presses them: one setStops,
// with everybody else on the usual stops and passing when asked.
import { describe, expect, it } from 'vitest';
import { apply, defaultAnswer, waitingOn } from './engine.js';
import type { GameState, Seat, StopPrefs } from './state.js';
import { defaultStops } from './state.js';
import { begin as beginPassing, glimpse, type Glimpse } from './passing.js';
import { playTable, read, written, type PlayTable } from './testing/play.js';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { basic, placed as place } from './testing/scenario.js';
import { viewFor } from './view.js';

const placed = (card: CardSpec, more: Parameters<typeof place>[1] = {}) => place(card, more);

type Kind = 'endOfTurn' | 'myTurn' | 'change';

const spark = (name = 'Test Spark') => written(name, 'Instant', '{R}', 'You gain 1 life.');
const bear = (name = 'Test Bear') => written(name, 'Creature — Beast', '{1}{G}', '', { pt: '2/2' });
/** Something of the seat's triggers at the beginning of each of its upkeeps. */
const chime = written('Test Chime', 'Enchantment', '{W}', 'At the beginning of your upkeep, you gain 1 life.');
const fill = (): CardSpec[] => Array.from({ length: 15 }, () => basic('Forest'));

function game(players: number, opts: ScenarioOptions = {}): PlayTable {
  const t = playTable({ players, libraries: Array.from({ length: players }, fill), ...opts });
  for (const p of t.sc.state.players) p.stops = defaultStops();
  return t;
}
const until = (t: PlayTable, seat: Seat): StopPrefs['passUntil'] => t.sc.state.players[seat]!.stops.passUntil;
const setting = (t: PlayTable, kind: Kind): StopPrefs['passUntil'] =>
  (kind === 'change' ? { k: kind, sinceSeq: t.sc.state.eventSeq } : { k: kind, turn: t.sc.state.turn.number });
const press = (t: PlayTable, seat: Seat, kind: Kind): void =>
  void t.d.act(seat, { t: 'setStops', stops: { ...t.sc.state.players[seat]!.stops, passUntil: setting(t, kind) } });
/** Why the seat's own bar says the passing stopped. */
const why = (t: PlayTable, seat: Seat) => viewFor(t.sc.state, t.sc.lib, seat).players[seat]!.passStop;
/** Everyone but the seat gives the usual answer, until the game waits for the seat. */
function others(t: PlayTable, seat: Seat, done: (s: GameState) => boolean = () => false): void {
  t.d.run((s) => done(s) || waitingOn(s).some((w) => w.seat === seat));
}
const at = (t: PlayTable) => ({ turn: t.sc.state.turn.number, step: t.sc.state.turn.step, seat: waitingOn(t.sc.state)[0]?.seat, asks: t.sc.state.pending?.prompts[0]?.body.k });
/** The turn is given to the seat, in its main phase, with the usual stops. */
const mainOf = (players: number, active: Seat, opts: ScenarioOptions = {}): PlayTable => game(players, { turn: { active }, ...opts });

describe('"Pass to end of turn"', () => {
  it.each([2, 4])('on my own turn goes to the next player\'s turn without asking me to attack (%i players)', (players) => {
    const t = game(players, { battlefield: [[placed(bear())]] });
    const turn = at(t).turn;
    press(t, 0, 'endOfTurn');
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t)).toMatchObject({ turn: turn + 1 });
    expect(t.sc.state.turn.active).toBe(1);
    expect(until(t, 0)).toBeNull();
  });

  it('still asks when a creature of mine must attack: whom is mine to choose (CR 508.1d)', () => {
    const t = game(3, { battlefield: [[placed(written('Test Berserker', 'Creature — Beast', '{R}', 'This creature attacks each combat if able.', { pt: '2/2' }))]] });
    press(t, 0, 'endOfTurn');
    others(t, 0);
    expect(at(t)).toMatchObject({ seat: 0, asks: 'attackers' });
    expect(why(t, 0)).toEqual({ k: 'question' });
    t.d.answerDefault(0);
    const { turn } = at(t);
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
  });

  it('asks for the discard at more than seven cards, and is over with the turn (CR 514.1)', () => {
    const t = game(2, { hands: [Array.from({ length: 9 }, () => basic('Forest'))] });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    others(t, 0);
    expect(at(t)).toMatchObject({ turn, step: 'cleanup', seat: 0, asks: 'chooseObjects' });
    t.d.answerDefault(0);
    expect(at(t).turn).toBe(turn + 1);
    expect(until(t, 0)).toBeNull();
    expect(why(t, 0)).toBeUndefined();
  });

  it('pressed with my own spell on the stack: it resolves, and the turn still ends', () => {
    const t = game(2, { hands: [[spark()]] });
    const { turn } = at(t);
    t.put(0, 'Test Spark');
    press(t, 0, 'endOfTurn');
    others(t, 0, (s) => s.turn.number > turn);
    expect(t.life(0)).toBe(41);
    expect(at(t).turn).toBe(turn + 1);
  });

  it('stops for an opponent\'s spell, says whose, and goes on passing once I have passed it', () => {
    const t = mainOf(4, 1, { hands: [[], [spark(), spark('Test Ember')]] });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    t.put(1, 'Test Spark');
    others(t, 0);
    expect(at(t)).toMatchObject({ turn, seat: 0 });
    expect(why(t, 0)).toEqual({ k: 'spell', by: 1 });
    expect(until(t, 0)).not.toBeNull();
    t.d.pass(0);
    expect(why(t, 0)).toBeUndefined();
    others(t, 0, (s) => s.zones.stack.length === 0);
    // The next one is a new thing to answer.
    t.put(1, 'Test Ember');
    others(t, 0);
    expect(why(t, 0)).toEqual({ k: 'spell', by: 1 });
    t.d.pass(0);
    others(t, 0, (s) => s.turn.number > turn);
    // Past my own stop at their end step, and over with the turn.
    expect(at(t).turn).toBe(turn + 1);
    expect(until(t, 0)).toBeNull();
  });

  it('pressed at an opponent\'s spell passes that spell, and does not stop for it again', () => {
    const t = mainOf(2, 1, { hands: [[], [spark()]] });
    const { turn } = at(t);
    t.put(1, 'Test Spark');
    t.d.pass(1);
    expect(at(t)).toMatchObject({ seat: 0 });
    press(t, 0, 'endOfTurn');
    expect(t.sc.state.zones.stack).toHaveLength(0);
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
  });

  it('my answer to their spell resolves by itself, then their spell is mine to answer again', () => {
    const t = mainOf(2, 1, { hands: [[spark('Test Answer')], [spark()]] });
    press(t, 0, 'endOfTurn');
    t.put(1, 'Test Spark');
    t.d.pass(1);
    t.put(0, 'Test Answer');
    others(t, 0);
    expect(t.life(0)).toBe(41);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(why(t, 0)).toEqual({ k: 'spell', by: 1 });
  });

  it('with the stop for opponents\' spells turned off, passes them by and still ends with the turn', () => {
    const t = mainOf(2, 1, { hands: [[], [spark()]] });
    t.sc.state.players[0]!.stops.onOpponentStack = false;
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    t.put(1, 'Test Spark');
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
  });

  it('stops once when I am attacked, before blocks, and goes on after', () => {
    const t = mainOf(2, 1, { battlefield: [[], [placed(bear())]] });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    t.d.pass(1);
    const prompt = t.sc.state.pending!.prompts[0]!;
    t.d.act(1, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: 0 } }] } });
    others(t, 0);
    expect(at(t)).toMatchObject({ step: 'declareAttackers', seat: 0 });
    expect(why(t, 0)).toEqual({ k: 'attack', by: 1 });
    t.d.pass(0);
    others(t, 0, (s) => s.turn.number > turn);
    expect(t.life(0)).toBe(38);
    expect(at(t).turn).toBe(turn + 1);
  });

  it('is over as soon as the next turn begins, also while that turn\'s upkeep is still going', () => {
    const t = mainOf(2, 1, { battlefield: [[placed(chime)]] });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    others(t, 0, (s) => s.turn.number > turn);
    // My own upkeep trigger, in a turn I never asked to pass.
    expect(at(t)).toMatchObject({ turn: turn + 1, step: 'upkeep', seat: 0 });
    expect(until(t, 0)).toBeNull();
  });

  it('changing another stop while it waits at a spell does not count as passing the spell', () => {
    const t = mainOf(2, 1, { hands: [[], [spark()]] });
    press(t, 0, 'endOfTurn');
    t.put(1, 'Test Spark');
    t.d.pass(1);
    t.d.act(0, { t: 'setStops', stops: { ...t.sc.state.players[0]!.stops, own: ['upkeep'] } });
    expect(at(t)).toMatchObject({ seat: 0 });
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(until(t, 0)).not.toBeNull();
  });

  it('moves on from a step that was chosen by hand', () => {
    const t = game(2);
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'main2', active: null } });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
  });

  it('says so when a step chosen by hand ends it', () => {
    const t = mainOf(2, 1);
    press(t, 0, 'endOfTurn');
    t.d.act(1, { t: 'fix', op: { op: 'setStep', step: 'main1', active: null } });
    expect(until(t, 0)).toBeNull();
    expect(why(t, 0)).toEqual({ k: 'moved' });
  });

  it('ends with the turn also when the player whose turn it is concedes', () => {
    const t = mainOf(3, 1);
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    t.d.act(1, { t: 'concede' });
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
    expect(until(t, 0)).toBeNull();
  });
});

describe('"Pass until your turn"', () => {
  it('passes three other players\' turns, my own attack and every stop, and is off when my turn begins', () => {
    const t = game(4, { battlefield: [[placed(bear())]] });
    const { turn } = at(t);
    press(t, 0, 'myTurn');
    others(t, 0);
    expect(at(t)).toMatchObject({ turn: turn + 4, step: 'main1', seat: 0 });
    expect(until(t, 0)).toBeNull();
    expect(why(t, 0)).toEqual({ k: 'myTurn' });
    // The word goes as soon as I do something.
    t.d.pass(0);
    expect(why(t, 0)).toBeUndefined();
  });

  it('goes on through the other turns after a spell in the first of them', () => {
    const t = mainOf(4, 1, { hands: [[], [spark()]] });
    const { turn } = at(t);
    press(t, 0, 'myTurn');
    t.put(1, 'Test Spark');
    others(t, 0);
    expect(at(t)).toMatchObject({ turn, seat: 0 });
    t.d.pass(0);
    others(t, 0);
    expect(at(t)).toMatchObject({ turn: turn + 3, step: 'main1', seat: 0 });
  });

  it('asks me for blocks and then goes on', () => {
    const t = mainOf(2, 1, { battlefield: [[placed(bear('Test Guard'))], [placed(bear())]] });
    const { turn } = at(t);
    press(t, 0, 'myTurn');
    t.d.pass(1);
    const prompt = t.sc.state.pending!.prompts[0]!;
    t.d.act(1, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: 0 } }] } });
    others(t, 0);
    expect(why(t, 0)).toEqual({ k: 'attack', by: 1 });
    t.d.pass(0);
    others(t, 0);
    expect(at(t)).toMatchObject({ seat: 0, asks: 'blockers' });
    expect(why(t, 0)).toEqual({ k: 'question' });
    t.d.answerDefault(0);
    others(t, 0);
    expect(at(t)).toMatchObject({ turn: turn + 1, step: 'main1', seat: 0 });
  });
});

describe('costs to attack or block that are a choice of objects (CR 508.1g-i, 509.1d-f)', () => {
  const brute = (text: string) => read(written('Test Brute', 'Creature — Beast', '{1}', text, { pt: '2/2' }));
  const costly = brute("Test Brute can't attack unless you sacrifice a land.");
  const fields = () => [placed(basic('Swamp')), placed(basic('Island'))];
  it('whoever passes until their turn and blocks is asked what to tap, and the passing goes on after it', () => {
    const t = mainOf(2, 1, { battlefield: [[placed(brute("Test Brute can't attack or block unless you tap an untapped creature you control not declared as an attacking or blocking creature this combat.")), placed(bear('Test Ox')), placed(bear('Test Cow'))], [placed(bear())]] });
    const { turn } = at(t);
    press(t, 0, 'myTurn');
    t.d.pass(1);
    t.d.act(1, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: 0 } }] } });
    others(t, 0);
    t.d.pass(0);
    others(t, 0);
    expect(at(t)).toMatchObject({ seat: 0, asks: 'blockers' });
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'blockers', blocks: [{ id: t.sc.id('Test Brute'), attackers: [t.sc.id('Test Bear')] }] } });
    expect(at(t)).toMatchObject({ turn, seat: 0, asks: 'chooseObjects' });
    expect(until(t, 0)).toEqual({ k: 'myTurn', turn });
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Cow')] } });
    expect([t.sc.find('Test Cow').status.tapped, t.sc.find('Test Ox').status.tapped]).toEqual([true, false]);
    others(t, 0);
    expect(at(t)).toMatchObject({ turn: turn + 1, step: 'main1', seat: 0 });
  });
  it('whoever passes their own turn attacks with nothing and is not asked', () => {
    const t = game(2, { battlefield: [[placed(costly), ...fields()]] });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
    expect(t.names(t.sc.state.zones.battlefield).sort()).toEqual(['Island', 'Swamp', 'Test Brute']);
  });
  it('the choice for an attack just declared waits for a player who passes to the end of the turn', () => {
    const t = game(2, { battlefield: [[placed(costly), ...fields()]] });
    others(t, 0);
    t.d.pass(0);
    others(t, 0);
    while (at(t).asks !== 'attackers') { t.d.pass(0); others(t, 0); }
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Brute'), target: { player: 1 } }] } });
    expect(at(t)).toMatchObject({ seat: 0, asks: 'chooseObjects' });
    const { turn } = at(t);
    press(t, 0, 'endOfTurn');
    others(t, 0);
    expect(at(t)).toMatchObject({ turn, seat: 0, asks: 'chooseObjects' });
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Swamp')] } });
    others(t, 0, (s) => s.turn.number > turn);
    expect([at(t).turn, t.life(1)]).toEqual([turn + 1, 38]);
  });
});

describe('"Pass until something happens"', () => {
  it('passes land drops, draws, untaps and three quiet turns, and stops when my turn begins', () => {
    const t = game(4, { turn: { step: 'main2' }, hands: [[], [basic('Island')]], battlefield: [[], [placed(basic('Swamp'), { tapped: true })]] });
    const { turn } = at(t);
    press(t, 0, 'change');
    others(t, 0, (s) => s.turn.number > turn && s.turn.priority === 1 && s.turn.step === 'main1');
    t.d.act(1, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
    others(t, 0);
    expect(at(t)).toMatchObject({ turn: turn + 4, step: 'main1', seat: 0 });
    expect(until(t, 0)).toBeNull();
    expect(why(t, 0)).toEqual({ k: 'myTurn' });
  });

  it('is not fooled by what happened before it was pressed (sinceSeq 0, as after an undo or a reload)', () => {
    const t = game(2, { turn: { step: 'main2' }, hands: [[spark()]] });
    t.cast(0, 'Test Spark');
    const { turn } = at(t);
    t.d.act(0, { t: 'setStops', stops: { ...defaultStops(), passUntil: { k: 'change', sinceSeq: 0 } } });
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
    expect(until(t, 0)).not.toBeNull();
  });

  it('stops for an opponent\'s spell and is then over', () => {
    const t = mainOf(4, 1, { hands: [[], [spark()]] });
    press(t, 0, 'change');
    t.put(1, 'Test Spark');
    others(t, 0);
    expect(at(t)).toMatchObject({ seat: 0 });
    expect(until(t, 0)).toBeNull();
    expect(why(t, 0)).toEqual({ k: 'spell', by: 1 });
  });

  it('stops for a trigger of mine, before it resolves', () => {
    const gong = written('Test Gong', 'Enchantment', '{W}', 'Whenever an opponent casts a spell, you gain 1 life.');
    const t = mainOf(2, 1, { hands: [[], [spark()]], battlefield: [[placed(gong)]] });
    press(t, 0, 'change');
    t.put(1, 'Test Spark');
    others(t, 0);
    expect(t.life(0)).toBe(40);
    expect(why(t, 0)).toEqual({ k: 'mine' });
    expect(until(t, 0)).toBeNull();
  });

  it('stops for a question, such as whether I attack, and is then over', () => {
    const t = game(2, { battlefield: [[placed(bear())]] });
    press(t, 0, 'change');
    others(t, 0);
    expect(at(t)).toMatchObject({ seat: 0, asks: 'attackers' });
    expect(until(t, 0)).toBeNull();
    expect(why(t, 0)).toEqual({ k: 'question' });
  });

  it('does not stop when somebody else is attacked, and does when I am', () => {
    const t = mainOf(3, 1, { battlefield: [[], [placed(bear())]] });
    const attack = (whom: Seat): void => {
      const prompt = t.sc.state.pending!.prompts[0]!;
      t.d.act(1, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: whom } }] } });
    };
    press(t, 0, 'change');
    t.d.pass(1);
    attack(2);
    const { turn } = at(t);
    others(t, 0, (s) => s.turn.number > turn);
    expect(at(t).turn).toBe(turn + 1);
    // Round to their next attack, with my own turn in between.
    others(t, 0);
    press(t, 0, 'change');
    t.d.run((s) => s.turn.active === 1 && s.pending?.prompts[0]?.body.k === 'attackers');
    attack(0);
    others(t, 0);
    expect(at(t)).toMatchObject({ step: 'declareAttackers', seat: 0 });
    expect(why(t, 0)).toEqual({ k: 'attack', by: 1 });
  });
});

describe('a press that arrives late', () => {
  const late = (t: PlayTable, seat: Seat, stops: StopPrefs, from: Glimpse) => apply(t.sc.state, t.sc.lib, seat, { t: 'setStops', stops }, from.v, from);

  it('is taken, but does not pass a spell the player had not seen', () => {
    const t = mainOf(2, 1, { hands: [[], [spark()]] });
    const from = glimpse(t.sc.state);
    const stops = { ...t.sc.state.players[0]!.stops, passUntil: setting(t, 'endOfTurn') };
    t.put(1, 'Test Spark');
    const r = late(t, 0, stops, from);
    if (!r.ok) throw new Error(r.reason);
    t.sc.state = r.state;
    others(t, 0);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(why(t, 0)).toEqual({ k: 'spell', by: 1 });
  });

  it('for a turn that is over does nothing to the next one', () => {
    const t = mainOf(2, 1);
    const { turn } = at(t);
    for (const kind of ['endOfTurn', 'myTurn'] as const) {
      const u = mainOf(2, 1);
      const from = glimpse(u.sc.state);
      const old = { ...u.sc.state.players[0]!.stops, passUntil: setting(u, kind) };
      others(u, 0, (s) => s.turn.number > turn);
      if (u.sc.state.turn.priority === 0 && u.sc.state.turn.step === 'end') u.d.pass(0);
      const r = late(u, 0, old, from);
      if (!r.ok) throw new Error(r.reason);
      expect(r.state.turn).toMatchObject({ number: turn + 1, step: 'main1', priority: 0 });
      expect(r.state.players[0]!.stops.passUntil).toBeNull();
    }
  });

  it.each(['myTurn', 'change'] as const)('is over when my next turn has come and gone on the way (%s)', (kind) => {
    const t = mainOf(3, 2);
    // No stops of my own: my turn goes by without me.
    t.sc.state.players[0]!.stops = { ...defaultStops(), own: [], opponents: [] };
    const from = glimpse(t.sc.state);
    const { turn } = at(t);
    const stops = { ...t.sc.state.players[0]!.stops, passUntil: setting(t, kind) };
    t.d.run((s) => s.turn.number === turn + 2);
    expect(t.sc.state.turn.active).toBe(1);
    const r = late(t, 0, stops, from);
    if (!r.ok) throw new Error(r.reason);
    expect(r.state.players[0]!.stops.passUntil).toBeNull();
    expect(r.state.players[0]!.passStop).toBeUndefined();
  });

  it.each(['endOfTurn', 'myTurn', 'change'] as const)('still passes the spell it was pressed at, when somebody else only changed their stops (%s)', (kind) => {
    const t = mainOf(3, 1, { hands: [[], [spark()]] });
    t.put(1, 'Test Spark');
    others(t, 0);
    const from = glimpse(t.sc.state);
    const stops = { ...t.sc.state.players[0]!.stops, passUntil: setting(t, kind) };
    t.d.act(2, { t: 'setStops', stops: { ...defaultStops(), own: [] } });
    const r = late(t, 0, stops, from);
    if (!r.ok) throw new Error(r.reason);
    expect(r.state.zones.stack).toHaveLength(0);
    expect(r.state.players[0]!.passStop).toBeUndefined();
    expect(r.state.players[0]!.stops.passUntil).not.toBeNull();
  });

  it('passes the spell it was pressed at, and still stops for the one cast on top of it since', () => {
    const t = mainOf(3, 1, { hands: [[], [spark()], [spark('Test Ember')]] });
    const first = t.put(1, 'Test Spark');
    const from = glimpse(t.sc.state);
    const stops = { ...t.sc.state.players[0]!.stops, passUntil: setting(t, 'endOfTurn') };
    t.d.pass(1);
    t.put(2, 'Test Ember');
    const r = late(t, 0, stops, from);
    if (!r.ok) throw new Error(r.reason);
    t.sc.state = r.state;
    others(t, 0);
    expect(why(t, 0)).toEqual({ k: 'spell', by: 2 });
    t.d.pass(0);
    others(t, 0, (s) => s.zones.stack.length === 0);
    // Seen before the press: never asked about again.
    expect(t.sc.state.objects[first]?.zone).not.toBe('stack');
    expect(t.sc.state.zones.stack).toHaveLength(0);
  });

  it('moves on from a step chosen by hand, when it was pressed there', () => {
    const t = game(2);
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'main2', active: null } });
    const from = glimpse(t.sc.state);
    const stops = { ...t.sc.state.players[0]!.stops, passUntil: setting(t, 'endOfTurn') };
    t.d.act(1, { t: 'setStops', stops: { ...defaultStops(), own: [] } });
    const r = late(t, 0, stops, from);
    if (!r.ok) throw new Error(r.reason);
    expect(r.state.turn.priority).not.toBe(0);
  });

  it('takes an attack as seen only in the combat phase it was seen in', () => {
    const attacked = (combatsNow: number): boolean => {
      const state = JSON.parse(JSON.stringify(game(2).sc.state)) as GameState;
      state.turn.combat = { attackers: [{ id: 'o1', defender: 0 }] } as unknown as NonNullable<typeof state.turn.combat>;
      state.turn.combats = 1;
      const from = glimpse(state);
      state.turn.combats = combatsNow;
      state.players[0]!.stops = { ...defaultStops(), passUntil: { k: 'change', sinceSeq: 0 } };
      beginPassing(state, 0, null, from);
      return state.players[0]!.passing!.attack;
    };
    expect(attacked(1)).toBe(true);
    // The same creature at the same player in a second combat phase: not seen yet.
    expect(attacked(2)).toBe(false);
  });

  it('is refused when it would change other stops, or comes from a table nobody remembers', () => {
    const t = game(2);
    const from = glimpse(t.sc.state);
    t.d.act(1, { t: 'setStops', stops: { ...defaultStops(), own: [] } });
    expect(late(t, 0, { ...defaultStops(), own: [] }, from).ok).toBe(false);
    expect(late(t, 0, { ...defaultStops(), passUntil: { k: 'change', sinceSeq: 0 } }, from).ok).toBe(true);
    const press = { t: 'setStops' as const, stops: { ...defaultStops(), passUntil: { k: 'change' as const, sinceSeq: 0 } } };
    expect(apply(t.sc.state, t.sc.lib, 0, press, from.v).ok).toBe(false);
    expect(apply(t.sc.state, t.sc.lib, 0, press, from.v - 1, from).ok).toBe(false);
    // Asking it to stop passing needs no such memory.
    expect(apply(t.sc.state, t.sc.lib, 0, { t: 'setStops', stops: defaultStops() }, from.v).ok).toBe(true);
  });
});

describe('questions asked of a passing player as something happens to them', () => {
  const wonder = written('Test Wonder', 'Sorcery', '{5}{W}', 'You gain 7 life.\nMiracle {W}');
  const gift = written('Test Gift', 'Sorcery', '{R}', 'Target player draws a card.');
  const smite = written('Test Smite', 'Sorcery', '{R}', 'Destroy target creature.');
  const shell = (name: string) => written(name, 'Enchantment — Aura', '{W}', 'Enchant creature\nUmbra armor');
  /** The other player's spell at the passing player's thing, passed as it is seen; then the question. */
  const asked = (kind: Kind, spell: string, target: string | null, opts: ScenarioOptions): PlayTable => {
    const t = mainOf(2, 1, opts);
    if (target) for (const name of ['Test Shell', 'Test Husk']) t.sc.find(name).attachedTo = { obj: t.sc.id(target) };
    press(t, 0, kind);
    t.put(1, spell, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[target ? { obj: t.sc.id(target) } : { player: 0 }]] } : undefined));
    others(t, 0);
    expect(at(t).asks).toBeUndefined();
    if (until(t, 0) === null) press(t, 0, kind); else t.d.pass(0);
    others(t, 0);
    return t;
  };
  it('a miracle card drawn first, and which effect saves a creature, wait for the answer (CR 702.94a, 616.1)', () => {
    const fillers = [fill(), fill()];
    for (const kind of ['endOfTurn', 'myTurn', 'change'] as const) {
      const drawn = asked(kind, 'Test Gift', null, { hands: [[], [gift]], libraries: [[wonder, ...fillers[0]!], fillers[1]!] });
      expect([at(drawn).asks, at(drawn).seat, why(drawn, 0), until(drawn, 0) === null], kind).toEqual(['yesNo', 0, { k: 'question' }, kind === 'change']);
      const saved = asked(kind, 'Test Smite', 'Test Bear', { hands: [[], [smite]], battlefield: [[bear(), shell('Test Shell'), shell('Test Husk')], []] });
      expect([at(saved).asks, at(saved).seat, why(saved, 0), until(saved, 0) === null], kind).toEqual(['replacement', 0, { k: 'question' }, kind === 'change']);
    }
  });
  it('in which order two effects change what is about to be milled, or the poison counters of damage, waits for the answer too (CR 616.1)', () => {
    const mill = written('Test Wash', 'Sorcery', '{U}', 'Target player mills a card.');
    const flood = written('Test Flood', 'Enchantment', '{U}', 'If an opponent would mill one or more cards, they mill twice that many cards instead.');
    const tide = written('Test Tide', 'Enchantment', '{U}', 'If an opponent would mill one or more cards, they mill that many cards plus four instead.');
    const sting = written('Test Sting', 'Sorcery', '{G}', 'Target creature you control deals damage equal to its power to target player.');
    const stinger = written('Test Stinger', 'Creature — Insect', '{G}', 'Infect', { pt: '3/3' });
    const twice = written('Test Doubler', 'Enchantment', '{G}', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.');
    const half = written('Test Halver', 'Enchantment', '{B}', 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down.');
    for (const kind of ['endOfTurn', 'myTurn', 'change'] as const) {
      const milled = asked(kind, 'Test Wash', null, { hands: [[], [mill]], battlefield: [[], [flood, tide]] });
      expect([at(milled).asks, at(milled).seat, why(milled, 0), until(milled, 0) === null], kind).toEqual(['replacement', 0, { k: 'question' }, kind === 'change']);
      milled.d.answerDefault(0);
      expect([6, 10], kind).toContain(milled.sc.state.zones.graveyard[0]!.length);

      const t = mainOf(2, 1, { hands: [[], [sting]], battlefield: [[half], [twice, stinger]] });
      press(t, 0, kind);
      t.put(1, 'Test Sting', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Stinger') }], [{ player: 0 }]] } : undefined));
      others(t, 0);
      if (until(t, 0) === null) press(t, 0, kind); else t.d.pass(0);
      others(t, 0);
      expect([at(t).asks, at(t).seat, why(t, 0), until(t, 0) === null], kind).toEqual(['replacement', 0, { k: 'question' }, kind === 'change']);
      t.d.answerDefault(0);
      expect([2, 3], kind).toContain(t.sc.state.players[0]!.poison);
    }
  });
  it('which effect on a scry applies first waits for the answer, and the passing goes on after it (CR 616.1)', () => {
    const rules = [written('Test Seer', 'Enchantment', '{U}', 'If you would scry a number of cards, scry that many cards plus one instead.'), written('Test Reader', 'Enchantment', '{U}', 'If you would scry a number of cards, draw that many cards instead.')];
    for (const kind of ['endOfTurn', 'myTurn', 'change'] as const) {
      const t = asked(kind, 'Test Glance', null, { hands: [[], [written('Test Glance', 'Sorcery', '{U}', 'Target player scries 2.')]], battlefield: [rules, []] });
      expect([at(t).asks, at(t).seat, why(t, 0), until(t, 0) === null], kind).toEqual(['replacement', 0, { k: 'question' }, kind === 'change']);
      const { turn } = at(t);
      t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'replacement', choice: 0 } });
      expect(t.hand(0)).toHaveLength(3);
      if (kind !== 'change') { others(t, 0, (s) => s.turn.number > turn); expect(at(t).turn).toBe(turn + 1); }
    }
  });
  it('what happens instead of losing the game waits for the answer, and the passing goes on after it (CR 614.1a, 616.1)', () => {
    const saves = ['Test Throne', 'Test Crown'].map((name, i) => written(name, 'Artifact', '{4}', 'If you would lose the game, instead exile ~ and your life total becomes ' + (i + 1) + '.'));
    for (const kind of ['endOfTurn', 'myTurn', 'change'] as const) {
      const t = asked(kind, 'Test Ruin', null, { hands: [[], [written('Test Ruin', 'Sorcery', '{B}', 'Target player loses 50 life.')]], battlefield: [saves, []] });
      expect([at(t).asks, at(t).seat, why(t, 0), until(t, 0) === null], kind).toEqual(['replacement', 0, { k: 'question' }, kind === 'change']);
      const { turn } = at(t);
      t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'replacement', choice: 1 } });
      expect([t.life(0), t.sc.state.players[0]!.status]).toEqual([2, 'playing']);
      if (kind !== 'change') { others(t, 0, (s) => s.turn.number > turn); expect(at(t).turn).toBe(turn + 1); }
    }
  });
});

it('nobody else is told that a player is passing, or why that stopped', () => {
  const t = mainOf(3, 1, { hands: [[], [spark()]] });
  press(t, 0, 'endOfTurn');
  t.put(1, 'Test Spark');
  others(t, 0);
  for (const viewer of [1, 2, null]) expect(viewFor(t.sc.state, t.sc.lib, viewer).players[0]).toMatchObject({ stops: null });
  for (const viewer of [1, 2, null]) expect(viewFor(t.sc.state, t.sc.lib, viewer).players[0]).not.toHaveProperty('passStop');
  expect(defaultAnswer(t.sc.state, t.sc.lib, 0)).toEqual({ t: 'pass' });
});
