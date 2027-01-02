// Floating panels over the table: pile viewer (graveyard, exile, command of any player), the
// look/search panel for the viewer's library, the "you are revealing" banner and the token picker.
// They float without a backdrop so cards can still be dragged from them onto the table.
import { LIMITS, type CardView, type ClientMsg, type PublicZone, type Zone } from '@proxytable/shared';
import type { CardIndex, IndexCard } from '../data/cardIndex.js';
import { h, setChildren, setText } from './dom.js';
import { escapeLayer } from './escape.js';
import { pictureQuestion, showsOwnLibrary } from './rules/pickCards.js';
import type { Ui } from './uiTypes.js';
import { filterCards, isNewLook, lookQuery, lookup, relatedTokenNames, tokenRefFor, viewerOf } from './viewModel.js';

const ZONE_NAME: Readonly<Record<PublicZone, string>> = { battlefield: 'battlefield', graveyard: 'graveyard', exile: 'exile', command: 'command zone' };

function panel(title: HTMLElement | string, onClose: (() => void) | null, ...body: HTMLElement[]): HTMLElement {
  return h(
    'div.float-panel',
    null,
    h('div.float-head', null, typeof title === 'string' ? h('span', null, title) : title, h('span.spacer'), onClose ? h('button.mini.float-close', { type: 'button', onclick: onClose, title: 'Close', ariaLabel: 'Close' }, '✕') : null),
    ...body,
  );
}

/** The look panel's buttons, built once. */
interface LookButtons {
  reveal: HTMLButtonElement;
  spacer: HTMLElement;
  shuffle: HTMLButtonElement;
  done: HTMLButtonElement;
}

interface LookTile {
  el: HTMLElement;
  position: HTMLElement;
  holder: HTMLElement;
}

