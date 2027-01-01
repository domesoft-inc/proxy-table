// Where the fixes of one review meet wordings only the later cards use.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { playTable, written } from './testing/play.js';
import { placed } from './testing/scenario.js';

describe('"a creature with the greatest mana value among creatures and planeswalkers they control"', () => {
  const words = (what: string): string => 'Each opponent sacrifices ' + what + ' with the greatest mana value among creatures and planeswalkers they control.';
  const left = (what: string, walker: string): string[] => {
    const t = playTable({
      hands: [[written('Test Edict', 'Sorcery', '{B}', words(what))], []],
      battlefield: [[], [written('Test Ox', 'Creature — Ox', '{3}', '', { pt: '2/2' }), placed(written('Test Guide', 'Planeswalker — Guide', walker, '', { loyalty: '4' }), { counters: { loyalty: 4 } })]],
    });
    t.cast(0, 'Test Edict');
    return ['Test Ox', 'Test Guide'].filter((name) => t.sc.find(name).zone === 'battlefield');
  };
  it('is no creature when a planeswalker has it (CR 202.3)', () => {
    expect(left('a creature', '{5}')).toStrictEqual(['Test Ox', 'Test Guide']);
    expect(left('a creature', '{2}')).toStrictEqual(['Test Guide']);
  });
  it('is the planeswalker where that may be given up too', () => {
    expect(left('a creature or planeswalker', '{5}')).toStrictEqual(['Test Ox']);
    expect(left('a creature or planeswalker', '{2}')).toStrictEqual(['Test Guide']);
  });
  it('is said as it is', () => {
    const [a] = compileText(words('a creature'), { isSpell: true });
    expect(a && explainAbility(a)).toContain('among creatures and planeswalkers they control');
  });
});

describe('a mana ability whose other instruction has players draw anew', () => {
  const mana = (text: string): unknown => { const [a] = compileText(text, {}); return a?.kind === 'activated' && a.mana; };
  it('is none, as cards leave the library (CR 605.1a)', () => {
    expect(mana('{T}: Add {R}. Each player discards all the cards in their hand, then draws that many cards minus one.')).toBe(false);
    expect(mana('{T}: Add {R}. Each player discards all the cards in their hand, then creates that many 2/2 black Zombie creature tokens.')).toBe(true);
  });
});
