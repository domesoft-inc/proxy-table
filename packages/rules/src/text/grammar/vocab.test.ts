import { describe, expect, it } from 'vitest';
import { lex } from '../lexer.js';
import { subtypeWord } from './vocab.js';

describe('the reader of a subtype word', () => {
  const read = (own: readonly string[], text: string) => subtypeWord(own)(lex(text), 0, { ownSubtypes: own, compileQuoted: () => [] });

  it('is kept for a list and still sees a subtype added to that list later', () => {
    const own: string[] = ['Zorbling'];
    expect(read(own, 'zorblings')).not.toBeNull();
    expect(read(own, 'quibbets')).toBeNull();
    const first = subtypeWord(own);
    expect(subtypeWord(own)).toBe(first);
    own.push('Quibbet');
    expect(read(own, 'quibbets')).not.toBeNull();
    expect(read(own, 'zorblings')).not.toBeNull();
  });
});
