// From "cards loaded" to playing: the room list, the waiting room, the table, and back. All game
// state comes from the server; this only decides which screen shows the latest view.
import { tokenPrintingsFrom } from '../data/tokenArt.js';
import { APP_VERSION, BOOKIE_ZONE_MS, LIMITS, compareVersions, ROOM_GONE, type PlayerView, type RoomSummary } from '@proxytable/shared';
import { knowsPrinting, withPrinting } from '../data/imageResolver.js';
import { flipRef } from './viewModel.js';
import type { CardIndex } from '../data/cardIndex.js';
import { myDeckId } from '../data/myDecks.js';
import type { Rescan, RescanResult } from '../data/rescan.js';
import { connect } from '../net/connection.js';
import { firstAnswering } from '../net/findHost.js';
import { isDesktopApp, serverChoice, socketUrl } from '../net/serverAddress.js';
import { createRoomClient, type RoomClient, type RoomInfo } from '../net/roomClient.js';
import type { Connection } from '../net/connection.js';
import { profileOf, type DeckProfile } from '@proxytable/shared';
import { songFor } from '../audio/songList.js';
import { playMusic } from '../audio/musicPlayer.js';
import { myPlayerId, profileState, type GameResultMsg } from '../progress/profile.js';
import { openRoomFeed, type RoomFeed } from '../net/roomFeed.js';
import type { OverrideFile } from '@proxytable/rules';
import { deckCardData } from '../net/rulesCards.js';
import { adaptView, deckRefs, tokenEntries, withEngineCards } from './rules/adapter.js';
import { RulesController } from './rules/controller.js';
import { noteSend } from '../net/serverBus.js';
import { browserStrings, createSeatStore, type SavedSession } from '../net/seatStore.js';
import { BOT_NAME } from './botPanel.js';
import { getPref, setPref } from '../prefs.js';
import type { Ghost } from './ghosts.js';
import type { MirrorPanel } from '@proxytable/shared';
import { createSpectatorPanel } from './spectatorPanel.js';
import { showGameOver } from './gameOver.js';
import { beforeGame, hideWagers, showGameWagers } from '../progress/wagers.js';
import { scoutBotDeck, scoutMyDeck } from '../progress/scouting.js';
import type { BookieZone } from '../bookie/zone.js';
import { askConfirm, closeConfirm } from './confirm.js';
import { h } from './dom.js';
import { brand } from './lobbyKit.js';
import { deckChoice, roomRow, seatRows, selectDeck, watchingText, type DeckSelection } from './lobbyModel.js';
import { createNetBanner } from './netBanner.js';
import { holdHandAnimation } from './opponentHand.js';
import type { Overrides } from './overrides.js';
import { openRescan } from './rescanDialog.js';
import { createRoomList, type RoomListScreen } from './roomList.js';
import { disposeTable, renderTable, showGhosts, showMirror, tableNotice } from './table.js';
import { createWaitingRoom, type WaitingRoom } from './waitingRoom.js';

const NAME_KEY = 'proxytable:name';
const DECK_KEY = 'proxytable:deck';
const MODE_KEY = 'proxytable:mode';

export interface LobbyServices {
  root: HTMLElement;
  index: CardIndex;
  overrides: Overrides;
  /**
   * Opens the deck editor; the home screen shows its "Deck editor" button only when this is given.
   * Whoever opens something over the home screen calls `showHome()` of the returned Lobby to come back.
   */
  onDeckEditor?: (closed?: () => void) => void;
  onStore?: () => void;
  /** Opens the card workshop, in the desktop app. */
  onWorkshop?: () => Promise<void>;
  /** Reads the card folder again; the home screen shows "Re-scan cards" only when this is given. */
  rescan?: Rescan;
  /** Progression, when the app has it: the store's lock, the XP card, the deck in use and where a finished game is paid. */
  progression?: { storeLocked(): boolean; card(): HTMLElement; board?(): HTMLElement; paid(result: GameResultMsg, done: () => void, index: CardIndex): void; noted?(result: GameResultMsg, index: CardIndex): void; onChange(fn: () => void): void };
  /** Whether this is the desktop app, which must ask where the game server is. Default: found out from the page. */
  desktop?: boolean;
  /** The desktop app: the group's game servers, in the order to try them (each as an address a player could type). */
  hosts?: () => readonly string[];
  /** More of the desktop app's own settings for the home screen (where its cards are kept); a new one is asked for each time the screen is drawn. */
  homeExtra?: () => HTMLElement;
}

