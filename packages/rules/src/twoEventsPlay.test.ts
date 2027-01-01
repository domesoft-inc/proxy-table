// "At the beginning of your upkeep and whenever you cast a red spell, ...": one line with two events is
// two abilities with the same effect (CR 603.2), each triggering for its own event.
import { describe, expect, it } from 'vitest';
import { countersOf, playTable, readCard, readings, written } from './testing/play.js';

describe('what is read', () => {
  const read = (text: string): string[] => readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }));
  it.each([
    'At the beginning of your upkeep and whenever you cast a red spell, put a charge counter on ~.',
    'When you cycle ~ and when ~ dies, draw a card.', 'When ~ enters and when you sacrifice it, scry 1.',
  ])('two abilities: %s', (text) => { expect(read(text)).toStrictEqual(['understood', 'understood']); });
  it.each([
    // "It" is not the card itself here, and one count of what "this ability" did cannot be two.
    'Whenever another creature you control enters and whenever it attacks, draw a card.',
    'At the beginning of your upkeep and whenever you cast a red spell, draw a card. If this is the second time this ability has resolved this turn, you gain 2 life.',
    'At the beginning of your upkeep and whenever the moon is full, draw a card.',
  ])('left by hand: %s', (text) => { expect(read(text)).not.toContain('understood'); });
});

it('a spell of the color, and not another; the card entering, and then being sacrificed', () => {
  const shrine = readCard('Test Shrine', 'Artifact', '{2}', 'At the beginning of your upkeep and whenever you cast a red spell, put a charge counter on ~.');
  const cake = readCard('Test Cake', 'Artifact', '{1}', 'When ~ enters and when you sacrifice it, you gain 3 life.\n{0}, Sacrifice ~: Scry 1.');
  const t = playTable({ battlefield: [[shrine], []], hands: [[readCard('Test Red', 'Instant', '{R}', 'You gain 1 life.'), readCard('Test Blue', 'Instant', '{U}', 'You gain 1 life.'), cake], []] });
  t.cast(0, 'Test Blue');
  expect(countersOf(t, 'Test Shrine', 'charge')).toBe(0);
  t.cast(0, 'Test Red');
  expect(countersOf(t, 'Test Shrine', 'charge')).toBe(1);
  t.cast(0, 'Test Cake');
  expect(t.life(0)).toBe(45);
  t.activate(0, 'Test Cake', 2);
  expect([t.life(0), t.sc.find('Test Cake').zone]).toStrictEqual([48, 'graveyard']);
});
