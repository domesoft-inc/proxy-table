import { describe, expect, it } from 'vitest';
import { linesOf, playerKey, remembered } from './monitors.js';

describe('the monitors beside the machines', () => {
  it('say who won and who lost the most where money is played for, and the best elsewhere', () => {
    const all: { name: string; card: Record<string, number> }[] = [{ name: 'Ann', card: { blackjack: 900, hoops: 40, chess: 1, shark: 125 } }, { name: 'Bo', card: { blackjack: -2000, hoops: 71 } }];
    expect(linesOf('blackjack', all).map((p) => [p.head, p.rows])).toEqual([['MOST WON', [{ name: 'Ann', value: 900 }]], ['MOST LOST', [{ name: 'Bo', value: -2000 }]]]);
    expect(linesOf('hoops', all)[0]).toMatchObject({ head: 'HIGH SCORES', rows: [{ name: 'Bo' }, { name: 'Ann' }] });
    expect(linesOf('chess', all)[0]!.head).toBe('MOST WINS');
    expect(linesOf('shark', all)[0]).toMatchObject({ head: 'OWES THE MOST', rows: [{ name: 'Ann', value: 125 }] });
  });

  it('remember friends from before, and nothing that is damaged', () => {
    expect([...remembered([['p:5', 'Bo', { hoops: 3 }], ['x'], null, ['n:cy', 'Cy', { hoops: 'many' }]])]).toEqual([['p:5', { name: 'Bo', card: { hoops: 3 } }]]);
    expect(remembered('x').size).toBe(0);
    expect([playerKey('Bo', 5), playerKey('Bo')]).toEqual(['p:5', 'n:bo']);
  });
});
