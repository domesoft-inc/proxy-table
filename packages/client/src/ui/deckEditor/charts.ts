// The analytics tab's charts, drawn with plain elements. Every mark that stands for cards is a
// button: pointing at it says what it is, pressing it lists the cards. Numbers are always written
// out beside the colours, so nothing is told by colour alone.
import { h } from '../dom.js';
import { sizeOf, type Group } from './deckReport.js';
import { plural } from './kit.js';

export interface Slice {
  label: string;
  color: string;
  group: Group;
  /** A mana letter drawn beside the label. */
  pip?: string;
}

/** What a chart needs from its page: the tooltip, and the list of cards behind a number. */
export interface ChartHost {
  tip: (el: HTMLElement, text: string) => void;
  drill: (title: string, group: Group) => void;
}

export const pip = (c: string): HTMLElement => h('span.mana-cost', null, h('span.pip', { dataset: { c } }, c));
export const percent = (part: number, whole: number): string => (whole > 0 ? Math.round((part / whole) * 100) : 0) + '%';
const cards = (n: number): string => plural(n, 'card');
export const empty = (text = 'Nothing to chart yet.'): HTMLElement => h('p.de-dim', null, text);

function mark(host: ChartHost, tag: `button.${string}`, title: string, group: Group, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElement {
  const el = h(tag, { type: 'button', 'aria-label': title, onclick: () => host.drill(title, group), ...props }, ...children);
  host.tip(el, title);
  return el;
}

/** A ring of shares with the total in the middle, and its legend. */
export function donut(host: ChartHost, slices: readonly Slice[], caption: string): HTMLElement {
  const shown = slices.filter((s) => sizeOf(s.group) > 0);
  const total = shown.reduce((sum, s) => sum + sizeOf(s.group), 0);
  if (total === 0) return empty();
  let at = 0;
  const stops = shown.map((s) => {
    const from = at;
    at += (sizeOf(s.group) / total) * 100;
    // A thin gap of the card's own colour between neighbours.
    return `${s.color} ${from}% ${Math.max(from, at - (shown.length > 1 ? 0.6 : 0))}%, var(--pt-surface) ${Math.max(from, at - (shown.length > 1 ? 0.6 : 0))}% ${at}%`;
  });
  return h(
    'div.de-donut-wrap',
    null,
    h('div.de-donut', { role: 'img', 'aria-label': caption + ': ' + shown.map((s) => s.label + ' ' + percent(sizeOf(s.group), total)).join(', '), style: { background: 'conic-gradient(' + stops.join(', ') + ')' } }, h('div.de-donut-hole', null, h('strong', null, String(total)), h('span', null, caption))),
    h(
      'ul.de-key',
      null,
      ...shown.map((s) => {
        const n = sizeOf(s.group);
        return h('li', null, mark(host, 'button.de-key-row', s.label + ': ' + cards(n) + ' (' + percent(n, total) + ')', s.group, {}, h('span.de-swatch', { style: { background: s.color } }), s.pip ? pip(s.pip) : '', h('span.de-key-name', null, s.label), h('span.de-key-n', null, String(n)), h('span.de-key-pc', null, percent(n, total))));
      }),
    ),
  );
}

/** Horizontal bars, longest first unless the order given matters. */
export function bars(host: ChartHost, items: readonly Slice[], options: { sort?: boolean; limit?: number } = {}): HTMLElement {
  let shown = items.filter((s) => sizeOf(s.group) > 0);
  if (options.sort !== false) shown = [...shown].sort((a, b) => sizeOf(b.group) - sizeOf(a.group) || a.label.localeCompare(b.label, 'en'));
  if (options.limit !== undefined) shown = shown.slice(0, options.limit);
  if (shown.length === 0) return empty();
  const most = Math.max(...shown.map((s) => sizeOf(s.group)));
  return h(
    'div.de-hbars',
    null,
    ...shown.map((s) => {
      const n = sizeOf(s.group);
      return mark(host, 'button.de-hbars-row', s.label + ': ' + cards(n), s.group, {}, h('span.de-hbars-name', null, s.pip ? pip(s.pip) : '', s.label), h('span.de-hbars-track', null, h('span.de-hbars-fill', { style: { width: (n / most) * 100 + '%', background: s.color } })), h('span.de-hbars-n', null, String(n)));
    }),
  );
}

export interface Column {
  label: string;
  segments: Slice[];
}

/** Columns of stacked segments, each column's total on top. */
export function stacked(host: ChartHost, columns: readonly Column[], name: string): HTMLElement {
  const totals = columns.map((c) => c.segments.reduce((sum, s) => sum + sizeOf(s.group), 0));
  const tallest = Math.max(1, ...totals);
  return h(
    'div.de-curve',
    { role: 'group', 'aria-label': name + ': ' + columns.map((c, i) => totals[i] + ' at ' + c.label).join(', ') },
    ...columns.map((column, i) =>
      h(
        'div.de-curve-col',
        null,
        h('span.de-curve-n', null, totals[i] ? String(totals[i]) : ''),
        h(
          'div.de-curve-bar',
          null,
          ...column.segments
            .filter((s) => sizeOf(s.group) > 0)
            .map((s) => mark(host, 'button.de-curve-seg', 'Mana value ' + column.label + ', ' + s.label + ': ' + cards(sizeOf(s.group)), s.group, { style: { height: (sizeOf(s.group) / tallest) * 100 + '%', background: s.color } })),
        ),
        h('span.de-curve-mv', null, column.label),
      ),
    ),
  );
}

/** Plain columns of percentages (the odds). */
export function chances(host: ChartHost, values: readonly { label: string; value: number; tip: string; strong?: boolean }[], color: string): HTMLElement {
  return h(
    'div.de-chances',
    null,
    ...values.map((v) => {
      const bar = h('div.de-chance-fill', { style: { height: Math.max(1, v.value * 100) + '%', background: color, opacity: v.strong === false ? '0.45' : '1' } });
      const column = h('div.de-chance', { role: 'img', 'aria-label': v.tip }, h('span.de-chance-n', null, Math.round(v.value * 100) + '%'), h('div.de-chance-track', null, bar), h('span.de-curve-mv', null, v.label));
      host.tip(column, v.tip);
      return column;
    }),
  );
}

/** A table whose cells are shaded by how big they are: one hue, stronger for more. */
export function heatmap(corner: string, heads: readonly string[], rows: readonly { head: (Node | string)[]; cells: { text: string; strength: number; title: string; open?: () => void }[] }[], host: ChartHost): HTMLElement {
  return h(
    'div.de-heat-scroll',
    null,
    h(
      'table.de-heat',
      null,
      h('thead', null, h('tr', null, h('th', null, corner), ...heads.map((t) => h('th', null, t)))),
      h(
        'tbody',
        null,
        ...rows.map((row) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, ...row.head),
            ...row.cells.map((cell) => {
              const td = h(cell.open ? 'td.open' : 'td', { style: { background: 'color-mix(in srgb, var(--de-heat) ' + Math.round(Math.max(0, Math.min(1, cell.strength)) * 75) + '%, transparent)' } }, cell.open ? h('button.de-heat-open', { type: 'button', 'aria-label': cell.title, onclick: cell.open }, cell.text) : cell.text);
              host.tip(td, cell.title);
              return td;
            }),
          ),
        ),
      ),
    ),
  );
}
