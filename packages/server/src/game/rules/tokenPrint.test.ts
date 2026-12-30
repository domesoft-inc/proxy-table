// Which of a player's chosen printings a token shows.
import { describe, expect, it } from 'vitest';
import { tokenPrint } from './host.js';

describe('tokenPrint', () => {
  it('keeps to the entry of exactly that name', () => {
    const chosen = [{ name: 'Gremlin', set: 'AAA', num: '1' }, { name: 'Gremlin ', set: 'BBB', num: '2' }];
    for (let i = 0; i < 8; i++) expect(tokenPrint(chosen, { name: 'Gremlin' }, 'o' + i)?.set).toBe('AAA');
  });
});
