// Readings a review found wrong, of the text alone.
import { describe, expect, it } from 'vitest';
import { replaceSelf, selfNames } from './normalize.js';

describe('F3: a run of capitals after "create" is no puzzle', () => {
  const names = selfNames('Test Odd');
  it('is looked through at once', () => {
    const start = Date.now();
    for (const run of ['A'.repeat(26), 'Aa '.repeat(1300), 'A'.repeat(3900), "A'-".repeat(1300)]) replaceSelf('Whenever Test Odd attacks, create ' + run + '.', names);
    expect(Date.now() - start).toBeLessThan(500);
  });
  it('and the name of a token made is left alone', () => {
    expect(replaceSelf('When Test Odd dies, create Ember Test Odd, a legendary 1/1 token.', names)).toBe('When ~ dies, create Ember Test Odd, a legendary 1/1 token.');
  });
});
