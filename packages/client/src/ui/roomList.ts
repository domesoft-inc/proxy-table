// The home screen, once the cards are loaded: your name, Create room, and the live list of the rooms
// open on this server, each with Join (or Rejoin) and Watch. The list is whatever the room feed last
// said; this file only draws it. Rows are kept and updated in place, so a list that changes under
// the pointer never swallows a click.
import { LIMITS, type RoomSummary } from '@proxytable/shared';
import { createRoomDialog, type CreateRoomRequest } from './createRoomDialog.js';
import { h, setChildren, setText } from './dom.js';
import { BOT_NAME } from './botPanel.js';
import { brand } from './lobbyKit.js';
import { roomRow, type RoomRow } from './lobbyModel.js';
import { openPatchNotesLater } from '../screens.js';
import { reportsButton } from './reportsList.js';
import { settingsButton } from './settingsDialog.js';

/** How often the "5 minutes ago" of each row is brought up to date. */
const AGE_TICK_MS = 20_000;

/** What the screen needs of the room feed (net/roomFeed.ts). */
export interface RoomListState {
  /** null: no list has arrived yet. */
  rooms: readonly RoomSummary[] | null;
  /** The server's clock minus this computer's. */
  clockOffsetMs: number;
  live: boolean;
  trouble: string | null;
}

export interface RoomListOptions {
  /** How many cards the player's folder gave, for the pill at the top. */
  cardsReady: number;
  /** Warnings from loading the folder. */
  warnings?: readonly string[];
  /** The name remembered from last time. */
  name: string;
  /** The kind of room made last time. */
  mode?: RoomSummary['mode'] | undefined;
  /** Whether this tab holds the key of a seat in that room (so the seat is this player's to return to). */
  hasSeatKey(room: string): boolean;
  /** The name box changed (to remember it). */
  onName?(name: string): void;
  onCreate(request: CreateRoomRequest & { name: string }): void;
  /** Join a free seat, or return to one's own. */
  onJoin(room: RoomSummary, name: string): void;
  onWatch(room: RoomSummary): void;
  /** A game against the computer player, run in the page. The button is shown only when this is given. */
  onVersus?: ((name: string) => void) | undefined;
  /** Opens the deck editor. The button is shown only when this is given. */
  onDeckEditor?: (() => void) | undefined;
  /** The desktop app's card workshop; no button without it. */
  onWorkshop?: (() => Promise<void>) | undefined;
  /** Reads the card folder again. The button is shown only when this is given. */
  onRescan?: (() => void) | undefined;
  /** Present when the app can open the store. */
  onStore?: (() => void) | undefined;
  /** The store is shown but not open yet (no Store Key before level 1). */
  storeLocked?: boolean | undefined;
  /** The player's level and XP bar, shown under the rooms. */
  progress?: HTMLElement | undefined;
  /** The challenge board, down the right side; it hides itself while locked. */
  side?: HTMLElement | undefined;
  /** Why the player is back here, such as the server's refusal. */
  error?: string | undefined;
  /** The desktop app's "where is the game server" card, shown above the rooms. */
  server?: HTMLElement | undefined;
}

export interface RoomListScreen {
  element: HTMLElement;
  update(state: RoomListState): void;
  /** A line for the player, such as a refusal; it replaces the one before. '' clears it. */
  showError(text: string): void;
  /** Marks one room's row (the room a link pointed at). */
  highlight(room: string | null): void;
  /** The name as it stands in the box, trimmed. */
  readonly name: string;
  /** Stops the clock that keeps the ages fresh. */
  destroy(): void;
}

interface RowEls {
  element: HTMLElement;
  update(row: RoomRow, room: RoomSummary, marked: boolean): void;
}

let up = 0;
/** Whether the player is on the home screen. */
export const homeShown = (): boolean => up > 0;

