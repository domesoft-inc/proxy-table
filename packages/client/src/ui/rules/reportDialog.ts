// The "Report this card" dialog: the card's name, a line for what went wrong, quick picks. What the
// report holds is taken as the dialog opens, since the game goes on behind it; it neither pauses nor
// changes the game, and nothing is sent anywhere (data/cardReports.ts).
import type { CardView } from '@proxytable/shared';
import { cardReports, PICK_WORDS, type ReportPick } from '../../data/cardReports.js';
import { h } from '../dom.js';
import { escapeLayer } from '../escape.js';
import type { MenuEntry } from '../menus.js';
import type { Ui } from '../uiTypes.js';
import './report.css';
import { buildReport, reportable } from './report.js';

let open: { close(): void } | null = null;
const layer = escapeLayer(closeReportDialog);

export function closeReportDialog(): void {
  open?.close();
}

export function isReportDialogOpen(): boolean {
  return open !== null;
}

/** The menu entry for a card or a thing on the stack; none when the player cannot tell what it is. */
export function reportEntry(ui: Ui, id: string, card?: CardView): MenuEntry[] {
  return ui.rules && reportable(ui.rules, id) ? [{ label: 'Report this card…', action: () => openReportDialog(ui, id, card) }] : [];
}

export function openReportDialog(ui: Ui, id: string, card?: CardView): void {
  const rules = ui.rules;
  const report = rules ? buildReport(rules, ui.index, id, card) : null;
  if (!rules || !report) return;
  closeReportDialog();
  let pick: ReportPick | null = null;
  const note = h('input.r-bug-note', { type: 'text', maxLength: 500, placeholder: 'optional' });
  const picks = (Object.keys(PICK_WORDS) as ReportPick[]).map((key) => {
    const chip = h('button.r-chip', { type: 'button', ariaPressed: 'false' }, PICK_WORDS[key]);
    chip.addEventListener('click', () => {
      pick = pick === key ? null : key;
      for (const [other, el] of chips) {
        el.classList.toggle('on', other === pick);
        el.setAttribute('aria-pressed', String(other === pick));
      }
    });
    return [key, chip] as const;
  });
  const chips = new Map(picks);
  const save = (): void => {
    closeReportDialog();
    void cardReports()
      .add({ ...report, pick, note: note.value.trim() })
      .then((saved) => rules.tell(saved ? 'Report saved' : "Report not saved: this browser's storage is full or blocked. Save your card reports to a file, then clear them."));
  };
  const cancel = h('button.btn', { type: 'button', onclick: () => closeReportDialog() }, 'Cancel');
  const panel = h(
    'div.r-bug.float-panel',
    { role: 'dialog', ariaLabel: 'Report ' + report.card.name },
    h('div.float-head', null, h('span', null, 'Report: ' + report.card.name)),
    h('div.r-bug-body', null, h('label.r-bug-field', null, 'What went wrong?', note), h('div.r-chips', null, ...chips.values())),
    h('div.float-actions', null, h('span.spacer'), cancel, h('button.btn.accent', { type: 'button', onclick: save }, 'Save')),
  );
  panel.addEventListener('keydown', (e: KeyboardEvent) => {
    // Enter saves from anywhere in the dialog; on Cancel it stays Cancel.
    if (e.key !== 'Enter' || e.isComposing || e.target === cancel) return;
    e.preventDefault();
    e.stopPropagation();
    save();
  });
  const opener = typeof document.activeElement === 'object' ? (document.activeElement as HTMLElement | null) : null;
  document.body.append(panel);
  layer.set(true);
  note.focus?.();
  open = {
    close: () => {
      open = null;
      layer.set(false);
      panel.remove();
      if (opener?.isConnected && typeof opener.focus === 'function') opener.focus();
    },
  };
}
