// What the Bookie Zone may know of this player, told to the room: their deck in numbers and how
// their earlier games went. The games are those kept in the group's Drive, where there is one, and
// the match history on this computer. The host's app tells the same of the decks it gives the
// computer players.
import { normalizeScout, scoutDeck, scoutForm, wagerStats, type CardRef, type ClientMsg, type MatchRecord, type PlayedGame, type Scout } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { isDesktopApp } from '../net/serverAddress.js';
import { onServerMessage } from '../net/serverBus.js';
import { myPlayerId, onProfile, profile } from './profile.js';

/** The deck in force, as the lobby knows it. */
export interface ScoutedDeck {
  name: string;
  /** The id it has among the player's own decks, when it is one of them. */
  id?: string | undefined;
  cards: readonly CardRef[];
  commanders: readonly CardRef[];
}

type Cards = Pick<CardIndex, 'findCard'>;

let send: ((m: ClientMsg) => boolean) | null = null;
let supported = false;
let mine: { index: Cards; deck: ScoutedDeck } | null = null;
let told = '';
/** Counts a cost where a card's file does not say; its code comes when a room with a Bookie Zone is entered. */
let manaValue: typeof import('../ui/deckEditor/castOdds.js').manaValueOf | undefined;
const costs = async (): Promise<void> => void (manaValue ??= (await import('../ui/deckEditor/castOdds.js')).manaValueOf);
/** Earlier games read from Drive, and the last game played by then. */
let kept: { games: DriveGame[]; at: string } | null = null;
/** By its id: the history holds so many games and no more, so their number stops changing. */
const lastGame = (): string => profile().matches.at(-1)?.id ?? '';
let reading = false;

/** A game as the Drive script gives it back; written by this app, but years may lie between. */
export interface DriveGame {
  id: string;
  at: number;
  seconds?: number;
  won?: boolean;
  draw?: boolean;
  players?: number;
  deck?: string;
  stats?: MatchRecord['stats'];
  advanced?: PlayedGame['advanced'];
}

export const isDriveGame = (v: unknown): v is DriveGame => {
  const g = v as DriveGame | null;
  return typeof g === 'object' && g !== null && typeof g.id === 'string' && typeof g.at === 'number' && (g.advanced === undefined || (typeof g.advanced === 'object' && g.advanced !== null && typeof g.advanced.values === 'object' && g.advanced.values !== null));
};

/** Every game known, oldest first, each once: Drive's own record of a game says more than the history does. */
export function playedGames(deck: Pick<ScoutedDeck, 'name' | 'id'>, drive: readonly DriveGame[], history: readonly MatchRecord[]): PlayedGame[] {
  const local = new Map(history.map((m) => [m.id, m]));
  const ofDeck = (m: MatchRecord): boolean => (deck.id && m.deckId ? m.deckId === deck.id : m.deck === deck.name);
  const out: { at: number; game: PlayedGame }[] = drive.map((g) => {
    const here = local.get(g.id);
    const players = Math.max(2, g.players ?? 2);
    const life = g.advanced?.values.finalLife;
    return {
      at: g.at,
      game: {
        won: g.won === true, draw: g.draw === true, sameDeck: here ? ofDeck(here) : g.deck === deck.name, players,
        life: typeof life === 'number' ? life : (here?.table.find((p) => p.you)?.life ?? null),
        rounds: g.stats?.turns ? Math.ceil(g.stats.turns / players) : null,
        seconds: g.seconds || null,
        stats: g.stats && wagerStats(g.stats), advanced: g.advanced,
      },
    };
  });
  const known = new Set(drive.map((g) => g.id));
  for (const m of history) {
    if (known.has(m.id)) continue;
    const players = Math.max(2, m.players);
    out.push({
      at: m.at,
      game: {
        won: m.outcome === 'win', draw: m.outcome === 'draw', sameDeck: ofDeck(m), players, life: m.table.find((p) => p.you)?.life ?? null,
        rounds: m.stats.turns ? Math.ceil(m.stats.turns / players) : null, seconds: m.seconds || null, stats: wagerStats(m.stats),
      },
    });
  }
  return out.sort((a, b) => a.at - b.at).map((g) => g.game);
}

function deckOf(index: Cards, { name, cards, commanders }: ScoutedDeck): Scout['deck'] {
  return scoutDeck(name, cards.map((ref) => {
    const c = index.findCard(ref);
    return c && { typeLine: c.typeLine, text: c.text ?? '', cmc: c.cmc, manaCost: c.manaCost, colors: c.colors };
  }), commanders.length, manaValue);
}

function tell(): void {
  if (!send || !supported || !mine) return;
  if (!manaValue) return void costs().then(tell, () => {});
  const { index, deck } = mine;
  const key = JSON.stringify([deck.name, deck.id, deck.cards, deck.commanders, lastGame(), kept?.at, kept?.games.length]);
  if (key === told) return;
  // Through the same check as any other player's, so that what is sent is what would be taken.
  const scout = normalizeScout({ deck: deckOf(index, deck), form: scoutForm(playedGames(deck, kept?.games ?? [], profile().matches)) });
  if (send({ t: 'bookie', op: 'scout', scout })) told = key;
}

/** Reads the player's own games from Drive, once for each game played. Without them the odds lean on the history here. */
function readDrive(): void {
  const player = isDesktopApp() ? myPlayerId() : undefined;
  const at = lastGame();
  if (!player || reading || kept?.at === at) return;
  reading = true;
  void import('../desktop/statsUpload.js')
    .then((m) => m.readStats(player))
    .then((games) => {
      kept = { games: games.filter(isDriveGame), at };
      tell();
    })
    .catch(() => {})
    .finally(() => void (reading = false));
}

/** The player's deck, each time the waiting room is drawn. */
export function scoutMyDeck(index: Cards, deck: ScoutedDeck | null): void {
  mine = deck && { index, deck };
  tell();
}

/** The host has given the computer player in `seat` a deck. */
export function scoutBotDeck(index: Cards, seat: number, cards: readonly CardRef[], commanders: readonly CardRef[]): void {
  if (!send || !supported) return;
  if (!manaValue) return void costs().then(() => scoutBotDeck(index, seat, cards, commanders), () => {});
  const name = commanders.map((c) => c.name).join(' & ') || 'The computer’s deck';
  send({ t: 'bookie', op: 'scout', seat, scout: normalizeScout({ deck: deckOf(index, { name, cards, commanders }) }) });
}

onServerMessage((message, sender) => {
  if (message.t === 'seat') {
    told = '';
    supported = false;
    send = sender;
  } else if (message.t === 'room') {
    send = sender;
    if (message.betting === undefined || supported) return;
    supported = true;
    tell();
    readDrive();
  }
});
onProfile(tell);
