import { describe, expect, it, vi } from 'vitest';
import { mountTable } from '../testing/mountKit.js';
import { useFakeDom } from '../testing/tableKit.js';
import { monarchWords, SURE_MS } from './monarch.js';
import { clockText } from './playerClock.js';

const name = (seat: number) => ['Ann', 'Bob', 'Cat'][seat]!;

describe('what a change of monarch is called', () => {
  it('speaks to the new monarch, to the one robbed and to everyone else', () => {
    expect(monarchWords(null, 0, 0, name)).toEqual({ kind: 'mine', title: 'You are the Monarch', line: 'Long may you reign' });
    expect(monarchWords(1, 0, 0, name).line).toBe('You stole the crown from Bob!');
    expect(monarchWords(1, 0, 1, name)).toEqual({ kind: 'robbed', title: 'Your crown is stolen!', line: 'Ann is the Monarch now' });
    expect(monarchWords(1, 0, 2, name)).toEqual({ kind: 'theirs', title: 'Ann is the Monarch', line: 'The crown was stolen from Bob' });
    expect(monarchWords(null, 0, -1, name).kind).toBe('theirs');
  });
});

describe('a player\'s time', () => {
  it('is written as minutes, and hours once there are any', () => {
    expect([clockText(0), clockText(65_400), clockText(3_605_000)]).toEqual(['0:00', '1:05', '1:00:05']);
  });
});

describe('the crown on a name plate', () => {
  useFakeDom(true);
  const crownOf = (t: ReturnType<typeof mountTable>) => t.root.find('the crown', (el) => el.classList.contains('mon-take'));

  it('asks first, and only the second click moves the crown', () => {
    const t = mountTable();
    const crown = crownOf(t);
    crown.click();
    expect(t.sent.filter((m) => m.t === 'monarch')).toEqual([]);
    expect(crown.classList.contains('armed')).toBe(true);
    expect(crown.title).toMatch(/^Click again to /);
    crown.click();
    expect(t.sent.filter((m) => m.t === 'monarch')).toHaveLength(1);
    expect(crown.classList.contains('armed')).toBe(false);
  });

  it('forgets a stray click after a moment', () => {
    const t = mountTable();
    const crown = crownOf(t);
    crown.click();
    vi.advanceTimersByTime(SURE_MS);
    expect(crown.classList.contains('armed')).toBe(false);
    crown.click();
    expect(t.sent.filter((m) => m.t === 'monarch')).toEqual([]);
  });
});
