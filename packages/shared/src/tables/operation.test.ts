import { describe, expect, it } from 'vitest';
import { AILMENTS, OPERATION, type OperationState } from './steady.js';

const half = (): number => 0.5;
const dealt = (players: number): OperationState => Object.assign(OPERATION.deal(players, { level: 2 }, half), { turn: 0, offer: [1, 4, 8] });
const play = (s: OperationState, seat: number, ...moves: object[]): (string | void)[] => moves.map((m) => OPERATION.play(s, seat, m, half));
const pays = (what: number): number => AILMENTS[what]!.pays;

describe('Operation', () => {
  it('pays in full, half after a touch, and half as much again for a clean quick one', () => {
    for (const [moves, part] of [[[{ do: 'out' }], 1], [[{ do: 'touch' }, { do: 'out', fast: true }], 0.5], [[{ do: 'out', fast: true }], 1.5]] as const) {
      const s = dealt(2);
      expect(play(s, 0, { do: 'pick', what: 4 }, ...moves).every((r) => r === undefined)).toBe(true);
      expect(s.cash).toEqual([pays(4) * part, 0]);
      expect(s.left).not.toContain(4);
      expect(s.turn).toBe(1);
    }
  });
  it('pays double for what the doctor before botched, until something comes out', () => {
    const s = dealt(2);
    play(s, 0, { do: 'pick', what: 8 }, { do: 'touch' }, { do: 'touch' });
    expect(s).toMatchObject({ turn: 1, double: 8, calm: 4, card: null, touched: 0, cash: [0, 0] });
    expect(s.offer).toContain(8);
    play(s, 1, { do: 'pick', what: 8 }, { do: 'out' });
    expect(s).toMatchObject({ cash: [0, pays(8) * 2], double: null });
  });
  it('is over when the patient has had enough: the most money wins, and alone you lose', () => {
    for (const [players, won] of [[1, []], [2, [1]]] as const) {
      const s = dealt(players);
      if (players === 2) s.cash[1] = 100;
      while (!OPERATION.over(s)) play(s, s.turn, { do: 'pick', what: s.offer[0] }, { do: 'late' });
      expect(s.calm).toBe(0);
      expect(OPERATION.over(s)).toEqual(won);
    }
  });
  it('takes no move that makes no sense', () => {
    const s = dealt(2);
    expect(play(s, 1, { do: 'pick', what: 4 })[0]).toBe('It is not your turn.');
    expect(play(s, 0, { do: 'out' }, { do: 'pick', what: 0 }, { do: 'pick', what: 4 }, { do: 'pick', what: 1 }, { do: 'at', part: 2 }, { do: 'at' }, {}).map(Boolean)).toEqual([true, true, false, true, true, true, true]);
    expect(s.cash).toEqual([0, 0]);
  });
  it('goes on for someone slow only by ending their operation', () => {
    const s = dealt(2);
    expect(OPERATION.late!(s, 0)).toBeNull();
    play(s, 0, { do: 'pick', what: 4 });
    expect(OPERATION.late!(s, 0)).toEqual({ do: 'late' });
  });
});
