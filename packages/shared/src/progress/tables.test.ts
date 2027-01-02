import { describe, expect, it } from 'vitest';
import { ITEM_ENTRIES, isCardKind } from './catalog.js';
import { CLAW_COST, clawOdds } from './claw.js';
import { drawPoker, pokerRank, POKER_PAYS } from './poker.js';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';
import { ROULETTE_GROUPS, ROULETTE_SPOTS, WHEEL_NUMBERS, roulettePays, rouletteStake } from './roulette.js';

const rich = () => ({ ...freshProfile(), rolls: 1000 });
const spot = (label: string): number => ROULETTE_SPOTS.findIndex((s) => s.label === label);

describe('roulette', () => {
  it('has each number once round the wheel, and every bet gives the house the same edge', () => {
    expect([...WHEEL_NUMBERS].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i));
    ROULETTE_SPOTS.forEach((_, i) => {
      const back = WHEEL_NUMBERS.reduce<number>((sum, n) => sum + roulettePays([[i, 1]], n), 0);
      expect(back).toBe(36);
    });
  });
  it('has the splits and corners of the table, paying 17 and 8 to 1', () => {
    expect(ROULETTE_GROUPS).toHaveLength(60 + 22);
    const p = { ...freshProfile(), rolls: 1000 };
    const bets = [[spot('4 and 7'), 10], [spot('4, 5, 7 and 8'), 10], [spot('0 and 2'), 10]] as const;
    expect(applyAction(p, { k: 'roulette', bets }, 0, () => 0).roulette).toEqual({ at: 0, win: 180 });
    expect(applyAction(p, { k: 'roulette', bets, at: 7 }, 0, () => 0).roulette).toEqual({ at: 7, win: 180 + 90 });
  });
  it('takes all the bets, pays the ones that cover the number, and follows a shared wheel', () => {
    const p = rich();
    const bets = [[17, 10], [spot('Black'), 20], [spot('Odd'), 5], [spot('Red'), 50]] as const;
    expect(applyAction(p, { k: 'roulette', bets, at: 17 }, 0, () => 0).roulette).toEqual({ at: 17, win: 360 + 40 + 10 });
    expect(p.rolls).toBe(1000 - 85 + 410);
    expect(p.casinoStats?.roulette).toEqual({ plays: 1, spent: 85, gained: 410 });
    expect(applyAction(p, { k: 'roulette', bets: [[0, 5]] }, 0, () => 0).roulette).toEqual({ at: 0, win: 180 });
  });
  it('refuses what is not a set of bets, or more than there is', () => {
    expect(rouletteStake([])).toBeNull();
    expect(rouletteStake([[3, 1], [3, 1]])).toBeNull();
    expect(rouletteStake([[999, 1]])).toBeNull();
    expect(rouletteStake([[3, 0.5]])).toBeNull();
    const p = rich();
    expect(applyAction(p, { k: 'roulette', bets: [[1, 1001]] }, 0, () => 0).ok).toBe(false);
    expect(applyAction(p, { k: 'roulette', bets: [[1, 1]], at: 37 }, 0, () => 0).ok).toBe(false);
    expect(p.rolls).toBe(1000);
  });
});

describe('video poker', () => {
  /** 'As Td' and so on. */
  const cards = (text: string): number[] => text.split(' ').map((c) => 'A23456789TJQK'.indexOf(c[0]!) + 13 * 'shdc'.indexOf(c[1]!));
  it.each([
    ['Ts Js Qs Ks As', 'Royal flush'], ['As 2s 3s 4s 5s', 'Straight flush'], ['9s 9h 9d 9c 2s', 'Four of a kind'], ['9s 9h 9d 2c 2s', 'Full house'],
    ['2s 5s 9s Js Ks', 'Flush'], ['Ts Jh Qs Ks As', 'Straight'], ['Ah 2s 3s 4s 5s', 'Straight'], ['9s 9h 9d 3c 2s', 'Three of a kind'],
    ['9s 9h 3d 3c 2s', 'Two pair'], ['Js Jh 3d 4c 2s', 'Jacks or better'], ['As Ah 3d 4c 2s', 'Jacks or better'], ['Ts Th 3d 4c 2s', undefined], ['Qs Kh As 2c 3s', undefined],
  ])('reads %s as %s', (hand, name) => expect(POKER_PAYS[pokerRank(cards(hand))]?.name).toBe(name));
  it('keeps what is held, draws the rest once and pays', () => {
    const hand = { bet: 10, cards: cards('Js 3h 5d 7c 9s'), rest: cards('2s Jh 4d 6c 8s') };
    expect(drawPoker(hand, [true, false, true, true, true])).toMatchObject({ cards: cards('Js Jh 5d 7c 9s'), came: 8 });
    const p = { ...rich(), poker: hand, casinoStats: { poker: { plays: 4, spent: 0, gained: 0 } } };
    expect(applyAction(p, { k: 'pokerDeal', bet: 10 }, 0, () => 0).ok).toBe(false);
    expect(applyAction(p, { k: 'pokerDraw', hand: 3, held: [] }, 0, () => 0).ok).toBe(false);
    expect(applyAction(p, { k: 'pokerDraw', hand: 4, held: [true] }, 0, () => 0).ok).toBe(true);
    expect(p.poker).toMatchObject({ cards: cards('Js Jh 4d 6c 8s'), came: 8 });
    expect(p.rolls).toBe(1010);
    expect(applyAction(p, { k: 'pokerDraw', hand: 4, held: [] }, 0, () => 0).ok).toBe(false);
  });
  it('is saved as it lies', () => {
    const p = rich();
    applyAction(p, { k: 'pokerDeal', bet: 25 }, 0, () => 0.3);
    expect(p.rolls).toBe(975);
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).poker).toEqual(p.poker);
    applyAction(p, { k: 'pokerDraw', hand: 1, held: [true, true, false, false, true] }, 0, () => 0);
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).poker).toEqual(p.poker);
    expect(normalizeProfile({ ...p, poker: { bet: 5, cards: [1, 1, 1, 1, 1], rest: [] } }).poker).toBeUndefined();
  });
});

describe('the claw machine', () => {
  const item = ITEM_ENTRIES.find((i) => !isCardKind(i.category))!;
  it('wins no more than one grab in a hundred, and hands the item over once', () => {
    for (const { rarity } of ITEM_ENTRIES) expect(clawOdds(rarity)).toBeGreaterThanOrEqual(100);
    const p = rich();
    expect(applyAction(p, { k: 'claw', item: item.id }, 0, () => 0.0101).claw).toEqual({ won: false, slip: 0.0101 });
    expect(p.owned).toEqual([]);
    expect(applyAction(p, { k: 'claw', item: item.id }, 0, () => 0).claw).toEqual({ won: true, slip: 1 });
    expect(p.owned).toEqual([item.id]);
    expect(p.rolls).toBe(1000 - 2 * CLAW_COST);
    expect(p.casinoStats?.claw).toEqual({ plays: 2, spent: 2 * CLAW_COST, gained: 0, items: 1 });
    expect(applyAction(p, { k: 'claw', item: item.id }, 0, () => 0).ok).toBe(false);
  });
  it('costs the same for an empty grab, and is refused without the price', () => {
    const p = { ...rich(), rolls: CLAW_COST };
    expect(applyAction(p, { k: 'claw', item: null }, 0, () => 0).claw?.won).toBe(false);
    expect(p.rolls).toBe(0);
    expect(applyAction(p, { k: 'claw', item: null }, 0, () => 0).ok).toBe(false);
  });
});
