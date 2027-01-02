// A question about cards that do not lie on the table (a library being searched, cards looked at,
// a graveyard): the cards as pictures inside the question itself, picked by clicking them. While it
// is open the library panel (overlays.ts) stays away: it would show the same cards a second time.
import type { ObjId, Prompt } from '@proxytable/rules';
import type { CardView, Zone } from '@proxytable/shared';
import { h, setChildren, setText } from '../dom.js';
import type { Ui } from '../uiTypes.js';
import { filterCards, viewerOf } from '../viewModel.js';

type ChooseBody = Extract<Prompt['body'], { k: 'chooseObjects' }>;

/** A filter box is worth its room from this many cards on. */
const FILTER_FROM = 8;

interface Found {
  card: CardView;
  zone: Zone;
}

/** The cards that can be shown as pictures here, by id, with the zone each is in. */
function offTable(ui: Ui): Map<ObjId, Found> {
  const out = new Map<ObjId, Found>();
  const add = (cards: readonly CardView[], zone: Zone): void => cards.forEach((card) => out.set(card.iid, { card, zone }));
  for (const p of ui.view.players) for (const zone of ['graveyard', 'exile'] as const) add(p.zones[zone], zone);
  add(ui.view.hand, 'hand');
  for (const r of ui.view.revealed) out.set(r.card.iid, { card: r.card, zone: ui.rules?.object(r.card.iid)?.zone === 'hand' ? 'hand' : 'library' });
  add(ui.view.looking, 'library');
  return out;
}

/**
 * The cards shown of the library that `ids` are in, top first; none when they are not all in one. Another
 * player's library may be the one searched, and what is known of the viewer's own has no place there.
 */
function libraryOf(ui: Ui, ids: readonly ObjId[], found: ReadonlyMap<ObjId, Found>): CardView[] {
  // No card to go by: a search or look that found nothing is taken for one of the viewer's own library.
  if (ids.length === 0) return ui.view.looking;
  const owners = new Set(ids.map((id) => ui.rules?.object(id)?.owner));
  if (owners.size !== 1) return [];
  if (ui.view.looking.some((c) => c.iid === ids[0])) return ui.view.looking;
  const [owner] = owners;
  return ui.view.revealed.filter((r) => r.owner === owner && found.get(r.card.iid)?.zone === 'library').map((r) => r.card);
}

/** Whether the question itself shows the cards of the viewer's own library, so that the panel has nothing to add. */
export function showsOwnLibrary(ui: Ui): boolean {
  const asked = pictureQuestion(ui);
  return asked !== null && (asked.body.from.length === 0 || ui.view.looking.some((c) => asked.body.from.includes(c.iid)));
}

const isSearch = (prompt: Prompt): boolean => /\bsearching\b|\bcards found\b/.test(prompt.title);
// Where nothing looked at can be taken the engine's title may say only what for, and its text the rest.
const isLook = (prompt: Prompt): boolean => /^(scrying|surveilling|looking at|revealing)/.test(prompt.title) || (prompt.body.k === 'chooseObjects' && /^You are looking at these cards/.test(prompt.body.text));

/** The question, when it is one to answer from pictures; null for one answered on the table or in the hand. */
export function pictureQuestion(ui: Ui): { prompt: Prompt; body: ChooseBody; found: Map<ObjId, Found> } | null {
  const prompt = ui.rules?.view?.myPrompt;
  if (!prompt || prompt.body.k !== 'chooseObjects' || prompt.body.totalPower !== undefined || !ui.view) return null;
  const body = prompt.body;
  const found = offTable(ui);
  // Nothing that can be taken: the player still looks at the cards.
  if (body.from.length === 0) return ui.view.looking.length > 0 && (isSearch(prompt) || isLook(prompt)) ? { prompt, body, found } : null;
  // One that was moved by hand meanwhile is gone from the question, which stays one of pictures.
  if (!body.from.some((id) => found.has(id)) || !body.from.every((id) => found.has(id) || !ui.rules?.object(id))) return null;
  const mine = new Set(ui.view.hand.map((c) => c.iid));
  return body.from.some((id) => !mine.has(id)) ? { prompt, body, found } : null;
}

/** What the player set for the question being answered; the pop-up around it is rebuilt after every pick. */
interface Open {
  id: string;
  filter: HTMLInputElement;
  /** A search: also the cards that cannot be chosen. */
  all: boolean;
  grid: HTMLElement;
  scroll: number;
  focused: boolean;
  fill: () => void;
}
let open: Open | null = null;
/** The question is answered, or the table is gone: nothing of it is kept. */
export const keepsPicture = (): boolean => open !== null;
export const forgetPicture = (): void => void (open = null);

