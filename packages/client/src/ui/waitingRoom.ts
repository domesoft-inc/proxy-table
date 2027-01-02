// The room before the game starts: its name and kind, who is seated (and who is host) and who has
// a deck, how many are watching, the game settings, your deck, and Start.
import { LIMITS, PERSONAS, type BotInfo, type BotMsg, type CardRef, type GameSettings, type PlayerView } from '@proxytable/shared';
import { imageUrl } from '../data/imageResolver.js';
import { cardArt, cardBack, ImageCache } from './cardFace.js';
import type { CardIndex } from '../data/cardIndex.js';
import { boothSwitches } from './booth.js';
import { createBotPanel, type BotMatMsg } from './botPanel.js';
import { ChatTab } from './chatTab.js';
import { DeckPicker } from './deckPicker.js';
import { h, setChildren, setText } from './dom.js';
import { evilTag, ownDeck } from './evilShare.js';
import { brand, heading } from './lobbyKit.js';
import { heldDeckNotice, KIND_LABEL, mayVote, roomLink, seatRows, shareHint, startState, watchingText, type DeckSelection, type SeatRow } from './lobbyModel.js';
import { createRoomSettings } from './roomSettings.js';
import { settingsButton } from './settingsDialog.js';
import type { RoomInfo, RulesRoomState } from '../net/roomClient.js';
import './lobby.css';
import './waitingRoom.css';
import { createRulesLobby, type RulesLobby } from './rules/lobbyPanel.js';

const ERROR_MS = 8000;

export interface WaitingRoomOptions {
  index: CardIndex;
  /** What is shown while the server has not answered: "Creating your room…", "Joining Ann's room…". */
  entering: string;
  /** Where the page came from; `app` in the desktop app, which nobody served. */
  page: { origin: string; hostname: string; app?: boolean };
  /** The deck in force (what was last sent), shown in the picker; null when it could not be read. */
  deck: DeckSelection | null;
  onStart(): void;
  /** Where the room takes votes: ready, or not after all. */
  onReady?(on: boolean): void;
  /** Something typed in the room's chat. */
  onChat?(text: string): void;
  /** Opens the deck editor over the room; its "Send to a player" reaches the others here. */
  onDeckEditor?: ((closed?: () => void) => void) | undefined;
  /** The player picked a different deck or commander. */
  onDeck(deck: DeckSelection): void;
  /** The player changed a game setting. */
  onSettings(change: Partial<GameSettings>): void;
  onLeave(): void;
  /** The host switched the Bookie Zone on or off. */
  onBetting?(on: boolean): void;
  /** Watching the room: no deck, no start, no settings. */
  spectator?: boolean;
  /** The room runs in this page, with no server: nobody else can come to it. */
  offline?: boolean;
  /** The host picked a card-reading file for a rules room (null: remove it). */
  onOverrides?(file: unknown | null): void;
  /** The host's word to or about the computer player. */
  onBot?(m: BotMsg | BotMatMsg): void;
}

export interface WaitingRoom {
  element: HTMLElement;
  /**
   * `view` null: not seated yet. `connected` false greys out Start. `rules`: a rules room's own
   * messages. `info`: the room's name, kind and how many are watching, once the server has said.
   */
  update(view: PlayerView | null, connected: boolean, rules?: RulesRoomState, info?: RoomInfo | null): void;
  showError(text: string): void;
  /** A line that stays (not an error), such as "The host restarted…". */
  showNotice(text: string): void;
  /** The room was left or has started: nothing begun here is sent any more. */
  destroy(): void;
}

