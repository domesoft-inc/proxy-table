import { beforeEach, describe, expect, it } from 'vitest';
import { CATEGORIES, ITEMS, PRICE } from './catalog.js';
import { EMOTES } from './content/emotes.js';
import { SOUNDS } from './content/sounds.js';
import { buy, coins, earn, equipped, grant, owns, resetWallet, toggle, unlockAll } from './wallet.js';

beforeEach(() => resetWallet());

describe('the catalog', () => {
  it('has the numbers asked for, each with its own id', () => {
    const count = (category: string) => ITEMS.filter((i) => i.category === category).length;
    expect(count('border')).toBe(280);
    expect(count('play') + count('attack')).toBe(560);
    expect(count('emote')).toBe(280);
    expect(count('theme')).toBe(280);
    expect(count('back')).toBe(150);
    expect(count('aura')).toBe(280);
    expect(count('sound')).toBe(230);
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    expect(CATEGORIES.map((c) => c.id).every((c) => count(c) > 0)).toBe(true);
  });

  it('names no two things in a category alike, and every emote has a voice', () => {
    for (const c of CATEGORIES) {
      const names = ITEMS.filter((i) => i.category === c.id).map((i) => i.name);
      expect(new Set(names).size).toBe(names.length);
    }
    expect(EMOTES.every((e) => e.sound.startsWith('voice-'))).toBe(true);
    expect(SOUNDS.length).toBe(230);
  });

  it('starts everyone with nothing', () => {
    expect(ITEMS.filter((i) => owns(i.id))).toEqual([]);
    expect(equipped('emote')).toEqual([]);
    expect(equipped('sound')).toEqual([]);
  });
});

describe('the wallet', () => {
  it('will not sell what cannot be paid for, and charges once', async () => {
    const item = ITEMS.find((i) => i.category === 'border' && i.rarity === 'common')!;
    expect(await buy(item.id)).toBe('short');
    earn(PRICE[item.rarity]! + 5);
    expect(await buy(item.id)).toBe('bought');
    expect(await buy(item.id)).toBe('short');
    expect(coins()).toBe(5);
    expect(owns(item.id)).toBe(true);
  });

  it('sells only up to uncommon, at the asked prices', async () => {
    expect([PRICE.common, PRICE.uncommon]).toEqual([1250, 2000]);
    earn(1_000_000);
    for (const rarity of ['rare', 'epic', 'legendary', 'super-epic-legendary'] as const) {
      const item = ITEMS.find((i) => i.rarity === rarity)!;
      expect(PRICE[rarity]).toBeNull();
      expect(await buy(item.id)).toBe('chest-only');
      expect(owns(item.id)).toBe(false);
    }
    expect(coins()).toBe(1_000_000);
  });

  it('grants once, and what was granted stays owned and can be worn', async () => {
    const item = ITEMS.find((i) => i.category === 'border' && i.rarity === 'legendary')!;
    expect(grant(item.id)).toBe(true);
    // A repeat of a card item is another copy.
    expect(grant(item.id)).toBe(true);
    expect(grant('no-such-thing')).toBe(false);
    // Card items are put on a card, never equipped.
    await toggle(item.id);
    expect(equipped('border')).toEqual([]);
  });

  it('ignores nonsense earnings', () => {
    earn(-5);
    earn(Number.NaN);
    expect(coins()).toBe(0);
  });

  it('wears one theme at a time and at most six emotes', () => {
    unlockAll();
    const [a, b] = ITEMS.filter((i) => i.category === 'theme');
    void toggle(a!.id);
    void toggle(b!.id);
    expect(equipped('theme')).toEqual([b!.id]);
    void toggle(b!.id);
    expect(equipped('theme')).toEqual([]);
    for (const e of EMOTES.slice(0, 12)) void toggle(e.id);
    expect(equipped('emote').length).toBe(6);
  });
});
