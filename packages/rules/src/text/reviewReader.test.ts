// Wordings a review found read wrongly: each is read as its words say, or left by hand as a whole
// line (docs/RULES-ENGINE.md section 3.1). Invented wordings only.
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, opts: Parameters<typeof compileText>[1] = {}): AbilityIR => {
  const all = compileText(text, opts);
  expect(all.length, text).toBe(1);
  return all[0] as AbilityIR;
};
const understood = (text: string, opts: Parameters<typeof compileText>[1] = {}): AbilityIR => {
  const a = one(text, opts);
  expect(a.conf, text).toBe('understood');
  return a;
};

describe('"is put into exile from the battlefield" says where it went', () => {
  it('the trigger keeps the zone and the explanation says it', () => {
    const a = understood('When ~ is put into exile from the battlefield, you gain 5 life.');
    expect(a.kind === 'triggered' && a.when).toStrictEqual({ ev: 'leaves', filter: { nameIsSelf: true }, to: ['exile'] });
    expect(explainAbility(a)).toBe('When ~ is put into exile from the battlefield, you gain 5 life.');
    const b = understood('When ~ dies or is put into exile from the battlefield, you gain 5 life.');
    expect(b.kind === 'triggered' && b.when).toStrictEqual({ ev: 'leaves', filter: { nameIsSelf: true }, to: ['graveyard', 'exile'] });
    expect(explainAbility(b)).toBe('When ~ dies or is put into exile from the battlefield, you gain 5 life.');
  });
});
