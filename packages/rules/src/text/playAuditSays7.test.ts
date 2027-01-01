// What the engine reads and says, for the readings the seventh audit by play put right (../playAudit7.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const read = (text: string) => compileText(text, { isSpell: true });
const says = (text: string): string => read(text).map((a) => a.conf + ': ' + explainAbility(a)).join(' / ');

describe('"if it was an artifact" asks what it was, not where it went (CR 608.2h, 903.9b)', () => {
  it('is read as a question about the object alone', () => {
    const text = "Return target nonland permanent to its owner's hand. If it was an artifact, draw a card.";
    expect(JSON.stringify(read(text))).toContain('"was":true');
    expect(says(text)).toMatch(/^understood: .*[Ii]f it was an artifact, draw a card\.$/);
  });
  it('"if a creature card is exiled this way" still asks whether it arrived', () => {
    const text = 'Exile target card from a graveyard. If a creature card was exiled this way, draw a card.';
    expect(JSON.stringify(read(text))).not.toContain('"was"');
    expect(says(text)).toContain('this way');
  });
});
