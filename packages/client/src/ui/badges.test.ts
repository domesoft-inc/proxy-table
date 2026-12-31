import { describe, expect, it } from 'vitest';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { setBadges, type Badge } from './badges.js';

useFakeDom();

describe('the labels on a card', () => {
  const pt = (text: string): Badge => ({ cls: 'r-pt', title: 'Power/toughness', text });
  const sick: Badge = { cls: 'r-sick', text: 'sick' };

  it('keep their elements while they say the same, in the order asked for', () => {
    const holder = new FakeElement('div');
    const show = (...badges: Badge[]) => (setBadges(asElement(holder), badges), [...holder.children]);
    const [a, b] = show(pt('2/2'), sick);
    expect([a!.className, a!.title, a!.textContent]).toEqual(['badge r-pt', 'Power/toughness', '2/2']);
    expect(show(pt('2/2'), { ...sick })).toEqual([a, b]);
    const [c, d] = show(pt('3/3'), sick);
    expect(c).not.toBe(a);
    expect(c!.textContent).toBe('3/3');
    expect(d).toBe(b);
    expect(show(sick)[0]).toBe(b);
    expect(show()).toEqual([]);
  });

  it('are two when two say the same', () => {
    const holder = new FakeElement('div');
    setBadges(asElement(holder), [sick, sick]);
    expect(holder.children).toHaveLength(2);
  });

  it('draw colors as symbols', () => {
    const holder = new FakeElement('div');
    setBadges(asElement(holder), [{ cls: 'r-colors', text: 'WU', symbols: true }]);
    expect(holder.children[0]!.children.map((s) => s.className)).toEqual(['pip pip-W', 'pip pip-U']);
  });
});
