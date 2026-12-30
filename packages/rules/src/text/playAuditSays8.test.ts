// What the engine reads, for the readings the eighth audit by play put right (../playAudit8.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';

const ir = (words: string, isSpell = false): string => JSON.stringify(compileText(words, { isSpell }));

describe('"another target card from your graveyard" of a trigger on dying', () => {
  const than = (when: string): unknown => /"notRef":(\{[^}]*\})/.exec(ir(when + ', return another target creature card from your graveyard to your hand.'))?.[1];
  it('is another than what died, also when that is the source; elsewhere it is not said of a card that died', () => {
    expect([than('When ~ dies'), than('Whenever a creature you control dies'), than('When ~ enters')]).toStrictEqual(['{"t":"it"}', '{"t":"it"}', undefined]);
  });
});

describe('the rest on the bottom of the library', () => {
  const ordered = (order: string): boolean => ir('Whenever a creature you control enters, you may look at the top X cards of your library, where X is that creature\'s power. If you do, put one of those cards on top of your library and the rest on the bottom of your library in ' + order + ' order.').includes('"order":true');
  it('"in any order" is asked, "in a random order" is not', () => {
    expect([ordered('any'), ordered('a random')]).toStrictEqual([true, false]);
  });
});
