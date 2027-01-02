// The match history screen: every finished game, newest first. Opened from the main menu.
import { factorsOf, type MatchRecord } from '@proxytable/shared';
import { profile } from './profile.js';
import { button, make } from './ui.js';

const n = (x: number): string => x.toLocaleString('en-US');
const TITLES = { win: 'Victory', loss: 'Defeat', draw: 'Draw' } as const;
const duration = (seconds: number): string => (seconds ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : 'length not recorded');

const line = (label: string, value: string, className = ''): HTMLElement => {
  const row = make('div', `pg-line ${className}`);
  row.append(make('span', '', label), make('b', '', value));
  return row;
};

function entry(m: MatchRecord): HTMLElement {
  const root = make('details', `pg-card pg-match ${m.outcome}`);
  const summary = make('summary');
  const names = m.table.map((p) => p.name).join(', ') || `${m.players} players`;
  summary.append(
    make('b', 'pg-outcome', TITLES[m.outcome]),
    make('span', 'pg-who', names),
    make('span', 'pg-dim', `${new Date(m.at).toLocaleString()} · ${duration(m.seconds)}`),
  );
  root.append(summary, make('h3', '', 'Players'));
  for (const p of m.table) {
    const deck = p.deck || (p.you ? m.deck : '') || 'deck not recorded';
    root.append(line(`${p.you ? `${p.name} (you)` : p.name} · ${deck}${p.won ? ' · winner' : ''}`, `${n(p.life)} life`));
  }
  if (!m.table.length) root.append(make('p', 'pg-dim', 'The players were not recorded.'));
  if (m.deck) root.append(line('Your deck', m.deck));
  if (m.mvp) root.append(line(`Match MVP · ${m.mvp.name}`, m.mvp.headline, 'hot'));
  root.append(line('Duration', duration(m.seconds)), make('h3', '', 'Your stats'));
  for (const f of factorsOf(m.stats, m.players)) root.append(line(f.label, n(f.count), f.count ? '' : 'none'));
  root.append(
    make('h3', '', 'Earned'),
    line('Match score', n(m.score)),
    line('Experience', `+${n(m.xp)} XP`),
    line('Pizza Rolls', `+${n(m.rolls)} 🍕`),
  );
  return root;
}

export function openHistory(root: HTMLElement, onClose: () => void): void {
  const page = make('div', 'pg-page');
  const head = make('div', 'pg-head');
  head.append(
    button('st-btn', '← Back', () => {
      page.remove();
      onClose();
    }),
    make('h1', '', 'Match History'),
    make('span'),
  );
  page.append(head);
  const { matches } = profile();
  if (matches.length) page.append(...[...matches].reverse().map(entry));
  else {
    const empty = make('section', 'pg-card');
    empty.append(make('p', 'pg-dim', 'Finished rules games appear here. The free table has no game end, so nothing is recorded there.'));
    page.append(empty);
  }
  root.append(page);
}
