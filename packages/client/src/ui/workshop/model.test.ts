import { describe, expect, it } from 'vitest';
import type { Entry } from '../../workshop/doc.js';
import { filterEntries } from './model.js';

const entry = (name: string, state: Entry['state']): Entry => ({ index: 0, origin: 0, name, state });

describe('the card list', () => {
  it('filters by name without regard to case, and to changed, new and deleted cards', () => {
    const list = [entry('Alpha Ox', 'same'), entry('Beta Imp', 'changed'), entry('Gamma Ox', 'new'), entry('Delta Yak', 'deleted')];
    expect(filterEntries(list, ' oX ', false).map((e) => e.name)).toEqual(['Alpha Ox', 'Gamma Ox']);
    expect(filterEntries(list, '', true).map((e) => e.name)).toEqual(['Beta Imp', 'Gamma Ox', 'Delta Yak']);
    expect(filterEntries(list, '', false)).toEqual(list);
  });
});
