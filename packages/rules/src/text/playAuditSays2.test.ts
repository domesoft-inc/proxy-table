// What the engine says it does, for the readings the second audit by play put right (../playAudit2.test.ts).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects/automatic.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const says = (text: string): string => compileText(text, { isSpell: true }).map((a) => a.conf + ': ' + explainAbility(a)).join(' / ');
const automatic = (text: string): boolean => compileText(text, {}).every((a) => a.conf === 'understood' && isAutomatic(a));

describe('a static ability in quotes that a permanent is given', () => {
  const land = (quoted: string): boolean => automatic('{2}: Until end of turn, this land becomes a 2/1 Elemental creature with "' + quoted + '" It\'s still a land.');
  it('is carried out when it gives the permanent itself keywords or power, or others keywords, and by hand when it gives them more or who they are hangs on what they can do', () => {
    expect([land('During your turn, this creature has first strike.'), land('During your turn, this creature gets +2/+0.')]).toStrictEqual([true, true]);
    expect(land('Other creatures you control have flying.')).toBe(true);
    expect([land('Creatures you control with flying have haste.'), land('Other creatures you control are Goblins.'), land('Other creatures you control have "{T}: Add {G}."')]).toStrictEqual([false, false, false]);
  });
});

describe('where a card is, and in which order cards go', () => {
  it('"exile that card from your graveyard"', () => {
    expect(says('Whenever you discard a card, you may exile that card from your graveyard. If you do, you may play that card this turn.')).toContain('you may exile it from your graveyard. If you do');
  });
  it('the rest on the bottom in any order, in a random order, or neither', () => {
    const dig = (tail: string): string => says('Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom of your library' + tail);
    expect([dig(' in any order.'), dig(' in a random order.')].map((s) => /library( in [a-z ]*order)?\.$/.exec(s)?.[1])).toStrictEqual([' in any order', ' in a random order']);
  });
});
