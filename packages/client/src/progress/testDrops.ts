// The testing screen's button that shows a finished game with every kind of drop at once.
import { costOf, dropCards, finishGame, noStats } from '@proxytable/shared';
import { changeLocal } from './profile.js';
import { showScoreboard } from './scoreboard.js';

/** Plays a made-up win from level 19 with nothing handed over yet, so that everything drops. */
export function showTestDrops(): void {
  const stats = Object.assign(noStats(), { draws: 20, hits: 12, damage: 60, spells: 18, lands: 9, graveyard: 6, exiled: 3 });
  const receipt = changeLocal((p) => {
    Object.assign(p, { level: 19, xp: costOf(20) - 5, unlocked: [], scratchCards: [], board: [], streak: 0 });
    const out = finishGame(p, stats, { won: true });
    out.cards = dropCards(p, `test-drops-${Date.now()}`, Math.max(out.score, 95), true, Math.random);
    return out;
  });
  showScoreboard(receipt, () => {}, { stats, seconds: 900 });
}
