// What the engine reads and says, for the readings the thirteenth audit by play put right (../playAudit13.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

describe('the rest of the cards revealed (CR 401.4)', () => {
  const said = (rest: string): string[] => compileText('Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library' + rest + '.', { isSpell: true }).map((a) => explainAbility(a));
  it('in any order or in a random one', () => {
    expect(said(' in any order')[0]).toContain('the rest on the bottom of your library in any order');
    expect(said(' in a random order')[0]).toContain('the rest on the bottom of your library in a random order');
  });
});
