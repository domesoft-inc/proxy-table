import { describe, expect, it } from 'vitest';
import { applyAction, dropCards, freshProfile, normalizeProfile } from './profile.js';
import { CASINO_LEVEL } from './state.js';
import { ITEM_CHANCE, MAX_DROPS, MONEY_CHANCE, SCORE_PER_CARD, SCRATCH_TIERS, THEMED_CHANCE, cardsFor, cellsFor, dropCard, prizeOf, type ScratchCard } from './scratch.js';

const seeded = (seed = 5) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('scratch cards', () => {
  it('come in thirty rarities, each rarer and worth more than the one before', () => {
    expect(SCRATCH_TIERS).toHaveLength(30);
    for (let i = 1; i < 30; i++) {
      expect(SCRATCH_TIERS[i]!.chance).toBeLessThan(SCRATCH_TIERS[i - 1]!.chance);
      expect(SCRATCH_TIERS[i]!.rolls).toBeGreaterThanOrEqual(SCRATCH_TIERS[i - 1]!.rolls);
    }
    expect(SCRATCH_TIERS.reduce((s, t) => s + t.chance, 0)).toBeCloseTo(1);
  });
  it('are dropped by performance', () => {
    expect(cardsFor(0, false)).toBe(0);
    expect(cardsFor(SCORE_PER_CARD - 1, false)).toBe(0);
    expect(cardsFor(SCORE_PER_CARD, false)).toBe(1);
    expect(cardsFor(0, true)).toBe(1);
    expect(cardsFor(65, true)).toBe(3);
    expect(cardsFor(10_000, true)).toBe(MAX_DROPS);
  });
  it('mostly win nothing, and an item only from a themed card, one card in a hundred', () => {
    const random = seeded();
    const tally = (card: ScratchCard) => {
      const n = { money: 0, item: 0, none: 0 };
      for (let i = 0; i < 20_000; i++) n[prizeOf(card, random)]++;
      return { money: n.money / 20_000, item: n.item / 20_000, none: n.none / 20_000 };
    };
    const plain = tally({ id: 'a', tier: 0 });
    expect(plain.item).toBe(0);
    expect(plain.money).toBeCloseTo(MONEY_CHANCE, 1);
    const themed = tally({ id: 'b', tier: 0, theme: 'scrolls' });
    expect(themed.item).toBeCloseTo(ITEM_CHANCE, 1);
    expect(themed.none).toBeGreaterThan(0.7);
    expect(ITEM_CHANCE * THEMED_CHANCE).toBeCloseTo(0.01);
  });
  it('show three alike only for what was won', () => {
    const random = seeded(9);
    for (let i = 0; i < 3000; i++) {
      const card = dropCard(`c${i}`, random);
      const prize = prizeOf(card, random);
      const counts = new Map<string, number>();
      for (const icon of cellsFor(card, prize, random)) counts.set(icon, (counts.get(icon) ?? 0) + 1);
      const three = [...counts].filter(([, n]) => n >= 3).map(([icon]) => icon);
      expect(three).toEqual(prize === 'none' ? [] : [prize === 'money' ? '💰' : '🎁']);
    }
  });
  it('are scratched once, paying rolls or an item from the theme chest', () => {
    const p = { ...freshProfile(), scratchCards: [{ id: 'm', tier: 8 }, { id: 't', tier: 0, theme: 'hoops' as const }] };
    const money = applyAction(p, { k: 'scratch', card: 'm' }, 0, () => 0.1);
    expect(money.scratched).toMatchObject({ prize: 'money', win: SCRATCH_TIERS[8]!.rolls });
    expect(p.rolls).toBe(SCRATCH_TIERS[8]!.rolls);
    expect(applyAction(p, { k: 'scratch', card: 'm' }, 0, () => 0.1).ok).toBe(false);
    const item = applyAction(p, { k: 'scratch', card: 't' }, 0, () => 0.22);
    expect(item.scratched?.prize).toBe('item');
    expect(p.owned).toEqual([item.scratched!.item]);
    expect(p.scratchCards).toEqual([]);
    expect(p.casinoStats?.scratch).toMatchObject({ plays: 2, money: 1, items: 1 });
    expect(normalizeProfile(p).casinoStats?.scratch).toEqual(p.casinoStats?.scratch);
    expect(normalizeProfile({ scratchCards: [{ id: 'x', tier: 2, theme: 'usa' }, { id: 'y', tier: 99 }] }).scratchCards).toEqual([{ id: 'x', tier: 2, theme: 'usa' }]);
  });
});

describe('before the casino opens', () => {
  it('drops no card, and from level 10 does', () => {
    const p = freshProfile();
    p.level = CASINO_LEVEL - 1;
    expect(dropCards(p, 'early', 200, true, () => 0.5)).toBe(0);
    expect(p.scratchCards ?? []).toEqual([]);
    p.level = CASINO_LEVEL;
    p.unlocked = ['casino'];
    expect(dropCards(p, 'open', SCORE_PER_CARD, true, () => 0.5)).toBe(2);
    expect(p.scratchCards).toHaveLength(2);
  });
});
