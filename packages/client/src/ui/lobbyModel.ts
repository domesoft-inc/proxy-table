// The lobby's logic, without any DOM: what a deck file turns into, who can be its commander, the
// rows of the room list, and the lines the waiting room and the connection banner show.
import { colorIdentityOf, LIMITS, seatLimit, type CardRef, type Color, type DeckList, type PlayerView, type RoomSummary } from '@proxytable/shared';
import { cardRefForEntry, DeckLoadError, type CardIndex } from '../data/cardIndex.js';
import type { ConnectionStatus } from '../net/connection.js';
import type { DeckChoice } from '../net/roomClient.js';
import { refKey } from './viewModel.js';

export interface DeckSummary {
  file: string;
  name: string;
  /** Every card of the main and commander zones, one entry per copy. */
  cards: CardRef[];
  /** What the deck's Commander zone holds: the commanders to start with. */
  commanderZone: CardRef[];
  /** One entry per card name; `likely` marks the banner card and cards that can lead a deck. */
  distinct: { ref: CardRef; likely: boolean; banner: boolean }[];
  /** Names this player's card database does not have; they are still sent. */
  missing: string[];
}

/** Reads a parsed deck into what the lobby needs. Throws `DeckLoadError` when it cannot be played. */
export function summarizeDeck(file: string, deck: DeckList, index: Pick<CardIndex, 'findCard'>): DeckSummary {
  const playing = deck.entries.filter((e) => e.zone === 'main' || e.zone === 'commander');
  const total = playing.reduce((sum, e) => sum + e.count, 0);
  const name = deck.name || file.replace(/\.cod$/i, '');
  if (total === 0) throw new DeckLoadError(`The deck "${name}" has no cards to play (side and token lists do not count).`);
  if (total > LIMITS.maxDeckSize) {
    throw new DeckLoadError(`The deck "${name}" has ${total.toLocaleString('en-US')} cards; a deck holds at most ${LIMITS.maxDeckSize}.`);
  }

  const cards: CardRef[] = [];
  const commanderZone: CardRef[] = [];
  const distinct = new Map<string, DeckSummary['distinct'][number]>();
  const missing = new Set<string>();
  for (const entry of playing) {
    const ref = cardRefForEntry(entry);
    for (let copy = 0; copy < entry.count; copy++) cards.push(ref);
    if (entry.zone === 'commander' && commanderZone.length < LIMITS.maxCommanders) commanderZone.push(ref);
    const data = index.findCard(ref);
    if (!data) missing.add(ref.name);
    if (distinct.has(ref.name)) continue;
    const banner = ref.name === deck.bannerCard;
    const legend = data !== undefined && /\blegendary\b.*\b(creature|planeswalker)\b/i.test(data.typeLine);
    const says = data !== undefined && /can be your commander/i.test(data.text ?? '');
    distinct.set(ref.name, { ref, banner, likely: banner || legend || says });
  }
  return { file, name, cards, commanderZone, distinct: [...distinct.values()], missing: [...missing] };
}

/** The cards still on offer as a commander: likely ones (banner first) and everything else, A to Z. */
export function commanderChoices(summary: DeckSummary, chosen: readonly CardRef[]): { likely: CardRef[]; rest: CardRef[] } {
  const taken = new Set(chosen.map((c) => c.name));
  const open = summary.distinct
    .filter((c) => !taken.has(c.ref.name))
    .sort((a, b) => Number(b.banner) - Number(a.banner) || a.ref.name.localeCompare(b.ref.name, 'en'));
  return { likely: open.filter((c) => c.likely).map((c) => c.ref), rest: open.filter((c) => !c.likely).map((c) => c.ref) };
}

/** What to send: the whole deck, and the chosen commanders (the server takes them out of the library). */
export function deckChoice(summary: DeckSummary, commanders: readonly CardRef[]): DeckChoice {
  const byKey = new Map(summary.cards.map((c) => [refKey(c), c]));
  const byName = new Map(summary.distinct.map((c) => [c.ref.name, c.ref]));
  const chosen = commanders.map((c) => byKey.get(refKey(c)) ?? byName.get(c.name)).filter((c): c is CardRef => c !== undefined);
  return { cards: summary.cards, commanders: chosen.slice(0, LIMITS.maxCommanders) };
}

/** A deck file picked in the lobby, with the commanders chosen for it. */
export interface DeckSelection {
  file: string;
  summary: DeckSummary;
  commanders: CardRef[];
}

/**
 * Reads a deck file into a selection. Without `commanders` it starts with the deck's Commander zone;
 * a given list (even an empty one) is kept, less anything the deck no longer has. Rejects with
 * `DeckLoadError` for a deck that cannot be played.
 */
