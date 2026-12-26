// The explanation says everything the reading will do: a payment that stops a counter, what X is,
// counters a returned card gets, whose untap step, what an Aura is on, and damage that is prevented.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const bare = (text: string, isSpell: boolean) => compileText(text, { isSpell }).map((a) => ({ ...a, span: null }));

describe('the explanation leaves nothing of the reading out', () => {
  it.each<[string, string, boolean]>([
    ['Counter target noncreature spell unless its controller pays {1}.', 'Counter target noncreature spell unless its controller pays {1}.', true],
    ['{T}: Add X mana in any combination of colors, where X is the number of creatures you control with defender.', '{T}: Add X mana in any combination of colors, where X is the number of creatures you control with defender.', false],
    ["When ~ dies, create an X/X black Horror creature token, where X is ~'s power.", "When ~ dies, create an X/X black Horror creature token, where X is ~'s power.", false],
    ["Whenever a creature you control dies, return it to the battlefield under its owner's control with a flying counter on it.", "Whenever a creature you control dies, return it to the battlefield under its owner's control with a flying counter on it.", false],
    ['Enchanted land has "{T}: Draw a card."', 'Enchanted land has "{T}: Draw a card.".', false],
    ['Enchanted permanent has flying.', 'Enchanted permanent has flying.', false],
    ['Enchanted creature has flying.', 'Enchanted creature has flying.', false],
    ["Enchanted permanent doesn't untap during its controller's untap step.", "Enchanted permanent doesn't untap during its controller's untap step.", false],
    ["~ doesn't untap during your untap step.", "~ doesn't untap during your untap step.", false],
    ['Prevent all combat damage that would be dealt to ~.', 'Prevent all combat damage that would be dealt to ~.', false],
    ['Prevent all combat damage that would be dealt to attacking creatures you control.', 'Prevent all combat damage that would be dealt to attacking creatures you control.', false],
  ])('%s', (text, said, isSpell) => {
    const got = compileText(text, { isSpell });
    expect(got.map((a) => a.conf)).toStrictEqual(['understood']);
    expect(explainAbility(got[0]!)).toBe(said);
    // And what it says reads back to the same ability.
    expect(bare(said.replace(/"\.$/, '"'), isSpell)).toStrictEqual(bare(text, isSpell));
  });

  it('"it deals" in "If ..., it deals N damage ... instead" is the same source, not the creatures dealt damage', () => {
    const [a] = compileText('~ deals 1 damage to each creature and each player. If you control a Forest, it deals 3 damage to each creature and each player instead.', { isSpell: true });
    expect(a?.conf).toBe('understood');
    expect(JSON.stringify(a)).not.toContain('"from":{');
    expect(explainAbility(a!)).not.toMatch(/each creature deals/);
  });
});
