import { describe, expect, it } from 'vitest';
import { FEATURED_HOURS, FEATURED_ODDS, featuredEnds, featuredItem } from './featured.js';
import { WHEEL_PRIZES } from './games.js';
import { applyAction, freshProfile, normalizeProfile, ownsItem, wonFeatured } from './profile.js';

const HOUR = 60 * 60 * 1000;
const now = 1000 * FEATURED_HOURS * HOUR;

describe('the wheel’s featured item', () => {
  it('stays for six hours and then changes', () => {
    expect(featuredItem(now + 6 * HOUR - 1)).toBe(featuredItem(now));
    expect(featuredEnds(now + HOUR)).toBe(now + 6 * HOUR);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => featuredItem(now + i * 6 * HOUR).id));
    expect(seen.size).toBeGreaterThan(30);
  });

  it('is won on a lucky spin, which stops on the star', () => {
    const p = { ...freshProfile(), rolls: 1000 };
    const item = featuredItem(now);
    const came = applyAction(p, { k: 'wheel', bet: 50 }, now, () => 0);
    expect(came).toMatchObject({ ok: true, wheel: WHEEL_PRIZES.indexOf('featured'), featured: item.id });
    expect(ownsItem(p, item.id)).toBe(true);
    expect(p.rolls).toBe(950);
  });

  it('is not won otherwise, and the star is never landed on by the wheel alone', () => {
    const p = { ...freshProfile(), rolls: 1000 };
    const miss = 1 / FEATURED_ODDS[featuredItem(now).rarity];
    let calls = 0;
    const came = applyAction(p, { k: 'wheel', bet: 50 }, now, () => (calls++ === 0 ? miss : 0.9999));
    expect(came.featured).toBeUndefined();
    expect(WHEEL_PRIZES[came.wheel!]).not.toBe('featured');
  });

  it('is won once, until the next one is due', () => {
    const p = { ...freshProfile(), rolls: 1000 };
    applyAction(p, { k: 'wheel', bet: 50 }, now, () => 0);
    expect(applyAction(p, { k: 'wheel', bet: 50 }, now + HOUR, () => 0).featured).toBeUndefined();
    expect(wonFeatured(normalizeProfile(p), now + HOUR)).toBe(true);
    expect(wonFeatured(p, now + 6 * HOUR)).toBe(false);
    // Nor again by a spin from before that win, saved late.
    expect(wonFeatured(p, now - 6 * HOUR)).toBe(true);
  });
});

it('never features the same item twice running', () => {
  let before = '';
  for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2028, 0, 1); at += 6 * HOUR) {
    const { id } = featuredItem(at);
    expect(id).not.toBe(before);
    before = id;
  }
});
