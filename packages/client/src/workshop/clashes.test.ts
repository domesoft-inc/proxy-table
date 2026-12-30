import { describe, expect, it } from 'vitest';
import { clashes, summarize } from './clashes.js';
import { card, setFile } from './testKit.js';

const num = (name: string, n: string): string => card(name).replace('num="1"', `num="${n}"`);

describe('cards that clash', () => {
  const mine = summarize(setFile(num('Alpha Ox', '1'), num('Beta Imp', '001'), num('Gamma Elk', ''), num('delta yak ', '')));
  const others = [{ set: 'Other', cards: summarize(setFile(num('Delta Yak', '1'))) }];

  it('lists the name, cost and number of each card', () => {
    expect(mine[0]).toMatchObject({ name: 'Alpha Ox', number: '1', manaCost: '2W', colors: 'W' });
  });

  it('by number within the set, by name across all sets', () => {
    expect(clashes(mine, others, 'Mine')).toEqual([
      { number: ['Beta Imp'], name: [] },
      { number: ['Alpha Ox'], name: [] },
      { number: [], name: [] },
      { number: [], name: ['Other'] },
    ]);
  });

  it('names its own set for two of a name in one set', () => {
    const two = summarize(setFile(num('Alpha Ox', '1'), num('Alpha Ox', '2')));
    expect(clashes(two, [], 'Mine')[0]!.name).toEqual(['Mine']);
  });
});
