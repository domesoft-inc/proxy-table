import { describe, expect, it } from 'vitest';
import { handValue } from './blackjack.js';
import { applyAction, freshProfile, normalizeProfile, type Profile } from './profile.js';

const NOW = 0;
/** Cards by rank: 0 is an ace, 9 a ten, 12 a king. */
const [ACE, TWO, FIVE, SIX, SEVEN, NINE, TEN] = [0, 1, 4, 5, 6, 8, 9];
/** Leaves the deck in order, so the deal is: you A and 3, the dealer 2 and 4. */
const inOrder = () => 0.999999;

const rich = (): Profile => ({ ...freshProfile(), rolls: 1000 });
/** A hand under way, with the cards still to come. */
function under(player: number[], dealer: number[], deck: number[], bet = 50): Profile {
  return { ...rich(), rolls: 950, blackjack: { player, dealer, deck, bet } };
}
const play = (p: Profile, move: 'hit' | 'stand' | 'double') => applyAction(p, { k: 'bj', move, hand: p.casinoStats?.blackjack?.plays ?? 0, cards: p.blackjack!.player.length }, NOW, inOrder);

describe('a blackjack hand', () => {
  it('counts an ace as eleven while it can', () => {
    expect(handValue([ACE, SIX])).toEqual({ total: 17, soft: true });
    expect(handValue([ACE, SIX, NINE])).toEqual({ total: 16, soft: false });
    expect(handValue([ACE, ACE])).toEqual({ total: 12, soft: true });
    expect(handValue([12, 11])).toEqual({ total: 20, soft: false });
  });

  it('takes the bet at the deal and counts it', () => {
    const p = rich();
    expect(applyAction(p, { k: 'deal', bet: 50 }, NOW, inOrder).ok).toBe(true);
    expect(p.blackjack).toMatchObject({ player: [0, 2], dealer: [1, 3], bet: 50 });
    expect(p.rolls).toBe(950);
    expect(p.casinoStats?.blackjack).toEqual({ plays: 1, spent: 50, gained: 0 });
    expect(applyAction(p, { k: 'deal', bet: 50 }, NOW, inOrder).ok).toBe(false);
  });

  it('takes any whole bet there is the money for, and no other', () => {
    const p = { ...freshProfile(), rolls: 20 };
    for (const bet of [21, 0, -5, 2.5]) expect(applyAction(p, { k: 'deal', bet }, NOW, inOrder).ok).toBe(false);
    expect(p.blackjack).toBeUndefined();
    expect(applyAction(p, { k: 'deal', bet: 7 }, NOW, inOrder).ok).toBe(true);
    expect(p.rolls).toBe(13);
  });

  it('stakes a hand with friends, takes only the rest on a double, and pays it once', () => {
    const p = rich();
    const act = (action: Parameters<typeof applyAction>[1]) => applyAction(p, action, NOW, inOrder).ok;
    expect(act({ k: 'bjTable', round: 't:1', bet: 100 })).toBe(true);
    expect(act({ k: 'bjTable', round: 't:1', bet: 100 })).toBe(false);
    expect(act({ k: 'bjTable', round: 't:1', bet: 200 })).toBe(true);
    expect(p.rolls).toBe(800);
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).tableStake).toEqual({ round: 't:1', bet: 200, over: false });
    expect(act({ k: 'bjTableEnd', round: 't:1', outcome: 'win' })).toBe(true);
    expect(act({ k: 'bjTableEnd', round: 't:1', outcome: 'win' })).toBe(false);
    expect(p.rolls).toBe(1200);
    expect(p.casinoStats?.blackjack).toEqual({ plays: 1, spent: 200, gained: 400 });
  });

  it('pays a win double, after the dealer has drawn to seventeen', () => {
    const p = under([TEN, NINE], [TEN, FIVE], [TWO, SEVEN]);
    play(p, 'stand');
    expect(p.blackjack).toMatchObject({ dealer: [TEN, FIVE, TWO], outcome: 'win', paid: 100 });
    expect(p.rolls).toBe(1050);
    expect(p.casinoStats?.blackjack?.gained).toBe(100);
  });

  it('gives a tie the bet back, and nothing for a bust', () => {
    const tie = under([TEN, SEVEN], [TEN, SEVEN], []);
    play(tie, 'stand');
    expect(tie.blackjack).toMatchObject({ outcome: 'push', paid: 50 });
    const bust = under([TEN, SIX], [TEN, SEVEN], [TEN]);
    play(bust, 'hit');
    expect(bust.blackjack).toMatchObject({ outcome: 'bust', paid: 0 });
    expect(bust.rolls).toBe(950);
    expect(play(bust, 'hit').ok).toBe(false);
  });

  it('doubles for one card only', () => {
    const p = under([FIVE, SIX], [TEN, SEVEN], [TEN, TWO]);
    play(p, 'double');
    expect(p.blackjack).toMatchObject({ player: [FIVE, SIX, TEN], bet: 100, outcome: 'win', paid: 200 });
    expect(p.rolls).toBe(1100);
  });

  it('pays three to two for an ace and a ten dealt', () => {
    const p = rich();
    // The shuffle swaps from the back; one swap, of the third card with the tenth, brings you a ten.
    let at = 51;
    const stacked = (): number => (at-- === 9 ? 2.5 / 10 : 0.999999);
    applyAction(p, { k: 'deal', bet: 50 }, NOW, stacked);
    expect(p.blackjack).toMatchObject({ player: [ACE, TEN], outcome: 'blackjack', paid: 125 });
    expect(p.rolls).toBe(1075);
  });

  it('does not play a move twice', () => {
    const p = under([TWO, TWO], [TEN, SEVEN], [TWO, TWO]);
    const move = { k: 'bj', move: 'hit', hand: 0, cards: 2 } as const;
    expect(applyAction(p, move, NOW, inOrder).ok).toBe(true);
    expect(applyAction(p, move, NOW, inOrder).ok).toBe(false);
    expect(p.blackjack!.player).toHaveLength(3);
  });

  it('is kept through a save, and a broken one is dropped', () => {
    const p = under([TEN, SIX], [TEN, SEVEN], [TEN]);
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).blackjack).toEqual(p.blackjack);
    expect(normalizeProfile({ level: 1, blackjack: { player: 'x' }, casinoStats: { slots: { plays: 'lots' } } })).toMatchObject({ casinoStats: { slots: { plays: 0, spent: 0, gained: 0 } } });
    expect(normalizeProfile({ level: 1, blackjack: { player: 'x' } }).blackjack).toBeUndefined();
  });
});

