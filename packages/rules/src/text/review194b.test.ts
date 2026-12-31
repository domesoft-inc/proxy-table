// Readings a review found wrong, of the text alone.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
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

/** What is said of the whole text, when it was understood; its confidence otherwise. */
const says = (text: string, isSpell = true): string => { const [a] = compileText(text, isSpell ? { isSpell } : {}); return a === undefined || a.conf !== 'understood' ? String(a?.conf) : explainAbility(a); };

describe('F77: a mana ability that takes a card from the library', () => {
  const mana = (text: string): unknown => { const [a] = compileText(text, {}); return a?.kind === 'activated' && a.mana; };
  it('is none (CR 605.1a)', () => {
    expect(mana('{T}: Add {G}. Look at the top card of your library. Put it into your hand.')).toBe(false);
    // Cards looked at with "scry" never leave the library (CR 701.22a).
    expect(mana('{T}: Add {G}. Scry 1.')).toBe(true);
  });
});
