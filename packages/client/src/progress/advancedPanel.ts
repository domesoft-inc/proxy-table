// The button under the match statistics, and everything it opens (shared progress/advanced.ts).
import { ADVANCED_GROUPS, VERSUS_ROWS, type AdvancedKind, type AdvancedStats, type AdvancedValue } from '@proxytable/shared';
import { button, make } from './ui.js';

const n = (x: number): string => x.toLocaleString('en-US');
const clock = (s: number): string => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);

/** The words for a figure; one that is absent never happened or does not apply. */
export function sayValue(value: AdvancedValue | undefined, kind: AdvancedKind = 'count'): string {
  if (value === undefined || value === null) return kind === 'turn' ? 'Never' : '–';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return `${value.name} (${n(value.n)})`;
  if (typeof value === 'string') return value;
  return kind === 'percent' ? `${value}%` : kind === 'time' ? clock(value) : kind === 'turn' ? `Turn ${value}` : n(value);
}

function group(title: string, rows: readonly (readonly [label: string, value: AdvancedValue | undefined, kind?: AdvancedKind])[]): HTMLElement {
  const box = make('div', 'sb-group');
  box.append(make('h4', '', title));
  for (const [label, value, kind] of rows) {
    const row = make('div', `sb-stat adv${value === undefined || value === 0 || value === false ? ' zero' : ''}`);
    row.append(make('span', '', label), make('b', '', sayValue(value, kind)));
    box.append(row);
  }
  return box;
}

/** Closed at first; the figures are only drawn once asked for. */
export function advancedStats(stats: AdvancedStats): HTMLElement {
  const root = make('div', 'sb-advanced');
  const grid = make('div', 'sb-groups');
  grid.hidden = true;
  const open = button('sb-more', 'Advanced Statistics', () => {
    if (!grid.childElementCount) {
      grid.append(
        ...ADVANCED_GROUPS.map((g) => group(g.title, g.rows.map((row) => [row[1], stats.values[row[0]], (row as readonly [string, string, AdvancedKind?])[2]]))),
        ...stats.versus.map((v) => group(`Against ${v.name}`, VERSUS_ROWS.map(([key, label]) => [label, v[key]]))),
      );
    }
    grid.hidden = !grid.hidden;
    open.setAttribute('aria-expanded', String(!grid.hidden));
  });
  open.setAttribute('aria-expanded', 'false');
  root.append(open, grid);
  return root;
}
