// Crew and suspend (CR 702.122, 702.62), from invented card text to what happens at the table:
// each card is written as rules text, compiled, and played through engine.apply, in both
// directions (what the wording does, and what it must not do).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import { defaultStops, type GameState, type Seat } from './state.js';
import { expectDefaultsValid } from './testing/harness.js';
import { fight, pick, playTable, written, type PlayTable, readCard } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

/** A written card every ability of which the engine carries out by itself. */
const vanilla = (name: string, pt: string): CardSpec => written(name, 'Creature — Beast', '{1}{G}', '', { pt });
const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const d = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const deck = (n = 14): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const until = (t: PlayTable, done: (s: GameState) => boolean): GameEvent[] => {
  const events = t.d.run(done, 6000);
  expect(done(t.sc.state), 'the game did not get there').toBe(true);
  return events;
};
const mainOf = (seat: Seat, after: number) => (s: GameState): boolean =>
  s.turn.active === seat && s.turn.number > after && s.turn.step === 'main1' && s.turn.priority === seat && !s.pending && s.zones.stack.length === 0;
/** The index of the ability a keyword stands for (builtin.ts gives it the origin 'rule'). */
const ruleAbility = (t: PlayTable, name: string, rule: string): number =>
  d(t, name).abilities.findIndex((a) => a.ir.kind === 'activated' && a.origin.k === 'rule' && a.origin.rule === rule);
const offered = (t: PlayTable, seat: Seat, name: string, rule: string): boolean => {
  const id = t.sc.id(name);
  const index = ruleAbility(t, name, rule);
  return legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'activate' && h.action.obj === id && h.action.ability === index);
};
const crewPrompt = (t: PlayTable): Prompt => {
  const p = t.sc.state.pending?.prompts[0];
  if (!p || p.body.k !== 'chooseObjects' || p.body.totalPower === undefined) throw new Error('no crew question is open');
  return p;
};

