// One player's time in a room, without any drawing: the latest view, server errors, and making sure
// the seat has the chosen deck. The deck travels as card names, set codes and collector numbers
// only, and only while the game has not started, so rejoining can never disturb a game.
import { profile, type GameResultMsg } from '../progress/profile.js';
import { lookOf, normalizeScout, type CursorsMsg, type MirrorMsg, type Look, type PovMsg, type Print } from '@proxytable/shared';
import type { Scout, BotInfo, BoothOptions, BotOptions, CardRef, PlayerView, RulesCard, RulesServerMsg, ServerMsg } from '@proxytable/shared';
import type { SeatView } from '@proxytable/rules';
import { tokenArtRefs } from '../data/tokenArt.js';
import { chunkCards } from './rulesCards.js';
import { isRulesMessage, type ClientOut, type RulesIn, type ServerIn } from './rulesTypes.js';
import { emitServerMessage, leftRoom, noteSend } from './serverBus.js';
import type { Connection, ConnectionStatus } from './connection.js';
import type { SeatStore } from './seatStore.js';

/** What the cards of this deck wear, from the player's own profile; undefined when nothing does. */
function looksOf(deck: DeckChoice): Record<string, Look> | undefined {
  const mine = profile();
  const out = [...deck.cards, ...deck.commanders].flatMap((c) => {
    const look = lookOf(mine, c.name);
    return look ? [[c.name, look] as const] : [];
  });
  return out.length ? Object.fromEntries(out) : undefined;
}

/** What the `deck` message carries. */
export interface DeckChoice {
  cards: CardRef[];
  commanders: CardRef[];
}

/** How long a leaving player's connection waits for the server to confirm the seat was freed. */
const LEAVE_WAIT_MS = 3000;

/** What a rules room has told this client (all null in a manual room). */
export interface RulesRoomState {
  /** Every deck in numbers, for everyone in the room. */
  summary: Extract<RulesServerMsg, { t: 'rulesSummary' }> | null;
  /** How the engine reads each card of this player's own deck. */
  report: Extract<RulesServerMsg, { t: 'rulesReport' }> | null;
  /** The table as this seat may see it; null before the start. */
  view: SeatView | null;
  /** What the cards of the view wear, by object id. */
  looks?: Record<string, Look> | undefined;
  /** The printing of each card in the view, by object or stack item id. */
  prints?: Record<string, Print> | undefined;
  /** The answer to the last override file sent. */
  overridesResult: Extract<RulesServerMsg, { t: 'rulesOverridesResult' }> | null;
}

export interface RoomClientOptions {
  /** The rules data of a deck's cards, for a rules room (net/rulesCards.ts deckCardData). */
  cardData?: (deck: DeckChoice) => RulesCard[];
  /** A deck line with the printing to show everyone, when the line names none (data/imageResolver.ts withPrinting). */
  printing?: (ref: CardRef) => CardRef;
  /** What this seat did in a finished rules game. May arrive again after a reconnect. */
  onGameResult?: (result: GameResultMsg) => void;
  /** A finished game with a computer player in it, which pays nothing. */
  onBotResult?: (result: GameResultMsg) => void;
}

/** What the server says about the room itself (its `room` message). */
export interface RoomInfo {
  id: string;
  name: string;
  mode: 'manual' | 'rules';
  /** How many are watching without a seat. */
  spectators: number;
  /** The computer players of a rules room; undefined where the server has none to offer. */
  bots?: BotInfo[] | undefined;
  /** The seats that have readied up; undefined from a server that takes no votes. */
  ready?: number[] | undefined;
  /** How evil the decks are whose players share it, by seat. */
  evil?: [seat: number, score: number][] | undefined;
  /** How many games in a row each player has won, by seat; not there for none. */
  streaks?: [seat: number, wins: number][] | undefined;
  /** What the computer players show. */
  botOptions?: BotOptions | undefined;
  /** The commentary booth; undefined where there is none to open. */
  booth?: BoothOptions | undefined;
  /** Whether bets are taken before the game; undefined from a server with no Bookie Zone. */
  betting?: { on: boolean } | undefined;
}

/** The Bookie Zone while it is open. */
export interface OpenZone {
  /** When bets close, by this computer's own clock. */
  until: number;
  locked: number[];
  skipped: number[];
}

