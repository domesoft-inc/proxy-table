// "Card reports": what the player has saved about misbehaving cards, to delete, or to save to one
// file and hand on. Opened from the home screen.
import { cardReports, exportCardReports, PICK_WORDS, type CardReport } from '../data/cardReports.js';
import { saveJsonFile } from '../data/saveJsonFile.js';
import { isDesktopApp } from '../net/serverAddress.js';
import { askConfirm } from './confirm.js';
import { h, setText } from './dom.js';
import { escapeLayer } from './escape.js';
import './rules/report.css';

type Save = (text: string, name: string) => Promise<boolean>;
const saveToFile: Save = (text, name) => saveJsonFile(text, name, { title: 'Save your card reports', kind: 'Card reports' });

let open: { close(): void } | null = null;
const layer = escapeLayer(closeReportsList);

export function closeReportsList(): void {
  open?.close();
}

const counted = (n: number): string => (n === 0 ? 'No reports yet' : n === 1 ? '1 report' : n + ' reports');

/**
 * A report is kept for its card's name alone (data/cardReports.ts), so one saved by another version
 * or damaged may lack the rest: whatever is there is shown, so that it can still be saved and deleted.
 */
function row(report: CardReport): HTMLElement {
  const words = [report.pick ? (PICK_WORDS[report.pick] ?? '') : '', typeof report.note === 'string' ? report.note : ''].filter((w) => w !== '').join(' · ');
  const day = new Date(report.date);
  const turn: unknown = report.game?.turn;
  const when = [Number.isNaN(day.getTime()) ? '' : day.toLocaleString(), typeof turn === 'number' ? 'turn ' + turn : ''].filter((w) => w !== '').join(' · ');
  return h(
    'li.r-reports-row',
    null,
    h(
      'div.r-reports-what',
      null,
      h('strong', null, report.card.name),
      words ? h('span', null, words) : null,
      when ? h('span.muted', null, when) : null,
    ),
    h('button.mini', { type: 'button', title: 'Delete the report on ' + report.card.name, ariaLabel: 'Delete the report on ' + report.card.name, onclick: () => void cardReports().remove(report.id) }, '✕'),
  );
}

export function openReportsList(save: Save = saveToFile): void {
  closeReportsList();
  const count = h('span.muted');
  const list = h('ul.r-reports-list');
  const note = h('p.muted');
  let shown: CardReport[] = [];
  const all = h('button.btn.accent', { type: 'button', disabled: true }, 'Save all to a file');
  const clear = h('button.btn', { type: 'button', disabled: true }, 'Clear all');
  const draw = (): void => {
    void cardReports()
      .list()
      .then((reports) => {
        shown = reports;
        setText(count, counted(reports.length));
        // The buttons first: whatever a row does, the reports can still be saved and cleared.
        all.disabled = reports.length === 0;
        clear.disabled = reports.length === 0;
        // Newest first: the one just made is the one looked for.
        list.replaceChildren(...[...reports].reverse().map(row));
      })
      .catch((error: unknown) => console.warn('The card reports could not be listed.', error));
  };
  all.addEventListener('click', () => {
    const day = new Date().toISOString().slice(0, 10);
    cardReports()
      .list()
      .then((reports) => save(exportCardReports(reports), `proxy-table-card-reports-${day}.json`))
      .then(
      (saved) => setText(note, !saved ? '' : isDesktopApp() ? 'Saved.' : 'Download started. Check that the file arrived before clearing.'),
      (error: unknown) => {
        console.warn('The card reports could not be saved to a file.', error);
        setText(note, 'The file could not be saved.');
      },
    );
  });
  clear.addEventListener('click', () => {
    const ids = shown.map((r) => r.id);
    askConfirm('Delete all ' + counted(ids.length) + '? This cannot be undone.', 'Delete them all', () => void cardReports().clear(ids));
  });
  const panel = h(
    'div.r-reports.float-panel',
    { role: 'dialog', ariaLabel: 'Card reports' },
    h('div.float-head', null, h('span', null, 'Card reports'), count, h('span.spacer'), h('button.btn.small', { type: 'button', onclick: () => closeReportsList() }, 'Close')),
    h('p.muted.r-reports-hint', null, 'Kept on this computer only. To report a card, right-click it during a rules game.'),
    list,
    h('div.float-actions', null, note, h('span.spacer'), clear, all),
  );
  const off = cardReports().onChange(draw);
  document.body.append(panel);
  layer.set(true);
  draw();
  open = {
    close: () => {
      open = null;
      off();
      layer.set(false);
      panel.remove();
    },
  };
}

/** The home screen's button, with how many reports there are. */
export function reportsButton(): { element: HTMLButtonElement; destroy(): void } {
  const button = h('button.ptl-btn.ptl-reports', { type: 'button', title: 'What you have reported about cards that misbehaved', onclick: () => openReportsList() }, 'Card reports');
  const count = (): void => {
    void cardReports()
      .list()
      .then((reports) => setText(button, reports.length === 0 ? 'Card reports' : `Card reports (${reports.length})`));
  };
  const off = cardReports().onChange(count);
  count();
  // The home screen is built anew each time it is shown, and calls this as it goes.
  return { element: button, destroy: off };
}