/** The cards of the question, with a filter box; null when it is not one to answer from pictures. */
export function cardPictures(ui: Ui, picked: () => readonly ObjId[], toggle: (id: ObjId) => void): HTMLElement | null {
  const asked = pictureQuestion(ui);
  if (!asked) {
    open = null;
    return null;
  }
  const { prompt, body } = asked;
  if (open?.id !== prompt.id) {
    open = { id: prompt.id, filter: h('input.search.r-pick-filter', { type: 'search', placeholder: 'Filter by name or type', ariaLabel: 'Filter these cards by name or type' }), all: false, grid: h('div'), scroll: 0, focused: false, fill: () => {} };
    const mine = open;
    mine.filter.addEventListener('input', () => {
      mine.fill();
      mine.grid.scrollTop = 0;
    });
  } else {
    open.scroll = open.grid.scrollTop;
    open.focused = document.activeElement === open.filter;
  }
  const state = open;
  const grid = h('div.card-grid.r-pick-grid');
  state.grid = grid;
  const count = h('span.muted.r-pick-count');
  const empty = h('p.muted.r-pick-empty');
  const all = h('input', { type: 'checkbox', checked: state.all });
  const allText = h('span');
  const allRow = h('label.r-pick-all', null, all, allText);
  all.addEventListener('change', () => {
    state.all = all.checked;
    state.fill();
  });

  /** Kept from one redraw to the next: a tile taken off the page would lose a click already begun on it, and the focus. */
  const tiles = new Map<ObjId, HTMLElement>();
  state.fill = (): void => {
    const now = pictureQuestion(ui);
    if (!now || now.prompt.id !== state.id) return;
    const can = new Set(body.from);
    const search = isSearch(prompt);
    // Cards looked at lie in an order the player may know and may need; any other list goes by name.
    const inOrder = !search && body.from.every((id) => now.found.get(id)?.zone === 'library');
    const inLibrary = body.from.filter((id) => now.found.get(id)?.zone === 'library');
    // A search of the graveyard alone has nothing to do with a library card the player happens to know.
    const searched = inLibrary.length > 0 || body.from.length === 0 || ui.view.looking.length === (viewerOf(ui.view)?.libraryCount ?? 0);
    const library = (inOrder || search) && searched ? libraryOf(ui, inLibrary, now.found) : [];
    const others = library.filter((c) => !can.has(c.iid));
    const choosable = body.from.flatMap((id) => now.found.get(id)?.card ?? []);
    const byName = (cards: CardView[]): CardView[] => cards.sort((a, b) => (a.ref?.name ?? '').localeCompare(b.ref?.name ?? ''));
    const cards = inOrder
      ? library.length > 0 ? library : choosable
      : [...byName(choosable), ...(state.all ? byName(others) : [])];
    const shown = filterCards(cards, ui.index, state.filter.value);
    let key = 1;
    setChildren(
      grid,
      shown.map((card) => {
        const el = ui.card('pick', card, now.found.get(card.iid)?.zone ?? 'library');
        // A drag out of the question would be a fix by hand in the middle of it.
        el.draggable = false;
        const worth = body.atMost?.values[card.iid];
        const taken = can.has(card.iid) && body.max !== 0;
        let tile = tiles.get(card.iid);
        if (!tile) {
          const note = worth === undefined ? null : h('span.r-pick-note', null, String(worth));
          tile = taken ? h('button.r-pick-card', { type: 'button', ariaLabel: card.ref?.name ?? 'Card' }, el, note) : h('div.r-pick-card', { class: body.max === 0 ? '' : 'off' }, el, note);
          // A click on the picture is taken by the card itself; this is the number key, or Enter on the tile.
          if (taken) tile.addEventListener('click', () => toggle(card.iid));
          tiles.set(card.iid, tile);
        } else if (el.parentNode !== tile) {
          // The table made the card anew.
          tile.firstElementChild?.remove();
          tile.prepend(el);
        }
        if (!taken) return tile;
        tile.ariaPressed = String(picked().includes(card.iid));
        if (key <= 9) tile.dataset.n = String(key++);
        else delete tile.dataset.n;
        return tile;
      }),
    );
    const topFirst = inOrder && library.length > 1 ? ', top first' : '';
    setText(count, (shown.length === cards.length ? `${cards.length} card${cards.length === 1 ? '' : 's'}` : `${shown.length} of ${cards.length} cards`) + topFirst);
    state.filter.hidden = cards.length < FILTER_FROM && state.filter.value === '';
    setText(allText, `Also show the ${others.length} card${others.length === 1 ? '' : 's'} you cannot choose`);
    allRow.hidden = !search || others.length === 0;
    setText(empty, cards.length === 0 ? 'No card here can be chosen.' : 'No card here matches the filter.');
    empty.hidden = shown.length > 0;
    grid.hidden = shown.length === 0;
  };
  state.fill();
  return h('div.r-pick', null, h('div.r-pick-bar', null, state.filter, count, allRow), empty, grid);
}

/** After the pop-up was put on the page again: it is scrolled, and typed in, where it was. */
export function settlePictures(): void {
  if (!open) return;
  if (open.scroll > 0) open.grid.scrollTop = open.scroll;
  if (open.focused) open.filter.focus();
}

/** A redraw of the table that leaves the pop-up as it is: its cards are still in use. */
export function refreshPictures(): void {
  open?.fill();
}
