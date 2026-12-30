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
