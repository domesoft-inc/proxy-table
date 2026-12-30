// Several cards picked with Ctrl+Click, to move or turn them together from one menu. Only this
// screen knows of it: what is sent is what doing the same to each card alone would send.
import type { CardView, Zone } from '@proxytable/shared';
import type { Action } from '@proxytable/rules';
import { escapeLayer } from './escape.js';
import type { MenuEntry } from './menus.js';
import type { Ui } from './uiTypes.js';

export interface Selected {
  card: CardView;
  zone: Zone;
}

const picked = new Set<string>();
let redraw: (() => void) | null = null;
const layer = escapeLayer(() => clearSelection());

export const isSelected = (iid: string): boolean => picked.has(iid);
export const selectionSize = (): number => picked.size;

export function clearSelection(): void {
  layer.set(false);
  if (picked.size === 0) return;
  picked.clear();
  redraw?.();
}

/**
 * The table is closing: nothing is picked at the next one (a manual table numbers its cards from
 * the start again), and nothing here holds on to the closed one.
 */
export function releaseSelection(): void {
  picked.clear();
  redraw = null;
  layer.set(false);
  document.removeEventListener('click', onClick, true);
}

/** A click anywhere but on a menu lets go of the cards; one with Ctrl held picks more. */
const onClick = (e: MouseEvent): void => {
  if (picked.size === 0 || e.ctrlKey || e.metaKey) return;
  if ((e.target as Element | null)?.closest?.('.menu')) return;
  clearSelection();
};

/** Picks these cards, or lets go of them when all of them are picked. */
export function toggleSelection(ui: Ui, cards: readonly CardView[]): void {
  const all = cards.every((c) => picked.has(c.iid));
  for (const c of cards) {
    if (all) picked.delete(c.iid);
    else picked.add(c.iid);
  }
  redraw = () => ui.rerender();
  // Adding the same listener again changes nothing.
  document.addEventListener('click', onClick, true);
  layer.set(picked.size > 0);
  ui.rerender();
}

/** The picked cards that are still where they can be seen, in the order they lie on the table. */
export function selection(ui: Ui): Selected[] {
  const out: Selected[] = [];
  const take = (cards: readonly CardView[], zone: Zone): void => {
    for (const card of cards) if (picked.has(card.iid)) out.push({ card, zone });
  };
  take(ui.view.hand, 'hand');
  for (const p of ui.view.players) for (const zone of ['battlefield', 'graveyard', 'exile', 'command'] as const) take(p.zones[zone], zone);
  return out;
}

/** Forgets cards that are gone from the table (a card that changes zones is another object, CR 400.7). */
export function pruneSelection(ui: Ui): void {
  if (picked.size === 0) return;
  const here = new Set(selection(ui).map((s) => s.card.iid));
  for (const iid of picked) if (!here.has(iid)) picked.delete(iid);
  if (picked.size === 0) layer.set(false);
}

const MOVES: readonly [Zone, string][] = [
  ['hand', 'Move to hand'],
  ['battlefield', 'Move to the battlefield'],
  ['graveyard', 'Move to the graveyard'],
  ['exile', 'Move to exile'],
];

/** The right-click menu of the picked cards. */
export function selectionMenu(ui: Ui): MenuEntry[] {
  const chosen = selection(ui);
  const { rules } = ui;
  const each = (cards: readonly Selected[], free: (s: Selected) => void, op: (s: Selected) => Extract<Action, { t: 'fix' }>['op']) => (): void => {
    if (rules) rules.actEach(cards.map((s): Action => ({ t: 'fix', op: op(s) })));
    else cards.forEach(free);
    clearSelection();
  };
  const entries: MenuEntry[] = [{ header: `${chosen.length} cards picked` + (rules ? ' (a fix: everyone sees it in the log)' : '') }];
  const board = chosen.filter((s) => s.zone === 'battlefield');
  for (const tapped of [true, false]) {
    const turn = board.filter((s) => s.card.tapped !== tapped);
    if (turn.length > 0) {
      entries.push({
        label: `${tapped ? 'Tap' : 'Untap'} ${turn.length === chosen.length ? 'them' : turn.length}`,
        action: each(turn, (s) => ui.send({ t: 'tap', iid: s.card.iid, tapped }), (s) => ({ op: 'tap', obj: s.card.iid, tapped })),
      });
    }
  }
  entries.push({ separator: true });
  for (const [to, label] of MOVES) {
    const go = chosen.filter((s) => s.zone !== to);
    if (go.length === 0) continue;
    entries.push({
      label,
      action: each(go, (s) => ui.send({ t: 'move', iid: s.card.iid, to }), (s) => ({ op: 'move', obj: s.card.iid, to: to as 'hand', pos: 'top', controller: null, tapped: false })),
    });
  }
  entries.push({ separator: true }, { label: 'Let go of them', hint: 'Esc', action: clearSelection });
  return entries;
}
