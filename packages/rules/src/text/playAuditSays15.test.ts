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

describe('a condition on who is attacking whom', () => {
  const recheck = (words: string): boolean => JSON.stringify(read(words)).includes('"recheck":true');
  it('said after an "if" it is asked again, said in the event it is not (CR 603.4)', () => {
    const asked = 'Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or planeswalkers you control, draw a card.';
    expect([recheck(asked), recheck('Whenever you attack with two or more creatures, draw a card.')]).toStrictEqual([true, false]);
    expect(says(asked)).toBe('Whenever an opponent attacks with creatures, if 2 or more of them are attacking you or a planeswalker you control, draw a card.');
  });
});

describe('incubate', () => {
  it('is one instruction: a token that enters with the counters (CR 701.53a)', () => {
    expect(read('Incubate 3.', true)).toMatchObject([{ kind: 'spell', effect: { steps: [{ op: 'token', n: 1, enters: { kind: '+1/+1', n: 3 } }] } }]);
    expect(says('Incubate 1.', true)).toBe('Create an Incubator token that enters with a +1/+1 counter on it.');
    expect(says('Whenever you cast a noncreature spell, incubate X, where X is that spell\'s mana value.')).toContain('that enters with X +1/+1 counters on it, where X is');
  });
});
