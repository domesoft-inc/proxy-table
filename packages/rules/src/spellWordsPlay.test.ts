// What spells say in other words (text/sameWordsSpells.ts): each wording reads as the plain one beside it.
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard } from './testing/play.js';

const spell = (text: string) => readCard('Test Word', 'Instant', '{0}', text);
const says = (pairs: [string, string][]) => { for (const [said, plain] of pairs) expect(spell(said).extra.map((a) => a.body), said).toStrictEqual(spell(plain).extra.map((a) => a.body)); };
const cub = readCard('Cub', 'Creature — Bear', '{0}', '', '2/2');
const mole = readCard('Mole', 'Creature — Mole', '{0}', '', '1/1');

describe('the same in other words', () => {
  it('one thing or another, and for whom', () => says([
    ['Choose target spell or permanent that\'s red or green. Its owner puts it on their choice of the top or bottom of their library.', 'The owner of target spell or permanent that\'s red or green puts it on their choice of the top or bottom of their library.'],
    ['Counter target spell unless its controller pays {1}. That player discards a card.', 'Counter target spell unless its controller pays {1}. Its controller discards a card.'],
    ['Destroy all blocking creatures and all blocked creatures.', 'Destroy all blocking creatures. Destroy all blocked creatures.'],
    ['Each opponent chooses a creature they control. Tap and goad the chosen creatures.', 'Each opponent chooses a creature they control. Tap those creatures. Goad those creatures.'],
    ['Destroy target black or red creature that\'s attacking or blocking.', 'Destroy target attacking or blocking creature that\'s black or red.'],
  ]));
  it('each of several kinds', () => says([
    ['Return a creature card and a land card from your graveyard to your hand.', 'Return a creature card from your graveyard to your hand. Return a land card from your graveyard to your hand.'],
    ['Return a Pirate card from your graveyard to your hand, then do the same for Vampire, Dinosaur, and Merfolk.', 'Return a Pirate card from your graveyard to your hand. Return a Vampire card from your graveyard to your hand. Return a Dinosaur card from your graveyard to your hand. Return a Merfolk card from your graveyard to your hand.'],
    ['Search your library for an instant card with mana value 3, reveal it, and put it into your hand. Then repeat this process for instant cards with mana values 2 and 1. Then shuffle.', 'Search your library for an instant card with mana value 3, an instant card with mana value 2, and an instant card with mana value 1, reveal them, put them into your hand, then shuffle.'],
  ]));
  it('amounts, and what was just spoken of', () => says([
    ['Test Word deals 1 damage to each nonblack creature and an additional 1 damage to each green creature.', 'Test Word deals 1 damage to each nonblack creature. Test Word deals 1 damage to each green creature.'],
    ['Green creatures and white creatures can\'t block this turn.', 'Creatures that are green or white can\'t block this turn.'],
    ['If target creature has toughness 5 or greater, it gets +4/-4 until end of turn.', 'Choose target creature. If that creature has toughness 5 or greater, it gets +4/-4 until end of turn.'],
    ['Test Word deals 2 damage to each opponent. Those players each discard two cards at random.', 'Test Word deals 2 damage to each opponent. Each opponent discards two cards at random.'],
  ]));
  it('a creature card and a land card come back', () => {
    const wood = readCard('Wood', 'Land — Forest', '', '');
    const t = playedWhole({ hands: [[spell('Return a creature card and a land card from your graveyard to your hand.')], []], graveyards: [[cub, wood], []] });
    t.cast(0, 'Test Word');
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Cub', 'Wood']);
  });
  it('more for those with less toughness, and nothing for the others', () => {
    const t = playedWhole({ hands: [[spell('If target creature has toughness 2 or greater, it gets -2/-2 until end of turn.')], []], battlefield: [[mole], [cub]] });
    t.cast(0, 'Test Word', aimAt(['Mole']));
    expect(t.sc.find('Mole').zone).toBe('battlefield');
  });
});
