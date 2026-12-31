// Turns and phases, played at a three-player table: each wording is written on an invented card,
// read by the text compiler and carried through engine.apply (CR 500.7, 500.8, 500.11, 505.1a,
// 506.4, 614.10, 725, 800.4). The fix that moves the game by hand is tried out of an extra turn and
// out of an extra phase.
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import type { GameState, Seat, Step } from './state.js';
import { viewFor } from './view.js';
import { aimAt, both, playTable, say, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

/** The same card under another name. */
const named = (card: CardSpec, name: string): CardSpec => ({ ...card, card: { ...card.card, name } });
const vanilla = (name: string, pt = '2/2') => written(name, 'Creature \u{2014} Bear', '{1}{G}', '', { pt });
const deck = (tag: string): CardSpec[] => Array.from({ length: 24 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const libs = (players = 3): CardSpec[][] => Array.from({ length: players }, (_x, s) => deck('S' + s));
type FixOp = Extract<Parameters<PlayTable['d']['act']>[1], { t: 'fix' }>['op'];
const fix = (t: PlayTable, seat: number, op: FixOp) => t.d.act(seat, { t: 'fix', op });
const mana = (t: PlayTable, seat: number, letters: string) => fix(t, seat, { op: 'addMana', seat, mana: [...letters] as never });

/** What was seen on the way: every step begun as "turn:seat:step", and the notes of the log. */
interface Seen { steps: string[]; notes: string[]; events: GameEvent[]; from?: number }
const seenOf = (events: readonly GameEvent[], into: Seen = { steps: [], notes: [], events: [] }): Seen => {
  for (const ev of events) {
    into.events.push(ev);
    if (ev.e.k === 'step') into.steps.push(ev.e.turn + ':' + ev.e.active + ':' + ev.e.step);
    if (ev.e.k === 'note') into.notes.push(ev.e.text);
  }
  return into;
};
/** Everyone takes their default (prompts by choose) until done holds. */
function advance(t: PlayTable, done: (s: GameState) => boolean, choose: Chooser = () => undefined): Seen {
  const seen: Seen = { steps: [], notes: [], events: [], from: t.sc.state.turn.number };
  for (let i = 0; i < 4000 && !done(t.sc.state); i++) {
    const waiting = waitingOn(t.sc.state)[0];
    if (!waiting) return seen;
    const action = defaultAnswer(t.sc.state, t.sc.lib, waiting.seat);
    if (!action) throw new Error('no default for seat ' + waiting.seat);
    if (action.t === 'answer') {
      const prompt = t.sc.state.pending?.prompts.find((p) => p.id === action.prompt) as Prompt;
      t.asked.push(prompt);
      seenOf(t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? action.answer }).events, seen);
    } else seenOf(t.d.act(waiting.seat, action).events, seen);
  }
  return seen;
}
const at = (active: number, step: Step, turnAfter = 0) => (s: GameState): boolean =>
  s.turn.active === active && s.turn.step === step && s.turn.number > turnAfter && s.turn.priority !== null && s.zones.stack.length === 0 && !s.pending;
/** Stops once so many more turns have begun and somebody has priority. */
const turnsLater = (t: PlayTable, n: number) => {
  const from = t.sc.state.turn.number;
  return (s: GameState): boolean => s.turn.number >= from + n && s.turn.priority !== null;
};
/** Whose turns began on the way, in order (the turn it started in is not one of them). */
const order = (seen: Seen): number[] => {
  const out: number[] = [];
  let last = String(seen.from ?? '');
  for (const s of seen.steps) {
    const [turn, seat] = s.split(':') as [string, string];
    if (turn !== last) out.push(Number(seat));
    last = turn;
  }
  return out;
};
/** The steps of one turn, in the order they began. */
const stepsOf = (seen: Seen, turn: number): string[] => seen.steps.filter((s) => s.startsWith(turn + ':')).map((s) => s.split(':')[2] as string);
/** Declares these creatures as attackers of that player whenever attackers are asked for. */
const attackWith = (names: string[], whom: Seat): Chooser => (prompt, t) => {
  if (prompt.body.k !== 'attackers') return undefined;
  const ids = names.map((n) => t.sc.all(n, { zone: 'battlefield' })[0]?.id);
  return { k: 'attackers', attacks: prompt.body.options.filter((o) => ids.includes(o.id)).map((o) => ({ id: o.id, target: { player: whom } })) };
};
const viewTurn = (t: PlayTable, seat: Seat) => viewFor(t.sc.state, t.sc.lib, seat).turn;
const tapped = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;
const status = (t: PlayTable, seat: Seat): string => t.sc.state.players[seat]?.status ?? '';

const secondWind = readCard('Test Second Wind', 'Sorcery', '{1}{U}', 'Take an extra turn after this one.');
const stolenHour = readCard('Test Stolen Hour', 'Instant', '{1}{U}', 'Take an extra turn after this one.');
const gift = readCard('Test Gift of Hours', 'Sorcery', '{1}{U}', 'Target player takes an extra turn after this one.');
const borrowed = readCard('Test Borrowed Time', 'Instant', '{1}{R}', "Take an extra turn after this one. At the beginning of that turn's end step, you lose the game.");
const curfew = readCard('Test Curfew', 'Instant', '{1}{U}', 'End the turn.');

describe('"Take an extra turn after this one" (CR 500.7)', () => {
  it('the extra turn comes next, and the turn order then goes on as if it had not been', () => {
    const t = playTable({ players: 3, hands: [[secondWind], [], []], libraries: libs() });
    expect(secondWind.extra[0]).toMatchObject({ kind: 'spell', effect: { steps: [{ op: 'extraTurn', who: 'you' }] } });
    const first = t.sc.state.turn.number;
    const cast = seenOf(t.cast(0, 'Test Second Wind'));
    expect(cast.notes).toStrictEqual(['Seat 1 takes an extra turn after this one (Test Second Wind).']);
    expect(t.sc.state.turn.extraTurns).toStrictEqual([0]);
    expect(viewTurn(t, 1).extra).toBeUndefined();
    const toExtra = advance(t, at(0, 'upkeep', first));
    expect(toExtra.notes).toContain('Seat 1 takes an extra turn.');
    expect([t.sc.state.turn.number, t.sc.state.turn.extra, t.sc.state.turn.extraTurns]).toStrictEqual([first + 1, { after: 0 }, []]);
    // Every viewer is told it is an extra turn.
    expect([viewTurn(t, 0).extra, viewTurn(t, 2).extra]).toStrictEqual([{ turn: true }, { turn: true }]);
    const seen = advance(t, turnsLater(t, 3));
    expect(order(seen)).toStrictEqual([1, 2, 0]);
    expect(t.sc.state.turn.extra).toBeUndefined();
    expect(viewTurn(t, 0).extra).toBeUndefined();
  });

  it("taken in another player's turn it follows that turn, and then the next player in order plays, not the same one again", () => {
    const t = playTable({ players: 3, hands: [[stolenHour], [], []], libraries: libs(), turn: { active: 1, priority: 1 } });
    t.d.pass(1);
    t.d.pass(2);
    t.cast(0, 'Test Stolen Hour');
    const seen = advance(t, turnsLater(t, 4));
    // Seat 1's turn ends; seat 0's extra turn; then seat 2, whose turn it would have been, then seat 0, then seat 1.
    expect(order(seen)).toStrictEqual([0, 2, 0, 1]);
  });

  it('of several extra turns the one made last is taken first', () => {
    const t = playTable({ players: 3, hands: [[secondWind], [stolenHour], []], libraries: libs() });
    t.cast(0, 'Test Second Wind');
    t.d.pass(0);
    t.cast(1, 'Test Stolen Hour');
    expect(t.sc.state.turn.extraTurns).toStrictEqual([1, 0]);
    const seen = advance(t, turnsLater(t, 4));
    expect(order(seen)).toStrictEqual([1, 0, 1, 2]);
  });

  it('"target player takes an extra turn", and two turns from one card', () => {
    const twice = readCard('Test Long Summer', 'Sorcery', '{3}{U}{U}', 'Take two extra turns after this one.');
    const t = playTable({ players: 3, hands: [[gift, twice], [], []], libraries: libs() });
    t.cast(0, 'Test Gift of Hours', aimAt([2]));
    expect(t.sc.state.turn.extraTurns).toStrictEqual([2]);
    mana(t, 0, 'UUUUU');
    t.cast(0, 'Test Long Summer');
    expect(t.sc.state.turn.extraTurns).toStrictEqual([0, 0, 2]);
    const seen = advance(t, turnsLater(t, 5));
    expect(order(seen)).toStrictEqual([0, 0, 2, 1, 2]);
  });
});

describe('an extra turn with something at its end step (CR 500.7, 603.7)', () => {
  it('"at the beginning of that turn\'s end step, you lose the game": asked in that turn only, and a yes makes the player lose', () => {
    expect(borrowed.extra[0]).toMatchObject({ effect: { steps: [{ op: 'extraTurn', who: 'you', atEndStep: { steps: [{ op: 'loseGame', who: 'you' }] } }] } });
    const t = playTable({ players: 3, hands: [[borrowed], [], []], libraries: libs() });
    const first = t.sc.state.turn.number;
    t.cast(0, 'Test Borrowed Time');
    // Nothing waits in the turn it was cast in: its end step passes.
    advance(t, at(0, 'upkeep', first));
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toStrictEqual([]);
    expect(t.sc.state.delayed.map((d) => [d.controller, d.when.step, d.duration])).toStrictEqual([[0, 'end', 'untilEOT']]);
    const seen = advance(t, turnsLater(t, 1), say(true));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').length).toBe(1);
    expect(status(t, 0)).toBe('lost');
    expect([status(t, 1), status(t, 2)]).toStrictEqual(['playing', 'playing']);
    expect(order(seen)).toStrictEqual([1]);
  });

  it('with no end step in that turn nothing happens: the turn was ended before it (CR 725.1e)', () => {
    const t = playTable({ players: 3, hands: [[borrowed, curfew], [], []], libraries: libs() });
    const first = t.sc.state.turn.number;
    t.cast(0, 'Test Borrowed Time');
    advance(t, at(0, 'main1', first));
    mana(t, 0, 'UU');
    t.cast(0, 'Test Curfew');
    expect(t.sc.state.delayed).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toStrictEqual([]);
    expect([status(t, 0), t.sc.state.turn.active]).toStrictEqual(['playing', 1]);
  });
});

describe('turn order with players who have left (CR 800.4)', () => {
  it('three players: an extra turn waiting for a player who leaves is never taken', () => {
    const t = playTable({ players: 3, hands: [[gift], [], []], libraries: libs() });
    t.cast(0, 'Test Gift of Hours', aimAt([2]));
    expect(t.sc.state.turn.extraTurns).toStrictEqual([2]);
    t.d.act(2, { t: 'concede' });
    expect(t.sc.state.turn.extraTurns).toStrictEqual([]);
    const seen = advance(t, turnsLater(t, 3));
    expect(order(seen)).toStrictEqual([1, 0, 1]);
  });

  it('four players: the order passes over a player who left, around an extra turn too', () => {
    const t = playTable({ players: 4, hands: [[secondWind], [], [], []], libraries: libs(4) });
    t.cast(0, 'Test Second Wind');
    t.d.act(1, { t: 'concede' });
    const seen = advance(t, turnsLater(t, 5));
    expect(order(seen)).toStrictEqual([0, 2, 3, 0, 2]);
  });

  it('four players: when the player the order goes on from leaves during the extra turn, the one after them plays next', () => {
    const t = playTable({ players: 4, hands: [[stolenHour], [], [], []], libraries: libs(4), turn: { active: 1, priority: 1 } });
    t.d.pass(1);
    t.d.pass(2);
    t.d.pass(3);
    t.cast(0, 'Test Stolen Hour');
    const first = t.sc.state.turn.number;
    advance(t, at(0, 'main1', first));
    expect(t.sc.state.turn.extra).toStrictEqual({ after: 1 });
    t.d.act(1, { t: 'concede' });
    const seen = advance(t, turnsLater(t, 3));
    expect(order(seen)).toStrictEqual([2, 3, 0]);
  });
});

describe('"After this phase, there is an additional combat phase" (CR 500.8, 505.1a, 506.1)', () => {
  const drums = readCard('Test War Drums', 'Sorcery', '{2}{R}', 'Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase followed by an additional main phase.');
  const charger = readCard('Test Charger', 'Creature \u{2014} Horse', '{2}{R}', 'Whenever Test Charger attacks, untap all creatures you control. After this phase, there is an additional combat phase. This ability triggers only once each turn.', '3/3');
  const spinner = readCard('Test Spinner', 'Creature \u{2014} Monk', '{1}{R}', 'Whenever Test Spinner attacks, you may pay {1}{R}. If you do, untap it, remove it from combat, and after this phase, there is an additional combat phase.', '2/2');
  const giant = readCard('Test Giant', 'Creature \u{2014} Giant', '{4}{R}', 'Whenever Test Giant attacks, if it has power 5 or greater, untap it after this phase and there is an additional combat phase after this one. This ability triggers only once each turn.', '5/5');

  it('a sorcery in the second main phase: the creatures that attacked untap, then a combat phase and a main phase more', () => {
    expect(drums.extra[0]).toMatchObject({ effect: { steps: [{ op: 'untap', what: { t: 'each', filter: { attackedThisTurn: true } } }, { op: 'extraPhase', phases: ['combat', 'main'] }] } });
    const t = playTable({ players: 3, hands: [[drums], [], []], battlefield: [[vanilla('Test Runner'), vanilla('Test Sitter')], [], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    advance(t, at(0, 'main2'), attackWith(['Test Runner'], 1));
    expect([t.life(1), tapped(t, 'Test Runner'), tapped(t, 'Test Sitter')]).toStrictEqual([38, true, false]);
    fix(t, 0, { op: 'tap', obj: t.sc.id('Test Sitter'), tapped: true });
    mana(t, 0, 'RRR');
    const cast = seenOf(t.cast(0, 'Test War Drums'));
    expect(cast.notes).toStrictEqual(['After this phase there is an extra combat phase and an extra main phase (Test War Drums).']);
    // Only the creature that attacked untapped.
    expect([tapped(t, 'Test Runner'), tapped(t, 'Test Sitter')]).toStrictEqual([false, true]);
    expect(t.sc.state.turn.extraPhases).toStrictEqual([{ phase: 'combat' }, { phase: 'main' }]);
    const combat = advance(t, at(0, 'beginCombat'));
    expect(combat.notes).toStrictEqual(['An extra combat phase begins.']);
    expect([viewTurn(t, 2).extra, t.sc.state.turn.extraPhase]).toStrictEqual([{ phase: true }, { resume: 'end' }]);
    const rest = advance(t, at(0, 'main2'), attackWith(['Test Runner'], 2));
    expect([t.life(1), t.life(2)]).toStrictEqual([38, 38]);
    expect(rest.notes).toStrictEqual(['An extra main phase begins.']);
    expect(viewTurn(t, 1).extra).toStrictEqual({ phase: true });
    const after = advance(t, turnsLater(t, 1));
    expect(stepsOf(after, turn)).toStrictEqual(['end', 'cleanup']);
    expect([t.sc.state.turn.extraPhase, t.sc.state.turn.extraPhases, viewTurn(t, 1).extra]).toStrictEqual([undefined, undefined, undefined]);
  });

  it('cast in the first main phase the extra phases come before the turn\'s own combat, and the extra main phase is a postcombat one', () => {
    const saga = written('Test Chronicle', 'Enchantment \u{2014} Saga', '{1}{G}', 'I, II, III, IV, V \u{2014} You gain 1 life.');
    const t = playTable({ players: 3, hands: [[drums], [], []], battlefield: [[saga], [], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    const lore = (): number => t.sc.find('Test Chronicle').counters.lore ?? 0;
    const before = lore();
    mana(t, 0, 'RRR');
    t.cast(0, 'Test War Drums');
    const seen = advance(t, turnsLater(t, 1));
    expect(stepsOf(seen, turn)).toStrictEqual(['beginCombat', 'declareAttackers', 'endCombat', 'main2', 'beginCombat', 'declareAttackers', 'endCombat', 'main2', 'end', 'cleanup']);
    // CR 505.1a, 715.3c: no lore counter in the additional main phase.
    expect(lore()).toBe(before);
  });

  it('an attack trigger: everything untaps and a second combat follows the first, once a turn', () => {
    const t = playTable({ players: 3, battlefield: [[charger], [], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    const seen = advance(t, turnsLater(t, 1), attackWith(['Test Charger'], 1));
    expect(stepsOf(seen, turn)).toStrictEqual([
      'beginCombat', 'declareAttackers', 'declareBlockers', 'combatDamage', 'endCombat',
      'beginCombat', 'declareAttackers', 'declareBlockers', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup',
    ]);
    expect(t.life(1)).toBe(34);
    expect(seen.notes.filter((n) => n.includes('extra combat phase'))).toStrictEqual(['After this phase there is an extra combat phase (Test Charger).', 'An extra combat phase begins.']);
  });

  it('"you may pay. If you do, untap it, remove it from combat, and ...": paid, it leaves combat and attacks in the extra phase; not paid, nothing more', () => {
    const paid = playTable({ players: 3, battlefield: [[spinner], [], []], libraries: libs() });
    const turn = paid.sc.state.turn.number;
    // With the trigger on the stack its controller has the mana ready.
    advance(paid, (s) => s.zones.stack.length > 0 && s.turn.priority === 0, attackWith(['Test Spinner'], 1));
    mana(paid, 0, 'RR');
    const seen = advance(paid, turnsLater(paid, 1), both(attackWith(['Test Spinner'], 1), say(true)));
    expect(paid.sc.state.turn.number).toBe(turn + 1);
    // The first attack deals nothing (it left combat, CR 506.4); the second one does.
    expect(stepsOf(seen, turn).filter((s) => s === 'beginCombat' || s === 'combatDamage')).toStrictEqual(['beginCombat', 'combatDamage']);
    expect(paid.life(1)).toBe(38);

    const not = playTable({ players: 3, battlefield: [[spinner], [], []], libraries: libs() });
    const seen2 = advance(not, turnsLater(not, 1), both(attackWith(['Test Spinner'], 1), say(false)));
    expect(stepsOf(seen2, not.sc.state.turn.number - 1).filter((s) => s === 'beginCombat')).toStrictEqual(['beginCombat']);
    expect(not.life(1)).toBe(38);
  });

  it('"untap it after this phase and there is an additional combat phase": it untaps as that phase begins', () => {
    expect(JSON.stringify(giant.extra[0])).toContain('{"op":"extraPhase","phases":["combat"],"untap":{"t":"it"}}');
    const t = playTable({ players: 3, battlefield: [[giant], [], []], libraries: libs() });
    advance(t, at(0, 'endCombat'), attackWith(['Test Giant'], 2));
    expect([tapped(t, 'Test Giant'), t.sc.state.turn.extraPhases]).toStrictEqual([true, [{ phase: 'combat', untap: [t.sc.id('Test Giant')] }]]);
    advance(t, (s) => s.turn.step === 'beginCombat' && s.turn.priority !== null);
    expect(tapped(t, 'Test Giant')).toBe(false);
    advance(t, turnsLater(t, 1), attackWith(['Test Giant'], 2));
    expect(t.life(2)).toBe(30);
  });

  it('an extra turn or phase in a sentence of its own after "If you do" is left to the players', () => {
    const vague = written('Test Sprinter', 'Creature \u{2014} Monk', '{1}{R}', 'Whenever Test Sprinter attacks, you may pay {2}{R}. If you do, untap all attacking creatures. After this phase, there is an additional combat phase.', { pt: '2/2' });
    expect(vague.extra[0]?.conf).toBe('none');
    expect(JSON.stringify(vague.extra[0])).not.toContain('extraPhase');
    expect(JSON.stringify(vague.extra[0])).toContain('After this phase, there is an additional combat phase');
  });
});

describe('skipping (CR 500.11, 614.10)', () => {
  const lullaby = readCard('Test Lullaby', 'Sorcery', '{1}{U}', 'Target player skips their next turn.');
  const longNap = readCard('Test Long Nap', 'Sorcery', '{2}{U}', 'Each player skips their next turn.');
  const emptyWell = readCard('Test Empty Well', 'Instant', '{U}', 'Target player skips their next draw step.');
  const truce = readCard('Test Truce', 'Instant', '{W}', 'Target player skips their next combat phase this turn.');
  const drought = readCard('Test Drought', 'Enchantment', '{1}{B}', 'Skip your draw step.');
  const stillness = readCard('Test Stillness', 'Enchantment', '{2}{U}', 'Your opponents skip their untap steps.');
  const vigil = readCard('Test Vigil', 'Enchantment', '{1}{W}', 'At the beginning of your upkeep, put a charge counter on Test Vigil.\nAs long as Test Vigil has fewer than two charge counters on it, skip your combat phase.');

  it('"target player skips their next turn": the order passes them by once', () => {
    const t = playTable({ players: 3, hands: [[lullaby], [], []], libraries: libs() });
    const cast = seenOf(t.cast(0, 'Test Lullaby', aimAt([1])));
    expect(cast.notes).toStrictEqual(['Seat 2 will skip their next turn (Test Lullaby).']);
    expect(t.sc.state.turn.skips).toStrictEqual([{ seat: 1, what: 'turn', by: 'Test Lullaby' }]);
    const turn = t.sc.state.turn.number;
    const seen = advance(t, turnsLater(t, 4));
    expect(order(seen)).toStrictEqual([2, 0, 1, 2]);
    expect(seen.notes).toContain('Seat 2 skips their turn (Test Lullaby).');
    // A skipped turn is no turn: the count goes on without it.
    expect(t.sc.state.turn.number).toBe(turn + 4);
    expect(t.sc.state.turn.skips).toBeUndefined();
  });

  it('"each player skips their next turn": everyone once, then the order goes on where it was', () => {
    const t = playTable({ players: 3, hands: [[longNap], [], []], libraries: libs() });
    mana(t, 0, 'UUU');
    t.cast(0, 'Test Long Nap');
    const seen = advance(t, turnsLater(t, 3));
    expect(order(seen)).toStrictEqual([1, 2, 0]);
    expect(seen.notes.filter((n) => n.includes('skips their turn'))).toStrictEqual(['Seat 2 skips their turn (Test Long Nap).', 'Seat 3 skips their turn (Test Long Nap).', 'Seat 1 skips their turn (Test Long Nap).']);
  });

  it('a player with an extra turn waiting who skips their next turn skips the extra one', () => {
    const t = playTable({ players: 3, hands: [[secondWind], [lullaby], []], libraries: libs() });
    t.cast(0, 'Test Second Wind');
    t.d.pass(0);
    fix(t, 1, { op: 'setStep', step: 'main1', active: null });
    expect(t.sc.state.turn.extraTurns).toStrictEqual([0]);
    // (An instant-speed copy of the sorcery, cast by the fix that puts it on the stack, would not be read; the skip is given by hand.)
    t.sc.state = { ...t.sc.state, turn: { ...t.sc.state.turn, skips: [{ seat: 0, what: 'turn', by: 'Test Lullaby' }] } };
    const seen = advance(t, turnsLater(t, 3));
    expect(seen.notes).toContain('Seat 1 skips their extra turn (Test Lullaby).');
    expect(order(seen)).toStrictEqual([1, 2, 0]);
  });

  it('"skips their next draw step": no card that turn, nothing at the beginning of it, and a card again the turn after', () => {
    const t = playTable({ players: 3, hands: [[emptyWell], [], []], libraries: libs() });
    t.cast(0, 'Test Empty Well', aimAt([1]));
    const turn = t.sc.state.turn.number;
    const hand = t.hand(1).length;
    const seen = advance(t, at(1, 'main1'));
    expect(stepsOf(seen, turn + 1)).toStrictEqual(['untap', 'upkeep', 'main1']);
    expect(seen.notes).toContain('Seat 2 skips their draw step (Test Empty Well).');
    expect(t.hand(1).length).toBe(hand);
    advance(t, at(1, 'main1', turn + 1));
    expect(t.hand(1).length).toBe(hand + 1);
  });

  it('"skips their next combat phase this turn": the turn goes from the first main phase to the second; unused, it is gone with the turn', () => {
    const t = playTable({ players: 3, hands: [[named(truce, 'Test Late Truce')], [truce], []], battlefield: [[vanilla('Test Runner')], [], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    t.d.pass(0);
    t.cast(1, 'Test Truce', aimAt([0]));
    const seen = advance(t, turnsLater(t, 1), attackWith(['Test Runner'], 1));
    expect(stepsOf(seen, turn)).toStrictEqual(['main2', 'end', 'cleanup']);
    expect(seen.notes).toContain('Seat 1 skips their combat phase (Test Truce).');
    expect(t.life(1)).toBe(40);
    // Said of a player who has no combat phase left this turn, it does nothing later.
    advance(t, at(1, 'main2'));
    t.d.pass(1);
    t.d.pass(2);
    mana(t, 0, 'W');
    t.cast(0, 'Test Late Truce', aimAt([1]));
    expect(t.sc.state.turn.skips?.length).toBe(1);
    const later = advance(t, at(1, 'main2', t.sc.state.turn.number));
    expect(t.sc.state.turn.skips).toBeUndefined();
    expect(later.steps.filter((s) => s.endsWith(':1:beginCombat')).length).toBe(1);
  });

  it('static: "skip your draw step" every turn of its controller only; "your opponents skip their untap steps"', () => {
    const t = playTable({ players: 3, battlefield: [[drought, stillness], [placed(vanilla('Test Sleeper'), { tapped: true })], []], libraries: libs() });
    expect(drought.extra[0]).toMatchObject({ kind: 'static', mods: [{ rule: { k: 'skip', who: 'you', what: 'draw' } }] });
    const turn = t.sc.state.turn.number;
    const hands = [t.hand(0).length, t.hand(1).length];
    const seen = advance(t, at(0, 'main1', turn));
    expect(stepsOf(seen, turn + 1)).toStrictEqual(['upkeep', 'draw', 'main1', 'beginCombat', 'declareAttackers', 'endCombat', 'main2', 'end', 'cleanup']);
    expect(stepsOf(seen, turn + 3)).toStrictEqual(['untap', 'upkeep', 'main1']);
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([hands[0], (hands[1] ?? 0) + 1]);
    expect(tapped(t, 'Test Sleeper')).toBe(true);
  });

  it('static with a condition: the combat phase is skipped while it holds', () => {
    const t = playTable({ players: 3, battlefield: [[vigil, vanilla('Test Runner')], [], []], libraries: libs() });
    expect(vigil.extra[1]).toMatchObject({ kind: 'static', mods: [{ rule: { k: 'skip', who: 'you', what: 'combat' } }], cond: { c: 'compare', cmp: '<', b: 2 } });
    const turn = t.sc.state.turn.number;
    const seen = advance(t, turnsLater(t, 7), attackWith(['Test Runner'], 1));
    // No counter yet, then one, then two: the third of its controller's turns has a combat phase.
    expect(stepsOf(seen, turn)).toStrictEqual(['main2', 'end', 'cleanup']);
    expect(stepsOf(seen, turn + 3)).not.toContain('beginCombat');
    expect(stepsOf(seen, turn + 6)).toContain('beginCombat');
    expect(t.life(1)).toBe(38);
  });
});

describe('"End the turn" and "end the combat phase" (CR 725)', () => {
  const rewind = readCard('Test Rewind', 'Instant', '{2}{U}', 'End the turn. Take an extra turn after this one.');
  const whistle = readCard('Test Whistle', 'Instant', '{1}{W}', 'End the combat phase.');
  const lamp = readCard('Test Lamp', 'Enchantment', '{1}{W}', 'At the beginning of your end step, you gain 1 life.');
  const insight = readCard('Test Insight', 'Sorcery', '{1}{U}', 'Draw two cards.');
  const sidestep = readCard('Test Sidestep', 'Instant', '{W}', 'Remove target attacking creature from combat.');

  it('the stack is exiled with the spell itself, the end step is not played, and the next turn begins', () => {
    const t = playTable({ players: 3, hands: [[insight], [curfew], []], battlefield: [[lamp], [], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    const hand = t.hand(0).length;
    t.put(0, 'Test Insight');
    t.d.pass(0);
    const seen = seenOf(t.cast(1, 'Test Curfew'));
    expect(seen.notes).toContain('Test Curfew ends the turn.');
    expect([t.sc.find('Test Insight').zone, t.sc.find('Test Curfew').zone]).toStrictEqual(['exile', 'exile']);
    expect(stepsOf(seen, turn)).toStrictEqual(['cleanup']);
    expect([t.sc.state.turn.active, t.sc.state.turn.number, t.hand(0).length, t.life(0)]).toStrictEqual([1, turn + 1, hand - 1, 40]);
  });

  it('during combat everything leaves combat and no damage is dealt', () => {
    const t = playTable({ players: 3, hands: [[], [curfew], []], battlefield: [[vanilla('Test Runner')], [], []], libraries: libs() });
    advance(t, at(0, 'declareBlockers'), attackWith(['Test Runner'], 1));
    t.d.pass(0);
    mana(t, 1, 'UU');
    t.cast(1, 'Test Curfew');
    expect([t.life(1), t.sc.state.turn.active, t.sc.state.turn.combat, tapped(t, 'Test Runner')]).toStrictEqual([40, 1, null, true]);
  });

  it('"End the turn. Take an extra turn after this one.": what the card says after it still happens', () => {
    const t = playTable({ players: 3, hands: [[], [rewind], []], libraries: libs() });
    t.d.pass(0);
    mana(t, 1, 'UUU');
    t.cast(1, 'Test Rewind');
    expect(t.sc.find('Test Rewind').zone).toBe('exile');
    expect([t.sc.state.turn.active, t.sc.state.turn.extra]).toStrictEqual([1, { after: 0 }]);
    const seen = advance(t, turnsLater(t, 2));
    expect(order(seen)).toStrictEqual([1, 2]);
  });

  it('"End the turn. Take an extra turn after this one. Exile ~.": the spell is exiled with the stack and the turn does end', () => {
    const pause = readCard('Test Long Pause', 'Instant', '{2}{U}', 'End the turn. Take an extra turn after this one. Exile Test Long Pause.');
    const t = playTable({ players: 3, hands: [[], [], [pause]], libraries: libs() });
    const turn = t.sc.state.turn.number;
    t.d.pass(0);
    t.d.pass(1);
    mana(t, 2, 'UUU');
    t.cast(2, 'Test Long Pause');
    expect([t.sc.find('Test Long Pause').zone, t.sc.state.turn.active, t.sc.state.turn.number, t.sc.state.turn.extra]).toStrictEqual(['exile', 2, turn + 1, { after: 0 }]);
  });

  it('as one mode of a modal spell, the same', () => {
    const modes = readCard('Test Slow Word', 'Instant', '{U}', 'Choose one \u{2014}\n\u{2022} Draw a card.\n\u{2022} End the turn. Take an extra turn after this one. Exile Test Slow Word.');
    const t = playTable({ players: 3, hands: [[], [modes], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    t.d.pass(0);
    t.cast(1, 'Test Slow Word', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect([t.sc.find('Test Slow Word').zone, t.sc.state.turn.active, t.sc.state.turn.number, t.sc.state.turn.extra]).toStrictEqual(['exile', 1, turn + 1, { after: 0 }]);
  });

  it('from an activated ability: the ability is gone with the stack, its source stays', () => {
    const glass = readCard('Test Hourglass', 'Artifact', '{3}', '{2}, {T}: End the turn.');
    const lampB = readCard('Test Beacon', 'Enchantment', '{1}{W}', 'At the beginning of each end step, you gain 1 life.');
    const t = playTable({ players: 3, battlefield: [[lampB], [glass], []], libraries: libs() });
    t.d.pass(0);
    mana(t, 1, 'UU');
    t.activate(1, 'Test Hourglass', 0);
    expect([t.sc.find('Test Hourglass').zone, t.sc.state.turn.active, t.sc.state.zones.stack.length, t.life(0)]).toStrictEqual(['battlefield', 1, 0, 40]);
    // The next end step is played as usual.
    advance(t, turnsLater(t, 1));
    expect(t.life(0)).toBe(41);
  });

  it('"end the combat phase": no damage, the end of combat step is not played, the second main phase follows; outside combat nothing happens', () => {
    const t = playTable({ players: 3, hands: [[named(whistle, 'Test Early Whistle')], [whistle], []], battlefield: [[vanilla('Test Runner')], [], []], libraries: libs() });
    const turn = t.sc.state.turn.number;
    // Outside combat: the spell resolves and does nothing (CR 725.2g).
    t.cast(0, 'Test Early Whistle');
    expect([t.sc.find('Test Early Whistle').zone, t.sc.state.turn.step]).toStrictEqual(['graveyard', 'main1']);
    advance(t, at(0, 'declareBlockers'), attackWith(['Test Runner'], 1));
    t.d.pass(0);
    mana(t, 1, 'WW');
    const seen = seenOf(t.cast(1, 'Test Whistle'));
    expect(seen.notes).toContain('Test Whistle ends the combat phase.');
    expect(stepsOf(seen, turn)).toStrictEqual(['main2']);
    expect([t.life(1), t.sc.state.turn.combat, t.sc.find('Test Whistle').zone]).toStrictEqual([40, null, 'exile']);
  });

  it('"remove target attacking creature from combat" (CR 506.4): it deals no damage and stays tapped', () => {
    const t = playTable({ players: 3, hands: [[], [sidestep], []], battlefield: [[vanilla('Test Runner'), vanilla('Test Walker')], [], []], libraries: libs() });
    advance(t, at(0, 'declareAttackers'), attackWith(['Test Runner', 'Test Walker'], 1));
    t.d.pass(0);
    mana(t, 1, 'W');
    t.cast(1, 'Test Sidestep', aimAt(['Test Runner']));
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Test Walker')]);
    advance(t, at(0, 'main2'));
    expect([t.life(1), tapped(t, 'Test Runner')]).toStrictEqual([38, true]);
  });
});

describe('moving the game by hand out of an extra turn or phase (the "Go to a step" fix)', () => {
  const drums = readCard('Test War Drums', 'Sorcery', '{2}{R}', 'After this main phase, there is an additional combat phase followed by an additional main phase.');

  it('out of an extra phase: the phases still waiting are dropped and said, and the turn goes on as a normal one', () => {
    const t = playTable({ players: 3, hands: [[drums], [], []], libraries: libs(), turn: { step: 'main2' } });
    const turn = t.sc.state.turn.number;
    mana(t, 0, 'RRR');
    t.cast(0, 'Test War Drums');
    advance(t, at(0, 'beginCombat'));
    expect([t.sc.state.turn.extraPhase, t.sc.state.turn.extraPhases]).toStrictEqual([{ resume: 'end' }, [{ phase: 'main' }]]);
    const fixed = seenOf(fix(t, 1, { op: 'setStep', step: 'main1', active: null }).events);
    expect(fixed.notes).toStrictEqual(['Dropped: an extra main phase that had not begun yet.', 'The game was in an extra phase; from here the turn goes on as a normal one.']);
    expect([t.sc.state.turn.extraPhase, t.sc.state.turn.extraPhases, viewTurn(t, 0).extra]).toStrictEqual([undefined, undefined, undefined]);
    const seen = advance(t, turnsLater(t, 1));
    expect(stepsOf(seen, turn)).toStrictEqual(['beginCombat', 'declareAttackers', 'endCombat', 'main2', 'end', 'cleanup']);
    expect(t.sc.state.turn.active).toBe(1);
  });

  it('to any step inside an extra turn: it stays that extra turn, and the one still waiting is kept', () => {
    const t = playTable({ players: 3, hands: [[secondWind, named(secondWind, 'Test Third Wind')], [], []], libraries: libs() });
    const first = t.sc.state.turn.number;
    t.cast(0, 'Test Second Wind');
    mana(t, 0, 'UU');
    t.cast(0, 'Test Third Wind');
    expect(t.sc.state.turn.extraTurns).toStrictEqual([0, 0]);
    advance(t, at(0, 'main2', first));
    const fixed = seenOf(fix(t, 2, { op: 'setStep', step: 'upkeep', active: null }).events);
    expect(fixed.notes.filter((n) => n.includes('extra'))).toStrictEqual([]);
    expect([t.sc.state.turn.extra, t.sc.state.turn.extraTurns, t.sc.state.turn.step]).toStrictEqual([{ after: 0 }, [0], 'upkeep']);
    const seen = advance(t, turnsLater(t, 2));
    expect(order(seen)).toStrictEqual([0, 1]);
  });

  it("to another player's turn out of an extra turn: it stops being one, the turns still waiting are dropped and said, and the order goes on from that player", () => {
    const t = playTable({ players: 3, hands: [[secondWind, named(secondWind, 'Test Third Wind')], [], []], libraries: libs() });
    const first = t.sc.state.turn.number;
    t.cast(0, 'Test Second Wind');
    mana(t, 0, 'UU');
    t.cast(0, 'Test Third Wind');
    advance(t, at(0, 'main1', first));
    expect([t.sc.state.turn.extra, t.sc.state.turn.extraTurns]).toStrictEqual([{ after: 0 }, [0]]);
    const fixed = seenOf(fix(t, 1, { op: 'setStep', step: 'main1', active: 2 }).events);
    expect(fixed.notes).toStrictEqual([
      'This was an extra turn of Seat 1; the turn order now goes on from Seat 3.',
      "Dropped: the extra turn waiting for Seat 1. To have one played after all, go to that player's turn by hand when it should come.",
    ]);
    expect([t.sc.state.turn.active, t.sc.state.turn.extra, t.sc.state.turn.extraTurns, t.sc.state.turn.extraTurnRiders, viewTurn(t, 0).extra]).toStrictEqual([2, undefined, [], undefined, undefined]);
    const seen = advance(t, turnsLater(t, 3));
    expect(order(seen)).toStrictEqual([0, 1, 2]);
    // And back again by hand, to any step.
    fix(t, 0, { op: 'setStep', step: 'declareAttackers', active: 0 });
    expect([t.sc.state.turn.active, t.sc.state.turn.step]).toStrictEqual([0, 'declareAttackers']);
  });

  it('an extra turn that waits with something for its end step is dropped whole', () => {
    const t = playTable({ players: 3, hands: [[borrowed], [], []], libraries: libs() });
    t.cast(0, 'Test Borrowed Time');
    expect(t.sc.state.turn.extraTurnRiders?.length).toBe(1);
    fix(t, 0, { op: 'setStep', step: 'main1', active: 1 });
    expect([t.sc.state.turn.extraTurns, t.sc.state.turn.extraTurnRiders]).toStrictEqual([[], undefined]);
    advance(t, turnsLater(t, 4), say(true));
    expect([status(t, 0), t.sc.state.delayed]).toStrictEqual(['playing', []]);
  });
});

describe('what is said about extra turns, and about the first turns of the game (CR 500.7, 614.10)', () => {
  const sage = readCard('Test Sage', 'Creature — Sphinx', '{1}', "~ can't attack during extra turns.", '4/4');
  /** How often its controller is asked what attacks before their next second main phase. */
  const attackers = (t: PlayTable): number => { let n = 0; advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main2', (p) => { if (p.body.k === 'attackers') n++; return undefined; }); return n; };

  it('"can\'t attack during extra turns": only in those', () => {
    const t = playTable({ hands: [[secondWind], []], battlefield: [[sage], []], libraries: libs(2) });
    t.cast(0, 'Test Second Wind');
    expect(attackers(t)).toBe(1);
    advance(t, (s) => s.turn.extra !== undefined);
    expect(attackers(t)).toBe(0);
    advance(t, turnsLater(t, 2));
    expect([attackers(t), t.sc.state.turn.extra]).toEqual([1, undefined]);
  });
  it('an opponent skips the extra turn they would begin; one\'s own is taken', () => {
    const grip = readCard('Test Grip', 'Enchantment', '{R}', 'If an opponent would begin an extra turn, that player skips that turn instead.');
    for (const [holder, next] of [[1, 1], [0, 0]] as const) {
      const t = playTable({ hands: [[secondWind], []], battlefield: holder === 1 ? [[], [grip]] : [[grip], []], libraries: libs(2) });
      const first = t.sc.state.turn.number;
      t.cast(0, 'Test Second Wind');
      advance(t, (s) => s.turn.number === first + 1);
      expect([t.sc.state.turn.active, t.sc.state.turn.extra !== undefined]).toEqual([next, next === 0]);
    }
  });
  it('a land that enters untapped on one\'s first three turns', () => {
    const land = readCard('Test Haven', 'Land', '', "~ enters tapped unless it's your first, second, or third turn of the game.\n{T}: Add {C}.");
    for (const [taken, tapped] of [[1, false], [3, false], [4, true]] as const) {
      const t = playTable({ hands: [[land], []], libraries: libs(2) });
      t.sc.state.players[0]!.turnsTaken = taken;
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Haven'), face: 'front' });
      expect(t.sc.find('Test Haven').status.tapped, String(taken)).toBe(tapped);
    }
  });
});