export interface RoomClient {
  /** The room's id; '' until the server has answered a create. */
  readonly room: string;
  /** The room's name and how many are watching; null until the server has said. */
  readonly info: RoomInfo | null;
  /** The Bookie Zone; null while it is closed, undefined until this connection has been told. */
  readonly zone: OpenZone | null | undefined;
  /** What is known of each seat there, for the odds. */
  readonly scouts: (Scout | null)[];
  /** The last state from the server; null until the first one. */
  readonly view: PlayerView | null;
  /** Watching the room without a seat. */
  readonly spectator: boolean;
  /** A rules room's own messages, as they last came. */
  readonly rules: RulesRoomState;
  readonly status: ConnectionStatus;
  /** Something the player should be told that is not an error, such as a lost seat; null when there is none. */
  readonly notice: string | null;
  /** False (and reported through `onError`) when there is no connection to send it on. */
  send(m: ClientOut): boolean;
  /** Every rules-room message, after the state above took it in. */
  onRules(cb: (m: RulesIn) => void): () => void;
  /** Changes deck: sent now if the lobby is open, otherwise on the next lobby state. */
  setDeck(deck: DeckChoice): void;
  /** A new view or connection status. */
  onChange(cb: () => void): () => void;
  onError(cb: (text: string) => void): () => void;
  retry(): void;
  /** Ends the visit. Before the game starts this gives the seat up; in a game it is kept. */
  leave(): void;
  /** A watcher's chosen side: what the server last sent about it, or null. */
  readonly pov: PovMsg | null;
  /** Where the players' mice are (watchers only). They move often, so they have their own listener. */
  readonly cursors: CursorsMsg['cursors'];
  /** What the followed player has open; null before any is sent. */
  readonly mirror: MirrorMsg | null;
  /** Pointers or the mirrored windows changed. */
  onCursors(cb: () => void): () => void;
  /** Follows a seat (null: none). Saying the same again sends nothing. */
  follow(seat: number | null): void;
}

/**
 * How long a rules game's `state` waits for the `rulesView` of the same change before it is drawn
 * alone. The server sends one right after the other, but a line of chat brings no view.
 */
export const VIEW_WAIT_MS = 40;

