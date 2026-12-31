import { describe, expect, it } from 'vitest';
import { monarchWords } from './monarch.js';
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
