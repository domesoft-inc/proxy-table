// Sizes that count the cards in a hand (CR 402.3, 613.4c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { playTable, readCard, written } from './testing/play.js';

const being = (text: string) => readCard('Test Hoarder', 'Creature — Horror', '{3}{B}', text, '6/6');
const paper = written('Card Back', 'Sorcery', '{U}', 'You gain 1 life.');

describe('a size for each card in a hand', () => {
  it('goes down as well as up, and by more than one', () => {
    for (const [text, size] of [['~ gets -1/-1 for each card in your hand.', [4, 4]], ['~ gets +2/+0 for each card in your hand.', [10, 6]]] as const) {
      const card = being(text);
      expect(card.extra.every(isAutomatic)).toBe(true);
      const t = playTable({ hands: [[paper, paper], [paper]], battlefield: [[card], []] });
      const it = chars(t.sc.state, t.sc.lib, t.sc.id('Test Hoarder'));
      expect([it.power, it.toughness]).toEqual(size);
    }
  });

  it('follows the hand: a creature that shrank to nothing dies', () => {
    const t = playTable({ hands: [[paper], []], libraries: [[paper, paper, paper], []], battlefield: [[readCard('Test Hoarder', 'Creature — Horror', '{B}', '~ gets -1/-1 for each card in your hand.\n{0}: Draw a card.', '3/3')], []] });
    t.activate(0, 'Test Hoarder', 1);
    expect(t.sc.find('Test Hoarder').zone).toBe('battlefield');
    t.activate(0, 'Test Hoarder', 1);
    expect(t.sc.find('Test Hoarder').zone).toBe('graveyard');
  });
});