export function createRoomClient(
  conn: Connection,
  initialDeck: DeckChoice | null,
  /** Where the seat key is forgotten once the server has confirmed the seat was given up. */
  seats?: Pick<SeatStore, 'seatKey' | 'forgetSeatKey'>,
  options: RoomClientOptions = {},
): RoomClient {
  const changeListeners = new Set<() => void>();
  const rulesListeners = new Set<(m: RulesIn) => void>();
  const rules: RulesRoomState = { summary: null, report: null, view: null, overridesResult: null };
  const errorListeners = new Set<(text: string) => void>();
  let view: PlayerView | null = null;
  let info: RoomInfo | null = null;
  let zone: OpenZone | null | undefined;
  let scouts: (Scout | null)[] = [];
  let pov: PovMsg | null = null;
  let cursors: CursorsMsg['cursors'] = [];
  let mirror: MirrorMsg | null = null;
  const cursorListeners = new Set<() => void>();
  /** What the server was last told on this connection. */
  let following: number | null = null;
  let deck = initialDeck;
  /** A choice the server has not been given yet. */
  let unsent = initialDeck !== null;
  /** Whether the deck went out since this connection was seated (so a refusal is not repeated). */
  let offered = false;
  let notice: string | null = null;

  /** Running while a `state` waits for its `rulesView`, so that one change of the table is drawn once. */
  let waitingForView: ReturnType<typeof setTimeout> | undefined;
  const changed = (): void => {
    clearTimeout(waitingForView);
    waitingForView = undefined;
    for (const cb of [...changeListeners]) cb();
  };
  const failed = (text: string): void => {
    for (const cb of [...errorListeners]) cb(text);
  };

  function offerDeck(): void {
    if (!deck || !view || view.started) return;
    const me = view.players.find((p) => p.seat === view!.seat);
    // Without a new choice, only a seat that lost its deck (a restarted server) is given it again.
    if (!unsent && (offered || me?.hasDeck)) return;
    if (conn.spectator) return;
    // A rules room reads the cards' text first: a deck naming a card it has no data for is refused.
    if (view.settings.mode === 'rules' && options.cardData) {
      const chunks = chunkCards(options.cardData(deck));
      for (const [i, cards] of chunks.entries()) if (!conn.send(i === 0 ? { t: 'rulesCards', cards, reset: true } : { t: 'rulesCards', cards })) return;
    }
    const looks = looksOf(deck);
    const printing = (ref: CardRef): CardRef => options.printing?.(ref) ?? ref;
    const tokens = tokenArtRefs();
    if (conn.send({ t: 'deck', cards: deck.cards.map(printing), commanders: deck.commanders.map(printing), ...(looks ? { looks } : {}), ...(tokens.length ? { tokens } : {}) })) {
      unsent = false;
      offered = true;
    }
  }

  const takeRules = (message: RulesIn): void => {
    switch (message.t) {
      case 'rulesSummary':
        rules.summary = message;
        break;
      case 'rulesReport':
        rules.report = message;
        break;
      case 'rulesView':
        rules.view = message.view;
        rules.looks = message.looks;
        rules.prints = message.prints;
        break;
      case 'rulesRefused':
        // A stale action: the view in it is the table as it is now.
        if (message.view) rules.view = message.view;
        break;
      case 'rulesOverridesResult':
        rules.overridesResult = message;
        break;
      default:
        break;
    }
    for (const cb of [...rulesListeners]) cb(message);
    if (message.t !== 'rulesEvents') changed();
  };

  const offMessage = conn.onAnyMessage((message: ServerIn) => {
    if (isRulesMessage(message)) {
      if (message.t === 'spectator') {
        offered = false;
        following = null;
        pov = null;
        zone = undefined;
        cursors = [];
        mirror = null;
        // Add-ons (playmats) start from this where a player would get a seat.
        emitServerMessage(message as unknown as ServerMsg, (m) => conn.send(m));
      }
      return takeRules(message);
    }
    if (message.t === 'seat') {
      offered = false;
      // The server knows nothing yet of whom this player watched before the connection was lost.
      following = null;
      pov = null;
      cursors = [];
      mirror = null;
      // Said again at once if it is still open.
      zone = undefined;
      if (conn.replacedSeat) {
        // The server did not know our seat key: it restarted (or dropped the room). What we last saw is gone.
        view = null;
        rules.view = null;
        rules.report = null;
        notice = 'Your old seat in this room was gone (the seat was given up, or the host restarted), so you have been seated as a new player.';
        changed();
      }
    } else if (message.t === 'gameResult') options.onGameResult?.(message);
    else if (message.t === 'botResult') options.onBotResult?.(message.result);
    else if (message.t === 'error') failed(message.text);
    else if (message.t === 'cursors') {
      cursors = message.cursors;
      for (const cb of cursorListeners) cb();
      return;
    } else if (message.t === 'mirror') {
      mirror = message;
      for (const cb of cursorListeners) cb();
      return;
    } else if (message.t === 'pov') {
      pov = message;
      changed();
    } else if (message.t === 'room') {
      info = { id: message.id, name: message.name, mode: message.mode, spectators: message.spectators, bots: message.bots, ready: message.ready, evil: message.evil, streaks: message.streaks, botOptions: message.botOptions, booth: message.booth, betting: message.betting };
      changed();
    } else if (message.t === 'bookie') {
      zone = message.open && { until: Date.now() + message.open.ms, locked: message.open.locked, skipped: message.open.skipped };
      changed();
    } else if (message.t === 'scouts') {
      scouts = message.scouts.map((s) => s && normalizeScout(s));
      changed();
    } else if (message.t === 'roomList') return;
    else if (message.t === 'state') {
      view = message.view;
      offerDeck();
      // Never put off again by the next one: a busy chat must not hold the table still.
      if (view.started && view.settings.mode === 'rules' && rules.view) waitingForView ??= setTimeout(changed, VIEW_WAIT_MS);
      else changed();
    }
    emitServerMessage(message as ServerMsg, (m) => conn.send(m));
  });
  const offStatus = conn.onStatus(changed);

  return {
    get room() {
      return conn.room;
    },
    get pov() {
      return pov;
    },
    get cursors() {
      return cursors;
    },
    get mirror() {
      return mirror;
    },
    onCursors(cb) {
      cursorListeners.add(cb);
      return () => void cursorListeners.delete(cb);
    },
    follow(seat) {
      if (seat === following || !conn.send({ t: 'pov', seat })) return;
      following = seat;
      pov = null;
      mirror = null;
    },
    get zone() {
      return zone;
    },
    get scouts() {
      return scouts;
    },
    get info() {
      return info;
    },
    get view() {
      return view;
    },
    get status() {
      return conn.status;
    },
    get notice() {
      return notice;
    },
    get spectator() {
      return conn.spectator;
    },
    rules,
    onRules(cb) {
      rulesListeners.add(cb);
      return () => void rulesListeners.delete(cb);
    },
    send(m) {
      const sent = conn.send(m);
      noteSend(sent);
      if (!sent) failed('Not connected, so that was not sent. Try again once you are reconnected.');
      return sent;
    },
    setDeck(next) {
      deck = next;
      unsent = true;
      offerDeck();
    },
    onChange(cb) {
      changeListeners.add(cb);
      return () => void changeListeners.delete(cb);
    },
    onError(cb) {
      errorListeners.add(cb);
      return () => void errorListeners.delete(cb);
    },
    retry: () => conn.retry(),
    leave() {
      leftRoom();
      offMessage();
      offStatus();
      clearTimeout(waitingForView);
      changeListeners.clear();
      errorListeners.clear();
      rulesListeners.clear();
      // Without a state or a connection the seat cannot be given up here; the server frees an
      // abandoned lobby seat by itself, and the kept key gets it back if the player is quick.
      // A free game keeps the seat, but the server is told, so that a game everyone has left is closed.
      // (In a rules game the same message would concede.)
      if (view?.started && view.settings.mode !== 'rules') conn.send({ t: 'leave' });
      if (!view || view.started || !conn.send({ t: 'leave' })) return conn.close();
      // The server frees the seat and then closes the socket with 1000. Only that proves the seat is
      // gone, so only then is the key forgotten; if the word never comes the key stays.
      const room = conn.room;
      const key = seats?.seatKey(room);
      let done = false;
      const finish = (confirmed: boolean): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        offLeaving();
        conn.close();
        // A quick rejoin may have stored a newer key meanwhile: that one is not ours to forget.
        if (confirmed && seats?.seatKey(room) === key) seats?.forgetSeatKey(room);
      };
      const offLeaving = conn.onStatus((status) => {
        if (status.state === 'waiting') finish(status.code === 1000);
        else if (status.state === 'refused' || status.state === 'taken-over' || status.state === 'closed') finish(false);
      });
      const timer = setTimeout(() => finish(false), LEAVE_WAIT_MS);
    },
  };
}