/** One seat as a plate: initial, name, badges, deck state, connection and commanders. */
export function seatPlate(row: SeatRow, rules: boolean, bot?: BotInfo, art?: (ref: CardRef) => HTMLElement, ready?: boolean, evil?: number, streak?: number): HTMLElement {
  const badges = [
    bot?.persona ? h('span.ptl-tag', { title: 'How it talks' }, PERSONAS.find((p) => p.id === bot.persona)?.label ?? '') : null,
    bot ? h('span.ptl-tag.bot', { title: 'Played by the computer' }, 'Computer') : null,
    // Everyone at the table is told: an opponent could be watching in a second window.
    bot?.open ? h('span.ptl-tag', { title: 'Anyone watching can see this hand' }, 'Open hand') : null,
    row.you ? h('span.ptl-tag.you', null, 'You') : null,
    row.host
      ? h('span.ptl-tag.host', { title: rules ? 'The host chose how this room plays and alone can set the card-reading file.' : 'The host chose how this room plays.' }, 'Host')
      : null,
    streak ? h('span.ptl-tag.streak', { title: 'Games won in a row. It multiplies their match XP until somebody beats them.' }, `🔥 Win streak: ${streak.toLocaleString('en-US')}`) : null,
    evil === undefined ? null : evilTag(evil),
  ];
  return h(
    'li.ptl-plate',
    { class: [row.ready ? 'ready' : 'choosing', row.offline ? 'offline' : '', row.you ? 'you' : ''].filter(Boolean).join(' '), dataset: { seat: String(row.seat) } },
    h('span.ptl-avatar', { 'aria-hidden': 'true' }, (row.name.trim()[0] ?? '?').toUpperCase()),
    h(
      'span.ptl-plate-body',
      null,
      h('span.ptl-plate-top', null, h('span.seat-name', null, row.name), ...badges),
      h(
        'span.ptl-plate-status',
        null,
        h(row.ready ? 'span.ptl-status.ok' : 'span.ptl-status.wait', null, row.ready ? 'Deck chosen' : 'Choosing a deck…'),
        ready === undefined ? null : h(ready ? 'span.ptl-status.ok' : 'span.ptl-status.wait', null, ready ? 'Ready' : 'Not ready'),
        row.offline ? h('span.ptl-status.off', null, 'Disconnected') : h('span.ptl-status.on', null, 'Connected'),
      ),
      row.commanders.length > 0 ? h('span.ptl-plate-cmdr', { title: row.commanders.join(' & ') }, row.commanders.join(' & ')) : null,
    ),
    h(
      'span.ptl-stage',
      null,
      // The commanders' cards, so the table sees them before the game; pointing at one enlarges it.
      art && row.commanderRefs.length > 0
        ? h('span.ptl-cmdr-cards', null, ...row.commanderRefs.map((ref) => h('span.ptl-cmdr-card', { tabindex: '0', title: ref.name }, art(ref))))
        : null,
      // The player's own card back (cardBacks.ts paints it), where everyone sees it before the game.
      h('span.ptl-back', { 'aria-hidden': 'true' }, cardBack()),
    ),
    h('span.ptl-seat-no', { title: `Seat ${row.seat + 1}` }, String(row.seat + 1)),
  );
}

