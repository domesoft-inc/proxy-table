// What the engine reads and says, for the readings the fifteenth audit by play put right (../playAudit15.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const read = (words: string, isSpell = false) => compileText(words, { isSpell });
const says = (words: string, isSpell = false): string => read(words, isSpell).map((a) => explainAbility(a)).join(' ');

describe('"You may put that card onto the battlefield. If you don\'t, put it into your hand"', () => {
  it('is said as the card says it, and a card brought back from exile still returns', () => {
    expect(says('Reveal cards from the top of your library until you reveal an Aura card. You may put that card onto the battlefield. If you don\'t, put it into your hand. Put the rest on the bottom of your library in a random order.', true)).toContain('You may put it onto the battlefield. If you don\'t, put it into your hand');
    expect(says('Exile target creature you control, then return it to the battlefield under your control.', true)).toMatch(/return it to the battlefield/i);
  });
});
