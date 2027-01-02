import { describe, expect, it, vi } from 'vitest';
import { openPrompts, recordAnswer } from './agenda.js';
import * as multiplayer from './multiplayer.js';
import * as mulligan from './mulligan.js';
import type { Answer } from './prompts.js';
import type { GameState, Seat, TaskOf } from './state.js';
import { expectDefaultsValid } from './testing/harness.js';
import type { CardSpec, Scenario } from './testing/scenario.js';
import { commander, creature, expectInvariants, scenario } from './testing/scenario.js';


/** A 30-card deck of distinct invented cards for one seat. */
function deck(seat: number): CardSpec[] {
  return [commander('Chief ' + seat, '{G}', 2, 2), ...Array.from({ length: 30 }, (_, i) => creature('Card ' + seat + '-' + i, '{1}', 1, 1))];
}

function start(players: number, startingPlayer = 0): Scenario {
  const sc = scenario({ players, decks: Array.from({ length: players }, (_, s) => deck(s)) });
  sc.state.turn.startingPlayer = startingPlayer;
  sc.state.turn.active = startingPlayer;
  expectInvariants(sc.state, sc.lib);
  return sc;
}

it('a game that ends during the mulligans asks the one left nothing more', () => {
  const sc = start(2);
  drive(sc);
  expect(openPrompts(sc.state, 1)).toHaveLength(1);
  multiplayer.concede(sc.state, sc.lib, 0);
  expect(sc.state.stage).toBe('over');
  expect(openPrompts(sc.state)).toEqual([]);
});

/** Runs mulligan tasks until a prompt waits or the next task is not a mulligan task. */
function drive(sc: Scenario): void {
  for (let guard = 0; guard < 50; guard++) {
    const group = sc.state.pending;
    if (group && group.answers.some((a) => a === null)) return;
    const t = sc.state.agenda[sc.state.agenda.length - 1];
    if (!t || t.k !== 'mulligan') return;
    sc.state.agenda.pop();
    mulligan.runTask(sc.state, sc.lib, t as TaskOf<'mulligan'>);
    expectInvariants(sc.state, sc.lib);
  }
  throw new Error('the mulligans did not settle');
}

/** Answers the open prompt of each seat in turn, in the order given; checks every default first. */
function answer(sc: Scenario, answers: [Seat, Answer][]): void {
  expectDefaultsValid(sc.state, sc.lib);
  for (const [seat, a] of answers) {
    const p = openPrompts(sc.state, seat)[0];
    if (!p) throw new Error('no prompt for seat ' + seat);
    expect(mulligan.checkAnswer(sc.state, sc.lib, p, a)).toBeNull();
    expect(recordAnswer(sc.state, seat, p.id, a)).toBeNull();
  }
  drive(sc);
}

const keep: Answer = { k: 'mulligan', keep: true };
const mull: Answer = { k: 'mulligan', keep: false };
const hand = (s: GameState, seat: Seat): number => s.zones.hand[seat]!.length;
const askedSeats = (s: GameState): Seat[] => s.pending?.prompts.map((p) => p.seat) ?? [];