export async function selectDeck(
  index: Pick<CardIndex, 'findCard' | 'loadDeck'>,
  file: string,
  commanders?: readonly CardRef[],
): Promise<DeckSelection> {
  const summary = summarizeDeck(file, await index.loadDeck(file), index);
  return { file, summary, commanders: deckChoice(summary, commanders ?? summary.commanderZone).commanders };
}

/** Why a deck could not be read, in words for the player. A raw browser error never reaches them. */
export function deckProblem(error: unknown): string {
  if (error instanceof DeckLoadError) return error.message;
  // Most often the folder was chosen as a snapshot (the file-input way) and the file has changed or gone since.
  return 'That deck file cannot be read any more. Choose your Cockatrice folder again (reload this page, then choose the folder), then pick the deck.';
}

const WUBRG: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

/**
 * A deck's colour identity as far as this player's card database knows it: the commanders' when the
 * deck has any (CR 903.4), else every card's. Cards the database lacks add nothing.
 */
export function deckColors(summary: DeckSummary, commanders: readonly CardRef[], index: Pick<CardIndex, 'findCard'>): Color[] {
  const found = new Set<Color>();
  for (const ref of commanders.length > 0 ? commanders : summary.distinct.map((d) => d.ref)) {
    const card = index.findCard(ref);
    if (card) for (const c of colorIdentityOf(card)) found.add(c);
  }
  return WUBRG.filter((c) => found.has(c));
}

/** The cards of a deck this player's database lacks, in plain words; null when there are none. */
export function missingWords(missing: readonly string[], shown = 6): string | null {
  if (missing.length === 0) return null;
  const names = missing.slice(0, shown).join(', ') + (missing.length > shown ? ', …' : '');
  return missing.length === 1
    ? `1 card is not in your card database: ${names}. It is still played, shown as plain text.`
    : `${missing.length} cards are not in your card database: ${names}. They are still played, shown as plain text.`;
}

