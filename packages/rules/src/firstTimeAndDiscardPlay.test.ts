// "For the first time each turn" in a turn longer than the list of events (CR 603.2h), and a card's own
// "when you discard this card" wherever the card winds up (CR 701.9, 702.29c).
import { describe, expect, it } from 'vitest';
import { emit, EVENT_RING } from './events.js';
import { aimAt, pick, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const sorcery = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', text);
const witness = (text: string): ReturnType<typeof readCard> => readCard('Test Witness', 'Enchantment', '{1}', text);
const bear = (name: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', '', '2/2');
/** So much happens that the list of events forgets everything before it. */
const longTurn = (t: PlayTable): void => { for (let i = 0; i <= EVENT_RING; i++) emit(t.sc.state, 'public', { k: 'note', text: 'Something happened.' }); };

describe('the first time each turn, in a long turn', () => {
  const text = 'Whenever you sacrifice a creature for the first time each turn, you gain 1 life.';
  it('is over once it was, however long ago', () => {
    const t = playTable({ hands: [[sorcery('Test Toll', 'Sacrifice a creature.'), sorcery('Test Tithe', 'Sacrifice a creature.')], []], battlefield: [[bear('Test Bear'), bear('Test Cub'), witness(text)], []] });
    t.cast(0, 'Test Toll', aimAt(['Test Bear']));
    longTurn(t);
    t.cast(0, 'Test Tithe');
    expect(t.life(0)).toBe(41);
  });
  it('also when it was before the ability was there', () => {
    const t = playTable({ hands: [[sorcery('Test Toll', 'Sacrifice a creature.'), sorcery('Test Tithe', 'Sacrifice a creature.'), witness(text)], []], battlefield: [[bear('Test Bear'), bear('Test Cub')], []] });
    t.cast(0, 'Test Toll', aimAt(['Test Bear']));
    longTurn(t);
    t.cast(0, 'Test Witness');
    t.cast(0, 'Test Tithe');
    expect(t.life(0)).toBe(40);
  });
  it('"that many" is how many of that first time, none of the second', () => {
    const t = playTable({ hands: [[sorcery('Test Purge', 'Discard two cards.'), sorcery('Test Toss', 'Discard a card.'), bear('Test Bear'), bear('Test Cub'), bear('Test Ox')], []],
      battlefield: [[witness('Whenever you discard one or more cards for the first time each turn, you gain that much life.')], []] });
    t.cast(0, 'Test Purge', pick('Test Bear', 'Test Cub'));
    expect(t.life(0)).toBe(42);
    t.cast(0, 'Test Toss', pick('Test Ox'));
    expect(t.life(0)).toBe(42);
  });
});

describe('"when you discard this card", wherever it goes', () => {
  const waste = (more: string): ReturnType<typeof readCard> => readCard('Test Waste', 'Creature — Horror', '{1}', 'When you discard this card, you gain 1 life.' + more, '1/1');
  const toss = sorcery('Test Toss', 'Discard a card.');
  it('shuffled into the library instead', () => {
    const t = playTable({ hands: [[toss, waste("\nIf ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead.".replace(/~/g, 'Test Waste'))], []] });
    t.cast(0, 'Test Toss');
    expect([t.sc.find('Test Waste').zone, t.life(0)]).toStrictEqual(['library', 41]);
  });
  it('exiled instead, and once only', () => {
    const t = playTable({ hands: [[toss, waste('')], []], battlefield: [[], [readCard('Test Void', 'Enchantment', '{1}', 'If a card or token would be put into a graveyard from anywhere, exile it instead.')]] });
    t.cast(0, 'Test Toss');
    expect([t.sc.find('Test Waste').zone, t.life(0)]).toStrictEqual(['exile', 41]);
  });
  it('gone from the graveyard before anybody could look: shuffled away by the same spell', () => {
    const t = playTable({ hands: [[sorcery('Test Tide', 'Discard a card. Shuffle your graveyard into your library.'), waste('')], []], libraries: [[basic('Forest')], []] });
    t.cast(0, 'Test Tide', pick('Test Waste'));
    expect([t.sc.find('Test Waste').zone, t.life(0)]).toStrictEqual(['library', 41]);
  });
  it('put there by anything but a discard: nothing', () => {
    const t = playTable({ hands: [[sorcery('Test Grind', 'Mill a card.')], []], libraries: [[waste('')], []] });
    t.cast(0, 'Test Grind');
    expect([t.sc.find('Test Waste').zone, t.life(0)]).toStrictEqual(['graveyard', 40]);
  });
});
