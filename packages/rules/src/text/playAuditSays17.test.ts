// What the engine reads and says, for the readings the seventeenth audit by play put right (../playAudit17.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const read = (words: string, isSpell = false) => compileText(words, { isSpell });
const says = (words: string, isSpell = false): string => read(words, isSpell).map((a) => explainAbility(a)).join(' ');
/** The instruction that puts the counters or deals the damage, and the thing its amount is of. */
const amountOf = (words: string, isSpell = false): string => /"stat":"[a-zA-Z]+","of":\{"t":"(\w+)"/.exec(JSON.stringify(read(words, isSpell)))?.[1] ?? 'nothing';

describe('"... target creature, where X is that creature\'s power" (CR 608.2c)', () => {
  it('is the target after an event about ~ itself', () => {
    const words = "When ~ enters, put X +1/+1 counters on target creature, where X is that creature's power.";
    expect([amountOf(words), says(words)]).toStrictEqual(['target', words]);
    expect(amountOf("When ~ enters, ~ deals X damage to target creature, where X is that creature's power.")).toBe('target');
  });
  it('and the creature of the event after any other; "its power" there is not touched', () => {
    expect(amountOf("Whenever another creature you control enters, put X +1/+1 counters on target creature, where X is that creature's power.")).toBe('it');
    expect(amountOf('When ~ enters, ~ deals damage equal to its power to target creature.')).toBe('it');
  });
  it('"its power" beside the target of a spell or an activated ability is the target\'s', () => {
    expect(amountOf('Target creature gets +X/+0 until end of turn, where X is its power.', true)).toBe('target');
    expect(amountOf('{4}: Target creature gets +X/+0 until end of turn, where X is its power.')).toBe('target');
    expect(amountOf("Target creature you control gets +1/+0 until end of turn. It deals damage equal to its power to target creature you don't control.", true)).toBe('it');
  });
});

describe('"Discard your hand. If you do, ..."', () => {
  it('asks whether the hand was discarded, not whether a card was (CR 118.5)', () => {
    expect(says('Discard your hand. If you do, draw three cards.', true)).toMatch(/if your hand was discarded this way/i);
    expect(says('Discard a card. If you do, draw three cards.', true)).toMatch(/if a card was discarded this way/i);
  });
});