describe('London mulligan, two players (no free mulligan, CR 103.5)', () => {
  it('asks everyone at once, redraws, and has the keeper bottom one card per mulligan', () => {
    const sc = start(2, 1);
    drive(sc);
    expect(askedSeats(sc.state)).toStrictEqual([1, 0]);
    expect(sc.state.pending?.order).toBe('parallel');
    expect(sc.state.pending?.prompts.map((p) => p.body)).toStrictEqual([
      { k: 'mulligan', handSize: 7, free: false }, { k: 'mulligan', handSize: 7, free: false },
    ]);
    const oldHand = [...sc.state.zones.hand[1]!];
    answer(sc, [[1, mull], [0, keep]]);
    // Seat 1 has a new hand of seven; only seat 1 is asked in the next round.
    expect(sc.state.players[1]).toMatchObject({ mulligans: 1, kept: false });
    expect(sc.state.players[0]).toMatchObject({ mulligans: 0, kept: true });
    expect(hand(sc.state, 1)).toBe(7);
    expect(sc.state.zones.hand[1]).not.toStrictEqual(oldHand);
    expect(sc.state.zones.library[1]).toHaveLength(23);
    expect(askedSeats(sc.state)).toStrictEqual([1]);
    answer(sc, [[1, keep]]);
    // Now seat 1 bottoms one card, privately.
    const p = openPrompts(sc.state, 1)[0]!;
    expect(p.private).toBe(true);
    expect(p.body).toMatchObject({ k: 'bottom', n: 1 });
    const chosen = sc.state.zones.hand[1]![0]!;
    const chosenCard = sc.state.objects[chosen]!.card;
    expect(mulligan.checkAnswer(sc.state, sc.lib, p, { k: 'bottom', objs: [] })).toMatch(/exactly 1 card/);
    expect(mulligan.checkAnswer(sc.state, sc.lib, p, { k: 'bottom', objs: [sc.state.zones.hand[0]![0]!] })).toMatch(/your hand/);
    const before = sc.state.zones.library[1]!.length;
    answer(sc, [[1, { k: 'bottom', objs: [chosen] }]]);
    expect(hand(sc.state, 1)).toBe(6);
    expect(sc.state.zones.library[1]).toHaveLength(before + 1);
    // The bottom of a library is its first element.
    const bottomCard = sc.state.objects[sc.state.zones.library[1]![0]!]!;
    expect(bottomCard.card).toBe(chosenCard);
    expect(sc.state.agenda.map((t) => t.k)).toStrictEqual(['beginGame']);
    const events = sc.state.events.filter((e) => e.e.k === 'mulligan').map((e) => e.e);
    expect(events).toStrictEqual([
      { k: 'mulligan', seat: 1, keep: false, handSize: 7 },
      { k: 'mulligan', seat: 0, keep: true, handSize: 7 },
      { k: 'mulligan', seat: 1, keep: true, handSize: 6 },
    ]);
  });

  it('everyone keeping goes straight to the game', () => {
    const sc = start(2);
    drive(sc);
    answer(sc, [[0, keep], [1, keep]]);
    expect(sc.state.agenda.map((t) => t.k)).toStrictEqual(['beginGame']);
    expect(sc.state.pending).toBeNull();
  });

  it('the defaults keep', () => {
    const sc = start(2);
    drive(sc);
    answer(sc, sc.state.pending!.prompts.map((p) => [p.seat, p.default] as [Seat, Answer]));
    expect(sc.state.players.every((p) => p.kept)).toBe(true);
  });
});

