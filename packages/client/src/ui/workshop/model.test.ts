import { describe, expect, it } from 'vitest';
import type { Entry } from '../../workshop/doc.js';
import { filterEntries, uploadMessage } from './model.js';

const entry = (name: string, state: Entry['state']): Entry => ({ index: 0, origin: 0, name, state });

describe('what Files to upload says', () => {
  it('names the sets to hold back, or that there is nothing', () => {
    expect(uploadMessage({ files: ['A.xml'], held: [] })).toBe('');
    expect(uploadMessage({ files: [], held: [] })).toBe('Nothing to upload yet.');
    expect(uploadMessage({ files: ['A.xml'], held: ['B.xml'] })).toContain('Do not upload B.xml yet');
    expect(uploadMessage({ files: [], held: ['B.xml'] })).toContain('Do not upload B.xml yet');
    expect(uploadMessage({ files: ['A.xml'], held: [], uncopied: true })).toContain('Documents');
  });
});

describe('the card list', () => {
  it('filters by name without regard to case, and to changed, new and deleted cards', () => {
    const list = [entry('Alpha Ox', 'same'), entry('Beta Imp', 'changed'), entry('Gamma Ox', 'new'), entry('Delta Yak', 'deleted')];
    expect(filterEntries(list, ' oX ', false).map((e) => e.name)).toEqual(['Alpha Ox', 'Gamma Ox']);
    expect(filterEntries(list, '', true).map((e) => e.name)).toEqual(['Beta Imp', 'Gamma Ox', 'Delta Yak']);
    expect(filterEntries(list, '', false)).toEqual(list);
  });
});
