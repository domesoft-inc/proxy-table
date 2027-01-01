// A test build: what the desktop workflow compiles from a branch. It runs on the test profile with
// everything open, so a change can be tried without the levels, and the player's own is never read
// or written.
import { changeLocal } from './profile.js';
import { make } from './ui.js';

export const TEST_ROLLS = 1_000_000;

/** Opens the casino and the sportsbook on the test profile, with rolls to spend there. */
export function prepareTestBuild(): void {
  changeLocal((p) => {
    p.unlocked = [...new Set([...(p.unlocked ?? []), 'casino' as const, 'sportsbook' as const])];
    if (p.rolls < 1000) p.rolls = TEST_ROLLS;
  });
}

/** Says which this is, or the missing level and items would look lost. */
export function testBuildBadge(root: HTMLElement): void {
  const badge = make('div', '', 'Test build · not your profile');
  badge.setAttribute('style', 'position: fixed; right: 8px; bottom: 6px; z-index: 1000; padding: 3px 10px; border-radius: 10px; background: #ffd23f; color: #2a1800; font-size: 12px; font-weight: 800; pointer-events: none;');
  root.append(badge);
}
