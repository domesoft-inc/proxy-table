// For trying things out: levels without the games. Only for the test profile of the testing screen
// and development pages, never a player's own.
import { costOf, grantXp, type LevelUp } from '@proxytable/shared';
import { changeLocal, profileState } from './profile.js';
import { button, celebrateAll } from './ui.js';

function levelUp(levels: number): void {
  const ups = changeLocal((p) => {
    const out: LevelUp[] = [];
    for (let i = 0; i < levels; i++) out.push(...grantXp(p, costOf(p.level + 1) - p.xp));
    return out;
  });
  celebrateAll(ups);
}

/** The buttons, or nothing when the profile shown is the player's own. */
export const testLevels = (): HTMLButtonElement[] => (profileState().test
  ? [button('st-btn cs-test', 'Test: level up', () => levelUp(1)), button('st-btn cs-test', 'Test: level up 10', () => levelUp(10)),
    button('st-btn cs-test', 'Test: show all the drops', () => void import('./testDrops.js').then((m) => m.showTestDrops()))]
  : []);
