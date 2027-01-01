// A word of the card's name that is also what things are called is the card only where it stands
// as a name (CR 201.5): "for each Whelp you control" on Whelp Tender counts Whelps.
import { describe, expect, it } from 'vitest';
import { normalizeLine } from './normalize.js';

const norm = (text: string, name: string): string => normalizeLine(text, { name }).text;

describe('a word of the name where it stands for a kind of thing', () => {
  it.each([
    ['Whelp Tender gets +1/+1 for each Whelp you control.', '~ gets +1/+1 for each Whelp you control.'],
    ['When Whelp Tender enters, create a 1/1 red Whelp creature token.', 'When ~ enters, create a 1/1 red Whelp creature token.'],
    ['Whenever another Whelp enters, you gain 1 life.', 'Whenever another Whelp enters, you gain 1 life.'],
    ['Whenever a Whelp you control dies, draw a card.', 'Whenever a Whelp you control dies, draw a card.'],
    ['Destroy target Whelp.', 'Destroy target Whelp.'],
    ['Whelp cards in your graveyard have flying.', 'Whelp cards in your graveyard have flying.'],
  ])('%s', (text, expected) => {
    expect(norm(text, 'Whelp Tender')).toBe(expected);
  });

  it('standing bare, the short name is still the card', () => {
    expect(norm('Whenever Tender attacks, draw a card.', 'Whelp Tender')).toBe('Whenever ~ attacks, draw a card.');
    expect(norm('Whenever Whelp attacks, Whelp deals 1 damage to each opponent.', 'Whelp Tender')).toBe('Whenever ~ attacks, ~ deals 1 damage to each opponent.');
    expect(norm('Whenever Mirela and at least one other creature attack, draw a card.', 'Mirela Tender')).toBe('Whenever ~ and at least one other creature attack, draw a card.');
  });
});

describe('a word of the name that is what is done, or a keyword', () => {
  it.each([
    ['Regenerate target creature.', 'Regenerate', 'Regenerate target creature.'],
    ['As an additional cost to cast this spell, sacrifice a creature.', 'Sacrifice', 'As an additional cost to cast ~, sacrifice a creature.'],
    ['Manifest dread. (Look at the top two cards of your library.)', 'Manifest Dread', 'Manifest dread.'],
    ['Storm (When you cast this spell, copy it for each spell cast before it this turn.)', 'Ride the Storm', 'Storm'],
    ['Escape—{1}{R}, Exile two other cards from your graveyard.', 'Escape Speed', 'Escape—{1}{R}, Exile two other cards from your graveyard.'],
  ])('%s', (text, name, expected) => {
    expect(norm(text, name)).toBe(expected);
  });

  it('is still the card where the card is spoken of', () => {
    expect(norm('Regenerate deals 2 damage to any target.', 'Regenerate')).toBe('~ deals 2 damage to any target.');
    expect(norm('Whenever Storm attacks, draw a card.', 'Ride the Storm')).toBe('Whenever ~ attacks, draw a card.');
    expect(norm('Destroy Manifest Dread.', 'Manifest Dread')).toBe('Destroy ~.');
  });
});
