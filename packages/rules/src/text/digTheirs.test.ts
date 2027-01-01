// Another player's cards exiled, face down or not, and leave to play them for as long as they stay there (CR 406.3, 611.2a).
import { describe, expect, it } from 'vitest';
import { readings, written } from '../testing/play.js';
import { explainAbility } from './explain.js';

const says = (text: string): string => {
  const card = written('Test Heist', 'Sorcery', '{X}{B}', text);
  return readings(card).every((r) => r === 'understood') && card.extra.length > 0 ? card.extra.map((a) => explainAbility(a)).join(' ') : 'none';
};

describe('the top cards of another library', () => {
  it.each([
    ["Look at the top four cards of target opponent's library, exile one of them face down, then put the rest on the bottom of that library in a random order. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.",
      /exile one of them face down, then put the rest on the bottom of that library in a random order\. You may cast it for as long as it remains exiled, and mana of any type/],
    ["Look at the top three cards of target player's library. Exile any number of those cards, then put the rest back in any order.", /exile any number of them, then put the rest back on top/],
    ["Look at the top two cards of target opponent's library, then exile one of them.", /exile one of them\.$/],
    ["Exile the top two cards of target opponent's library face down. You may look at and play those cards for as long as they remain exiled.", /library face down\. You may play those cards for as long as they remain exiled\.$/],
    ["Target opponent exiles the top X cards of their library face down. You may look at and play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any type to cast it.", /top X cards of target opponent's library face down.*mana of any type/],
    ["Search target opponent's library for a card and exile it face down. Then that player shuffles. You may play that card for as long as it remains exiled.", /exile it face down, then that player shuffles\. You may play it/],
    ['Exile target nonland permanent. For as long as that card remains exiled, its owner may play it. A spell cast by an opponent this way costs {2} more to cast.', /its owner may play it\. A spell cast by an opponent this way costs \{2\} more to cast\.$/],
    ['Exile target nonland permanent. For as long as that card remains exiled, its owner may cast it without paying its mana cost.', /its owner may cast it without paying its mana cost\.$/],
    ["Exile all creature cards from target player's graveyard. You may cast spells from among those cards for as long as they remain exiled, and mana of any type can be spent to cast them.", /You may cast (it|them) for as long as/],
  ])('%s', (text, want) => expect(says(text)).toMatch(want));

  it.each([
    "Look at the top four cards of target opponent's library, exile one of them face down, then put a card on the bottom of that library in a random order.",
    "Look at the top four cards of target opponent's library. Exile one of them face down and the rest face up.",
    'Exile target nonland permanent. For as long as that card remains exiled, its owner may play it if they control a Wizard.',
    'Exile target nonland permanent. For as long as that card remains exiled, you may play it if you control a Wizard.',
  ])('not read: %s', (text) => expect(says(text)).toBe('none'));
});
