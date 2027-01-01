// The card data a rules room gets before a deck: each distinct card once, its other face, the tokens
// it makes, stubs for cards the database lacks, and chunks that fit one message each.
import { describe, expect, it } from 'vitest';
import { demoIndex, MISSING_CARD } from '../demo/demoCards.js';
import { chunkCards, deckCardData, namedCards, namedTokens, stubCard, toRulesCard } from './rulesCards.js';

const ref = (name: string) => ({ name, set: 'DMO', num: '' });

describe('cards a text names', () => {
  const { byName } = demoIndex();
  it('are those the database has, the longest name first, in the deck or not', () => {
    expect(namedCards('Search your library for a card named Beacon Keeper, reveal it.', byName)).toEqual(['Beacon Keeper']);
    expect(namedCards('Spells you cast named Captain Ilsa Vane cost {2} less to cast.', byName)).toEqual(['Captain Ilsa Vane']);
    const stray = new Map([['Beacon Keeper  ', { ...byName.get('Beacon Keeper')!, name: 'Beacon Keeper  ' }]]);
    expect(namedCards('Search your library for a card named Beacon Keeper, reveal it.', stray)).toEqual(['Beacon Keeper']);
    expect(namedCards('Whenever a creature named Nobody At All enters, draw a card.', byName)).toEqual([]);
  });
});

describe('tokens a text creates by name', () => {
  const { byName } = demoIndex();
  const names = (text: string): string[] => namedTokens(text, byName).map((c) => c.name);
  it('are sent although the card has no link to them', () => {
    expect(names('Create a Spirit token\nattached to target creature.')).toEqual(['Spirit']);
    expect(names('When it enters, create two tapped Spirit tokens.')).toEqual(['Spirit']);
    expect(names('Create ten Spirit tokens.')).toEqual(['Spirit']);
    const maker = { ...byName.get('Beacon Keeper')!, name: 'Loose Maker', text: 'Create a Spirit token.', related: [] };
    const all = new Map([...byName, ['Loose Maker', maker]]);
    const { cards } = deckCardData({ commanders: [], cards: [ref('Loose Maker')] }, { byName: all, findCard: (r) => all.get(r.name) });
    expect(cards.map((c) => c.name)).toEqual(['Loose Maker', 'Spirit']);
  });
  it('are found under "... Token" when a card has the plain name', () => {
    const both = new Map([...byName, ['Beacon Keeper Token', { ...byName.get('Spirit')!, name: 'Beacon Keeper Token' }]]);
    expect(namedTokens('Create a Beacon Keeper token.', both).map((c) => c.name)).toEqual(['Beacon Keeper Token']);
  });
  it('are what the card of that name is where there is no such token (CR 111.11)', () => {
    expect(names('Create a Beacon Keeper token.')).toEqual(['Beacon Keeper']);
  });
  it('are only what this database has', () => {
    expect(names('Create an Unheard Of token. Sacrifice a token.')).toEqual([]);
  });
});

describe('the card data of a deck', () => {
  const index = demoIndex();
  const deck = {
    commanders: [ref('Captain Ilsa Vane')],
    cards: [ref('Plains'), ref('Plains'), ref('Beacon Keeper'), ref('Hollow Moon Stalker'), ref(MISSING_CARD), ref('captain ilsa vane')],
  };
  const { cards, missing } = deckCardData(deck, index);
  const byName = new Map(cards.map((c) => [c.name, c]));

  it('lists each card once, commanders first, with the rules fields and no art', () => {
    expect(cards[0]!.name).toBe('Captain Ilsa Vane');
    expect(cards.filter((c) => c.name.toLowerCase() === 'plains')).toHaveLength(1);
    expect(byName.get('Captain Ilsa Vane')).toEqual({
      name: 'Captain Ilsa Vane',
      text: 'Flying, vigilance\nOther Soldiers you control get +1/+1.',
      typeLine: 'Legendary Creature — Human Soldier',
      mainType: 'Creature',
      manaCost: '2WU',
      colors: [],
      colorIdentity: [],
      layout: 'normal',
      side: 'front',
      isToken: false,
      related: [],
      pt: '3/4',
    });
  });

  it('adds back faces (linked from the front) and the tokens cards make', () => {
    expect(byName.get('Hollow Moon Stalker')!.transform).toBe('Hollow Moon Beast');
    expect(byName.get('Hollow Moon Beast')).toMatchObject({ side: 'back', pt: '5/4' });
    expect(byName.get('Beacon Keeper')!.related).toEqual(['Spirit']);
    expect(byName.get('Spirit')).toMatchObject({ isToken: true, typeLine: 'Token Creature — Spirit' });
  });

  it('sends a card the database lacks as a stub, so it is played by hand', () => {
    expect(missing).toEqual([MISSING_CARD]);
    expect(byName.get(MISSING_CARD)).toEqual(stubCard(MISSING_CARD));
  });

  it('clips text to the protocol limits', () => {
    const long = toRulesCard({ ...index.byName.get('Plains')!, text: 'x'.repeat(9000), name: 'N'.repeat(300) });
    expect(long.text.length).toBe(4000);
    expect(long.name.length).toBe(200);
  });

  it('splits into chunks under the budget, keeping order', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ ...stubCard('Card ' + i), text: 'y'.repeat(300) }));
    const chunks = chunkCards(many, 2000);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(JSON.stringify(c).length).toBeLessThanOrEqual(2000 + c.length + 2);
    expect(chunks.flat()).toEqual(many);
    expect(chunkCards([])).toEqual([[]]);
  });
});
