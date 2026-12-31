// The keyword list of the workshop: a search box over every keyword, the group's own first.
import { searchKeywords, type Listed } from '../../workshop/keywords.js';
import { h, setChildren } from '../dom.js';

export { keywordList } from '../../workshop/keywords.js';

const used = ({ cards, sets }: NonNullable<Listed['own']>): string => (cards === 0 ? 'on no card yet' : `${cards} ${cards === 1 ? 'card' : 'cards'} in ${sets.join(', ')}`);

const row = (k: Listed): HTMLElement =>
  h('div.ws-keyword', null, h('div.ws-keyword-head', null, h('strong', null, k.name), k.own ? h('span.ws-tag.new', null, 'yours') : null, k.own ? h('span.ws-hint', null, used(k.own)) : null), h('p', null, k.text));

export interface KeywordDialogDeps {
  list: readonly Listed[];
  /** Sets that could not be read, whose keywords are not here. */
  unread?: readonly string[];
  closed?(): void;
}

export function keywordDialog({ list, unread = [], closed }: KeywordDialogDeps): HTMLElement {
  const search = h('input.ws-input', { type: 'search', placeholder: 'Search: gloomstep, flying, "can\'t be blocked"…', 'aria-label': 'Search the keywords' });
  const found = h('div.ws-import-list');
  const close = h('button.ws-btn', { type: 'button' }, 'Close');
  const draw = (): void => {
    // What people type a phrase in quotes for is the phrase.
    const hits = searchKeywords(list, search.value.replace(/"/g, ''));
    setChildren(found, hits.length > 0 ? hits.map(row) : [h('p.ws-hint', null, 'No keyword has that in its name or explanation.')]);
    found.scrollTop = 0;
  };
  const element = h(
    'div.ws-import',
    { role: 'dialog', 'aria-label': 'Keywords' },
    h('div.ws-import-box', null, h('h3', null, 'Keywords'), h('p.ws-hint', null, 'Your own first, as the cards of your sets explain them in brackets, then those of the game.'), unread.length > 0 ? h('p.ws-hint', { role: 'alert' }, `Left out, because it could not be read: ${unread.join(', ')}. Close this and open it again to try once more.`) : null, search, found, h('div.ws-actions', null, close)),
  );
  const shut = (): void => {
    element.remove();
    closed?.();
  };
  search.addEventListener('input', draw);
  close.addEventListener('click', shut);
  element.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      // The keyboard stays in the dialog: past its last control comes its first again.
      const [from, to] = e.shiftKey ? [search, close] : [close, search];
      if (e.target !== from) return;
      e.preventDefault();
      to.focus();
      return;
    }
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    shut();
  });
  draw();
  return element;
}