describe('slot statistics', () => {
  it('count the spins, what was paid for them and what they gave', () => {
    const p = rich();
    // Six paid spins, every one of them three cards.
    for (let i = 0; i < 6; i++) applyAction(p, { k: 'spin', bet: 100 }, NOW, inOrder);
    expect(p.casinoStats?.slots).toEqual({ plays: 6, spent: 600, gained: 6 * 600 });
  });
});

it('does not put a duel wager down over one still open', () => {
  const p = { ...freshProfile(), rolls: 100 };
  applyAction(p, { k: 'duelStake', round: 'b1-x:1', bet: 25 }, 0, Math.random);
  expect(applyAction(p, { k: 'duelStake', round: 'a2-y:1', bet: 25 }, 0, Math.random).ok).toBe(false);
  expect(p).toMatchObject({ rolls: 75, duelStake: { round: 'b1-x:1' } });
});


describe('chips on a poker table', () => {
  const random = (): number => 0.5;
  it('are bought with Pizza Rolls and paid back as they stand', () => {
    const p = { ...freshProfile(), rolls: 1000 };
    expect(applyAction(p, { k: 'pokerBuy', table: 'holdem', amount: 50 }, NOW, random).ok).toBe(false);
    expect(applyAction(p, { k: 'pokerBuy', table: 'holdem', amount: 1001 }, NOW, random).ok).toBe(false);
    expect(applyAction(p, { k: 'pokerStack', chips: 900 }, NOW, random).ok).toBe(false);
    expect(applyAction(p, { k: 'pokerBuy', table: 'holdem', amount: 400 }, NOW, random).ok).toBe(true);
    expect(p.rolls).toBe(600);
    expect(applyAction(p, { k: 'pokerBuy', table: 'omaha', amount: 400 }, NOW, random).ok).toBe(false);
    applyAction(p, { k: 'pokerStack', chips: 650 }, NOW, random);
    expect(applyAction(p, { k: 'pokerCash' }, NOW, random).ok).toBe(true);
    expect([p.rolls, p.pokerChips]).toEqual([1250, undefined]);
    expect(applyAction(p, { k: 'pokerCash' }, NOW, random).ok).toBe(false);
  });
});
