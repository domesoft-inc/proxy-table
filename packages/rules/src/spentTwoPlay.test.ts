// Two instructions with the mana each waits for in one sentence, and "if {U}{B} was spent" (CR 601.2h, 608.2c).
import { describe, expect, it } from 'vitest';
import { basic } from './testing/scenario.js';
import { playTable, readCard, readings, written } from './testing/play.js';

const lands = (...n: string[]) => n.map((x) => basic(x as 'Forest'));

describe('mana spent, two at a time', () => {
  it('"{U}{B} was spent" wants one of each', () => {
    const card = readCard('Test Read', 'Sorcery', '{2}', 'Draw a card. If {U}{B} was spent to cast this spell, you gain 5 life.');
    const deck = Array(3).fill(written('Card Back', 'Sorcery', '{U}', 'Draw a card.'));
    for (const [a, b, life] of [['Island', 'Swamp', 45], ['Island', 'Island', 40], ['Swamp', 'Forest', 40]] as const) {
      const t = playTable({ pools: ['', ''], hands: [[card], []], libraries: [deck, deck], battlefield: [lands(a, b), []] });
      t.cast(0, 'Test Read');
      expect(t.life(0)).toBe(life);
    }
  });
  it('of a permanent as it enters', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{2}', 'When ~ enters, if {B}{R} was spent to cast it, you gain 1 life.', '1/1');
    for (const [a, b, life] of [['Swamp', 'Mountain', 41], ['Swamp', 'Swamp', 40]] as const) {
      const t = playTable({ pools: ['', ''], hands: [[imp], []], battlefield: [lands(a, b), []] });
      t.cast(0, 'Test Imp');
      expect(t.life(0)).toBe(life);
    }
  });
  it('each half waits for its own mana', () => {
    const card = readCard('Test Dawn', 'Sorcery', '{X}{G/W}', 'You gain X life if {G} was spent to cast this spell and X life if {W} was spent to cast this spell.');
    for (const [land, life] of [[['Forest', 'Plains', 'Forest'], 44], [['Forest', 'Forest', 'Forest'], 42]] as const) {
      const t = playTable({ pools: ['', ''], hands: [[card], []], battlefield: [lands(...land), []] });
      t.cast(0, 'Test Dawn', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
      expect(t.life(0)).toBe(life);
    }
  });
  it('the same mana twice is not this wording', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{2}', 'If {G}{W}{U} was spent to cast this spell, you gain 5 life.'))).not.toEqual(['understood']);
  });
});
