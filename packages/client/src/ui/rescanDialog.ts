// The window over the home screen while the cards are re-scanned: progress, then what changed.
// It takes the whole page meanwhile, so no room is entered with the cards half read.
import type { Rescan, RescanResult, RescanUi } from '../data/rescan.js';
import type { CardIndex } from '../data/cardIndex.js';
import { h, setChildren, setText } from './dom.js';
import { heading } from './lobbyKit.js';
import { loadProgress } from './lobbyModel.js';

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Runs a re-scan and shows it. Call straight from the click that asked for it. `loaded` gets the new
 * cards, before the player is told what changed.
 */
export function openRescan(rescan: Rescan, current: CardIndex, loaded: (result: RescanResult) => void): void {
  let cancelled = false;
  const line = h('p.ptl-step-text', { role: 'status', 'aria-live': 'polite' }, 'Looking for new cards…');
  const fill = h('span.ptl-bar-fill');
  const bar = h('div.ptl-bar.busy', { role: 'progressbar', 'aria-label': 'Re-scanning your cards' }, fill);
  const results = h('ul.ptl-rescan-changes');
  const actions = h('div.ptl-actions.ptl-dialog-actions', { hidden: true });
  const dialog = h('div.ptl-card.ptl-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Re-scan cards' }, heading('Re-scan cards'), line, bar, results, actions);
  const layer = h('div.ptl.ptl-rescan', null, h('div.ptl-overlay', null, dialog));

  const button = (label: string, cls: string, run: () => void): HTMLButtonElement => h(`button.ptl-btn${cls}`, { type: 'button', onclick: run }, label);
  const finish = (heading: string, lines: readonly string[]): void => {
    setText(line, heading);
    bar.hidden = true;
    setChildren(results, lines.map((text) => h('li', null, text)));
    const done = button('Done', '.primary.big', () => layer.remove());
    setChildren(actions, [done]);
    actions.hidden = false;
    done.focus();
  };

  const ui: RescanUi = {
    say(text, fraction) {
      // Stops a re-scan that was cancelled before it had begun to read.
      if (cancelled) throw new Error('Cancelled.');
      actions.hidden = true;
      setText(line, text);
      const percent = fraction === undefined ? (loadProgress(text)?.percent ?? null) : Math.round(fraction * 100);
      bar.classList.toggle('busy', percent === null);
      fill.style.width = `${Math.max(6, Math.min(100, percent ?? 30))}%`;
    },
    ask: (question, yes) =>
      new Promise((resolve) => {
        setText(line, question);
        const answer = (value: boolean) => () => {
          actions.hidden = true;
          resolve(value);
        };
        setChildren(actions, [button(yes, '.primary.big', answer(true)), button('Not now', '.ghost', answer(false))]);
        actions.hidden = false;
      }),
  };

  // Until the reading starts the browser's folder window may be open, and not every browser says when
  // that is closed without a choice.
  const cancel = (): void => {
    cancelled = true;
    layer.remove();
  };
  setChildren(actions, [button('Cancel', '.ghost', cancel)]);
  actions.hidden = false;

  // Started before the window is drawn: a folder window can only be opened while the click lasts.
  const running = rescan(current, ui);
  document.body.append(layer);
  running.then(
    (result) => {
      if (cancelled) return;
      if (!result) return void layer.remove();
      try {
        loaded(result);
      } catch (error) {
        return finish('Your cards were read, but could not be shown. Reload the page to start again.', [describe(error)]);
      }
      finish('Your cards were re-scanned.', [...result.lines, ...result.index.warnings.map((w) => `Warning: ${w}`)]);
    },
    (error: unknown) => {
      if (!cancelled) finish('Your cards could not be re-scanned. The ones you had are still loaded.', [describe(error)]);
    },
  );
}
