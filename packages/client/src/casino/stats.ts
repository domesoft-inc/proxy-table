// A casino game's running totals, shown under it.
import type { ArcadeGame, CasinoGame } from '@proxytable/shared';
import { profile } from '../progress/profile.js';
import { make } from '../progress/ui.js';

const n = (x: number): string => x.toLocaleString('en-US');

const COUNTED: Record<Exclude<CasinoGame, ArcadeGame>, string> = { slots: 'Times spun', blackjack: 'Hands played', plinko: 'Rolls dropped', scratch: 'Cards scratched', hilo: 'Runs played', wheel: 'Wheel spins', mines: 'Games played', marbles: 'Races run', roulette: 'Balls spun', poker: 'Hands played', claw: 'Grabs', horses: 'Races bet on', holdem: 'Visits', omaha: 'Visits', stud: 'Visits', draw: 'Visits' };
/** What a play is called; an arcade game is simply played. */
export const played = (game: CasinoGame): string => (COUNTED as Partial<Record<CasinoGame, string>>)[game] ?? 'Games played';

export function statsPanel(game: CasinoGame): { element: HTMLElement; draw(): void } {
  const element = make('section', 'pg-card cs-stats');
  const rows = make('div');
  element.append(make('h3', '', 'Your stats'), rows);
  const row = (label: string, value: string): HTMLElement => {
    const line = make('div', 'pg-line');
    line.append(make('span', '', label), make('b', '', value));
    return line;
  };
  return {
    element,
    draw() {
      const { plays, spent, gained, money = 0, items = 0 } = profile().casinoStats?.[game] ?? { plays: 0, spent: 0, gained: 0 };
      const net = gained - spent;
      rows.replaceChildren(
        row(played(game), n(plays)),
        // Cards are free: there is nothing spent to set the gain against.
        ...(game === 'mines' ? [row('Fields cleared', n(money)), row('Pizza Rolls gained', n(gained))] : game === 'scratch' ? [row('Pizza Roll wins', n(money)), row('Cosmetic wins', n(items)), row('No win', n(Math.max(0, plays - money - items))), row('Pizza Rolls gained', n(gained))] : game === 'claw' ? [row('Cosmetics won', n(items)), row('Pizza Rolls spent', n(spent))] : [row('Pizza Rolls spent', n(spent)), row('Pizza Rolls gained', n(gained)), row('Up or down', `${net > 0 ? '+' : ''}${n(net)}`)]),
      );
    },
  };
}
