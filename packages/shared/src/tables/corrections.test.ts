// Cases a review found wrong once, each as it should be.
import { describe, expect, it } from 'vitest';
import { LIMIT, TABLE_GAMES, chessMoves, cleanOptions, solve, starMoves, type Face } from './index.js';

const seeded = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const dealt = (kind: keyof typeof TABLE_GAMES, players: number, options = {}): any => TABLE_GAMES[kind].deal(players, cleanOptions(TABLE_GAMES[kind], options)!, seeded(7));
const play = (kind: keyof typeof TABLE_GAMES, s: any, seat: number, m: unknown): string | void => TABLE_GAMES[kind].play(s, seat, m, seeded(9));

describe('corrections', () => {
  it('a game that is over takes no more moves', () => {
    const four = { ...dealt('connect4', 2), won: 0, turn: 1 };
    expect(play('connect4', four, 1, 3)).toBe('The game is over.');
    const tower = { ...dealt('jenga', 2), fell: 0, turn: 1 };
    expect(TABLE_GAMES.jenga.turn(tower)).toEqual([]);
    expect(play('jenga', tower, 1, { layer: 2, place: 1, shake: 0 })).toBe('The game is over.');
  });
  it('the computer answers a draw that is offered, whosever turn it is', () => {
    for (const offer of [0, 1]) {
      const s = { ...dealt('chess', 2), offer };
      expect(TABLE_GAMES.chess.bot(s, 1 - offer, seeded(1))).toEqual({ do: 'decline' });
    }
  });
  it('chess: a pawn’s double step that nothing can take in passing makes no new position', () => {
    const s = dealt('chess', 2);
    const go = (from: number, to: number): void => expect(play('chess', s, s.turn, chessMoves(s).find(([a, b]) => a === from && b === to))).toBeUndefined();
    go(52, 36);
    for (let i = 0; i < 2; i++) for (const [a, b] of [[1, 18], [62, 45], [18, 1], [45, 62]] as const) go(a, b);
    expect(s.end?.why).toBe('The same position three times');
  });
  it('a side pot takes no more from someone who left than the others put in', () => {
    const s = dealt('holdem', 6);
    const game = TABLE_GAMES.holdem;
    const player = (put: number, chips: number): object => ({ chips, cards: [0, 1], up: [false, false], live: true, bet: 0, put, acted: false, said: '', won: 0, drew: null, bot: false, hand: '' });
    // Seat 0 is all in for 100; seats 1 and 2 have 500 in. Seat 2 leaves, and another sits down there.
    Object.assign(s, { phase: 'bet', street: 3, board: [20, 21, 35, 36, 50], high: 0, turn: 1, button: 0, dead: 0, deadPuts: [], p: [player(100, 0), player(500, 500), player(500, 500), null, null, null] });
    Object.assign(s.p[0], { cards: [22, 23] });
    game.cash!.quit(s, 2);
    game.cash!.join(s, 2, 300);
    expect([s.dead, s.deadPuts]).toEqual([500, [500]]);
    for (let i = 0; i < 6 && s.phase !== 'show'; i++) {
      if (s.phase === 'deal') game.step!(s, seeded(3));
      else expect(play('holdem', s, s.turn, { do: 'call' })).toBeUndefined();
    }
    expect(s.p[0].won + s.p[1].won).toBe(1100);
    expect(s.p[0].won).toBeLessThanOrEqual(300);
  });
  it('Phase 10 gives up the right card of a set for the colour that follows', () => {
    const f = (n: number, c: number): Face => ({ n, c, k: false }) as unknown as Face;
    // Three fives are wanted of four, and the red one is needed for four of red.
    expect(solve([f(5, 0), f(5, 1), f(5, 2), f(5, 3), f(1, 0), f(2, 0), f(3, 0)], ['s3', 'c4'] as never)).not.toBeNull();
  });
  it('Uno: a challenge settles what was stacked before it too', () => {
    for (const guilty of [true, false]) {
      const s = dealt('uno', 3, { stack: 1 });
      Object.assign(s, { owed: 8, doubt: { by: 0, guilty }, turn: 1 });
      const had = s.hands.map((h: number[]) => h.length);
      expect(play('uno', s, 1, { do: 'doubt' })).toBeUndefined();
      expect(s.hands.map((h: number[], i: number) => h.length - had[i])).toEqual(guilty ? [8, 0, 0] : [0, 10, 0]);
    }
  });
  it('Fortune’s Road: children sell nothing for who has none, and a duel’s numbers pay', () => {
    const s = dealt('life', 2);
    s.drivers[0].numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    Object.assign(s, { phase: 'choose', turn: 0, ask: { kind: 'duel', title: '', picks: [{ label: '', small: '', worth: 1 }] } });
    const before = s.drivers[0].cash + s.drivers[1].cash;
    expect(play('life', s, 0, { do: 'pick', i: 0 })).toBeUndefined();
    expect(s.drivers[0].cash + s.drivers[1].cash - before).toBe(20);
  });
  it('Hearth & Harbour: both add-ons ask for the points of both, and a wall too many is refused', () => {
    const goal = (add: string): number => dealt('isles', 3, { add }).goal;
    expect(goal('both') - goal('none')).toBe(goal('cities') - goal('none') + goal('harbour') - goal('none'));
    const s = dealt('isles', 3, { add: 'cities' });
    for (let v = 0; v <= LIMIT.wall; v++) s.towns[v] = { seat: 0, size: 2, wall: v < LIMIT.wall };
    Object.assign(s, { phase: 'main', turn: 0 });
    s.deeds[0] = ['mason'];
    expect(play('isles', s, 0, { do: 'deed', kind: 'mason', v: LIMIT.wall })).toBe('You have no wall left.');
  });
  it('The Gizmo: the computer does not answer for who took its chair', () => {
    const s = dealt('gizmo', 2, { mode: 'all' });
    Object.assign(s, { phase: 'call', want: [1], bots: [], plan: [{ seat: 1, part: 1, ms: 500 }], ms: 3000 });
    TABLE_GAMES.gizmo.step!(s, seeded(1));
    expect([s.did[1], s.plan]).toEqual([-1, []]);
  });
  it('Monopoly: a debt is settled before a street is bought', () => {
    const s = dealt('monopoly', 2);
    Object.assign(s, { phase: 'buy', turn: 0, debts: [{ seat: 0, to: 1, amount: 10 }] });
    expect(TABLE_GAMES.monopoly.late!(s, 0)).not.toEqual({ do: 'pass' });
  });
  it('Chinese Checkers: one marble among another’s is not home', () => {
    for (const [others, home] of [[1, true], [9, false]] as const) {
      const s = dealt('chinese', 2);
      const goal: number[] = s.cells.flatMap((c: number, i: number) => (c === 2 ? [i] : []));
      const [from, to] = s.cells.flatMap((c: number, i: number) => (c || goal.includes(i) ? [] : goal.filter((h) => starMoves(s.cells.map(() => 0), i).has(h)).map((h) => [i, h])))[0];
      s.cells.fill(0);
      goal.filter((h) => h !== to).forEach((h, i) => (s.cells[h] = i < others ? 2 : 1));
      Object.assign(s, { turn: 0 });
      s.cells[from] = 1;
      expect(play('chinese', s, 0, [from, to])).toBeUndefined();
      expect(s.done).toEqual(home ? [0] : []);
    }
  });
  it('the open row is never left empty, however few cards there are', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = dealt('rails', 2);
      Object.assign(s, { phase: 'turn', turn: 0, offer: [null, null], open: [8, 8, 0, 1, 2], deck: [...Array(11).fill(8), 3, 8], thrown: [] });
      expect(TABLE_GAMES.rails.play(s, 0, { do: 'draw', open: 2 }, seeded(seed))).toBeUndefined();
      expect(s.open).toHaveLength(5);
    }
  });
  it('only what is for sale can be bought with fish', () => {
    const s = dealt('isles', 3, { add: 'harbour' });
    Object.assign(s, { phase: 'main', turn: 0 });
    for (const what of ['toString', ['chase'], 'nothing', 'card']) expect(play('isles', s, 0, { do: 'fish', what })).toBe('You have too few fish.');
    expect(s.fish[0]).toBe(0);
  });
});
