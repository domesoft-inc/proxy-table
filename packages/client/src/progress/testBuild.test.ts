import { describe, expect, it } from 'vitest';
import { hasCasino, hasSportsbook } from '@proxytable/shared';
import { useFakeDom } from '../testing/tableKit.js';
import { changeLocal, profile, profileState, resetLocal } from './profile.js';
import { TEST_ROLLS, prepareTestBuild } from './testBuild.js';

useFakeDom();

describe('a test build', () => {
  it('has the casino and the sportsbook open, with rolls, on the test profile', () => {
    resetLocal();
    prepareTestBuild();
    expect(profileState().test).toBe(true);
    expect(hasCasino(profile())).toBe(true);
    expect(hasSportsbook(profile())).toBe(true);
    expect(profile().rolls).toBe(TEST_ROLLS);
  });
  it('keeps the rolls there are, once there are enough', () => {
    resetLocal();
    changeLocal((p) => void (p.rolls = 5000));
    prepareTestBuild();
    expect(profile().rolls).toBe(5000);
  });
});
