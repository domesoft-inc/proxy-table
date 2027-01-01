// What is sent with a card from outside the game: also the card that says what its token is, each entry once.
import type { Card } from '@proxytable/shared';
import { RULES_LIMITS, type RulesCard } from '@proxytable/shared';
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
    expect(outsideCards([[entry('A'), entry('T')], [entry('B'), entry('T')]])!.map((c) => c.name)).toStrictEqual(['A', 'B', 'T']);
    const many = Array.from({ length: 40 }, (_, i) => [entry('P' + i), entry('T' + i)]);
    const sent = outsideCards(many)!;
    expect([sent.length, sent.filter((c) => c.name.startsWith('P')).length]).toStrictEqual([RULES_LIMITS.maxOutsideCards, 40]);
  });

  const group = (name: string, tokens: number, text = ''): RulesCard[] => [
    { ...stubCard(name), transform: name + ' Back' }, { ...stubCard(name + ' Back'), side: 'back' },
    ...Array.from({ length: tokens }, (_, i) => ({ ...stubCard(name + ' Token ' + i), isToken: true, text })),
  ];
  it('has the back face of every picked card before the data of any token', () => {
    const sent = outsideCards([group('A', 28), group('B', 28), group('C', 0)])!.map((c) => c.name);
    expect(sent).toHaveLength(RULES_LIMITS.maxOutsideCards);
    expect(sent.slice(0, 6).sort()).toStrictEqual(['A', 'A Back', 'B', 'B Back', 'C', 'C Back']);
  });
  it.each(['x', 'é', '\u{1F0A1}'])('stays under the size the room takes, counted in bytes: %s', (letter) => {
    const rest = { t: 'rulesOutside', prompt: 'p1', picks: [{ name: 'é'.repeat(200), set: '', num: '' }], v: 7 };
    const size = (cards: RulesCard[]): number => new TextEncoder().encode(JSON.stringify({ ...rest, cards })).length;
    const all = [group('A', 28, letter.repeat(4000)), group('B', 28, letter.repeat(4000))];
    const sent = outsideCards(all, rest)!;
    expect(size(sent)).toBeLessThanOrEqual(RULES_LIMITS.maxOutsideBytes);
    expect(sent.slice(0, 4).map((c) => c.name).sort()).toStrictEqual(['A', 'A Back', 'B', 'B Back']);
    // As much as there is room for.
    const left = all.flat().find((c) => !sent.includes(c));
    if (left) expect(size([...sent, left])).toBeGreaterThan(RULES_LIMITS.maxOutsideBytes);
  });
  it('is nothing where the picked cards alone are too much', () => {
    const big = Array.from({ length: 40 }, (_, i) => [{ ...stubCard('P' + i), text: 'é'.repeat(4000) }]);
    expect(outsideCards(big)).toBeNull();
    expect(outsideCards(Array.from({ length: RULES_LIMITS.maxOutsideCards + 1 }, (_, i) => [stubCard('P' + i)]))).toBeNull();
  });
});
