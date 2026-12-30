// What the engine reads, for the readings the sixth audit by play put right (../playAudit6.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';

describe('how many targets', () => {
  const max = (words: string): unknown => /"max":(\d+)/.exec(JSON.stringify(compileText('Tap ' + words + ' target creatures.', { isSpell: true })))?.[1];
  it('"up to one hundred" is a hundred; other numbers stay as they were', () => {
    expect(['up to one hundred', 'up to two', 'any number of'].map(max)).toStrictEqual(['100', '2', '99']);
  });
});