/** Whether a deck matches what was typed in the deck search: every word, in its name or a commander's. */
export function deckMatches(query: string, name: string, commanders: readonly string[] = []): boolean {
  const hay = [name, ...commanders].join(' ').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

// ---- the folder screen -------------------------------------------------------------------------

/** The steps shown while the folder loads. Pictures are not read here: each is found when first shown. */
export const LOAD_STEPS = ['Finding your Cockatrice folder', 'Reading your card files', 'Building the card index'] as const;

/**
 * Where a progress line from `loadIndex` puts the load: the step (3 when done) and, while a file is
 * parsed, how far through it is. Null for a line that does not move it.
 */
export function loadProgress(line: string): { step: number; percent: number | null } | null {
  if (/^Looking through/.test(line)) return { step: 0, percent: null };
  const parsing = /^Parsing .* (\d+)%$/.exec(line);
  if (parsing) return { step: 1, percent: Number(parsing[1]) };
  if (/^(Parsing|Using saved) /.test(line)) return { step: 1, percent: null };
  if (/^Building the card index/.test(line)) return { step: 2, percent: null };
  if (/^Indexed /.test(line)) return { step: 3, percent: 100 };
  return null;
}

/** A failed folder load as a heading and what to do next; the error's own words are shown as well. */
export function folderTrouble(message: string): { title: string; next: string } {
  if (/does not look like a Cockatrice data folder/.test(message)) {
    return { title: 'That is not the Cockatrice folder', next: 'Choose the folder that holds cards.xml, customsets and decks. The usual place is shown below.' };
  }
  if (/^No cards found/.test(message)) {
    return { title: 'No cards in that folder', next: 'Open Cockatrice once and let it download its card database, then choose the folder again.' };
  }
  if (/cannot open folders/.test(message)) {
    return { title: 'This browser cannot open folders', next: 'Use Chrome or Edge, or press "Choose folder another way".' };
  }
  if (/no files/i.test(message)) {
    return { title: 'The folder came through empty', next: 'Choose the Cockatrice folder itself, not a folder inside it or a single file.' };
  }
  if (/Permission was not granted/.test(message)) {
    return { title: 'The browser was not allowed to open it', next: 'Press the button again and allow access, or choose the folder another way.' };
  }
  return { title: 'Your cards could not be loaded', next: 'Try again. If it keeps happening, reload this page and choose the folder once more.' };
}

/**
 * The deck in force after a picker change: `attempt` is what was read, why it could not be, or null
 * for a cleared choice. A deck already in force stays (in the waiting room the server still holds
 * it), so what the picker shows is always what would be played.
 */
export function settleDeck(
  kept: DeckSelection | null,
  attempt: DeckSelection | Error | null,
): { selection: DeckSelection | null; problem: string | null; changed: boolean } {
  if (attempt && !(attempt instanceof Error)) return { selection: attempt, problem: null, changed: true };
  const why = attempt ? attempt.message : kept ? 'A deck is needed.' : null;
  const problem = why !== null && kept ? `${why} Still using "${kept.summary.name}".` : why;
  return { selection: kept, problem, changed: false };
}

// ---- the room list ----------------------------------------------------------------------------

/** What each kind of room is called, everywhere it is named. */
export const KIND_LABEL: Readonly<Record<RoomSummary['mode'], string>> = { manual: 'Free table', rules: 'Rules table' };

/** One room as the list shows it. */
export interface RoomRow {
  id: string;
  name: string;
  mode: RoomSummary['mode'];
  /** 'Free table' or 'Rules table'. */
  kind: string;
  /** The host's name; '' when nobody is seated. */
  host: string;
  /** "2 of 4 players". */
  players: string;
  seats: { name: string; away: boolean; you: boolean }[];
  /** "Nobody watching", "1 watching", "3 watching". */
  watching: string;
  /** "Waiting to start", "In progress" or "In progress, turn 5". */
  state: string;
  started: boolean;
  /** "just now", "5 minutes ago". */
  age: string;
  /** The button that takes a seat: Join a free one, Rejoin your own, or none. */
  seat: 'join' | 'rejoin' | null;
  /** Why the seat button cannot be pressed (or is not there), for its tooltip and the hint beside it; '' when it can. */
  seatWhy: string;
}

/** Whether two names are the same player's, as the server compares them: outer spaces and case aside. */
function sameName(a: string, b: string): boolean {
  return a.trim() !== '' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** How long ago, in words a list can repeat down a column. */
export function ageText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export function watchingText(spectators: number): string {
  return spectators === 0 ? 'Nobody watching' : `${spectators} watching`;
}

export function roomStateText(room: Pick<RoomSummary, 'started' | 'turn'>): string {
  if (!room.started) return 'Waiting to start';
  return room.turn === undefined ? 'In progress' : `In progress, turn ${room.turn}`;
}

/**
 * A room as a row of the list, for this player. `me.name` is what the name box holds; `me.hasSeatKey`
 * says this tab still holds the key of a seat in the room. A seat is the player's own when the key
 * is held, or when a seat nobody is connected to carries their name (how the server lets a player
 * back in after a closed tab). `ageMs`: how long ago the room was created.
 */
export function roomRow(room: RoomSummary, me: { name: string; hasSeatKey: boolean }, ageMs: number): RoomRow {
  const named = me.name.trim() !== '';
  const mineByName = room.seats.some((s) => !s.connected && sameName(s.name, me.name));
  const mine = me.hasSeatKey || mineByName;
  const full = room.seats.length >= seatLimit(room);
  let seat: RoomRow['seat'] = null;
  let seatWhy = '';
  if (mine) {
    seat = 'rejoin';
  } else if (room.started) {
    seatWhy = 'This game has started. You can watch it.';
  } else if (full) {
    seatWhy = 'Every seat is taken. You can watch it.';
  } else {
    seat = 'join';
    if (!named) seatWhy = 'Enter your name first.';
    else if (room.seats.some((s) => sameName(s.name, me.name))) seatWhy = `Someone called ${me.name.trim()} is already in this room. Use a different name.`;
  }
  return {
    id: room.id,
    name: room.name,
    mode: room.mode,
    kind: KIND_LABEL[room.mode],
    host: room.host,
    players: `${room.seats.length} of ${seatLimit(room)} players`,
    seats: room.seats.map((s) => ({ name: s.name, away: !s.connected, you: mine && sameName(s.name, me.name) })),
    watching: watchingText(room.spectators),
    state: roomStateText(room),
    started: room.started,
    age: ageText(ageMs),
    seat,
    seatWhy,
  };
}

/** What a new room is called when its host types no name for it (the server says the same). */
export function defaultRoomName(host: string): string {
  return `${host.trim() || 'Your'}${host.trim() ? "'s" : ''} room`;
}

// ---- the waiting room --------------------------------------------------------------------------

export interface SeatRow {
  seat: number;
  name: string;
  you: boolean;
  note: string;
  ready: boolean;
  offline: boolean;
  /** The first seat: it chose how the room plays, and in a rules room it alone sets the card-reading file. */
  host: boolean;
  /** The commanders the seat's deck names (public information). */
  commanders: string[];
  /** The same commanders, to show their cards. */
  commanderRefs: CardRef[];
}

export function seatRows(view: PlayerView): SeatRow[] {
  return view.players.map((p) => ({
    seat: p.seat,
    name: p.name,
    you: p.seat === view.seat,
    note: `${p.hasDeck ? 'Deck ready' : 'Choosing a deck'}${p.connected ? '' : ' · disconnected'}`,
    ready: p.hasDeck,
    offline: !p.connected,
    host: p.seat === 0,
    commanders: (p.commanders ?? []).map((c) => c.name),
    commanderRefs: [...(p.commanders ?? [])],
  }));
}

/** The rules engine deals two to four; the free table can be tried alone. */
const rulesAlone = (view: PlayerView): boolean => view.settings?.mode === 'rules' && view.players.length < 2;

/** Whether the Ready button takes a press: a vote already cast can always be withdrawn. */
export const mayVote = (view: PlayerView, voted: boolean): boolean => voted || !rulesAlone(view);

export function startState(view: PlayerView): { canStart: boolean; text: string } {
  const names = (players: PlayerView['players']): string => players.map((p) => p.name).join(', ');
  const waiting = view.players.filter((p) => !p.hasDeck);
  const lost = waiting.filter((p) => !p.connected);
  const dealtIn = view.players.filter((p) => p.hasDeck && !p.connected);

  const away: string[] = [];
  if (lost.length > 0) {
    const they = lost.length === 1 ? 'is disconnected; the seat frees' : 'are disconnected; their seats free';
    away.push(`${names(lost)} ${they} up shortly if they do not return.`);
  }
  if (dealtIn.length > 0) {
    away.push(`${names(dealtIn)} ${dealtIn.length === 1 ? 'is' : 'are'} disconnected and will be dealt in if the game starts now.`);
  }

  const alone = rulesAlone(view);

  let lead = '';
  if (waiting.length > 0) lead = `Waiting for a deck from ${names(waiting)}.`;
  else if (alone) lead = 'A rules game needs a second player. Add a computer player, or wait for someone to join.';
  else if (view.players.length === 1) lead = 'You are the only one here. Nobody can join once the game starts.';
  else if (away.length === 0) lead = 'Everyone is ready.';
  // A name may end in a full stop of its own (J.A.R.V.I.S.).
  return { canStart: waiting.length === 0 && !alone, text: [lead, ...away].filter(Boolean).join(' ').replace(/\.\./g, '.') };
}

/** The seat holds a deck the picker cannot show. It is still the one that will be played, so say so. */
export function heldDeckNotice(view: PlayerView, shown: DeckSelection | null): string | null {
  const mine = view.players.find((p) => p.seat === view.seat);
  if (!mine?.hasDeck || shown) return null;
  return 'Your seat still has the deck you chose earlier, which could not be read again here. It will be played unless you choose another.';
}

/** Under the room's name in the waiting room: how friends get here. Nothing has to be sent to them. */
export function shareHint(page: { origin: string; hostname: string; app?: boolean }): string {
  // The desktop app has no address of its own to hand out: friends' apps find the same host.
  if (page.app) return 'Friends will see this room in the list when they open Proxy Table.';
  if (/^(.*\.)?localhost$|^127\.|^\[::1\]$/.test(page.hostname)) {
    return 'You opened the game as localhost, which only works on this computer. Friends need the "On your network" address from the server window; they will see this room in the list there.';
  }
  return `Friends will see this room in the list when they open ${page.origin}.`;
}

/** A link that opens the game straight at this room; null in the desktop app, whose own address means nothing to anyone else. */
export function roomLink(page: { origin: string; app?: boolean }, room: string): string | null {
  if (page.app) return null;
  return `${page.origin}/?room=${room}`;
}

/** The banner line for a connection that is not simply working; null when there is nothing to say. */
export function statusMessage(status: ConnectionStatus): string | null {
  switch (status.state) {
    case 'joined':
    case 'closed':
      return null;
    case 'connecting':
      return 'Connecting to the server…';
    case 'waiting': {
      const why =
        status.code === 1008
          ? 'The server closed the connection (too much traffic).'
          : status.code === 1001
            ? 'The server is shutting down.'
            : 'No connection to the server.';
      return `${why} Trying again in ${Math.max(1, Math.round(status.delayMs / 1000))} s.`;
    }
    case 'taken-over':
      return 'This seat was opened in another tab or window, so this one has stopped. Nothing is lost.';
    case 'refused':
      return status.text;
  }
}
