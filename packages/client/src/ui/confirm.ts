// A yes/no question asked on the page. Not window.confirm: in the desktop app that returns a
// promise (tauri-plugin-dialog replaces it), so code cannot wait for it as it does in a browser.
import './confirm.css';
import { h } from './dom.js';

let close: (() => void) | null = null;

export function isConfirmOpen(): boolean {
  return close !== null;
}

/** Puts the question away unanswered. */
export function closeConfirm(): void {
  close?.();
}

/** Asks, and runs `onYes` only if the player presses the `yes` button; `onNo` if the question goes any other way. */
export function askConfirm(question: string, yes: string, onYes: () => void, onNo?: () => void): void {
  closeConfirm();
  let agreed = false;
  const cancel = h('button.btn', { type: 'button', onclick: () => closeConfirm() }, 'Cancel');
  const ok = h('button.btn.accent', { type: 'button', onclick: () => ((agreed = true), closeConfirm(), onYes()) }, yes);
  const box = h(
    'div.pt-confirm',
    { role: 'alertdialog', ariaModal: 'true', ariaLabel: question },
    h('p.pt-confirm-text', null, question),
    h('div.pt-confirm-actions', null, cancel, ok),
  );
  const backdrop = h('div.pt-confirm-backdrop', null, box);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeConfirm();
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeConfirm();
    } else if (e.key === 'Tab') {
      // Two buttons, and the focus stays on them.
      e.preventDefault();
      (document.activeElement === cancel ? ok : cancel).focus();
    }
  };
  const opener = typeof document.activeElement === 'object' ? (document.activeElement as HTMLElement | null) : null;
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  cancel.focus();
  close = () => {
    close = null;
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (opener && typeof opener.focus === 'function' && opener.isConnected) opener.focus();
    if (!agreed) onNo?.();
  };
}
