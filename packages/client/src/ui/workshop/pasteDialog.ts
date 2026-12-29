// A box for card JSON copied out of Card Anvil.
import { readPasted, type AnvilCard } from '../../workshop/anvil.js';
import { h } from '../dom.js';

export interface PasteDialogDeps {
  set: string;
  /** Which of these cards the set already has. */
  has(cards: readonly AnvilCard[]): readonly boolean[];
  add(cards: AnvilCard[]): void;
}

export function pasteDialog({ set, has, add }: PasteDialogDeps): { element: HTMLElement; focus(): void } {
  let cards: AnvilCard[] = [];
  const input = h('textarea.ws-input.ws-paste', { spellcheck: false, placeholder: 'Paste the card’s JSON here', 'aria-label': 'Card JSON' });
  const said = h('p.ws-hint', { role: 'status' });
  const confirm = h('button.ws-btn.primary', { type: 'button' }, 'Add');
  const cancel = h('button.ws-btn', { type: 'button' }, 'Cancel');
  const element = h(
    'div.ws-import',
    { role: 'dialog', 'aria-label': 'Paste a card' },
    h('div.ws-import-box', null, h('h3', null, 'Paste a card'), h('p.ws-hint', null, `It goes into the set ${set}. To use another set, cancel and choose it first.`), input, said, h('div.ws-actions', null, cancel, confirm)),
  );
  // Read as it is typed, so the button says what it will do before it does it.
  const read = (): void => {
    cards = [];
    let words = '';
    try {
      if (input.value.trim() !== '') cards = readPasted(input.value);
    } catch (error) {
      words = (error as Error).message;
    }
    const held = cards.length > 0 ? has(cards) : [];
    const names = (there: boolean): string => cards.filter((_, i) => held[i] === there).map((c) => c.fields.name).join(', ');
    const [fresh, old] = [names(false), names(true)];
    if (cards.length > 0) words = [fresh && `New: ${fresh}.`, old && `Replaces the one in ${set}: ${old}.`, cards.some((c) => c.check) ? 'Check the text afterwards.' : ''].filter(Boolean).join(' ');
    said.textContent = words;
    confirm.disabled = cards.length === 0;
    confirm.textContent = cards.length === 1 ? (old ? 'Replace in ' : 'Add to ') + set : cards.length === 0 ? 'Add' : `Put ${cards.length} cards in ${set}`;
  };
  input.addEventListener('input', read);
  cancel.addEventListener('click', () => element.remove());
  element.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') element.remove();
  });
  confirm.addEventListener('click', () => {
    element.remove();
    add(cards);
  });
  read();
  return { element, focus: () => input.focus() };
}