export function createRoomList(options: RoomListOptions): RoomListScreen {
  up += 1;
  const reported = reportsButton();
  const name = h('input.name-input', { type: 'text', maxLength: LIMITS.maxName, placeholder: 'Your name', value: options.name, autocomplete: 'off', id: 'ptl-name' });
  const create = h('button.ptl-btn.primary.big.ptl-create', { type: 'button' }, 'Create room');
  const versus = h('button.ptl-btn.big.ptl-versus', { type: 'button', hidden: !options.onVersus, onclick: () => typed() !== '' && options.onVersus?.(typed()) }, `Play against ${BOT_NAME}`);
  const nameHint = h('p.ptl-hint.ptl-name-hint');
  const error = h('p.form-error.ptl-alert.danger', { role: 'alert', hidden: !options.error }, options.error ?? '');
  const count = h('span.ptl-head-note');
  const live = h('span.ptl-live');
  const list = h('ul.ptl-rooms');
  const empty = h('p.ptl-rooms-empty', { hidden: true });
  const rows = new Map<string, RowEls>();
  let state: RoomListState = { rooms: null, clockOffsetMs: 0, live: false, trouble: null };
  let marked: string | null = null;
  let dialog: HTMLElement | null = null;

  const typed = (): string => name.value.trim();

  function closeDialog(): void {
    dialog?.remove();
    dialog = null;
  }

  function openDialog(): void {
    if (dialog || typed() === '') return;
    dialog = createRoomDialog({
      hostName: typed(),
      mode: options.mode,
      onCancel: closeDialog,
      onCreate: (request) => {
        closeDialog();
        options.onCreate({ ...request, name: typed() });
      },
    });
    element.append(dialog);
    (dialog.querySelector('.room-name-input') as HTMLElement | null)?.focus();
  }

  function makeRow(id: string): RowEls {
    const title = h('strong.ptl-room-name');
    const kind = h('span.ptl-tag.ptl-room-kind');
    const stateEl = h('span.ptl-room-state');
    const host = h('span.ptl-room-host');
    const players = h('span.ptl-room-players');
    const names = h('span.ptl-room-names');
    const watching = h('span.ptl-room-watching');
    const age = h('span.ptl-room-age');
    const seat = h('button.ptl-btn.primary.ptl-room-seat', { type: 'button' });
    const watch = h('button.ptl-btn.ptl-room-watch', { type: 'button', title: 'Watch this game without a seat. You see what every player sees: no hands, no libraries.' }, 'Watch');
    const why = h('span.ptl-hint.ptl-room-why');
    let current: RoomSummary | null = null;
    seat.addEventListener('click', () => {
      if (current && !seat.disabled) options.onJoin(current, typed());
    });
    watch.addEventListener('click', () => {
      if (current) options.onWatch(current);
    });
    const element = h(
      'li.ptl-roomrow',
      { dataset: { room: id } },
      h('span.ptl-mode-icon', { 'aria-hidden': 'true' }),
      h(
        'div.ptl-room-body',
        null,
        h('div.ptl-room-top', null, title, kind, stateEl),
        h('div.ptl-room-meta', null, host, h('span.ptl-room-seats', null, players, names), watching, age),
      ),
      h('div.ptl-room-actions', null, seat, watch, why),
    );
    return {
      element,
      update(row, room, isMarked) {
        current = room;
        element.dataset.mode = row.mode;
        element.classList.toggle('started', row.started);
        element.classList.toggle('marked', isMarked);
        setText(title, row.name);
        setText(kind, row.kind);
        kind.classList.toggle('rules', row.mode === 'rules');
        setText(stateEl, row.state);
        stateEl.classList.toggle('playing', row.started);
        setText(host, row.host === '' ? 'No host' : `Host: ${row.host}`);
        setText(players, row.players);
        const shown = row.seats.map((s) => h(`span.ptl-room-seat-name${s.away ? '.away' : ''}${s.you ? '.you' : ''}`, { title: s.away ? `${s.name} is disconnected` : '' }, s.name + (s.you ? ' (you)' : '')));
        const key = row.seats.map((s) => `${s.name}|${s.away}|${s.you}`).join('\n');
        if (names.dataset.key !== key) {
          names.dataset.key = key;
          setChildren(names, shown);
        }
        setText(watching, row.watching);
        watching.classList.toggle('some', room.spectators > 0);
        setText(age, `Created ${row.age}`);
        seat.hidden = row.seat === null;
        setText(seat, row.seat === 'rejoin' ? 'Rejoin' : 'Join');
        seat.disabled = row.seat !== null && row.seatWhy !== '';
        seat.title = row.seatWhy || (row.seat === 'rejoin' ? 'Go back to your seat in this room' : 'Take a seat in this room');
        // Why there is no seat to take is said in words; why Join is greyed out is on the button and under the name box.
        setText(why, row.seat === null ? row.seatWhy : '');
        why.hidden = row.seat !== null;
      },
    };
  }

  function render(): void {
    const { rooms } = state;
    const named = typed() !== '';
    create.disabled = !named;
    create.title = named ? 'Open a new room; your friends will see it in their list' : 'Enter your name first';
    versus.disabled = !named;
    versus.title = named ? 'Test a deck against the computer. No server needed.' : 'Enter your name first';
    setText(nameHint, named ? '' : 'Enter your name to create or join a room. Watching needs no name.');
    nameHint.hidden = named;

    const now = Date.now() + state.clockOffsetMs;
    const wanted: Node[] = [];
    for (const room of rooms ?? []) {
      let row = rows.get(room.id);
      if (!row) {
        row = makeRow(room.id);
        rows.set(room.id, row);
      }
      row.update(roomRow(room, { name: typed(), hasSeatKey: options.hasSeatKey(room.id) }, now - room.createdAt), room, marked === room.id);
      wanted.push(row.element);
    }
    for (const id of [...rows.keys()]) if (!rooms?.some((r) => r.id === id)) rows.delete(id);
    setChildren(list, wanted);
    list.hidden = wanted.length === 0;
    list.classList.toggle('stale', !state.live);

    setText(count, rooms === null ? '' : `${rooms.length} open`);
    setText(live, state.live ? 'Live' : rooms === null ? 'Connecting…' : 'Reconnecting…');
    live.classList.toggle('on', state.live);
    live.title = state.live ? 'This list updates by itself' : 'No connection to the server right now; the list comes back by itself';
    empty.hidden = wanted.length > 0;
    setText(empty, rooms === null ? (state.trouble ?? 'Looking for rooms…') : 'No rooms yet. Create one.');
    if (rooms !== null && state.trouble) showError(state.trouble);
  }

  function showError(text: string): void {
    setText(error, text);
    error.hidden = text === '';
  }

  const workshop = options.onWorkshop ? h('button.ptl-btn.ptl-workshop', { type: 'button', title: 'Change the cards of the group\'s sets' }, 'Card workshop') : null;
  workshop?.addEventListener('click', () => {
    workshop.disabled = true;
    void options.onWorkshop!()
      .catch((error: unknown) => showError(`The card workshop could not be opened. ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => (workshop.disabled = false));
  });

  name.addEventListener('input', () => {
    options.onName?.(typed());
    render();
  });
  create.addEventListener('click', openDialog);

  const element = h(
    'div.ptl.ptl-home',
    null,
    h(
      'header.ptl-topbar',
      null,
      brand(),
      h('span.ptl-pill', null, `${options.cardsReady.toLocaleString('en-US')} cards ready`),
      h('span.ptl-spacer'),
      options.onRescan
        ? h('button.ptl-btn.ptl-rescan-button', { type: 'button', title: 'Pick up new or changed cards, pictures and decks without restarting', onclick: () => options.onRescan?.() }, 'Re-scan cards')
        : null,
      options.onDeckEditor
        ? h('button.ptl-btn.ptl-deck-editor', { type: 'button', title: 'Build and change your decks', onclick: () => options.onDeckEditor?.() }, 'Deck editor')
        : null,
      workshop,
      options.onStore
        ? h('button.ptl-btn.ptl-store', { type: 'button', disabled: options.storeLocked === true, title: options.storeLocked ? 'Finish your first game to earn the Store Key' : 'Borders, emojis, themes and card backs', onclick: () => options.onStore?.() }, options.storeLocked ? '🔒 Store' : 'Store')
        : null,
      h('button.ptl-btn.ptl-news', { type: 'button', title: 'What changed in each version', onclick: () => void openPatchNotesLater(homeShown) }, "What's new"),
      reported.element,
      settingsButton(),
    ),
    h(
      'div.ptl-home-body',
      null,
    h(
      'div.ptl-home-main',
      null,
      // A folder without tokens.xml is common and costs little: said quietly. The rest are alerts.
      ...(options.warnings ?? []).map((warning) => (warning.startsWith('tokens.xml was not found') ? h('p.ptl-hint', null, warning) : h('p.ptl-alert.warn', null, `Warning: ${warning}`))),
      h(
        'section.ptl-card.ptl-home-top',
        null,
        h('div.ptl-field.ptl-name-field', null, h('label', { htmlFor: 'ptl-name' }, 'Your name'), name),
        create,
        versus,
        nameHint,
      ),
      error,
      ...(options.server ? [options.server] : []),
      h(
        'section.ptl-card.ptl-rooms-card',
        null,
        h('div.ptl-head', null, h('h2', null, 'Rooms'), count, h('span.ptl-spacer'), live),
        list,
        empty,
      ),
      ...(options.progress ? [options.progress] : []),
    ),
    options.side ? h('aside.ptl-home-side', null, options.side) : null,
    ),
  );

  const ticker = setInterval(render, AGE_TICK_MS);
  render();

  return {
    element,
    update(next) {
      state = next;
      render();
    },
    showError,
    highlight(room) {
      marked = room;
      render();
    },
    get name() {
      return typed();
    },
    destroy() {
      up -= 1;
      clearInterval(ticker);
      reported.destroy();
      closeDialog();
    },
  };
}
