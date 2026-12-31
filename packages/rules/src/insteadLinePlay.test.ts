import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { basic, creature } from './testing/scenario.js';
import { aimAt, playTable, written } from './testing/play.js';

// "If ..., instead Y" on a line of its own takes the place of all that is printed above it (CR 608.2c, 207.2c).

const reads = (type: string, text: string): boolean => written('Test Lines', type, '{1}', text).extra?.every(isAutomatic) ?? false;
const Deck = Array.from({ length: 12 }, () => basic('Forest'));

describe('reading the line', () => {
  it.each([
    ['Sorcery', 'You draw two cards and lose 2 life.\nThreshold — If there are seven or more cards in your graveyard, instead you draw two cards and each opponent loses 2 life.'],
    ['Sorcery', 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.\nDelirium — If there are four or more card types among cards in your graveyard, instead search your library for any card, put it into your hand, then shuffle.'],
    ['Instant', 'Draw three cards.\nAddendum — If you cast this spell during your main phase, instead scry 3, then draw three cards.'],
    ['Sorcery', 'Destroy target land.\nThreshold — If there are seven or more cards in your graveyard, instead destroy that land and ~ deals 1 damage to each creature and each player.'],
    ['Sorcery', "~ deals 4 damage to any target.\nRaid — If you attacked this turn, instead ~ deals 5 damage to that permanent or player and the damage can't be prevented."],
    ['Sorcery', "Draw a card. If this spell wasn't cast from your hand, draw two cards instead."],
    ['Sorcery', 'Draw a card. If {R}{G} was spent to cast this spell, draw two cards instead.'],
    ['Creature', '{T}: You may cast target instant or sorcery card from your graveyard this turn. If that spell would be put into your graveyard, exile it instead. Activate only as a sorcery.'],
    ['Sorcery', 'Until end of turn, you may cast target instant or sorcery card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead. Exile ~.'],
    ['Instant', 'Surveil 2, then choose an instant or sorcery card in your graveyard. You may cast it this turn. If that spell would be put into your graveyard, exile it instead.'],
  ])('%s: %s', (type, text) => { expect(reads(type, text)).toBe(true); });

  it.each([
    // Which cards "those" are is not plain: two instructions named them.
    ['Sorcery', 'Return target card from your graveyard to your hand. Put up to one other target card from your graveyard on top of your library.\nThreshold — If there are seven or more cards in your graveyard, instead return those cards to your hand.'],
    ['Sorcery', '~ deals 4 damage to target creature.\nRaid — If you attacked this turn, instead ~ deals 5 damage to that permanent or player.'],
    ['Creature', 'Whenever you cast a spell, if {R}{G}{U} was spent to cast it, draw a card.'],
  ])('leaves by hand %s: %s', (type, text) => { expect(reads(type, text)).toBe(false); });
});

describe('playing it', () => {
  const yard = (n: number) => [Array.from({ length: n }, () => basic('Forest'))];
  const Drain = written('Test Ledger', 'Sorcery', '{1}', 'You draw two cards and lose 2 life.\nThreshold — If there are seven or more cards in your graveyard, instead you draw two cards and each opponent loses 2 life.');
  it.each([[2, 18, 20], [7, 20, 18]])('with %i cards in the graveyard: you %i, opponent %i', (n, mine, theirs) => {
    const t = playTable({ hands: [[Drain]], graveyards: yard(n), libraries: [Deck], life: [20, 20] });
    t.cast(0, 'Test Ledger');
    expect([t.hand(0).length, t.life(0), t.life(1)]).toStrictEqual([2, mine, theirs]);
  });

  const Bolt = written('Test Volley', 'Sorcery', '{1}', "~ deals 2 damage to any target.\nThreshold — If there are seven or more cards in your graveyard, instead ~ deals 4 damage to that permanent or player and the damage can't be prevented.");
  it.each([[0, 18], [7, 16]])('the one target is dealt the greater damage: %i cards, life %i', (n, life) => {
    const t = playTable({ hands: [[Bolt]], graveyards: yard(n), life: [20, 20] });
    t.cast(0, 'Test Volley', aimAt([1]));
    expect(t.life(1)).toBe(life);
  });

  it('destroys the land and burns the board, once each', () => {
    const Quake = written('Test Quake', 'Sorcery', '{1}', 'Destroy target land.\nThreshold — If there are seven or more cards in your graveyard, instead destroy that land and ~ deals 1 damage to each creature and each player.');
    const t = playTable({ hands: [[Quake]], graveyards: yard(7), battlefield: [[], [basic('Island'), creature('Test Mouse', '{1}', 1, 1)]], life: [20, 20] });
    t.cast(0, 'Test Quake', aimAt(['Island']));
    expect([t.names(t.sc.state.zones.battlefield), t.life(0), t.life(1)]).toStrictEqual([[], 19, 19]);
  });

  it('a spell cast from the graveyard by that leave is exiled afterwards', () => {
    const Leave = written('Test Leave', 'Sorcery', '{1}', 'Until end of turn, you may cast target instant or sorcery card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead. Exile ~.');
    const Sip = written('Test Sip', 'Sorcery', '{5}', 'You gain 3 life.');
    const t = playTable({ hands: [[Leave]], graveyards: [[Sip]], life: [20, 20] });
    t.cast(0, 'Test Leave', aimAt(['Test Sip']));
    t.cast(0, 'Test Sip');
    expect([t.life(0), t.names(t.sc.state.zones.graveyard[0] ?? []), t.names(t.sc.state.zones.exile).sort()]).toStrictEqual([23, [], ['Test Leave', 'Test Sip']]);
  });
});