describe('London mulligan, four players (first mulligan free, CR 103.5c)', () => {
  it('runs rounds until all keep; the free one costs no card', () => {
    const sc = start(4, 2);
    drive(sc);
    expect(askedSeats(sc.state)).toStrictEqual([2, 3, 0, 1]);
    expect(sc.state.pending?.prompts.every((p) => p.body.k === 'mulligan' && p.body.free)).toBe(true);
    answer(sc, [[2, keep], [3, mull], [0, mull], [1, keep]]);
    expect(askedSeats(sc.state)).toStrictEqual([3, 0]);
    expect(sc.state.pending?.prompts.map((p) => p.body.k === 'mulligan' && p.body.free)).toStrictEqual([false, false]);
    // Seat 3 keeps after its free mulligan: nothing to bottom. Seat 0 goes again.
    answer(sc, [[3, keep], [0, mull]]);
    expect(mulligan.cardsToBottom(sc.state, 3)).toBe(0);
    expect(askedSeats(sc.state)).toStrictEqual([0]);
    // The question says what keeping costs by now.
    expect(sc.state.pending?.prompts[0]!.body).toStrictEqual({ k: 'mulligan', handSize: 7, free: false, bottom: 1 });
    answer(sc, [[0, keep]]);
    expect(mulligan.cardsToBottom(sc.state, 0)).toBe(1);
    const p = openPrompts(sc.state, 0)[0]!;
    expect(p.body).toMatchObject({ k: 'bottom', n: 1 });
    answer(sc, [[0, p.default]]);
    expect([0, 1, 2, 3].map((s) => hand(sc.state, s))).toStrictEqual([6, 7, 7, 7]);
    expect(sc.state.agenda.map((t) => t.k)).toStrictEqual(['beginGame']);
  });

  it('nobody waits for another player to decide: all may answer at once, in any order', () => {
    const sc = start(4, 1);
    drive(sc);
    expect(openPrompts(sc.state).map((p) => p.seat)).toStrictEqual([1, 2, 3, 0]);
    answer(sc, [[0, mull], [3, keep], [1, mull], [2, keep]]);
    expect(sc.state.players.map((p) => p.kept)).toStrictEqual([false, false, true, true]);
    expect(askedSeats(sc.state)).toStrictEqual([1, 0]);
  });

  it('two players bottom at once, in parallel prompts', () => {
    const sc = start(4, 0);
    drive(sc);
    answer(sc, [[0, mull], [1, mull], [2, keep], [3, keep]]);
    answer(sc, [[0, mull], [1, mull]]);
    answer(sc, [[0, keep], [1, keep]]);
    expect(sc.state.pending?.order).toBe('parallel');
    expect(sc.state.pending?.prompts.map((p) => [p.seat, p.body.k === 'bottom' ? p.body.n : -1])).toStrictEqual([[0, 1], [1, 1]]);
    // Answered in either order.
    const [p0, p1] = sc.state.pending!.prompts;
    answer(sc, [[1, p1!.default], [0, p0!.default]]);
    expect([hand(sc.state, 0), hand(sc.state, 1)]).toStrictEqual([6, 6]);
  });

  it('a player who leaves during the mulligans is skipped', () => {
    const sc = start(3, 0);
    drive(sc);
    answer(sc, [[0, mull], [1, mull], [2, keep]]);
    multiplayer.concede(sc.state, sc.lib, 1);
    expectInvariants(sc.state, sc.lib);
    // Seat 1's open prompt was answered with its default; only seat 0 is asked.
    expect(askedSeats(sc.state)).toStrictEqual([0, 1]);
    expect(sc.state.pending?.answers[1]).toStrictEqual({ k: 'mulligan', keep: true });
    answer(sc, [[0, keep]]);
    expect(sc.state.agenda.map((t) => t.k)).toStrictEqual(['beginGame']);
    expect(sc.state.players[1]!.kept).toBe(false);
  });
});

describe('cardsToBottom (CR 103.5, 103.5c)', () => {
  it.each<[boolean, number, number]>([[false, 0, 0], [false, 1, 1], [false, 3, 3], [true, 0, 0], [true, 1, 0], [true, 2, 1], [true, 4, 3]])('free first %s, %i mulligans: %i', (free, n, expected) => {
    const sc = scenario({ settings: { freeFirstMulligan: free } });
    sc.state.players[0]!.mulligans = n;
    expect(mulligan.cardsToBottom(sc.state, 0)).toBe(expected);
  });

  it('a player who would bottom a whole hand keeps without being asked', () => {
    const sc = start(2);
    sc.state.players[0]!.mulligans = 7;
    drive(sc);
    expect(askedSeats(sc.state)).toStrictEqual([1]);
    expect(sc.state.players[0]!.kept).toBe(true);
  });
});

describe('a room that gives free mulligans', () => {
  it.each<[number, number, number]>([[0, 1, 1], [2, 1, 0], [2, 2, 0], [2, 3, 1]])('%i free, %i taken: %i', (freeMulligans, taken, expected) => {
    const sc = scenario({ settings: { freeFirstMulligan: true, freeMulligans } });
    sc.state.players[0]!.mulligans = taken;
    expect(mulligan.cardsToBottom(sc.state, 0)).toBe(expected);
  });
});

describe('a hand made smaller by a fix', () => {
  it('is never said to lose more cards than it has', () => {
    const sc = start(2);
    for (const id of sc.state.zones.hand[1]!.splice(3)) {
      sc.state.objects[id]!.zone = 'library';
      sc.state.zones.library[1]!.push(id);
    }
    sc.state.players[1]!.mulligans = 5;
    drive(sc);
    expect(sc.state.pending!.prompts.find((p) => p.seat === 1)!.body).toStrictEqual({ k: 'mulligan', handSize: 3, free: false, bottom: 3 });
  });
});
