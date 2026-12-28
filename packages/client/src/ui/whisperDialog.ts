// "/whisper": who to tell, and what.
import { LIMITS } from '@proxytable/shared';
import { shareTargets } from './deckShare.js';
import { h } from './dom.js';
import { sendWhisper } from './whispers.js';
import './whisperDialog.css';

/** False when there is nobody to whisper to. `text` is what was typed after the command. */
export function openWhisper(text = '', host: HTMLElement = document.body): boolean {
  const people = shareTargets();
  if (people.length === 0) return false;
  let to = people[0]!;
  const before = document.activeElement as HTMLElement | null;
  const close = (): void => {
    overlay.remove();
    if (before?.isConnected) before.focus();
  };
  const names = people.map((p) => {
    const box = h('input', { type: 'radio', name: 'whisper-to', checked: p === to });
    box.addEventListener('change', () => (to = p));
    return h('label.wsp-name', null, box, h('span', null, p.name));
  });
  const input = h('input.wsp-text', { type: 'text', placeholder: 'Your message…', maxLength: LIMITS.maxChat, 'aria-label': 'Your message', value: text });
  const problem = h('p.wsp-problem', { role: 'alert', hidden: true });
  const fail = (why: string): void => {
    problem.textContent = why;
    problem.hidden = false;
  };
  const form = h(
    'form.wsp-box',
    { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Whisper' },
    h('h2', null, 'Whisper'),
    h('div.wsp-names', { role: 'radiogroup', 'aria-label': 'Who to' }, ...names),
    input,
    problem,
    h('div.wsp-actions', null, h('button.btn', { type: 'button', onclick: close }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Send')),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const said = (input as HTMLInputElement).value.trim();
    if (!said) return;
    if (!shareTargets().some((p) => p.seat === to.seat && p.name === to.name)) return fail(to.name + ' is not here any more.');
    if (!sendWhisper(to.seat, to.name, said.slice(0, LIMITS.maxChat))) return fail('It could not be sent: the room is not connected.');
    close();
  });
  const overlay = h('div.wsp-overlay', null, form);
  overlay.addEventListener('pointerdown', (e: Event) => {
    if (e.target === overlay) close();
  });
  overlay.addEventListener('keydown', (e: Event) => {
    // The table's own keys stay out of it while the box is open.
    e.stopPropagation();
    if ((e as KeyboardEvent).key === 'Escape') close();
  });
  host.append(overlay);
  (input as HTMLInputElement).focus?.();
  return true;
}