export function createWaitingRoom(options: WaitingRoomOptions): WaitingRoom {
  const { index, page, deck } = options;
  const images = new ImageCache((ref) => imageUrl(index, ref));
  const art = (ref: CardRef): HTMLElement => cardArt(ref, index.findCard(ref), images);
  const joining = h('p.ptl-alert.info.ptl-joining', null, options.entering);
  const seats = h('ul.ptl-plates');
  const seatCount = h('span.ptl-head-note');
  const startText = h('p.start-text');
  const readiness = h('div.ptl-ready');
  /** Whether this player's Ready is in; null: the room takes no votes, and Start deals at once. */
  let voted: boolean | null = null;
  const start = h('button.ptl-btn.primary.big.ptl-start', { type: 'button', onclick: () => (voted === null ? options.onStart() : options.onReady?.(!voted)) }, 'Start game');
  const chat = new ChatTab((text) => options.onChat?.(text), true);
  const chatCard = h('section.ptl-card.ptl-chatcard', null, heading('Room chat', null, 'h3'), chat.element);
  const errors = h('div.errors');
  const notice = h('p.ptl-alert.warn.room-notice', { hidden: true });
  const held = h('p.ptl-alert.warn', { hidden: true });
  /** Why the server did not take this player's deck: it stays until the deck is taken or chosen again. */
  const refused = h('p.form-error.ptl-alert.danger.deck-refused', { role: 'alert', hidden: true });
  let haveDeck = false;
  /** Left: what the picker still reads is no news any more. */
  let gone = false;
  const picker = new DeckPicker(index, (selection, byPlayer) => {
    if (gone) return;
    if (!options.spectator) void ownDeck(selection, index);
    if (!selection || !byPlayer) return;
    held.hidden = true;
    refused.hidden = true;
    options.onDeck(selection);
  });
  const settings = createRoomSettings((change) => options.onSettings(change), (on) => options.onBetting?.(on));
  const rulesSlot = h('div.rules-slot');
  const booth = boothSwitches('section.ptl-card.ptl-boothcard', heading('Commentary'));
  const bots = createBotPanel({ index, mine: () => picker.inForce, send: (m) => options.onBot?.(m) });

  // The room, by name. Nobody has to be sent anything: it is in everyone's list.
  const roomName = h('h2.ptl-room-title');
  const kind = h('span.ptl-tag.ptl-room-kind', { hidden: true });
  const hostLine = h('span.ptl-room-hostline');
  const watchers = h('span.ptl-room-watching');
  const link = h('span.ptl-room-link');
  const linkLine = h('p.ptl-hint.ptl-room-linkline', { hidden: true }, 'Or send them a link straight to it: ', link);

  const roomCard = h(
    'section.ptl-card.ptl-roomcard',
    { hidden: true },
    h('span.ptl-label', null, options.spectator ? 'Watching' : options.offline ? 'Offline game' : 'Room'),
    h('div.ptl-room-line', null, roomName, kind),
    h('p.ptl-room-facts', null, hostLine, watchers),
    ...(options.offline
      ? [h('p.ptl-offline-line', null, 'Playing on this computer. No server needed, and nobody else can join.')]
      : [h('p.share.ptl-hint', null, shareHint(page)), linkLine]),
  );

  const yourDeck = h('section.ptl-card.your-deck', null, heading('Your deck'), held, refused, picker.element);
  const startBox = h('div.ptl-startbox', null, readiness, startText, start);
  // (Someone watching can type only whispers: ChatTab sees to that.)
  const watching = h('p.ptl-alert.info.r-mode', { hidden: !options.spectator }, 'You are watching this room. The game appears here when it starts.');
  let rulesLobby: RulesLobby | null = null;
  if (options.spectator) {
    yourDeck.hidden = true;
    startBox.hidden = true;
  }
  // The seats across the top; under them your deck (and in a rules room how the game reads it) beside
  // the computer player, the settings and what happened; Start along the bottom.
  const seated = h(
    'div.ptl-seated',
    { hidden: true },
    watching,
    h('section.ptl-card.ptl-players', null, heading('Players', seatCount), seats),
    h(
      'div.ptl-room-grid',
      null,
      h('div.ptl-col.left', null, yourDeck, rulesSlot),
      h('div.ptl-col.right', null, chatCard, bots.element, booth.element, settings.element),
    ),
    startBox,
  );
  const element = h(
    'div.ptl.ptl-room',
    null,
    h(
      'header.ptl-topbar',
      null,
      brand(),
      h('span.ptl-spacer'),
      options.onDeckEditor && !options.spectator ? h('button.ptl-btn.ghost', { type: 'button', onclick: () => options.onDeckEditor?.(() => void (picker.inForce ? picker.show(picker.inForce) : picker.open())) }, 'Deck editor') : null,
      settingsButton(),
      h('button.ptl-btn.ghost', { type: 'button', onclick: () => options.onLeave() }, 'Leave room'),
    ),
    h('div.ptl-lobby-main', null, roomCard, joining, notice, errors, seated),
  );
  void (deck ? picker.show(deck) : picker.open());
  // Showing the deck in force changes nothing, so the picker does not say it.
  if (deck && !options.spectator) void ownDeck(deck, index);

  let seatedNow = false;
  return {
    element,
    destroy: () => {
      gone = true;
      bots.destroy();
      booth.destroy();
      chat.destroy();
    },
    update(view, connected, rules, info) {
      roomCard.hidden = !info;
      if (info) {
        setText(roomName, info.name);
        setText(kind, KIND_LABEL[info.mode]);
        kind.hidden = false;
        kind.classList.toggle('rules', info.mode === 'rules');
        setText(watchers, watchingText(info.spectators));
        watchers.classList.toggle('some', info.spectators > 0);
        const to = roomLink(page, info.id);
        setText(link, to ?? '');
        linkLine.hidden = to === null;
        watchers.hidden = options.offline === true;
      }
      const hostName = view?.players.find((p) => p.seat === 0)?.name;
      setText(hostLine, hostName === undefined ? '' : view?.seat === 0 ? 'You are the host' : `Host: ${hostName}`);
      // A refusal shown while still waiting to be seated replaces "Joining room…" instead of sitting beside it.
      joining.hidden = view !== null || errors.childNodes.length > 0;
      seated.hidden = view === null;
      seatedNow = view !== null;
      if (!view) return;
      const rulesRoom = view.settings.mode === 'rules';
      const rows = seatRows(view);
      const votes = info?.ready;
      chat.update(view.log, view.players.map((p) => p.name));
      const open = Math.max(0, LIMITS.maxPlayers - rows.length);
      setChildren(seats, [
        ...rows.map((row) => seatPlate(row, rulesRoom, info?.bots?.find((b) => b.seat === row.seat), art, votes?.includes(row.seat), info?.evil?.find(([seat]) => seat === row.seat)?.[1], info?.streaks?.find(([seat]) => seat === row.seat)?.[1])),
        ...Array.from({ length: open }, () => h('li.ptl-plate.open', null, h('span.ptl-avatar', { 'aria-hidden': 'true' }), h('span.ptl-plate-body', null, h('span.ptl-dim', null, 'Open seat')))),
      ]);
      setText(seatCount, `${rows.length} of ${LIMITS.maxPlayers} seats`);
      setChildren(readiness, [
        ...rows.map((row) => h((votes ? votes.includes(row.seat) : row.ready) ? 'span.ptl-ready-dot.ok' : 'span.ptl-ready-dot', { title: row.name })),
        h('span.ptl-ready-count', null, `${rows.filter((row) => (votes ? votes.includes(row.seat) : row.ready)).length} of ${rows.length} ready`),
      ]);
      // Without a connection what the plates say may be out of date.
      seats.classList.toggle('stale', !connected);
      settings.update(view.settings, connected && !options.spectator, info?.betting && { on: info.betting.on, host: view.seat === 0 });
      bots.update(view, options.spectator ? undefined : info?.bots, connected, info?.botOptions);
      if (rulesRoom && rules) {
        if (!rulesLobby) {
          rulesLobby = createRulesLobby((file) => options.onOverrides?.(file));
          rulesSlot.replaceChildren(rulesLobby.element);
        }
        rulesLobby.update(view, rules, connected);
      }
      haveDeck = view.players.find((p) => p.seat === view.seat)?.hasDeck === true;
      if (haveDeck) refused.hidden = true;
      const state = startState(view);
      const offline = connected ? '' : ' Start works again once the connection is back.';
      setText(startText, state.text + offline);
      startText.classList.toggle('ready', state.canStart && connected);
      start.disabled = !state.canStart || !connected;
      start.title = start.disabled ? state.text + offline : 'Deal everyone in and begin';
      voted = votes ? votes.includes(view.seat) : null;
      if (voted !== null) {
        // A vote, not a button for one player: the game starts when the last one is in.
        const haveOwn = view.players.find((p) => p.seat === view.seat)?.hasDeck === true;
        setText(start, voted ? 'Not ready after all' : 'Ready up');
        start.disabled = !connected || !haveOwn || !mayVote(view, voted);
        start.title = !haveOwn ? 'Choose a deck first' : mayVote(view, voted) ? 'The game starts when everyone is ready' : state.text;
        start.classList.toggle('primary', !voted);
        const missing = rows.filter((row) => !votes!.includes(row.seat)).map((row) => (row.you ? 'you' : row.name));
        if (state.canStart) setText(startText, `The game starts when everyone is ready. Waiting for ${missing.join(', ')}.`.replace(/\.\./g, '.') + offline);
      }
      const notice = heldDeckNotice(view, picker.inForce);
      held.hidden = notice === null;
      setText(held, notice ?? '');
    },
    showNotice(text) {
      notice.hidden = false;
      setText(notice, text);
    },
    showError(text) {
      // In the lobby, an error while this seat has no deck is almost always the deck being refused.
      if (seatedNow && !haveDeck && !options.spectator) {
        refused.hidden = false;
        setText(refused, 'Your deck was not taken: ' + text);
      }
      const line = h('p.form-error.ptl-alert.danger', { role: 'alert' }, text);
      errors.append(line);
      joining.hidden = true;
      setTimeout(() => {
        line.remove();
        joining.hidden = seatedNow || errors.childNodes.length > 0;
      }, ERROR_MS);
    },
  };
}
