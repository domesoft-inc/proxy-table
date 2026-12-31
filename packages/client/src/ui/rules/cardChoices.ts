// Cards to choose among that are not on the table (a library search, a graveyard, exile, another
// player's hand): drawn as pictures inside the question itself, so that there is one window to use.
import type { ObjectView } from '@proxytable/rules';
import { cardArt } from '../cardFace.js';
import { h } from '../dom.js';
import type { Ui } from '../uiTypes.js';
import type { RulesController } from './controller.js';
import { objName, type Names } from './words.js';

const TYPES = ['Creature', 'Planeswalker', 'Battle', 'Artifact', 'Enchantment', 'Instant', 'Sorcery', 'Land'];

/** Whether these are all cards the table does not show to be clicked, so the question must show them. */
export function offTable(names: Names, ids: readonly string[], seat: number | null): boolean {
  return (
    ids.length > 0 &&
    ids.every((id) => {
      const o = names.objects.get(id);
      if (!o?.def) return false;
      return o.zone === 'library' || o.zone === 'graveyard' || o.zone === 'exile' || (o.zone === 'hand' && o.owner !== seat);
    })
  );
}

/** What was typed and how far the cards were scrolled, for one question: drawing it again keeps both. */
const kept = { prompt: '', filter: '', scroll: 0 };

export interface Choices {
  ui: Ui;
  rules: RulesController;
  names: Names;
  prompt: string;
  ids: readonly string[];
  picked: readonly string[];
  /** Absent: the cards are only shown. */
  pick?: (id: string) => void;
  /** Said after a card's name, such as what it counts for. */
  note?: (id: string) => string;
  /** More than one may be picked: each pick says where it comes in the answer. */
  several?: boolean;
  /** Every one is chosen and only their order is asked for: shown in the order given. */
  ordering?: boolean;
  /** The top of the player's library, as they are looking at it: shown in that order. */
  topFirst?: boolean;
}

export function cardChoices(c: Choices): HTMLElement[] {
  const { ui, rules, names } = c;
  if (kept.prompt !== c.prompt) Object.assign(kept, { prompt: c.prompt, filter: '', scroll: 0 });
  const card = (id: string) => ui.index?.byName.get(objName(names, id));
  const rank = (id: string): number => {
    const line = (card(id)?.typeLine ?? '').split('—')[0]!;
    const at = TYPES.findIndex((t) => line.includes(t));
    return at < 0 ? TYPES.length : at;
  };
  // By what the player may know, never by where a card lies: that would give away the library's order.
  const sorted = (ids: readonly string[]): string[] => [...ids].sort((a, b) => rank(a) - rank(b) || objName(names, a).localeCompare(objName(names, b), 'en'));
  // The rest of a searched library: seen, not to be chosen.
  const searched = c.ids.some((id) => names.objects.get(id)?.zone === 'library');
  const others = searched ? (rules.view?.revealed ?? []).filter((o: ObjectView) => o.zone === 'library' && o.owner === rules.seat && !c.ids.includes(o.id)).map((o) => o.id) : [];

  const tiles: { el: HTMLElement; words: string }[] = [];
  const tile = (id: string, choosable: boolean): HTMLElement => {
    const name = objName(names, id);
    const data = card(id);
    const art = cardArt({ name, ...rules.printOf(id, name) }, data, ui.images);
    const on = c.picked.includes(id);
    const label = h('span.r-card-name', null, name + (c.note?.(id) ?? '') + (c.several && on ? ' #' + (c.picked.indexOf(id) + 1) : ''));
    const el =
      choosable && c.pick
        ? h('button.r-card', { type: 'button', class: on ? 'on' : '', ariaPressed: String(on), title: name, onclick: () => c.pick!(id) }, art, label)
        : h('span.r-card', { class: c.pick ? 'off' : '', title: c.pick ? name + ': cannot be chosen' : name }, art, label);
    tiles.push({ el, words: (name + ' ' + (data?.typeLine ?? '')).toLowerCase() });
    return el;
  };
  const grid = h('div.r-cards', null, ...(c.topFirst || (c.ordering && others.length === 0) ? c.ids : sorted(c.ids)).map((id) => tile(id, true)), ...sorted(others).map((id) => tile(id, false)));

  const apply = (): void => {
    const wanted = kept.filter.trim().toLowerCase();
    // The number keys go to the first nine that can be pressed.
    let key = 1;
    for (const t of tiles) {
      t.el.hidden = !t.words.includes(wanted);
      delete t.el.dataset.n;
      if (!t.el.hidden && t.el.tagName.toLowerCase() === 'button' && key <= 9) t.el.dataset.n = String(key++);
    }
  };
  const box = h('input.search.r-cards-filter', { type: 'search', placeholder: 'Filter by name or type', ariaLabel: 'Filter the cards', value: kept.filter });
  box.addEventListener('input', () => {
    kept.filter = box.value;
    apply();
  });
  apply();
  // The panel is drawn again on every change to the game, with the old box still on the page: the
  // cursor goes where it was, so that typing carries on.
  const old = document.activeElement as HTMLInputElement | null;
  if (old?.className?.includes?.('r-cards-filter')) {
    const { selectionStart, selectionEnd } = old;
    queueMicrotask(() => {
      box.focus();
      box.setSelectionRange?.(selectionStart, selectionEnd);
    });
  }
  grid.addEventListener('scroll', () => (kept.scroll = grid.scrollTop));
  // It can be scrolled only once it is on the page.
  queueMicrotask(() => (grid.scrollTop = kept.scroll));
  // A filter box is worth its room from a handful of cards on.
  return tiles.length > 8 || searched || kept.filter !== '' ? [box, grid] : [grid];
}