export interface Lobby {
  /** Draws the home screen (the room list) again, for example after the deck editor closes. Does nothing while in a room. */
  showHome(): void;
  /** The desktop app: the servers to choose from have changed (this computer started or stopped hosting), so choose again. */
  findServer(): void;
}

/** How a room is entered. */
const ALL_CURSORS = 'watch.allCursors';
const AUTO_FOLLOW = 'watch.autoFollow';
const WINDOWS = 'watch.windows';
const BIG_PREVIEW = 'watch.bigPreview';
type Entry = { how: 'create'; mode: RoomSummary['mode']; roomName: string; versus?: boolean } | { how: 'join'; room: string; roomName: string } | { how: 'watch'; room: string; roomName: string; side?: number | null | undefined };

export function enterLobby({ root, index: loaded, rescan, overrides, onDeckEditor, onStore, onWorkshop, progression: rewards, desktop = isDesktopApp(), hosts, homeExtra }: LobbyServices): Lobby {
  /** The cards in use; a re-scan replaces them. Only from the home screen, so never under a room. */
  let index = loaded;
  // Read when a deck is sent, so a card update is picked up.
  tokenPrintingsFrom((name) => index.byName.get(name)?.printings);
  /**
   * The challenge board is dealt from the deck a finished game was played with, told with the result
   * as the game is paid: a result that turns out to be paid already (it is sent again on every
   * return to the room) changes nothing. Not from every deck tried on in the waiting room: that
   * dealt away part-done challenges.
   */
  // This player's own reading of the deck, with its name, is better than the server's. One of their
  // own decks is told by its id too, so that its record survives a rename and a namesake.
  const playedDeck = (): DeckProfile | null => {
    if (!deck) return null;
    const id = myDeckId(deck.file);
    return { ...profileOf(deck.summary.name, deck.summary.cards, index), ...(id ? { id } : {}) };
  };
  const progression: LobbyServices['progression'] = rewards && {
    ...rewards,
    paid(result, done, cards) {
      const played = playedDeck() ?? result.deck;
      rewards.paid(played ? { ...result, deck: played } : result, done, cards);
    },
    noted(result, cards) {
      const played = playedDeck() ?? result.deck;
      rewards.noted?.(played ? { ...result, deck: played } : result, cards);
    },
  };
  const seats = createSeatStore();
  const preferences = browserStrings('localStorage');
  const prefer = (key: string, value: string): void => {
    try {
      preferences.setItem(key, value);
    } catch {
      // Only a convenience.
    }
  };

  /** Where the game server is: whoever served the page, or in the desktop app the address the player gave. */
  const server = serverChoice(location, preferences, desktop);

  // The desktop app is served by nobody: it uses the first server that answers, of the address the
  // player typed (if any) and then the group's hosts in their listed order.
  /** The server in use, once one has answered. */
  let found: { label: string; url: string } | null = null;
  let search: 'not yet' | 'looking' | 'done' = 'not yet';
  let searchNo = 0;
  let searchEndedAt = 0;
  /** After a reload in the desktop app: the way back into the room, once the search for a host is over. */
  let resume: (() => void) | null = null;
  let homeError: string | undefined;
  const candidates = (): { label: string; url: string }[] => {
    const out: { label: string; url: string }[] = [];
    for (const label of [server.typed, ...(hosts?.() ?? [])]) {
      const url = socketUrl(label);
      if (url !== null && !out.some((c) => c.url === url)) out.push({ label, url });
    }
    return out;
  };
  const activeUrl = (): string | null => (server.asks ? (found?.url ?? null) : server.url);
  function lookForHost(): void {
    const list = candidates();
    const mine = ++searchNo;
    found = null;
    search = 'looking';
    void firstAnswering(list.map((c) => c.url)).then((url) => {
      if (mine !== searchNo) return;
      found = list.find((c) => c.url === url) ?? null;
      search = 'done';
      searchEndedAt = Date.now();
      const back = resume;
      resume = null;
      if (back) back();
      else if (home) showHome(homeError);
    });
  }

  /** Whether the store was locked when the home screen was last drawn. */
  let locked = progression?.storeLocked();
  let client: RoomClient | null = null;
  let waiting: WaitingRoom | null = null;
  /** The waiting room is left behind: what it was still looking up must not reach the next room. */
  const endWaiting = (): void => {
    endZone();
    waiting?.destroy();
    waiting = null;
  };
  /** The Bookie Zone, drawn in place of the waiting room while it is open. Its code comes when a room with one is entered. */
  let zone: BookieZone | null = null;
  let zonePart: typeof import('../bookie/zone.js') | null = null;
  let zoneAsked = false;
  const endZone = (): void => {
    zone?.destroy();
    zone = null;
  };
  let atTable = false;
  /** Bumped whenever the player goes somewhere else, so that a room still being entered is given up. */
  let journey = 0;
  let deck: DeckSelection | null = null;
  let playerName = '';
  /** The room list's own connection and screen, while the home screen is up. */
  let feed: RoomFeed | null = null;
  let home: RoomListScreen | null = null;
  /** A room a `?room=` link pointed at, until the list has shown whether it is there. */
  let linked = linkedRoom();
  /** The session written for the room the player is in, so a reload returns to it. */
  let remembered = '';
  /** The rules game being shown, in a room played with the rules engine. */
  let rulesGame: RulesController | null = null;
  /** The card index of a rules game, which also knows what the engine reads on cards the index lacks. */
  let rulesIndex: CardIndex | null = null;
  /** Which entry of this player's card database a token is: its picture (rules/adapter.ts). */
  let tokenEntry: ReturnType<typeof tokenEntries> | undefined;
  const banner = createNetBanner(document.body, { retry: () => client?.retry(), leave: () => leave() });

  function closeTable(): void {
    hideWagers();
    if (atTable) disposeTable(root);
    atTable = false;
  }

  function closeHome(): void {
    feed?.close();
    feed = null;
    home?.destroy();
    home = null;
  }

  /** That tokens.xml is missing is said until the player first goes into a room. */
  let saidNoTokens = false;

  /** The home screen: the room list, live. `error`: why the player is back here. */
  function showHome(error?: string): void {
    journey += 1;
    resume = null;
    closeTable();
    closeHome();
    endWaiting();
    banner.hide();
    playMusic('menu');
    homeError = error;
    const screen = createRoomList({
      cardsReady: index.byName.size,
      warnings: saidNoTokens ? index.warnings.filter((w) => !w.startsWith('tokens.xml was not found')) : index.warnings,
      name: playerName || (preferences.getItem(NAME_KEY) ?? ''),
      mode: preferences.getItem(MODE_KEY) === 'rules' ? 'rules' : 'manual',
      hasSeatKey: (room) => seats.seatKey(room) !== undefined,
      onName: (name) => prefer(NAME_KEY, name),
      onCreate: ({ name, mode, roomName }) => {
        prefer(MODE_KEY, mode);
        void enter({ how: 'create', mode, roomName }, name);
      },
      onJoin: (room, name) => void enter({ how: 'join', room: room.id, roomName: room.name }, name),
      onWatch: (room) => void enter({ how: 'watch', room: room.id, roomName: room.name }, ''),
      onVersus: (name) => void enter({ how: 'create', mode: 'rules', roomName: `${name} vs. ${BOT_NAME}`.slice(0, LIMITS.maxRoomName), versus: true }, name),
      onDeckEditor,
      onStore,
      onWorkshop,
      ...(rescan ? { onRescan: () => openRescan(rescan, index, rescanned) } : {}),
      ...(progression ? { storeLocked: progression.storeLocked(), progress: progression.card(), side: progression.board?.() } : {}),
      error,
      ...(server.asks ? { server: serverCard() } : {}),
    });
    home = screen;
    root.replaceChildren(screen.element);
    if (server.asks && search === 'not yet') lookForHost();
    // The desktop app before a server has answered: no list yet.
    const url = activeUrl();
    locked = progression?.storeLocked();
    if (url === null) return;
    const rooms = openRoomFeed(url);
    feed = rooms;
    rooms.onChange(() => {
      screen.update(rooms);
      if (rooms.rooms !== null) followLink(rooms.rooms, screen);
    });
    screen.update(rooms);
  }

  /** The cards were read again: everything made from the old ones is made again. */
  function rescanned(result: RescanResult): void {
    const old = index;
    index = result.index;
    deck = null;
    rulesIndex = null;
    tokenEntry = undefined;
    if (!client) showHome(homeError);
    if (old !== index) old.dispose?.();
  }

  /** How long "Look again" stays off after a look, so a host that is up is not asked over and over. */
  const LOOK_AGAIN_MS = 10_000;

  /** The desktop app's "which game server" card: which host answered, a way to look again, and an address of the player's own. */
  function serverCard(): HTMLElement {
    const listed = candidates().length;
    const status =
      search !== 'done'
        ? 'Looking for a host…'
        : found
          ? `Playing on ${found.label}.`
          : listed === 0
            ? 'No hosts are listed yet. Ask whoever is hosting for their address and enter it below.'
            : 'No host is online right now.';
    const again = h('button.ptl-btn', { type: 'button', disabled: true }, 'Look again');
    const wait = search === 'done' ? Math.max(0, searchEndedAt + LOOK_AGAIN_MS - Date.now()) : -1;
    if (wait === 0) again.disabled = false;
    else if (wait > 0) setTimeout(() => (again.disabled = false), wait);
    const lookAgain = (): void => {
      lookForHost();
      showHome();
    };
    again.addEventListener('click', lookAgain);
    const input = h('input', { id: 'ptl-server', type: 'text', value: server.typed, placeholder: 'for example  name.example.ts.net  or  192.168.1.20:8787', spellcheck: false, autocomplete: 'off' });
    const note = h('p.ptl-head-note', null, 'An address entered here is tried before the group\'s hosts. Empty the box to go back to them.');
    const use = (): void => {
      if (input.value.trim() === server.typed && found !== null) return;
      if (!server.set(input.value)) return void (note.textContent = 'That does not look like an address. Try something like  name.example.ts.net  or  192.168.1.20:8787.');
      lookAgain();
    };
    return h(
      'form.ptl-card.ptl-server-card',
      {
        onsubmit: (event: Event) => {
          event.preventDefault();
          use();
        },
      },
      h('p.ptl-server-status', { role: 'status' }, h('strong', null, 'Game server'), ' ', status),
      again,
      h('details', { open: search === 'done' && found === null && listed === 0 }, h('summary', null, 'Use a different address'), h('div.ptl-server-own', null, input, h('button.ptl-btn', { type: 'submit' }, 'Connect')), note),
      homeExtra?.() ?? null,
    );
  }

  /** A `?room=` link: once the list is in, go straight into that room if a seat can be taken, else point at its row. */
  function followLink(rooms: readonly RoomSummary[], screen: RoomListScreen): void {
    if (linked === null) return;
    const id = linked;
    linked = null;
    forgetLink();
    const room = rooms.find((r) => r.id === id);
    if (!room) return screen.showError('The room that link pointed to is no longer open.');
    const row = roomRow(room, { name: screen.name, hasSeatKey: seats.seatKey(id) !== undefined }, 0);
    if (row.seat !== null && row.seatWhy === '') return void enter({ how: 'join', room: id, roomName: room.name }, screen.name);
    screen.highlight(id);
    if (row.seat === 'join') screen.showError(`To join ${room.name}: enter your name, then press Join on its row.`);
  }

  function remember(room: string): void {
    if (deck) prefer(DECK_KEY, deck.file);
    remembered = room;
    // A reload cannot come back to a room that lived in the page.
    if (offline) return;
    seats.saveSession({ room, name: playerName, deckFile: deck?.file ?? null, commanders: deck?.commanders ?? [] });
  }

  /** A watcher's chosen side; undefined: the default (the first seat), so that a hand is on show at once. */
  let side: number | null | undefined;
  /** The turn auto-follow last moved for: a side picked by hand holds until the next one. */
  let followedTurn = '';
  /** Whether the table is drawn for someone who only watches: a spectator, or a player who is out while the others play on. */
  let watchingNow = false;
  /** The seat watched from as last drawn, for pointers that move between draws. */
  let watchedSeat: number | null = null;

  const spectatorPanel = createSpectatorPanel({
    choose: (seat) => choose(seat),
    allCursors: (on) => {
      setPref(ALL_CURSORS, on);
      render();
    },
    autoFollow: (on) => {
      setPref(AUTO_FOLLOW, on);
      followedTurn = '';
      render();
    },
    windows: (on) => {
      setPref(WINDOWS, on);
      render();
    },
    bigPreview: (on) => {
      setPref(BIG_PREVIEW, on);
      render();
    },
  });
  const choose = (seat: number | null): void => {
    side = seat;
    render();
  };

  /** The pointers to draw: the followed player's, or everyone's when asked. */
  function ghosts(): Ghost[] {
    if (!client || !watchingNow) return [];
    const all = getPref(ALL_CURSORS, false);
    const players = client.view?.players ?? [];
    // A player who is out watches from their own seat: their mouse needs no ghost.
    const own = client.spectator ? undefined : client.view?.seat;
    return client.cursors
      .filter((c) => c.seat !== own)
      // Only the watched player's windows are drawn, so only their pointer can be on one.
      .filter((c) => (all || c.seat === watchedSeat) && players[c.seat] && (c.aim.zone !== 'panel' || c.seat === watchedSeat))
      // Their own enlarged card, when it is drawn, says what they are looking at already.
      .map((c) => ({ seat: c.seat, name: players[c.seat]!.name, aim: c.aim, preview: c.seat === watchedSeat && !mirrored().some(isWindow), large: getPref(BIG_PREVIEW, true) }));
  }

  const has = (p: MirrorPanel, cls: string): boolean => p.node.c?.split(' ').includes(cls) === true;
  const isPreview = (p: MirrorPanel): boolean => has(p, 'hover-preview');
  /** A menu, pop-up or enlarged card of theirs: the side panel is always there and covers nothing. */
  const isWindow = (p: MirrorPanel): boolean => !['rail-tabs', 'rail-body', 'turn-dock'].some((c) => has(p, c));

  /** The followed player's open windows, when they are to be drawn. */
  function mirrored(): MirrorPanel[] {
    const sent = client?.mirror;
    if (!watchingNow || !sent || sent.seat !== watchedSeat || !getPref(WINDOWS, true)) return [];
    return getPref(BIG_PREVIEW, true) ? sent.panels : sent.panels.filter((p) => !isPreview(p));
  }

  /** The rules view with the followed player's hand in it: what the watcher's card lookups read. */
  let watched: RulesController['view'] | null = null;

  /** Takes the game-over bar down; null while no game is decided. */
  let over: (() => void) | null = null;

  function showOver(decided: boolean): void {
    if (decided) over ??= showGameOver(leave);
    else {
      over?.();
      over = null;
    }
  }

  function showWaitingRoom(entering: string): void {
    closeTable();
    endWaiting();
    playMusic('lobby');
    waiting = createWaitingRoom({
      index,
      entering,
      page: { origin: location.origin, hostname: location.hostname, app: server.asks },
      deck,
      spectator: client?.spectator === true,
      offline,
      onOverrides: (file) => void client?.send({ t: 'rulesOverrides', file: file as OverrideFile | null }),
      onBot: (m) => {
        client?.send(m);
        if (m.t === 'bot' && m.op === 'give' && m.msg.t === 'deck') scoutBotDeck(index, m.seat, m.msg.cards, m.msg.commanders);
      },
      onBetting: (on) => void client?.send({ t: 'bookie', op: on ? 'on' : 'off' }),
      onStart: () => client?.send({ t: 'start' }),
      onReady: (on) => void client?.send({ t: 'ready', on }),
      onChat: (text) => void client?.send({ t: 'chat', text }),
      onDeckEditor,
      onDeck: (selection) => {
        deck = selection;
        if (client && client.room !== '') remember(client.room);
        client?.setDeck(deckChoice(selection.summary, selection.commanders));
      },
      onSettings: (change) => void client?.send({ t: 'settings', ...change }),
      onLeave: () => leave(),
    });
    root.replaceChildren(waiting.element);
  }

  let enteringText = '';
  /** The room being entered was made to play the computer in, and it has not been asked for yet. */
  let versus = false;
  /** The room runs on this computer, with no server (offline/workerRoom.ts). */
  let offline = false;

  function render(): void {
    if (!client) return;
    const { view, status, room, info } = client;
    banner.show(status);
    if (status.state !== 'joined') holdHandAnimation();
    // A join the server refused before showing anything, or a room that went away while the player
    // was out of touch (the host restarted, or everyone left): back to the list with the reason.
    if (status.state === 'refused' && (!view || status.text === ROOM_GONE)) {
      drop();
      return showHome(status.text);
    }
    // Once the room is known (a created room's id comes with the seat), a reload comes back to it.
    if (!client.spectator && room !== '' && remembered !== room) remember(room);
    let rulesView = client.rules.view;
    showOver(!!rulesView?.result);
    // A rules game is drawn once the engine's first view is in (it follows the start's state).
    if (view?.started && (view.settings.mode !== 'rules' || rulesView)) {
      endWaiting();
      // A game against the computer is nobody else's to hear, and its room is always called the same.
      playMusic('game', offline ? undefined : songFor(room));
      atTable = true;
      let shown = view;
      let rules: RulesController | undefined;
      // Watching: whose side, and what the server has sent about them.
      let seat: number | null = null;
      // A player who is out watches the others, like a spectator; their own name takes them back to their own seat, fixes and all.
      const own = rulesView?.viewer ?? null;
      const isOut = !client.spectator && own !== null && !!rulesView && !rulesView.result && rulesView.players[own]?.status !== 'playing';
      if (isOut && side === undefined) side = view.players.map((_, i) => (own! + 1 + i) % view.players.length).find((s) => rulesView!.players[s]?.status === 'playing') ?? own;
      if (!client.spectator && !isOut) side = undefined;
      const panel = client.spectator || isOut;
      if (panel) {
        const rulesRoom = view.settings.mode === 'rules';
        const turn = rulesRoom ? rulesView && { number: rulesView.turn.number, active: rulesView.turn.active } : view.turn && { number: view.turn.number, active: view.turn.activeSeat };
        if (getPref(AUTO_FOLLOW, false) && turn) {
          const key = `${turn.number}:${turn.active}`;
          if (key !== followedTurn) {
            followedTurn = key;
            side = turn.active;
          }
        }
        // Picked nobody yet: the first player. A computer player has no mouse or windows to watch.
        seat = side === undefined ? 0 : side;
        if (seat !== null && seat >= view.players.length) seat = null;
        if (isOut && (seat === null || seat === own)) seat = null;
        client.follow(seat);
        if (client.spectator && room !== '') seats.saveWatch({ room, ...(side === undefined ? {} : { side }) });
      }
      else client.follow(null);
      watchingNow = client.spectator || (isOut && seat !== null);
      watchedSeat = seat;
      const pov = seat !== null && client.pov?.seat === seat ? client.pov : null;
      watched = null;
      if (view.settings.mode === 'rules' && rulesView) {
        rulesGame ??= new RulesController(client, { card: (name) => index.byName.get(name), knows: (name, print) => knowsPrinting(index, name, print) });
        rules = rulesGame;
        const game = rulesGame;
        game.onlooking = isOut && watchingNow;
        rulesView = game.view ?? rulesView;
        rulesIndex ??= withEngineCards(index, () => watched ?? game.view);
        tokenEntry ??= tokenEntries(index);
        const mine = rulesView.viewer === null ? [] : [...(deck?.summary.cards ?? [])];
        if (pov) watched = { ...rulesView, hand: pov.objects as typeof rulesView.hand };
        shown = adaptView(view, watched ?? rulesView, { ...(seat === null ? {} : { seat }), refs: deckRefs(rulesView.viewer, mine), tax: rules.tax, commanderSeats: rules.commanderSeats, tokenEntry, looks: client.rules.looks, prints: { ...client.rules.prints, ...pov?.prints }, knows: (name, print) => knowsPrinting(index, name, print), otherFace: (front, other) => flipRef(front, index.byName.get(other), other) });
      }
      const freeWatcher = client.spectator && !rules;
      if (freeWatcher && seat !== null) shown = { ...view, seat, hand: pov?.hand ?? [] };
      // With a side chosen the free table is drawn like anyone's own, so not as a "watching" table.
      const watchingFree = freeWatcher && seat === null;
      const name = info?.name ?? 'Room';
      const watchers = info && info.spectators > 0 ? ` · ${watchingText(info.spectators)}` : '';
      const looking = client.rules.view;
      if (panel) spectatorPanel.update({ names: view.players.map((p) => p.name), out: view.players.map((_, i) => looking !== null && !looking.result && looking.players[i]?.status !== 'playing'), chosen: isOut && seat === null ? own : seat, whole: !rules, allCursors: getPref(ALL_CURSORS, false), autoFollow: getPref(AUTO_FOLLOW, false), windows: getPref(WINDOWS, true), bigPreview: getPref(BIG_PREVIEW, true) });
      // The bets placed in the waiting room lock here, a watcher's too.
      showGameWagers({
        room,
        ...(client.spectator ? { watching: true, over: !!rulesView?.result } : {}),
        names: view.players.map((p) => p.name),
        turn: (view.settings.mode === 'rules' ? rulesView?.turn.number : view.turn?.number) ?? 1,
        rules: view.settings.mode === 'rules',
        // As drawn: in a rules game the room's own view still holds the totals of the lobby.
        life: shown.players.map((p) => p.life),
        libraryCounts: view.players.map((p) => p.libraryCount),
      });
      renderTable(shown, {
        index: rules && rulesIndex ? rulesIndex : index,
        overrides,
        root,
        // Someone watching a free table has no seat to act from: the server would refuse it anyway.
        send: (m) =>
          freeWatcher
            ? tableNotice('You are watching this game. Only the players can change the table.', root)
            : void (client ? client.send(m) : noteSend(false)),
        title: (watchingNow ? `Watching ${name}` : name) + watchers,
        ...(watchingFree ? { watching: true } : {}),
        ...(watchingNow ? { spectating: true, onPickSeat: choose, ghosts: ghosts(), mirror: mirrored() } : {}),
        ...(panel ? { povBar: spectatorPanel.element } : {}),
        ...(seat === null ? {} : { pov: { name: view.players[seat]!.name, shared: pov?.shared === true } }),
        ...(rules ? { rules } : {}),
        onLeave: () => {
          const why = client?.spectator
            ? 'Stop watching this game?'
            : offline
            ? 'Leave this game? A game against the computer is not saved, so you cannot come back to it.'
            : rules
              ? 'Leave this game? Your seat is kept while someone else is still in the game, and Rejoin takes you back. While you are away the game answers for you after a while. To give up for good, use Concede.'
              : 'Leave this game? Your seat is kept while someone else is still in the game, and Rejoin takes you back. If everyone leaves, the game is closed.';
          // A decided game has nothing to come back to.
          if (rules?.view?.result) return leave();
          askConfirm(why, client?.spectator ? 'Stop watching' : 'Leave', leave);
        },
      });
      return;
    }
    // Still before the start.
    if (!waiting) showWaitingRoom(enteringText);
    waiting!.update(view, status.state === 'joined', client.rules, info);
    if (view && !view.started && info?.betting) showZone(client, view, info);
    // The game is played by the server, so what is new in this app is missing there, and nothing else would say so.
    if (client.notice !== null) waiting!.showNotice(client.notice);
    else if (info && compareVersions(info.version ?? '0', APP_VERSION) < 0) waiting!.showNotice(`This game is hosted on an older version of Proxy Table${info.version ? ` (${info.version})` : ''}, so new features such as repeating endless combos may be missing. Whoever is hosting should close the app, open it again to update, and host again.`);
    if (versus && view && info) {
      versus = false;
      if (info.bots?.length === 0) client.send({ t: 'bot', op: 'add' });
      else if (!info.bots) waiting!.showNotice('This game server is an older version without a computer player. Ask whoever is hosting to update.');
    }
  }

  /** Before the start, in a room that has a Bookie Zone: tells it of this player, and shows it while it is open. */
  function showZone(room: RoomClient, view: PlayerView, info: RoomInfo): void {
    if (!room.spectator) scoutMyDeck(index, deck && { name: deck.summary.name, id: myDeckId(deck.file) ?? undefined, cards: deck.summary.cards, commanders: deck.commanders });
    const names = view.players.map((p) => p.name);
    const table = { names, startingLife: view.settings.startingLife, rules: view.settings.mode === 'rules' };
    beforeGame(room.room, room.zone && table);
    if (!zonePart && !zoneAsked) {
      zoneAsked = true;
      import('../bookie/zone.js').then(
        (part) => {
          zonePart = part;
          render();
        },
        (error: unknown) => {
          zoneAsked = false;
          console.error('The Bookie Zone could not be loaded.', error);
        },
      );
    }
    if (!room.zone || !zonePart) {
      if (zone) {
        endZone();
        playMusic('lobby');
        root.replaceChildren(waiting!.element);
      }
      return;
    }
    if (!zone) {
      playMusic('casino');
      zone = zonePart.createBookieZone({
        index,
        send: (m) => void client?.send(m),
        onBack: () => void client?.send({ t: 'ready', on: false }),
        onLeave: () => leave(),
      });
      root.replaceChildren(zone.element);
    }
    zone.update({
      ...table,
      room: room.room,
      mine: room.spectator ? -1 : view.seat,
      bots: info.bots?.map((b) => b.seat) ?? [],
      seats: seatRows(view).map((row) => ({ commanders: row.commanderRefs, away: row.offline })),
      zone: room.zone,
      scouts: room.scouts,
      log: view.log,
      connected: room.status.state === 'joined',
    });
  }

  /** Into a room: a new one, a seat in one from the list, or watching one. */
  async function enter(entry: Entry, name: string, selection?: DeckSelection | null): Promise<void> {
    // A game against the computer runs in the page: it needs no server, and nothing of it is kept.
    const local = entry.how === 'create' && entry.versus === true;
    const url = local ? '' : activeUrl();
    if (url === null) return showHome('There is no game server to play on yet.');
    closeHome();
    saidNoTokens = true;
    drop();
    const mine = ++journey;
    offline = local;
    side = entry.how === 'watch' ? entry.side : undefined;
    followedTurn = '';
    versus = entry.how === 'create' && entry.versus === true;
    playerName = name;
    if (entry.how === 'watch') deck = null;
    else if (selection !== undefined) deck = selection;
    else if (deck === null) {
      // The deck played last time is chosen to begin with, as it always was; any other is one click in the room.
      const last = preferences.getItem(DECK_KEY);
      enteringText = 'Reading your deck…';
      if (last) {
        showWaitingRoom(enteringText);
        const read = await selectDeck(index, last).catch(() => null);
        // The player has left meanwhile (perhaps for another room).
        if (mine !== journey) return;
        deck = read;
      }
    }
    enteringText = entry.how === 'create' ? 'Creating your room…' : entry.how === 'watch' ? `Opening ${entry.roomName}…` : `Joining ${entry.roomName}…`;
    remembered = '';
    const how = entry.how === 'create' ? { create: { mode: entry.mode, ...(entry.roomName ? { roomName: entry.roomName } : {}) } } : entry.how === 'watch' ? { spectate: true } : {};
    let connection: Connection;
    if (entry.how === 'create' && local) {
      showWaitingRoom(enteringText);
      // In a browser this part comes from the game server, which may be the very thing that is down.
      // The room and the computer player think in a worker of their own (offline/workerRoom.ts).
      const part = await import('../offline/workerRoom.js').catch((error: unknown) => {
        console.warn('The game against the computer could not be loaded.', error);
        return null;
      });
      if (mine !== journey) return;
      if (!part) return showHome('The game against the computer could not be loaded. Check your connection and try again.');
      try {
        // The test page lets one person bet against the computer; otherwise such a game is practice.
        connection = part.connectOffline(name, entry.roomName, profileState().test ? { bookieZoneMs: BOOKIE_ZONE_MS } : {});
      } catch (error) {
        // The room would not seat the player (a name it does not take): its own words say why.
        return showHome(error instanceof Error && error.message ? error.message : 'The game against the computer could not be started.');
      }
    } else connection = connect(url, entry.how === 'create' ? '' : entry.room, name, { seats, playerId: myPlayerId, ...how });
    client = createRoomClient(
      connection,
      deck ? deckChoice(deck.summary, deck.commanders) : null,
      local ? undefined : seats,
      // Closing the rewards screen shows the table again, where a wrong verdict can still be put right; the bar over it is the way out.
      { cardData: (d) => deckCardData(d, index).cards, printing: (ref) => withPrinting(index, ref), onGameResult: (result) => progression?.paid(result, () => {}, index), onBotResult: (result) => progression?.noted?.(result, index) },
    );
    client.onChange(render);
    client.onCursors(() => {
      if (!atTable) return;
      showMirror(mirrored(), root);
      showGhosts(ghosts(), root);
    });
    client.onError((text) => (atTable ? tableNotice(text, root) : waiting?.showError(text)));
    showWaitingRoom(enteringText);
    render();
  }

  /** Forgets the connection and the room to return to. In a game the seat key stays; a lobby seat is given up. */
  function drop(): void {
    closeConfirm();
    hideWagers();
    showOver(false);
    rulesGame?.destroy();
    rulesGame = null;
    rulesIndex = null;
    client?.leave();
    client = null;
    remembered = '';
    seats.clearSession();
    seats.clearWatch();
  }

  /** Leave room, from the waiting room or the table: back to the room list. */
  function leave(): void {
    drop();
    showHome();
  }

  /** After a refresh: back into the room with `go`, in the desktop app once it is known which server to go to. */
  function comeBack(go: () => void): void {
    root.replaceChildren(h('div.ptl.ptl-center', null, h('div.ptl-card.ptl-returning', null, brand('big'), h('p.ptl-lead', null, 'Returning to your room…'))));
    if (!server.asks) return go();
    resume = go;
    lookForHost();
  }

  /** Straight back to the same seat. The deck only matters if the server lost it. */
  async function rejoin(session: SavedSession): Promise<void> {
    const selection = session.deckFile ? await selectDeck(index, session.deckFile, session.commanders).catch(() => null) : null;
    await enter({ how: 'join', room: session.room, roomName: 'your room' }, session.name, selection);
  }

  // The store's button unlocks as soon as the profile says so.
  progression?.onChange(() => {
    if (home && progression.storeLocked() !== locked) showHome(homeError);
  });

  const session = seats.session();
  const watch = seats.watching();
  if (session && seats.seatKey(session.room) !== undefined) {
    linked = null;
    comeBack(() => void rejoin(session));
  } else if (watch) {
    linked = null;
    comeBack(() => void enter({ how: 'watch', room: watch.room, roomName: 'the game', side: watch.side }, ''));
  } else showHome();

  return {
    showHome() {
      if (!client) showHome();
    },
    findServer() {
      if (!server.asks) return;
      // In a room the choice waits for the next time the home screen is drawn.
      if (!home && !resume) return void (search = 'not yet');
      lookForHost();
      if (home) showHome(homeError);
    },
  };
}

/** The room id of a `?room=ABCD` link, or null. */
function linkedRoom(): string | null {
  try {
    const id = new URLSearchParams(location.search ?? '').get('room')?.trim().toUpperCase() ?? '';
    return /^[A-Z]{4}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Takes `room` out of the address, so that a reload or Leave room does not walk back in. */
function forgetLink(): void {
  try {
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // Only tidiness.
  }
}
