// What is sent with a card from outside the game: also the card that says what its token is, each entry once.
import type { Card } from '@proxytable/shared';
import { RULES_LIMITS } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { outsideCardData, outsideCards, stubCard } from './rulesCards.js';

const card = (name: string, text = '', over: Partial<Card> = {}): Card => ({
  name, text, typeLine: 'Artifact', mainType: 'Artifact', manaCost: '', cmc: 0, colors: [], colorIdentity: [],
  layout: 'normal', side: 'front', isToken: false, related: [], printings: [], ...over,
});
const source = (...cards: Card[]) => {
  const byName = new Map(cards.map((c) => [c.name, c]));
  return { byName, findCard: (ref: { name: string }) => byName.get(ref.name) };
};

describe('the data of a card from outside the game', () => {
  const coin = card('Test Coin', '{T}: Add {C}.');
  const other = card('Test Other');
  it('has the card whose name is all its text says of a token (CR 111.11), and no other it names', () => {
    const maker = card('Test Maker', 'Create a Test Coin token. Search your library for a card named Test Other.');
    expect(outsideCardData({ name: 'Test Maker', set: '', num: '' }, source(maker, coin, other)).map((c) => c.name)).toStrictEqual(['Test Maker', 'Test Coin']);
  });

  it('has each entry once for several cards, the picked ones first and never cut', () => {
    const entry = (name: string) => stubCard(name);
    expect(outsideCards([[entry('A'), entry('T')], [entry('B'), entry('T')]]).map((c) => c.name)).toStrictEqual(['A', 'B', 'T']);
    const many = Array.from({ length: 40 }, (_, i) => [entry('P' + i), entry('T' + i)]);
    const sent = outsideCards(many);
    expect([sent.length, sent.filter((c) => c.name.startsWith('P')).length]).toStrictEqual([RULES_LIMITS.maxOutsideCards, 40]);
  });
});