describe('crew (CR 702.122)', () => {
  const wagon = readCard('Test Wagon', 'Artifact — Vehicle', '{3}', 'Crew 2 (Tap any number of creatures you control with total power 2 or more: This Vehicle becomes an artifact creature until end of turn.)', '4/3');
  const glider = readCard('Test Glider', 'Artifact — Vehicle', '{2}', 'Flying\nCrew 3', '3/2');
  const crew = (t: PlayTable, seat: Seat, name: string, ...with_: string[]): GameEvent[] =>
    t.activate(seat, name, ruleAbility(t, name, 'crew'), with_.length > 0 ? pick(...with_) : undefined);

  it('asks which creatures to tap, refuses a total below N, and the Vehicle is an artifact creature until end of turn', () => {
    const t = playTable({ battlefield: [[wagon, vanilla('Test Scout', '1/1'), vanilla('Test Bear', '2/2'), vanilla('Test Cub', '1/1')], []], libraries: [deck(), deck()] });
    // CR 301.7: no creature, and no power or toughness, until it is crewed.
    expect(d(t, 'Test Wagon').types).toStrictEqual(['artifact']);
    expect(d(t, 'Test Wagon').power).toBeNull();
    expect(offered(t, 0, 'Test Wagon', 'crew')).toBe(true);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Wagon'), ability: ruleAbility(t, 'Test Wagon', 'crew') });
    const p = crewPrompt(t);
    expect(p.body).toMatchObject({ k: 'chooseObjects', min: 0, max: 3, totalPower: 2 });
    expect(p.private).toBe(false);
    expect(t.names(p.body.k === 'chooseObjects' ? p.body.from : []).sort()).toStrictEqual(['Test Bear', 'Test Cub', 'Test Scout']);
    // The suggestion is enough and no more: the 2/2 alone.
    expect(t.names(p.default.k === 'chooseObjects' ? p.default.objs : [])).toStrictEqual(['Test Bear']);
    expectDefaultsValid(t.sc.state, t.sc.lib);
    expect(t.d.refuse(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Scout')] } })).toMatch(/total power 1.*2 or more/);
    expect(t.d.refuse(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [] } })).toMatch(/total power 0/);
    const events = [...t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Scout'), t.sc.id('Test Cub')] } }).events, ...t.settle()];
    expect(kinds(events, 'activate')).toHaveLength(1);
    expect(t.sc.find('Test Scout').status.tapped && t.sc.find('Test Cub').status.tapped).toBe(true);
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    expect(t.sc.find('Test Wagon').status.tapped).toBe(false);
    expect(d(t, 'Test Wagon').types.sort()).toStrictEqual(['artifact', 'creature']);
    expect([d(t, 'Test Wagon').power, d(t, 'Test Wagon').toughness]).toStrictEqual([4, 3]);
    // It was there when the turn began: it attacks.
    const life = t.life(1);
    fight(t, [['Test Wagon', 1]]);
    expect(t.life(1)).toBe(life - 4);
    until(t, (s) => s.turn.active === 1);
    expect(d(t, 'Test Wagon').types).toStrictEqual(['artifact']);
    expect(d(t, 'Test Wagon').power).toBeNull();
  });

  it('is not offered when the untapped creatures do not add up, and a tapped creature does not count', () => {
    const weak = playTable({ battlefield: [[wagon, vanilla('Test Scout', '1/1')], []] });
    expect(offered(weak, 0, 'Test Wagon', 'crew')).toBe(false);
    // Begun all the same (the engine lets a player try), there is nothing to choose and no way to pay: the way on is to cancel.
    weak.d.act(0, { t: 'activate', obj: weak.sc.id('Test Wagon'), ability: ruleAbility(weak, 'Test Wagon', 'crew') });
    expect(weak.sc.state.pending?.prompts[0]?.body).toMatchObject({ k: 'pay', plan: null });
    weak.d.act(0, { t: 'cancel' });
    expect(weak.sc.find('Test Scout').status.tapped).toBe(false);
    expect(d(weak, 'Test Wagon').types).toStrictEqual(['artifact']);
    const tapped = playTable({ battlefield: [[wagon, vanilla('Test Scout', '1/1'), placed(vanilla('Test Bear', '2/2'), { tapped: true })], []] });
    expect(offered(tapped, 0, 'Test Wagon', 'crew')).toBe(false);
    // Another player's creatures are not yours to tap.
    const theirs = playTable({ battlefield: [[wagon], [vanilla('Their Bear', '2/2')]] });
    expect(offered(theirs, 0, 'Test Wagon', 'crew')).toBe(false);
  });

  it('a creature that came this turn may crew (CR 302.6), but a Vehicle that came this turn cannot attack though crewed', () => {
    const t = playTable({ battlefield: [[placed(wagon, { sick: true }), wagon2(), placed(vanilla('Test Bear', '2/2'), { sick: true }), placed(vanilla('Test Ox', '2/2'), { sick: true })], []], libraries: [deck(), deck()] });
    crew(t, 0, 'Test Wagon', 'Test Bear');
    crew(t, 0, 'Old Wagon', 'Test Ox');
    expect(d(t, 'Test Wagon').types).toContain('creature');
    expect(d(t, 'Old Wagon').types).toContain('creature');
    fight(t, []);
    const asked = t.asked.filter((p) => p.body.k === 'attackers');
    expect(asked).toHaveLength(1);
    const options = asked.flatMap((p) => (p.body.k === 'attackers' ? p.body.options.map((o) => o.id) : []));
    expect(t.names(options)).toStrictEqual(['Old Wagon']);
  });
  function wagon2(): CardSpec { return { ...wagon, card: { ...wagon.card, name: 'Old Wagon' } }; }

  it('may be activated in any step, on another player\'s turn, and again; a crewed Vehicle is a creature that can crew', () => {
    const t = playTable({ turn: { active: 1, step: 'upkeep', priority: 0 }, battlefield: [[wagon, glider, vanilla('Test Bear', '2/2'), vanilla('Test Ox', '2/2')], []] });
    crew(t, 0, 'Test Wagon', 'Test Bear');
    expect(d(t, 'Test Wagon').types).toContain('creature');
    t.d.pass(1);
    // Again, though it changes nothing more (CR 702.122a has no limit).
    crew(t, 0, 'Test Wagon', 'Test Ox');
    expect(t.sc.find('Test Ox').status.tapped).toBe(true);
    t.d.pass(1);
    // Crew 3 with the 4/3 Vehicle, now a creature: the only untapped creature left.
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Glider'), ability: ruleAbility(t, 'Test Glider', 'crew') });
    expect(t.names(crewPrompt(t).body.k === 'chooseObjects' ? (crewPrompt(t).body as { from: string[] }).from : [])).toStrictEqual(['Test Wagon']);
    t.settle();
    expect(t.sc.find('Test Wagon').status.tapped).toBe(true);
    expect(d(t, 'Test Glider').types).toContain('creature');
    expect(d(t, 'Test Glider').keywords).toContain('flying');
  });

  it('the cost can be taken back: cancel leaves everything untapped', () => {
    const t = playTable({ battlefield: [[wagon, vanilla('Test Bear', '2/2')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Wagon'), ability: ruleAbility(t, 'Test Wagon', 'crew') });
    crewPrompt(t);
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    expect(d(t, 'Test Wagon').types).toStrictEqual(['artifact']);
    expect(t.sc.state.zones.stack).toHaveLength(0);
  });
});

describe('suspend (CR 702.62)', () => {
  const omen = readCard('Test Omen', 'Sorcery', '{4}{R}', 'Each opponent loses 3 life.\nSuspend 2—{R} (Rather than cast this card from your hand, you may pay {R} and exile it with two time counters on it. At the beginning of your upkeep, remove a time counter. When the last is removed, cast it without paying its mana cost.)');
  const suspendIt = (t: PlayTable, seat: Seat, name: string): GameEvent[] => t.activate(seat, name, ruleAbility(t, name, 'suspend'));
  const time = (t: PlayTable, name: string): number => t.sc.find(name).counters.time ?? 0;

  it('is read with its number and cost; without a number only when the reminder text says it', () => {
    expect(omen.extra[1]).toMatchObject({ kind: 'keyword', kw: 'suspend', n: 2, cost: { mana: [{ kind: 'color', c: 'R' }] } });
    const typed = readCard('Test Elder', 'Creature — Dragon', '{6}{R}', 'Flying\nSuspend- {2}\n(Rather than cast this card from your hand, pay {2} and exile it with two time counters on it. At the beginning of your upkeep, remove a time counter. When the last is removed, cast it without paying its mana cost.)', '5/5');
    expect(typed.extra).toHaveLength(2);
    expect(typed.extra[1]).toMatchObject({ kind: 'keyword', kw: 'suspend', n: 2, cost: { mana: [{ kind: 'generic', n: 2 }] } });
    // No number anywhere, or a reminder that names another cost: by hand.
    for (const text of ['Suspend- {2}', 'Suspend- {2} (Rather than cast this card from your hand, pay {3} and exile it with two time counters on it.)']) {
      const card = written('Test Vague', 'Creature — Dragon', '{6}{R}', text, { pt: '5/5' });
      expect(card.extra.map((a) => a.kind), text).toStrictEqual(['unread']);
    }
    const listed = readCard('Test Swift', 'Creature — Bird', '{3}{W}', 'Flash, suspend 4—{1}{W}', '1/1');
    expect(listed.extra.map((a) => (a.kind === 'keyword' ? a.kw : a.kind))).toStrictEqual(['flash', 'suspend']);
  });

  it('a special action from the hand: the card is exiled face up with N time counters, and nothing was cast or activated', () => {
    const t = playTable({ hands: [[omen], []], libraries: [deck(), deck()] });
    expect(offered(t, 0, 'Test Omen', 'suspend')).toBe(true);
    const pool = t.sc.state.players[0]?.pool.length ?? 0;
    const events = suspendIt(t, 0, 'Test Omen');
    const card = t.sc.find('Test Omen');
    expect(card.zone).toBe('exile');
    expect(card.counters).toStrictEqual({ time: 2 });
    expect(card.revealedTo).toBe('all');
    expect(t.sc.state.players[0]?.pool.length).toBe(pool - 1);
    expect(t.sc.state.zones.stack).toHaveLength(0);
    expect(t.sc.state.turn.priority).toBe(0);
    expect(kinds(events, 'cast')).toHaveLength(0);
    expect(kinds(events, 'activate')).toHaveLength(0);
    expect(kinds(events, 'note').map((e) => (e.k === 'note' ? e.text : ''))).toStrictEqual(['Seat 1 suspends Test Omen with 2 time counters.']);
    // Public: the other player sees which card it is and its counters.
    const seen = viewFor(t.sc.state, t.sc.lib, 1).exile.find((o) => o.id === card.id);
    expect(seen?.def?.name).toBe('Test Omen');
    expect(seen?.counters).toStrictEqual({ time: 2 });
    // No longer in hand, so no longer to be suspended or cast.
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === card.id)).toBe(false);
  });

  it('can be taken back while paying: the card is in hand again and nothing was spent', () => {
    const t = playTable({ hands: [[omen], []] });
    const pool = t.sc.state.players[0]?.pool.length ?? 0;
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Omen'), ability: ruleAbility(t, 'Test Omen', 'suspend') });
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('pay');
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('Test Omen')).toMatchObject({ zone: 'hand', counters: {} });
    expect(t.sc.state.players[0]?.pool.length).toBe(pool);
    expect(t.sc.state.zones.stack).toHaveLength(0);
    expect(offered(t, 0, 'Test Omen', 'suspend')).toBe(true);
  });

  it('a counter comes off at each of its owner\'s upkeeps, and the last one casts it without paying', () => {
    const t = playTable({ hands: [[omen], []], libraries: [deck(), deck()] });
    suspendIt(t, 0, 'Test Omen');
    const life = t.life(1);
    // The opponent's upkeep is not "your upkeep".
    until(t, mainOf(1, t.sc.state.turn.number));
    expect(time(t, 'Test Omen')).toBe(2);
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(time(t, 'Test Omen')).toBe(1);
    expect(t.sc.find('Test Omen').zone).toBe('exile');
    expect(t.life(1)).toBe(life);
    until(t, mainOf(1, t.sc.state.turn.number));
    for (const p of t.sc.state.players) p.pool = [];
    const events = until(t, mainOf(0, t.sc.state.turn.number));
    // Cast in the upkeep, a sorcery and all (CR 608.2g), for nothing.
    expect(kinds(events, 'cast')).toHaveLength(1);
    expect(t.life(1)).toBe(life - 3);
    expect(t.sc.find('Test Omen').zone).toBe('graveyard');
    expect(t.sc.find('Test Omen').counters).toStrictEqual({});
  });

  it('only when its owner could cast the card: a sorcery in their own main phase with an empty stack, an instant at any time', () => {
    const flashy = readCard('Test Hex', 'Instant', '{3}{B}', 'Each opponent loses 1 life.\nSuspend 1—{B}');
    const theirTurn = playTable({ turn: { active: 1, step: 'main1', priority: 0 }, hands: [[omen, flashy], []] });
    expect(offered(theirTurn, 0, 'Test Omen', 'suspend')).toBe(false);
    expect(theirTurn.d.refuse(0, { t: 'activate', obj: theirTurn.sc.id('Test Omen'), ability: ruleAbility(theirTurn, 'Test Omen', 'suspend') })).toMatch(/only when you could cast it/);
    expect(offered(theirTurn, 0, 'Test Hex', 'suspend')).toBe(true);
    suspendIt(theirTurn, 0, 'Test Hex');
    expect(theirTurn.sc.find('Test Hex')).toMatchObject({ zone: 'exile', counters: { time: 1 } });
    const combat = playTable({ turn: { step: 'beginCombat' }, hands: [[omen], []] });
    expect(offered(combat, 0, 'Test Omen', 'suspend')).toBe(false);
    // The cost must be payable.
    const broke = playTable({ hands: [[omen], []], pools: ['', ''] });
    expect(offered(broke, 0, 'Test Omen', 'suspend')).toBe(false);
    // In the graveyard or on the battlefield the first ability does nothing.
    const yard = playTable({ graveyards: [[omen], []] });
    expect(legalActions(yard.sc.state, yard.sc.lib, 0).some((h) => h.obj === yard.sc.id('Test Omen'))).toBe(false);
  });

  it('a creature cast this way has haste and attacks the turn it comes', () => {
    const drake = readCard('Test Drake', 'Creature — Drake', '{4}{U}', 'Flying\nSuspend 1—{U}', '3/3');
    const t = playTable({ hands: [[drake], []], libraries: [deck(), deck()] });
    suspendIt(t, 0, 'Test Drake');
    until(t, mainOf(1, t.sc.state.turn.number));
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(t.sc.find('Test Drake').zone).toBe('battlefield');
    expect(d(t, 'Test Drake').keywords).toContain('haste');
    const life = t.life(1);
    fight(t, [['Test Drake', 1]]);
    expect(t.life(1)).toBe(life - 3);
    // Cast the ordinary way it has none.
    const plain = playTable({ hands: [[drake], []] });
    plain.cast(0, 'Test Drake');
    expect(d(plain, 'Test Drake').keywords).not.toContain('haste');
  });

  it('a card that cannot be cast when the last counter comes off stays exiled, with no counters and no more countdown', () => {
    const smash = readCard('Test Smash', 'Sorcery', '{2}{R}', 'Destroy target artifact.\nSuspend 1—{R}');
    const t = playTable({ hands: [[smash], []], libraries: [deck(), deck()] });
    suspendIt(t, 0, 'Test Smash');
    until(t, mainOf(1, t.sc.state.turn.number));
    const events = until(t, mainOf(0, t.sc.state.turn.number));
    expect(kinds(events, 'cast')).toHaveLength(0);
    expect(t.sc.find('Test Smash')).toMatchObject({ zone: 'exile', counters: {} });
    until(t, mainOf(1, t.sc.state.turn.number));
    const later = until(t, mainOf(0, t.sc.state.turn.number));
    expect(kinds(later, 'trigger')).toHaveLength(0);
    expect(t.sc.find('Test Smash').zone).toBe('exile');
  });
});

describe('time counters on exiled cards (CR 702.62)', () => {
  const warden = readCard('Test Warden', 'Creature — Dragon', '{5}{R}', "Whenever Test Warden becomes blocked by one or more creatures, exile those creatures with three time counters on them. If they don't have suspend, they gain suspend.", '5/5');
  const time = (t: PlayTable, name: string): number => t.sc.find(name).counters.time ?? 0;

  it('"becomes blocked by one or more creatures": the blockers are exiled with time counters and gain suspend; their owner casts them later', () => {
    const t = playTable({ battlefield: [[warden], [vanilla('Their Bear', '2/2'), vanilla('Their Ox', '2/4'), vanilla('Their Cub', '1/1')]], libraries: [deck(20), deck(20)] });
    const events = fight(t, [['Test Warden', 1]], [['Their Bear', 'Test Warden'], ['Their Ox', 'Test Warden']]);
    // One trigger for the whole block (CR 509.3c).
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(t.sc.find('Their Bear')).toMatchObject({ zone: 'exile', counters: { time: 3 }, revealedTo: 'all' });
    expect(t.sc.find('Their Ox')).toMatchObject({ zone: 'exile', counters: { time: 3 } });
    expect(t.sc.find('Their Cub').zone).toBe('battlefield');
    expect(t.sc.find('Test Warden').zone).toBe('battlefield');
    expect(d(t, 'Their Bear').keywords).toContain('suspend');
    // Nobody may pay to suspend it again, and nothing counts down at the wrong upkeep.
    let turn = t.sc.state.turn.number;
    for (const left of [2, 1]) {
      until(t, mainOf(1, turn));
      expect(time(t, 'Their Bear')).toBe(left);
      expect(time(t, 'Their Ox')).toBe(left);
      turn = t.sc.state.turn.number;
      until(t, mainOf(0, turn));
      expect(time(t, 'Their Bear')).toBe(left);
      turn = t.sc.state.turn.number;
    }
    for (const p of t.sc.state.players) p.pool = [];
    const back = until(t, mainOf(1, turn));
    expect(kinds(back, 'cast')).toHaveLength(2);
    expect(t.sc.find('Their Bear')).toMatchObject({ zone: 'battlefield', controller: 1 });
    expect(t.sc.find('Their Ox')).toMatchObject({ zone: 'battlefield', controller: 1 });
    expect(d(t, 'Their Bear').keywords).toContain('haste');
    // A new object: the suspend it was given is gone with the exiled card (CR 400.7).
    expect(d(t, 'Their Bear').keywords).not.toContain('suspend');
  });

  it('not blocked: nothing is exiled', () => {
    const t = playTable({ battlefield: [[warden], [vanilla('Their Bear', '2/2')]], libraries: [deck(), deck()] });
    const events = fight(t, [['Test Warden', 1]]);
    expect(kinds(events, 'trigger')).toHaveLength(0);
    expect(t.sc.find('Their Bear').zone).toBe('battlefield');
  });

  it('"exile target creature with two time counters on it": with the sentence about suspend it comes back, without it the counters just sit', () => {
    const delay = readCard('Test Delay', 'Instant', '{1}{W}', "Exile target creature with two time counters on it. If it doesn't have suspend, it gains suspend.");
    const banish = readCard('Test Banish', 'Instant', '{1}{W}', 'Exile target creature with two time counters on it.');
    const t = playTable({ hands: [[delay, banish], []], battlefield: [[], [vanilla('Their Bear', '2/2'), vanilla('Their Ox', '2/4')]], libraries: [deck(20), deck(20)] });
    t.cast(0, 'Test Delay', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Their Bear') }]] } : undefined));
    t.cast(0, 'Test Banish', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Their Ox') }]] } : undefined));
    expect(time(t, 'Their Bear')).toBe(2);
    expect(time(t, 'Their Ox')).toBe(2);
    expect(d(t, 'Their Bear').keywords).toContain('suspend');
    expect(d(t, 'Their Ox').keywords).not.toContain('suspend');
    let turn = t.sc.state.turn.number;
    until(t, mainOf(1, turn));
    turn = t.sc.state.turn.number;
    until(t, mainOf(0, turn));
    turn = t.sc.state.turn.number;
    until(t, mainOf(1, turn));
    expect(t.sc.find('Their Bear').zone).toBe('battlefield');
    expect(t.sc.find('Their Ox')).toMatchObject({ zone: 'exile', counters: { time: 2 } });
  });
});

describe('the usual stops and a Vehicle not yet crewed', () => {
  const wagon = readCard('Test Wagon', 'Artifact — Vehicle', '{3}', 'Crew 2', '4/3');
  const bear = (): CardSpec => vanilla('Test Bear', '2/2');
  /** A table with the stops players start with, not the harness's stop-everywhere. */
  const usual = (opts: Parameters<typeof playTable>[0]): PlayTable => {
    const t = playTable(opts);
    for (const p of t.sc.state.players) p.stops = defaultStops();
    return t;
  };
  const pass = (t: PlayTable, seat: Seat): void => void t.d.act(seat, { t: 'pass' });

  it('stops at the beginning of the owner\'s combat, while crewing can still make it an attacker', () => {
    const t = usual({ battlefield: [[wagon, bear()], []], libraries: [deck(), deck()] });
    pass(t, 0);
    expect(t.sc.state.turn.step).toBe('beginCombat');
    expect(t.sc.state.turn.priority).toBe(0);
    expect(offered(t, 0, 'Test Wagon', 'crew')).toBe(true);
  });

  it('stops the attacked player before blocks, and the crewed Vehicle can block', () => {
    const t = usual({ turn: { active: 1, step: 'main1', priority: 1 }, battlefield: [[wagon, bear()], [vanilla('Their Ox', '3/3')]], libraries: [deck(), deck()] });
    t.d.act(1, { t: 'pass' });
    for (let i = 0; i < 6 && !(t.sc.state.turn.step === 'declareAttackers' && t.sc.state.turn.priority === 0); i++) {
      const asked = t.sc.state.pending?.prompts[0];
      if (asked?.body.k === 'attackers') t.d.act(1, { t: 'answer', prompt: asked.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Their Ox'), target: { player: 0 } }] } });
      else pass(t, t.sc.state.turn.priority!);
    }
    expect([t.sc.state.turn.step, t.sc.state.turn.priority]).toStrictEqual(['declareAttackers', 0]);
    t.activate(0, 'Test Wagon', ruleAbility(t, 'Test Wagon', 'crew'), pick('Test Bear'));
    for (let i = 0; i < 4 && t.sc.state.pending?.prompts[0]?.body.k !== 'blockers'; i++) pass(t, t.sc.state.turn.priority!);
    const blocks = t.sc.state.pending?.prompts[0];
    expect(blocks?.body.k).toBe('blockers');
    expect(blocks?.body.k === 'blockers' ? t.names(blocks.body.options.map((o) => o.id)) : []).toContain('Test Wagon');
  });

  it('does not stop when the creatures cannot crew it, or the Vehicle could not attack', () => {
    for (const mine of [[wagon, vanilla('Test Scout', '1/1')], [placed(wagon, { tapped: true }), bear()], [placed(wagon, { sick: true }), bear()]]) {
      const t = usual({ battlefield: [mine, []], libraries: [deck(), deck()] });
      pass(t, 0);
      expect(t.sc.state.turn.step).not.toBe('beginCombat');
    }
  });
});
