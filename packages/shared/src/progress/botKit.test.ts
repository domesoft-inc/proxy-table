import { describe, expect, it } from 'vitest';
import { CARD_KINDS, TIERS, itemEntry } from './catalog.js';
import { pickBack, pickEmote, pickLooks } from './botKit.js';

const seeded = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
};

describe('what a computer player wears', () => {
  it('is a card back and emotes from the whole store, common and rare alike', () => {
    const random = seeded(3);
    for (const [pick, category] of [[pickBack, 'back'], [pickEmote, 'emote']] as const) {
      const drawn = Array.from({ length: 2000 }, () => itemEntry(pick(random))!);
      expect(new Set(drawn.map((i) => i.category))).toEqual(new Set([category]));
      const rarities = new Set(drawn.map((i) => i.rarity));
      expect(rarities).toContain(TIERS.at(-1)!.id);
      expect(rarities.size).toBeGreaterThan(3);
    }
  });

  it('is something of every kind on its commander and something on some of its cards, not on all', () => {
    const cards = Array.from({ length: 100 }, (_, i) => `Card ${i}`);
    const looks = pickLooks(cards, ['Boss'], seeded(4));
    expect(Object.keys(looks.Boss!)).toEqual([...CARD_KINDS]);
    const dressed = cards.filter((name) => looks[name]);
    expect(dressed.length).toBeGreaterThan(20);
    expect(dressed.length).toBeLessThan(80);
    for (const look of Object.values(looks)) {
      for (const [kind, id] of Object.entries(look)) expect(itemEntry(id)?.category).toBe(kind);
    }
  });

  it('is the same for the same chance', () => {
    const draw = (seed: number) => {
      const random = seeded(seed);
      return [pickBack(random), pickEmote(random), pickLooks(['A', 'B', 'C'], ['D'], random)];
    };
    expect(draw(5)).toEqual(draw(5));
    expect(draw(6)).not.toEqual(draw(5));
  });
});