const tokenLists = new WeakMap<CardIndex, IndexCard[]>();
function allTokens(index: CardIndex): IndexCard[] {
  let list = tokenLists.get(index);
  if (!list) {
    const seen = new Set<string>();
    list = [];
    for (const card of index.byName.values()) {
      if (card.isToken && !seen.has(card.name)) {
        seen.add(card.name);
        list.push(card);
      }
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    tokenLists.set(index, list);
  }
  return list;
}

export class Overlays {
  readonly element = h('div.overlays');
  private pile: { seat: number; zone: PublicZone } | null = null;
  private readonly pileEl = h('div.pile-viewer');
  /** The frame inside it, marked with the zone it shows: each has its own colour and emblem (styles.css). */
  private readonly pileFrame: HTMLElement;
  private readonly pileTitle = h('span');
  private readonly pileCount = h('span.viewer-count');
  private readonly pileFilter = h('input.search.viewer-filter', { type: 'search', placeholder: 'Filter by name or type', ariaLabel: 'Filter these cards by name or type' });
  private readonly pileGrid = h('div.card-grid.viewer-grid');
  private readonly pileEmpty = h('div.muted.pad', null, 'Empty.');
  /** The pile shown last, so the filter is cleared when another one opens. */
  private pileKey = '';
  private readonly pileHint = h('div.muted.pad.hint', null, 'Drag cards out, double-click to put one onto the battlefield, or right-click for more.');
  private readonly lookEl = h('div.look-panel');
  private readonly lookFilter = h('input.search', { type: 'search', placeholder: 'Filter by name or type' });
  private readonly lookTitle = h('span');
  private readonly lookGrid = h('div.card-grid.look-grid');
  private readonly lookActions = h('div.float-actions');
  private readonly lookButtons: LookButtons;
  private readonly lookTiles = new Map<string, LookTile>();
  /** Whether the current look is a search of the whole library; null until known. */
  private searching: boolean | null = null;
  private lookWasOpen = false;
  private lookIds: string[] = [];
  /** In a rules game the game decides when a look ends: the cards the viewer hid the panel on. */
  private lookDismissed = new Set<string>();
  private readonly revealEl = h('div.reveal-banner');
  private readonly revealText = h('span');
  /** The cards the viewer closed the banner on; it comes back when the set of revealed cards changes. */
  private revealDismissed = '';
  private tokensOpen = false;
  private readonly tokenEl = h('div.token-picker');
  private readonly tokenSearch = h('input.search', { type: 'search', placeholder: 'Search tokens (tokens.xml)' });
  private readonly tokenResults = h('div.token-results');
  /** What the token list shows, so an unrelated state update leaves its buttons alone. */
  private tokensDrawn = '';
  /** What Escape closes, the panel opened last first. Ending a look may take the server's answer. */
  private readonly layers = {
    look: escapeLayer(() => this.closeLook()),
    pile: escapeLayer(() => this.closePile()),
    tokens: escapeLayer(() => this.closeTokens()),
  };

  constructor(private readonly ui: () => Ui) {
    const send = (msg: ClientMsg): void => this.ui().send(msg);
    this.lookButtons = {
      reveal: h(
        'button.btn.small',
        { type: 'button', title: 'Show these cards to everyone', onclick: () => send({ t: 'reveal', iids: this.ui().view.looking.map((c) => c.iid) }) },
        'Reveal all',
      ),
      spacer: h('span.spacer'),
      // The shuffle ends the look. Closed first, the log would say the search ended without one.
      shuffle: h('button.btn.small', { type: 'button', onclick: () => send({ t: 'shuffle' }) }, 'Done and shuffle'),
      done: h('button.btn.small.accent', { type: 'button', title: 'Stop looking; the rest stay where they are', onclick: () => this.closeLook() }, 'Done'),
    };
    const dismiss = (): void => {
      this.revealDismissed = this.revealedKey();
      this.renderReveal();
    };
    // A long list of names scrolls inside the notice: the keyboard can reach it.
    this.revealText.setAttribute('tabindex', '0');
    this.revealEl.append(
      this.revealText,
      h('button.mini', { type: 'button', title: 'Stop showing these cards to everyone', onclick: () => send({ t: 'hideRevealed' }) }, 'Hide'),
      h('button.mini', { type: 'button', title: 'Close this note. Your cards stay revealed to the others.', ariaLabel: 'Close this note', onclick: dismiss }, '✕'),
    );
    this.element.append(this.revealEl, this.lookEl, this.pileEl, this.tokenEl);
    // Built once: state updates change the contents, never the filter input, so typing is not interrupted.
    const lookFrame = panel(this.lookTitle, null, this.lookFilter, this.lookGrid, this.lookActions);
    lookFrame.classList.add('zone-library');
    this.lookEl.append(lookFrame);
    this.pileFrame = panel(h('span.viewer-title', null, this.pileTitle, this.pileCount), () => this.closePile(), this.pileFilter, this.pileEmpty, this.pileGrid, this.pileHint);
    this.pileEl.append(this.pileFrame);
    this.pileFilter.addEventListener('input', () => this.renderPile());
    this.revealEl.hidden = this.lookEl.hidden = this.pileEl.hidden = this.tokenEl.hidden = true;
    this.lookFilter.addEventListener('input', () => this.renderLook());
    this.tokenSearch.addEventListener('input', () => this.renderTokenResults());
  }

  /** The table is going away. */
  destroy(): void {
    for (const layer of Object.values(this.layers)) layer.set(false);
  }

  private closePile(): void {
    this.pile = null;
    this.render();
  }

  private closeTokens(): void {
    this.tokensOpen = false;
    this.render();
  }

  /**
   * Ends a look. At a manual table the server ends it; in a rules game the look lasts as long as
   * the game shows the cards (a search, a by-hand look), so the panel is only hidden until a card shows
   * that was not there. Cards stay known until a shuffle, so ones leaving (a draw) is no news.
   */
  private closeLook(): void {
    if (!this.ui().rules) return this.ui().send({ t: 'closeLook' });
    this.lookDismissed = new Set(this.lookIds);
    this.render();
  }

  /** Told what the viewer sends, so a search stays a search after a card is put back into the library. */
  noteSent(msg: ClientMsg): void {
    if (msg.t === 'reveal') this.revealDismissed = ''; // revealing again is news, even the same cards
    if (msg.t !== 'look') return;
    this.searching = msg.n === 'all';
    this.lookFilter.value = '';
    // Asking again brings a hidden panel back. In a rules game the cards stay known to the viewer,
    // so asking for the same ones may change nothing in the view and no redraw would follow.
    this.lookDismissed.clear();
    if (this.ui().view.looking.length > 0) this.renderLook();
  }

  openPile(seat: number, zone: PublicZone): void {
    this.pile = { seat, zone };
    this.layers.pile.set(false); // looking at another pile makes it the latest again
    this.render();
  }

  openTokens(): void {
    this.tokensOpen = true;
    this.layers.tokens.set(false); // choosing Token… again makes it the latest again
    this.tokenSearch.value = '';
    this.render();
    this.tokenSearch.focus();
  }

  render(): void {
    this.renderPile();
    this.renderLook();
    this.renderReveal();
    this.renderTokens();
    this.layers.look.set(!this.lookEl.hidden);
    this.layers.pile.set(!this.pileEl.hidden);
    this.layers.tokens.set(!this.tokenEl.hidden);
  }

  private renderPile(): void {
    const ui = this.ui();
    const target = this.pile;
    const p = target ? ui.view.players.find((x) => x.seat === target.seat) : undefined;
    if (!target || !p) {
      this.pileEl.hidden = true;
      this.pileGrid.replaceChildren();
      return;
    }
    const key = `${target.seat}:${target.zone}`;
    if (key !== this.pileKey) this.pileFilter.value = '';
    this.pileKey = key;
    for (const zone of Object.keys(ZONE_NAME)) this.pileFrame.classList.toggle(`zone-${zone}`, zone === target.zone);
    const cards = [...p.zones[target.zone]].reverse(); // newest first
    const shown = filterCards(cards, ui.index, this.pileFilter.value);
    // Someone watching a rules game sees a player's seat from below: its piles are that player's.
    const mine = p.seat === ui.view.seat && ui.rules?.spectator !== true && ui.pov === undefined;
    const whose = mine ? 'Your' : `${p.name}'s`;
    setText(this.pileTitle, `${whose} ${ZONE_NAME[target.zone]}`);
    setText(this.pileCount, shown.length === cards.length ? `${cards.length} card${cards.length === 1 ? '' : 's'}` : `${shown.length} of ${cards.length} cards`);
    setChildren(this.pileGrid, shown.map((c) => ui.card('viewer', c, target.zone)));
    setText(this.pileEmpty, cards.length === 0 ? 'Empty.' : 'No card here matches the filter.');
    this.pileEmpty.hidden = shown.length > 0;
    this.pileGrid.hidden = shown.length === 0;
    // A filter box is worth its room from a handful of cards on.
    this.pileFilter.hidden = cards.length < 6 && this.pileFilter.value === '';
    this.pileHint.hidden = !mine || cards.length === 0;
    this.pileEl.hidden = false;
  }

  private renderLook(): void {
    const ui = this.ui();
    const looking = ui.view.looking;
    if (looking.length === 0) {
      this.lookEl.hidden = true;
      this.lookGrid.replaceChildren();
      this.lookTiles.clear();
      this.lookFilter.value = '';
      this.lookIds = [];
      this.lookDismissed.clear();
      // A look that was just requested has not arrived yet, so only forget a finished one.
      if (this.lookWasOpen) this.searching = null;
      this.lookWasOpen = false;
      return;
    }
    this.lookWasOpen = true;
    const ids = looking.map((c) => c.iid);
    if (isNewLook(this.lookIds, ids)) this.lookFilter.value = '';
    this.lookIds = ids;
    const rulesGame = Boolean(ui.rules);
    this.lookEl.classList.toggle('rules-look', rulesGame);
    // The question being answered shows these cards itself; once it is answered they are no news.
    const asked = rulesGame && pictureQuestion(ui) !== null;
    if (asked && showsOwnLibrary(ui)) for (const id of ids) this.lookDismissed.add(id);
    // A question about other cards only covers the panel: it is back once that is answered.
    if (asked || (rulesGame && ids.every((id) => this.lookDismissed.has(id)))) {
      this.lookEl.hidden = true;
      return;
    }
    const total = viewerOf(ui.view)?.libraryCount ?? looking.length;
    // After a reload there was no request to go by: the whole library means a search.
    this.searching ??= looking.length >= total && total > 1;
    const search = this.searching;
    const shown = filterCards(looking, ui.index, lookQuery(search, this.lookFilter.value));
    // A search goes by name, as in a rules game's question (pickCards.ts). Cards looked at keep their order: it matters.
    if (search) shown.sort((a, b) => (a.ref?.name ?? '').localeCompare(b.ref?.name ?? ''));

    for (const iid of this.lookTiles.keys()) if (!looking.some((c) => c.iid === iid)) this.lookTiles.delete(iid);
    setChildren(this.lookGrid, shown.map((card) => this.lookTile(card, looking.indexOf(card))));
    const { reveal, spacer, shuffle, done } = this.lookButtons;
    reveal.disabled = looking.length > LIMITS.maxReveal;
    // In a rules game the game shuffles after its own search; a shuffle by hand is a fix.
    setChildren(this.lookActions, [reveal, spacer, ...(search && !rulesGame ? [shuffle] : []), done]);
    setText(
      this.lookTitle,
      search
        ? shown.length === looking.length
          ? `Searching your library · ${looking.length} cards`
          : `Searching your library · ${shown.length} of ${looking.length} cards`
        : `Looking at ${looking.length} card${looking.length === 1 ? '' : 's'} of your library, top first`,
    );
    this.lookFilter.hidden = !search;
    this.lookEl.hidden = false;
  }

  private lookTile(card: CardView, position: number): HTMLElement {
    const ui = this.ui();
    let tile = this.lookTiles.get(card.iid);
    if (!tile) {
      const iid = card.iid;
      const button = (label: string, to: Zone, title: string, index?: number): HTMLElement =>
        h('button.mini', { type: 'button', title, onclick: () => ui.send({ t: 'move', iid, to, ...(index === undefined ? {} : { index }) }) }, label);
      const label = h('div.look-pos');
      const holder = h('div.look-card');
      const el = h(
        'div.look-tile',
        null,
        label,
        holder,
        h(
          'div.look-btns',
          null,
          button('Hand', 'hand', 'Put into your hand'),
          button('Field', 'battlefield', 'Put onto the battlefield'),
          button('Grave', 'graveyard', 'Put into your graveyard'),
          button('Exile', 'exile', 'Exile'),
          button('Top', 'library', 'Put on top of the library (it leaves this view)', 0),
          button('Bottom', 'library', 'Put on the bottom of the library', -1),
        ),
      );
      tile = { el, position: label, holder };
      this.lookTiles.set(iid, tile);
    }
    // By name, the place would tell the order the search does not show.
    setText(tile.position, this.searching ? '' : `#${position + 1}`);
    setChildren(tile.holder, [ui.card('look', card, 'library')]);
    return tile.el;
  }

  private renderReveal(): void {
    const ui = this.ui();
    const mine = ui.view.revealed.filter((r) => r.owner === ui.view.seat);
    if (mine.length === 0) this.revealDismissed = '';
    this.revealEl.hidden = mine.length === 0 || this.revealedKey() === this.revealDismissed;
    const said = `You are revealing ${mine.length} card${mine.length === 1 ? '' : 's'}: ${mine.map((r) => r.card.ref?.name ?? '?').join(', ')}`;
    setText(this.revealText, said);
  }

  private revealedKey(): string {
    const ui = this.ui();
    return ui.view.revealed
      .filter((r) => r.owner === ui.view.seat)
      .map((r) => r.card.iid)
      .join(',');
  }

  private renderTokens(): void {
    if (!this.tokensOpen) {
      this.tokenEl.hidden = true;
      return;
    }
    this.tokenEl.hidden = false;
    if (this.tokenEl.childElementCount === 0) {
      this.tokenEl.append(
        panel(
          'Create a token',
          () => this.closeTokens(),
          this.tokenSearch,
          this.tokenResults,
        ),
      );
    }
    this.renderTokenResults();
  }

  private renderTokenResults(): void {
    const ui = this.ui();
    const me = viewerOf(ui.view);
    const suggested = new Set<string>();
    for (const card of [...(me?.zones.battlefield ?? []), ...ui.view.hand, ...(me?.zones.command ?? [])]) {
      const data = lookup(ui.index, card);
      if (data) for (const name of relatedTokenNames(data)) suggested.add(name);
    }
    const query = this.tokenSearch.value.trim().toLowerCase();
    const signature = JSON.stringify([query, [...suggested]]);
    if (signature === this.tokensDrawn) return;
    this.tokensDrawn = signature;
    const button = (name: string, card: IndexCard | undefined, note: string): HTMLElement =>
      h(
        'button.token-item',
        { type: 'button', title: card?.text ?? '', onclick: () => ui.send({ t: 'token', ref: card ? tokenRefFor(card) : { name, set: '', num: '' } }) },
        h('span', null, name),
        h('span.muted', null, note || (card ? [card.pt, card.typeLine].filter(Boolean).join(' · ') : 'not in your database')),
      );
    const out: HTMLElement[] = [];
    const fromCards = [...suggested].filter((n) => !query || n.toLowerCase().includes(query));
    if (fromCards.length > 0) {
      out.push(h('div.menu-header', null, 'From your cards'));
      for (const name of fromCards) out.push(button(name, ui.index.byName.get(name), ''));
    }
    if (query.length >= 2) {
      const hits = allTokens(ui.index).filter((c) => c.name.toLowerCase().includes(query)).slice(0, 40);
      out.push(h('div.menu-header', null, hits.length > 0 ? 'Tokens' : 'No tokens match'));
      for (const card of hits) out.push(button(card.name, card, ''));
    } else if (fromCards.length === 0) out.push(h('div.muted.pad', null, 'Type at least two letters to search.'));
    this.tokenResults.replaceChildren(...out);
  }
}
