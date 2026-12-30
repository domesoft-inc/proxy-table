// What the engine says an ability does, for wordings where it said something else than it did, or read
// the words wrongly: found by comparing the explanations of real cards with what they print. Fourth round.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const says = (text: string, isSpell = false): string[] => compileText(text, { isSpell }).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));

describe("the exiled card's owner (CR 607.2a)", () => {
  const leaves = (what: string): string[] => says('When ~ enters, exile target creature.\nWhen ~ leaves the battlefield, ' + what);
  it('is said as it is printed, with the size of what is made', () => {
    expect(leaves("the exiled card's owner creates an X/X blue Bird creature token, where X is the mana value of the exiled card.")[1]).toBe("When ~ leaves the battlefield, the exiled card's owner creates an X/X blue Bird creature token, where X is the mana value of the exiled card.");
    expect(leaves("you gain life equal to the exiled card's mana value.")[1]).toBe('When ~ leaves the battlefield, you gain life equal to the mana value of the exiled card.');
  });
  it('needs another ability of the card that exiles', () => {
    expect(says("When ~ leaves the battlefield, the exiled card's owner draws a card.")).toStrictEqual(['none']);
    expect(says('When ~ leaves the battlefield, you gain life equal to the mana value of the exiled card.')).toStrictEqual(['none']);
    expect(says("Exile target creature. The exiled card's owner draws a card.", true)).not.toStrictEqual(['understood']);
  });
});
