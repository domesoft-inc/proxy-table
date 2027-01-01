// What the engine reads and says, for the readings the eleventh audit by play put right (../playAudit11.test.ts).
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const read = (words: string): AbilityIR[] => compileText(words, { isSpell: true });

describe('a spell to cast while the effect resolves, and a card', () => {
  const free = ' without paying its mana cost.';
  const castOf = (words: string): unknown[] => read(words).flatMap((a) => (a.kind === 'spell' ? a.effect.steps.map((s) => (s.op === 'castNow' ? [s.what, s.only] : s.op)) : []));
  it('a spell is asked of what is cast (only), a card of the card there; each is said as it was written', () => {
    const spell = 'You may cast a spell with mana value 4 or less from your hand' + free;
    const card = 'You may cast an instant or sorcery card from your graveyard' + free;
    expect(castOf(spell)).toStrictEqual([[{ t: 'each', filter: { controller: 'you', zone: 'hand' } }, { manaValue: ['<=', 4] }]]);
    expect(castOf(card)).toStrictEqual([[{ t: 'each', filter: { controller: 'you', types: ['instant', 'sorcery'], zone: 'graveyard' } }, undefined]]);
    expect([spell, card].map((words) => read(words).map((a) => explainAbility(a)))).toStrictEqual([[spell], [card]]);
  });
});
