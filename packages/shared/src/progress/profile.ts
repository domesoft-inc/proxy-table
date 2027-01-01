// The whole of what is saved for one player, and everything a player may ask to have done to it.
// Pure: the player's own app keeps the profile and applies these to it.
import { CARD_KINDS, CATEGORY_IDS, CHESTS, chestId, SLOTS, TIERS, WHEEL_KINDS, isCardKind, isWheelKind, itemEntry, rollChest, type LookKind, type Category, type Look, type WheelKind } from './catalog.js';
import { DUEL_PAYS, type Level } from '../battleship.js';
import { deal, handOf, handPays, hit, stand, type Hand, type Outcome } from './blackjack.js';
import { BETS, CASINO_GAMES, payout, spinReels, tally, type CasinoStats, type Spin } from './casino.js';
import { dropBall, type Drop } from './plinko.js';
import { NOUGHTS_PAYS, type NoughtsFoe } from '../noughts.js';
import { mineSize } from './mines.js';
import { MOST_PARLAY_TIMES, MOST_TIMES, PARLAY, PARLAY_LEGS, WAGERS_OPEN, chance, legOf, quoteParlay, timesFor, wagerPays, wagerXp, won as wagerWon, type GameFacts, type Leg, type OddsAsk, type Pick as WagerPick, type TableAsk, type Wager } from './wagers.js';
import { marketOf } from './markets.js';
import { MOST_MARBLES, marbleBet, marbleLength, marblePays, type MarbleLength, type MarbleRace } from './marbles.js';
import { CARDS_KEPT, cardOf, cardsFor, cellsFor, dropCard, prizeOf, SCRATCH_TIERS, type Prize, type ScratchCard } from './scratch.js';
import { FEATURED_ODDS, featuredEnds, featuredItem } from './featured.js';
import { WHEEL_BETS, WHEEL_PRIZES, guessHiLo, hiloOf, startHiLo, turnWheel, type Guess, type HiLo } from './games.js';
import { normalizeMatches, type MatchRecord } from './history.js';
import { isPlayerId } from './people.js';
import { templateOf, type Challenge, type DeckProfile } from './challenges.js';
import { isUnknownItem, putBack, setAside, type Kept } from './kept.js';
import { boardSize } from './challenges.js';
import { UNLOCKS, hasCasino, REFRESHES, capBoard, freshProgress, nameDrafts, pickDraft, refreshChallenge, takeChest, type Progress , grantXp } from './state.js';

/** The form of the saved profile. Files from before there was one have none, and are read the same way. */
export const PROFILE_VERSION = 1;

export interface Profile extends Progress {
  version: number;
  /** Tells this player from others whatever they are called: made when first needed, never shown. */
  id?: string;
  /** Players the owner has said are the same person, on the Record tab (people.ts). Absent when none. */
  same?: Record<string, string>;
  /** Pizza Rolls. */
  rolls: number;
  owned: string[];
  equipped: Partial<Record<Category, string[]>>;
  /** Copies of a card item beyond the first. */
  copies: Record<string, number>;
  /** What each card wears, by card name: the same in every deck. */
  worn: Record<string, Look>;
  /** Each wheel's key, and the key of each position ('' for none). */
  keys: Record<WheelKind, WheelKeys>;
  /** The last games paid into this profile, so one is never paid twice. */
  paidGames: string[];
  /** The finished games, oldest first. */
  matches: MatchRecord[];
  /** Games with a computer player in them, kept apart: they count for a deck's record and nothing else. */
  botMatches: MatchRecord[];
  /** What has been played in the casino; absent before the first play. */
  casinoStats?: CasinoStats;
  /** The blackjack hand being played, or the last one. */
  blackjack?: Hand;
  /** The wager down on a game of Battleship or air hockey with a friend. */
  duelStake?: { round: string; bet: number; over: boolean };
  /** The stake down at a table with friends. */
  tableStake?: { round: string; bet: number; over: boolean };
  /** Scratch cards dropped by games and not yet scratched, oldest first; absent when none ever were. */
  scratchCards?: ScratchCard[];
  /** The run of higher or lower being played, or the last one. */
  hilo?: HiLo;
  /** Bets on a game of Magic not yet settled; absent when there are none. */
  wagers?: Wager[];
  /** The number of the last wager placed, so that none is ever used twice. */
  wagerNo?: number;
  /** The XP the bets on a room's game have given, which has a limit. */
  wagerXp?: { room: string; xp: number };
  /** When the featured item last won was due to give way. */
  featuredWon?: number;
  /** The marble race being run, or the last one. */
  marbleRace?: MarbleRace;
  /** What was saved that this version does not know; absent when there is nothing. */
  kept?: Kept;
}

export interface WheelKeys {
  open: string;
  slots: string[];
}

export const PAID_GAMES_KEPT = 50;

const freshKeys = (): Profile['keys'] => ({
  emote: { open: 'v', slots: Array<string>(SLOTS.emote).fill('') },
  sound: { open: 'c', slots: Array<string>(SLOTS.sound).fill('') },
});

export const freshProfile = (): Profile => ({
  version: PROFILE_VERSION,
  ...freshProgress(),
  rolls: 0,
  owned: [],
  equipped: {},
  paidGames: [],
  matches: [],
  botMatches: [],
  copies: {},
  worn: {},
  keys: freshKeys(),
});

export const ownsItem = (p: Profile, id: string): boolean => p.owned.includes(id);

/** How many of this the player has: one for anything owned, more for repeats of a card item. */
export const copiesOf = (p: Profile, id: string): number => (ownsItem(p, id) ? 1 + (Object.hasOwn(p.copies, id) ? p.copies[id]! : 0) : 0);

const addCopy = (p: Profile, id: string): void => void (p.copies[id] = copiesOf(p, id));

/** Hands over an item for nothing, as a chest does. False if there was nothing to add. */
export function grantItem(p: Profile, id: string): boolean {
  const item = itemEntry(id);
  if (!item) return false;
  if (!ownsItem(p, id)) p.owned.push(id);
  else if (isCardKind(item.category)) addCopy(p, id);
  else return false;
  return true;
}

export type Bought = 'bought' | 'owned' | 'chest-only' | 'short' | 'unknown';

export function buyItem(p: Profile, id: string): Bought {
  const item = itemEntry(id);
  if (!item) return 'unknown';
  const owned = ownsItem(p, id);
  if (owned && !isCardKind(item.category)) return 'owned';
  const price = TIERS.find((t) => t.id === item.rarity)!.price;
  if (price === null) return 'chest-only';
  if (p.rolls < price) return 'short';
  p.rolls -= price;
  if (owned) addCopy(p, id);
  else p.owned.push(id);
  return 'bought';
}

/** Equips or takes off. A wheel takes its first empty position, and a full one drops its first. */
export function toggleItem(p: Profile, id: string): boolean {
  const item = itemEntry(id);
  if (!item || isCardKind(item.category) || !ownsItem(p, id)) return false;
  const current = p.equipped[item.category] ?? [];
  let next: string[];
  if (!isWheelKind(item.category)) next = current.includes(id) ? [] : [id];
  else if (current.includes(id)) next = current.map((x) => (x === id ? '' : x));
  else {
    const hole = current.indexOf('');
    if (hole >= 0) next = current.map((x, i) => (i === hole ? id : x));
    else next = [...current, id].slice(-SLOTS[item.category]);
  }
  p.equipped[item.category] = next;
  return true;
}

/** Puts an item at a wheel position (moving it if it was at another); null empties the position. */
export function setSlot(p: Profile, kind: WheelKind, at: number, id: string | null): boolean {
  if (!Number.isInteger(at) || at < 0 || at >= SLOTS[kind]) return false;
  if (id !== null && (itemEntry(id)?.category !== kind || !ownsItem(p, id))) return false;
  const next = Array.from({ length: SLOTS[kind] }, (_, i) => p.equipped[kind]?.[i] ?? '').map((x) => (x === id ? '' : x));
  next[at] = id ?? '';
  p.equipped[kind] = next;
  return true;
}

export const lookOf = (p: Profile, card: string): Look | undefined => (Object.hasOwn(p.worn, card) ? p.worn[card] : undefined);
/** The cards wearing an item. */
export const usersOf = (p: Profile, id: string): string[] => Object.keys(p.worn).filter((card) => Object.values(p.worn[card]!).includes(id));

export type Worn = { ok: true } | { ok: false; on: string[] };

/**
 * Puts an item on a card, or takes that kind off (null). With no free copy nothing changes and the
 * cards that have them are named; asked again with one of them as `from`, the copy moves.
 */
export function wear(p: Profile, card: string, kind: LookKind, id: string | null, from?: string): Worn {
  const look: Look = { ...lookOf(p, card) };
  if (id === null) delete look[kind];
  else {
    if (itemEntry(id)?.category !== kind || !ownsItem(p, id)) return { ok: false, on: [] };
    let on = usersOf(p, id).filter((c) => c !== card);
    if (on.length >= copiesOf(p, id)) {
      if (from === undefined || !on.includes(from)) return { ok: false, on };
      const theirs = { ...p.worn[from]! };
      delete theirs[kind];
      setLook(p, from, theirs);
    }
    look[kind] = id;
  }
  setLook(p, card, look);
  return { ok: true };
}

/** Rebuilt rather than assigned to: a card may be called anything, "__proto__" included. */
function setLook(p: Profile, card: string, look: Look): void {
  const entries = Object.entries(p.worn).filter(([name]) => name !== card);
  if (Object.keys(look).length) entries.push([card, look]);
  p.worn = Object.fromEntries(entries);
}

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const chestIds = (v: unknown): string[] => strings(v).flatMap((id) => chestId(id) ?? []);

function challengeOf(v: unknown): Challenge[] {
  const c = record(v);
  if (typeof c.key !== 'string' || typeof c.template !== 'string') return [];
  const out: Challenge = { key: c.key, template: c.template, progress: count(c.progress) };
  if (typeof c.card === 'string') out.card = c.card;
  if (c.progress2 !== undefined) out.progress2 = count(c.progress2);
  return templateOf(out) ? [out] : [];
}

function deckOf(v: unknown): DeckProfile | null {
  const d = record(v);
  if (typeof d.name !== 'string') return null;
  return { name: d.name, ...(typeof d.id === 'string' && d.id !== '' ? { id: d.id } : {}), cards: strings(d.cards), colors: strings(d.colors) as DeckProfile['colors'], types: record(d.types) as DeckProfile['types'] };
}

/** What a bet was on, as it was saved; null for what this version cannot judge. */
function legSaved(v: unknown): Leg | null {
  const w = record(v);
  if (typeof w.kind !== 'string' || !marketOf(w.kind)) return null;
  return {
    kind: w.kind, seat: count(w.seat), name: typeof w.name === 'string' ? w.name : '', pick: count(w.pick), startingLife: count(w.startingLife), players: count(w.players) || 2,
    ...(w.foe === undefined ? {} : { foe: count(w.foe), foeName: typeof w.foeName === 'string' ? w.foeName : '' }),
  };
}

/** A profile from whatever was stored: a field that is missing or wrong (hand-edited) falls back, alone. */
export function normalizeProfile(raw: unknown): Profile {
  const r = putBack(record(raw));
  const fresh = freshProfile();
  const owned = strings(r.owned);
  const equipped: Profile['equipped'] = {};
  if (r.equipped === undefined) Object.assign(equipped, fresh.equipped);
  else for (const category of CATEGORY_IDS) {
    const worn = record(r.equipped)[category];
    if (worn === undefined || isCardKind(category)) continue;
    const holes = isWheelKind(category);
    // Only what is owned stays on: nobody keeps wearing what they do not have. What this version
    // does not know leaves its position on a wheel empty, so the others stay where they are.
    equipped[category] = strings(worn).map((id) => (holes && isUnknownItem(owned, id) ? '' : id)).filter((id) => (holes && id === '') || (itemEntry(id)?.category === category && owned.includes(id))).slice(-SLOTS[category]);
  }
  const refresh = record(r.refresh);
  // Each offer with the id saved at its position, so that one dropped here takes its id with it.
  const savedIds = Array.isArray(r.draftIds) ? (r.draftIds as unknown[]) : [];
  const offers = (Array.isArray(r.drafts) ? r.drafts : []).map((d, at) => ({ chests: chestIds(d), id: savedIds[at] })).filter((o) => o.chests.length > 0);
  const challenges = Array.isArray(r.board) ? r.board.flatMap(challengeOf) : [];
  const out: Profile = {
    version: Math.max(PROFILE_VERSION, count(r.version)),
    level: count(r.level),
    xp: count(r.xp),
    streak: count(r.streak),
    games: count(r.games),
    chests: chestIds(r.chests),
    drafts: offers.map((o) => o.chests),
    board: challenges.slice(0, boardSize(count(r.level))),
    refresh: { left: refresh.left === undefined ? REFRESHES : Math.min(REFRESHES, count(refresh.left)), since: typeof refresh.since === 'number' ? refresh.since : null },
    deck: deckOf(r.deck),
    rolls: count(r.rolls),
    owned,
    equipped,
    paidGames: strings(r.paidGames).slice(-PAID_GAMES_KEPT),
    matches: normalizeMatches(r.matches),
    botMatches: normalizeMatches(r.botMatches),
    copies: {},
    worn: {},
    keys: keysOf(r.keys),
  };
  if (isPlayerId(r.id)) out.id = r.id;
  const run = hiloOf(r.hilo);
  if (run) out.hilo = run;
  if (Array.isArray(r.scratchCards)) out.scratchCards = r.scratchCards.flatMap((c) => cardOf(c) ?? []).slice(-CARDS_KEPT);
  for (const game of CASINO_GAMES) {
    const saved = record(r.casinoStats)[game];
    if (saved === undefined) continue;
    const s = record(saved);
    out.casinoStats = { ...out.casinoStats, [game]: { plays: count(s.plays), spent: count(s.spent), gained: count(s.gained), ...(count(s.money) ? { money: count(s.money) } : {}), ...(count(s.items) ? { items: count(s.items) } : {}) } };
  }
  const wagers = (Array.isArray(r.wagers) ? r.wagers : []).flatMap((raw): Wager[] => {
    const w = record(raw);
    const legs = w.kind === PARLAY && Array.isArray(w.legs) ? w.legs.map(legSaved) : null;
    if (legs && (legs.length < 2 || legs.length > PARLAY_LEGS || legs.includes(null))) return [];
    const own = legs ? { kind: PARLAY, seat: 0, name: '', pick: 0, startingLife: count(w.startingLife), players: count(w.players) } : legSaved(w);
    if (!own || typeof w.room !== 'string' || typeof w.times !== 'number' || !(w.times >= 1.01 && w.times <= (legs ? MOST_PARLAY_TIMES : MOST_TIMES))) return [];
    return [{ id: count(w.id), room: w.room, ...own, amount: count(w.amount), times: w.times, ...(count(w.locked) ? { locked: count(w.locked) } : {}), ...(legs ? { legs: legs as Leg[] } : {}) }];
  });
  if (wagers.length) out.wagers = wagers.slice(0, WAGERS_OPEN);
  if (count(r.wagerNo)) out.wagerNo = count(r.wagerNo);
  const betXp = record(r.wagerXp);
  if (typeof betXp.room === 'string') out.wagerXp = { room: betXp.room, xp: count(betXp.xp) };
  if (count(r.featuredWon)) out.featuredWon = count(r.featuredWon);
  const unlocked = UNLOCKS.flatMap((u) => (Array.isArray(r.unlocked) && r.unlocked.includes(u.id) ? [u.id] : []));
  if (unlocked.length) out.unlocked = unlocked;
  const marbles = record(r.marbleRace);
  const length = marbleLength(marbles.length);
  if (length && count(marbles.marbles) >= 2) out.marbleRace = { bet: count(marbles.bet), marbles: count(marbles.marbles), length: length.id, over: marbles.over === true };
  const hand = handOf(r.blackjack);
  if (hand) out.blackjack = hand;
  const duel = record(r.duelStake);
  if (typeof duel.round === 'string' && Number.isSafeInteger(duel.bet) && (duel.bet as number) > 0) {
    out.duelStake = { round: duel.round, bet: duel.bet as number, over: duel.over === true };
  }
  const stake = record(r.tableStake);
  if (typeof stake.round === 'string' && Number.isSafeInteger(stake.bet) && (stake.bet as number) > 0) {
    out.tableStake = { round: stake.round, bet: stake.bet as number, over: stake.over === true };
  }
  const same = Object.entries(record(r.same)).filter((e): e is [string, string] => typeof e[1] === 'string');
  if (same.length) out.same = Object.fromEntries(same);
  for (const [id, extra] of Object.entries(record(r.copies))) {
    const item = itemEntry(id);
    if (item && isCardKind(item.category) && ownsItem(out, id) && count(extra) > 0) out.copies[id] = count(extra);
  }
  // Card by card, so that what is beyond the copies owned (a hand edit) is left off.
  for (const [card, look] of Object.entries(record(r.worn))) {
    for (const kind of CARD_KINDS) {
      const id = record(look)[kind];
      if (typeof id === 'string') wear(out, card, kind, id);
    }
  }
  // One saved without an id (by the versions before there were any) is named by its position: the
  // same in every open copy that reads the file.
  nameDrafts(out, undefined, offers.map((o) => o.id));
  capBoard(out);
  // A challenge the board has no place for (one that was kept aside, and is known again) waits there.
  const kept = setAside(r, owned, { draftIds: [], ...out }, challenges.slice(boardSize(out.level)));
  if (kept) out.kept = kept;
  return out;
}

const keyOf = (v: unknown): string => (typeof v === 'string' && v.length === 1 ? v.toLowerCase() : '');

function keysOf(raw: unknown): Profile['keys'] {
  const out = freshKeys();
  for (const kind of WHEEL_KINDS) {
    const saved = record(record(raw)[kind]);
    out[kind].open = keyOf(saved.open) || out[kind].open;
    if (Array.isArray(saved.slots)) out[kind].slots = out[kind].slots.map((_, i) => keyOf((saved.slots as unknown[])[i]));
  }
  return out;
}

export type ProfileAction =
  | { k: 'buy'; item: string }
  | { k: 'equip'; item: string }
  | { k: 'wear'; card: string; kind: LookKind; item: string | null; from?: string }
  | { k: 'slot'; kind: WheelKind; at: number; item: string | null }
  | { k: 'key'; kind: WheelKind; at: number | 'open'; key: string }
  | { k: 'openChest'; chest: string }
  | { k: 'pickDraft'; index: number; chest: string }
  | { k: 'refresh'; key: string }
  | { k: 'merge'; from: string; into: string }
  | { k: 'unmerge'; from: string[] }
  | { k: 'spin'; bet: number }
  | { k: 'deal'; bet: number }
  /** `hand` and `cards`: which hand and how far into it, so that a move is never made twice. */
  | { k: 'bj'; move: 'hit' | 'stand' | 'double'; hand: number; cards: number }
  /** The stake for a hand with friends: `bet` is the whole of it, so doubling takes only the rest. */
  | { k: 'bjTable'; round: string; bet: number }
  | { k: 'bjTableEnd'; round: string; outcome: Outcome }
  | { k: 'duelStake'; round: string; bet: number }
  /** `back`: the game never finished, so the wager is returned. */
  | { k: 'duelEnd'; round: string; outcome: 'win' | 'lose' | 'back' }
  /** The computer was beaten at Battleship or air hockey. */
  | { k: 'duelBot'; level: Level }
  | { k: 'plinko'; bet: number }
  | { k: 'scratch'; card: string }
  | { k: 'mines'; size: string; won: boolean }
  | { k: 'ttt'; beat: NoughtsFoe }
  | ({ k: 'wagerPlace'; room: string; amount: number } & OddsAsk)
  /** Several picks that must all come in, for one stake. */
  | { k: 'parlayPlace'; room: string; amount: number; picks: WagerPick[]; table: TableAsk }
  | { k: 'wagerCancel'; id: number }
  /** The game has started: its bets can no longer be taken back. */
  | { k: 'wagerLock'; room: string }
  /** `final`: nothing more will be learned, so a bet nobody can judge gets its stake back. */
  | { k: 'wagerSettle'; room: string; facts: GameFacts; final: boolean }
  /**
   * Back in a waiting room. A locked bet belongs to a game that was walked away from, and is lost;
   * an open bet on another room's game is given back.
   */
  | { k: 'wagerSweep'; room: string }
  | { k: 'marbleStart'; bet: number; marbles: number; length: MarbleLength }
  | { k: 'marbleEnd'; race: number; won: boolean }
  | { k: 'hilodeal'; bet: number }
  /** `run` and `step`: which run and how far into it, as for blackjack. */
  | { k: 'hilo'; move: Guess | 'cash'; run: number; step: number }
  | { k: 'wheel'; bet: number };

export interface ActionResult {
  ok: boolean;
  /** Why not, in words for the player. */
  reason?: string;
  bought?: Bought;
  /** The cards that have every copy, when one could be moved. */
  on?: string[];
  /** What came out of a chest. */
  pull?: { item: string; duplicate: boolean };
  /** How the slot machine came out. */
  spin?: Spin;
  drop?: Drop;
  /** What a scratch card showed and gave. */
  scratched?: { cells: string[]; prize: Prize; win: number; item?: string };
  /** The place the Wheel of Fortune stopped at (an index of WHEEL_PRIZES). */
  wheel?: number;
  /** The featured item, when the spin won it. */
  featured?: string;
}

const no = (reason: string): ActionResult => ({ ok: false, reason });

function spin(p: Profile, bet: number, random: () => number): ActionResult {
  const refused = stake(p, bet);
  if (refused) return refused;
  const reels = spinReels(random);
  const win = payout(reels, bet);
  p.rolls += win;
  tally(p, 'slots', 1, bet, win);
  return { ok: true, spin: { reels, stake: bet, win } };
}

function dealHand(p: Profile, bet: number, random: () => number): ActionResult {
  if (p.blackjack && !p.blackjack.outcome) return no('Finish the hand first.');
  // Any whole number of Pizza Rolls, up to all of them.
  if (!Number.isSafeInteger(bet) || bet < 1) return no('That is not a bet.');
  if (p.rolls < bet) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= bet;
  p.blackjack = deal(bet, random);
  p.rolls += p.blackjack.paid ?? 0;
  tally(p, 'blackjack', 1, bet, p.blackjack.paid ?? 0);
  return { ok: true };
}

function tableStake(p: Profile, { round, bet }: Extract<ProfileAction, { k: 'bjTable' }>): ActionResult {
  const had = p.tableStake?.round === round ? p.tableStake : undefined;
  if (had?.over) return no('That hand is over.');
  if (!Number.isSafeInteger(bet) || bet <= (had?.bet ?? 0)) return no('That is not a bet.');
  const more = bet - (had?.bet ?? 0);
  if (p.rolls < more) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= more;
  p.tableStake = { round, bet, over: false };
  tally(p, 'blackjack', had ? 0 : 1, more, 0);
  return { ok: true };
}

function tableEnd(p: Profile, { round, outcome }: Extract<ProfileAction, { k: 'bjTableEnd' }>): ActionResult {
  const had = p.tableStake;
  if (!had || had.over || had.round !== round) return no('That hand is over.');
  const paid = handPays(outcome, had.bet);
  if (!Number.isSafeInteger(paid)) return no('That is not an outcome.');
  p.tableStake = { ...had, over: true };
  p.rolls += paid;
  tally(p, 'blackjack', 0, 0, paid);
  return { ok: true };
}

function duelStake(p: Profile, { round, bet }: Extract<ProfileAction, { k: 'duelStake' }>): ActionResult {
  if (p.duelStake?.round === round) return no('That wager is down already.');
  // Writing over an open one would lose it for good.
  if (p.duelStake && !p.duelStake.over) return no('Another wager is still open.');
  if (!Number.isSafeInteger(bet) || bet < 1) return no('That is not a bet.');
  if (p.rolls < bet) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= bet;
  p.duelStake = { round, bet, over: false };
  return { ok: true };
}

function duelEnd(p: Profile, { round, outcome }: Extract<ProfileAction, { k: 'duelEnd' }>): ActionResult {
  const had = p.duelStake;
  if (!had || had.over || had.round !== round) return no('That game is over.');
  p.duelStake = { ...had, over: true };
  p.rolls += outcome === 'win' ? had.bet * 2 : outcome === 'back' ? had.bet : 0;
  return { ok: true };
}

function duelBot(p: Profile, level: Level): ActionResult {
  if (!Object.hasOwn(DUEL_PAYS, level)) return no('That is not an opponent.');
  p.rolls += DUEL_PAYS[level];
  return { ok: true };
}

function playHand(p: Profile, action: Extract<ProfileAction, { k: 'bj' }>): ActionResult {
  const now = p.blackjack;
  if (!now || now.outcome || action.hand !== (p.casinoStats?.blackjack?.plays ?? 0) || action.cards !== now.player.length) return no('That hand has moved on.');
  // A copy, so that what was handed out before is not changed under whoever holds it.
  const hand: Hand = { ...now, player: [...now.player], dealer: [...now.dealer], deck: [...now.deck] };
  let extra = 0;
  if (action.move === 'double') {
    if (hand.player.length !== 2) return no('You can only double on your first two cards.');
    if (p.rolls < hand.bet) return no('Not enough Pizza Rolls to double.');
    extra = hand.bet;
    p.rolls -= extra;
    hand.bet *= 2;
    hit(hand);
    if (!hand.outcome) stand(hand);
  } else if (action.move === 'hit') hit(hand);
  else stand(hand);
  p.blackjack = hand;
  p.rolls += hand.paid ?? 0;
  tally(p, 'blackjack', 0, extra, hand.paid ?? 0);
  return { ok: true };
}

/** Takes a bet, or says why it cannot be made. */
function stake(p: Profile, bet: number): ActionResult | null {
  if (!(BETS as readonly number[]).includes(bet)) return no('That is not a bet.');
  if (p.rolls < bet) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= bet;
  return null;
}

function plinko(p: Profile, bet: number, random: () => number): ActionResult {
  const refused = stake(p, bet);
  if (refused) return refused;
  const drop = dropBall(bet, random);
  p.rolls += drop.win;
  tally(p, 'plinko', 1, bet, drop.win);
  return { ok: true, drop };
}

/** The cards a finished game drops, by how it was played. `id` names the game, so none is told twice. */
export function dropCards(p: Profile, id: string, score: number, won: boolean, random: () => number): number {
  // None before the casino opens. `p` is already paid, so the game that reaches that level drops its cards.
  const count = hasCasino(p) ? cardsFor(score, won) : 0;
  const cards = Array.from({ length: count }, (_, i) => dropCard(`${id}-${i}`, random));
  p.scratchCards = [...(p.scratchCards ?? []), ...cards].slice(-CARDS_KEPT);
  return count;
}

const ABANDONED_MS = 24 * 60 * 60 * 1000;

function wagerPlace(p: Profile, action: Extract<ProfileAction, { k: 'wagerPlace' }>): ActionResult {
  const odd = chance(action, p.matches);
  if (!odd) return no('That wager cannot be made.');
  return wagerStake(p, action.room, action.amount, { ...legOf(action, action), times: timesFor(odd) });
}

function parlayPlace(p: Profile, { room, amount, picks, table }: Extract<ProfileAction, { k: 'parlayPlace' }>): ActionResult {
  const odds = quoteParlay(picks, table, p.matches);
  if (odds.reason) return no(odds.reason);
  const legs = picks.map((pick) => legOf(pick, table));
  return wagerStake(p, room, amount, { kind: PARLAY, seat: 0, name: '', pick: 0, startingLife: table.startingLife, players: table.names.length, times: odds.times, legs });
}

/** Takes the stake of a bet whose odds are known. */
function wagerStake(p: Profile, room: string, amount: number, bet: Omit<Wager, 'id' | 'room' | 'amount'>): ActionResult {
  const open = p.wagers ?? [];
  if (open.some((w) => w.room === room && w.locked)) return no('The game has started: betting is closed.');
  if (open.length >= WAGERS_OPEN) return no('That is as many wagers as can be open at once.');
  // Any whole number of Pizza Rolls, up to all of them.
  if (!Number.isInteger(amount) || amount < 1) return no('That is not a bet.');
  if (p.rolls < amount) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= amount;
  const id = Math.max(p.wagerNo ?? 0, ...open.map((w) => w.id)) + 1;
  p.wagerNo = id;
  p.wagers = [...open, { id, room, amount, ...bet }];
  return { ok: true };
}

/** Closes each wager `back` names a figure for, paying that. */
function wagerEnd(p: Profile, back: (wager: Wager) => number | null): ActionResult {
  const left: Wager[] = [];
  for (const wager of p.wagers ?? []) {
    const pay = back(wager);
    if (pay === null) left.push(wager);
    else p.rolls += pay;
  }
  if (left.length) p.wagers = left;
  else delete p.wagers;
  return { ok: true };
}

/** A race begins: the stake is taken here, so leaving part way loses it. */
function marbleStart(p: Profile, { bet, marbles, length }: Extract<ProfileAction, { k: 'marbleStart' }>): ActionResult {
  if (!marbleLength(length) || !Number.isInteger(marbles) || marbles < 2 || marbles > MOST_MARBLES) return no('That is not a race.');
  if (!marbleBet(bet, marbles)) return no('That is not a bet.');
  if (p.rolls < bet) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= bet;
  p.marbleRace = { bet, marbles, length, over: false };
  tally(p, 'marbles', 1, bet, 0);
  return { ok: true };
}

function marbleEnd(p: Profile, action: Extract<ProfileAction, { k: 'marbleEnd' }>): ActionResult {
  const race = p.marbleRace;
  if (!race || race.over || action.race !== (p.casinoStats?.marbles?.plays ?? 0)) return no('That race is over.');
  p.marbleRace = { ...race, over: true };
  if (!action.won) return { ok: true };
  const win = marblePays(race.bet, race.marbles, race.length);
  p.rolls += win;
  tally(p, 'marbles', 0, 0, win);
  return { ok: true };
}

/** A game of Minesweeper, over. */
function mines(p: Profile, size: string, won: boolean): ActionResult {
  const played = mineSize(size);
  if (!played) return no('That is not a field size.');
  const pay = won ? played.pays : 0;
  p.rolls += pay;
  tally(p, 'mines', 1, 0, pay, { money: won ? 1 : 0 });
  return { ok: true };
}

function scratch(p: Profile, id: string, random: () => number): ActionResult {
  const card = p.scratchCards?.find((c) => c.id === id);
  if (!card) return no('That card has been scratched.');
  p.scratchCards = p.scratchCards!.filter((c) => c !== card);
  let prize = prizeOf(card, random);
  let item: string | undefined;
  if (prize === 'item') {
    const chest = CHESTS.find((c) => c.theme === card.theme)!;
    const found = rollChest(chest, (owned) => ownsItem(p, owned), random);
    // Nothing new to give: rolls instead.
    if (grantItem(p, found.id)) item = found.id;
    else prize = 'money';
  }
  const win = prize === 'money' ? SCRATCH_TIERS[card.tier]!.rolls : 0;
  p.rolls += win;
  tally(p, 'scratch', 1, 0, win, { money: prize === 'money' ? 1 : 0, items: prize === 'item' ? 1 : 0 });
  return { ok: true, scratched: { cells: cellsFor(card, prize, random), prize, win, ...(item ? { item } : {}) } };
}

function dealHiLo(p: Profile, bet: number, random: () => number): ActionResult {
  if (p.hilo && !p.hilo.outcome) return no('Finish the run first.');
  const refused = stake(p, bet);
  if (refused) return refused;
  p.hilo = startHiLo(bet, random);
  tally(p, 'hilo', 1, bet, 0);
  return { ok: true };
}

function playHiLo(p: Profile, action: Extract<ProfileAction, { k: 'hilo' }>, random: () => number): ActionResult {
  const run = p.hilo;
  if (!run || run.outcome || action.run !== (p.casinoStats?.hilo?.plays ?? 0) || action.step !== run.step) return no('That run has moved on.');
  if (action.move !== 'cash') {
    p.hilo = guessHiLo(run, action.move, random);
    return { ok: true };
  }
  if (run.step === 0) return no('Make a guess first.');
  p.hilo = { ...run, outcome: 'cashed' };
  p.rolls += run.pot;
  tally(p, 'hilo', 0, 0, run.pot);
  return { ok: true };
}

/**
 * Whether the featured item of now was already won: it is won once, and the next one is due when its
 * time is up. A later win counts too, or a spin saved late would hand an earlier item over again.
 */
export const wonFeatured = (p: Profile, now: number): boolean => (p.featuredWon ?? 0) >= featuredEnds(now);

/** Whether the featured item can be won: not twice, and only a card item when it is already owned. */
export const canWin = (p: Profile, item: { id: string; category: Category }, now: number): boolean =>
  !wonFeatured(p, now) && (isCardKind(item.category) || !ownsItem(p, item.id));

/** Hands over the featured item of now, and marks it won. */
export function winFeatured(p: Profile, now: number): void {
  grantItem(p, featuredItem(now).id);
  p.featuredWon = featuredEnds(now);
}

function wheel(p: Profile, bet: number, now: number, random: () => number): ActionResult {
  if (!(WHEEL_BETS as readonly number[]).includes(bet)) return no('That is not a bet.');
  if (p.rolls < bet) return no('Not enough Pizza Rolls for that bet.');
  p.rolls -= bet;
  const item = featuredItem(now);
  const lucky = canWin(p, item, now) && random() < 1 / FEATURED_ODDS[item.rarity];
  const at = lucky ? WHEEL_PRIZES.indexOf('featured') : turnWheel(random);
  const prize = WHEEL_PRIZES[at]!;
  const win = typeof prize === 'number' ? bet * prize : 0;
  if (lucky) winFeatured(p, now);
  if (prize === 'chest') p.chests = [...p.chests, 'chest-universal'];
  p.rolls += win;
  tally(p, 'wheel', 1, bet, win, lucky ? { items: 1 } : {});
  return { ok: true, wheel: at, ...(lucky ? { featured: item.id } : {}) };
}

function setSame(p: Profile, entries: [string, string][]): void {
  if (entries.length) p.same = Object.fromEntries(entries);
  else delete p.same;
}

export function applyAction(p: Profile, action: ProfileAction, now: number, random: () => number): ActionResult {
  switch (action.k) {
    case 'buy': {
      const bought = buyItem(p, action.item);
      if (bought === 'bought') return { ok: true, bought };
      const why = { owned: 'You already own that.', 'chest-only': 'That one only comes out of chests.', short: 'Not enough Pizza Rolls.', unknown: 'There is no such item.' };
      return { ok: false, bought, reason: why[bought] };
    }
    case 'equip':
      return toggleItem(p, action.item) ? { ok: true } : no('You do not own that.');
    case 'wear': {
      const put = wear(p, action.card, action.kind, action.item, action.from);
      return put.ok ? { ok: true } : { ok: false, on: put.on, reason: put.on.length ? 'Every copy is on another card.' : 'You do not own that.' };
    }
    case 'slot':
      return setSlot(p, action.kind, action.at, action.item) ? { ok: true } : no('That cannot go there.');
    case 'key': {
      const keys = p.keys[action.kind];
      if (action.at === 'open') keys.open = keyOf(action.key) || keys.open;
      else if (action.at >= 0 && action.at < keys.slots.length) keys.slots[action.at] = keyOf(action.key);
      return { ok: true };
    }
    case 'openChest': {
      const chest = CHESTS.find((c) => c.id === action.chest);
      if (!chest || !takeChest(p, chest.id)) return no('You do not have that chest.');
      const item = rollChest(chest, (id) => ownsItem(p, id), random);
      return { ok: true, pull: { item: item.id, duplicate: !grantItem(p, item.id) } };
    }
    case 'pickDraft':
      return pickDraft(p, action.index, action.chest) ? { ok: true } : no('That chest is not on offer.');
    case 'refresh':
      return refreshChallenge(p, action.key, now, random) ? { ok: true } : no('No refresh left for that.');
    case 'spin':
      return spin(p, action.bet, random);
    case 'deal':
      return dealHand(p, action.bet, random);
    case 'bj':
      return playHand(p, action);
    case 'duelStake':
      return duelStake(p, action);
    case 'duelEnd':
      return duelEnd(p, action);
    case 'duelBot':
      return duelBot(p, action.level);
    case 'bjTable':
      return tableStake(p, action);
    case 'bjTableEnd':
      return tableEnd(p, action);
    case 'plinko':
      return plinko(p, action.bet, random);
    case 'marbleStart':
      return marbleStart(p, action);
    case 'marbleEnd':
      return marbleEnd(p, action);
    case 'wagerPlace':
      return wagerPlace(p, action);
    case 'parlayPlace':
      return parlayPlace(p, action);
    case 'wagerCancel':
      if (p.wagers?.some((w) => w.id === action.id && w.locked)) return no('The game has started: that wager is locked in.');
      return wagerEnd(p, (w) => (w.id === action.id ? w.amount : null));
    case 'wagerLock':
      // Another game begins: its bets have their own limit of XP.
      delete p.wagerXp;
      for (const w of p.wagers ?? []) if (w.room === action.room) w.locked ??= now;
      return { ok: true };
    case 'wagerSweep':
      // This room is back before a game, so its locked bets are lost. A locked bet elsewhere may be
      // another open copy's game still being played, and is only given up after a day.
      return wagerEnd(p, (w) => (w.locked ? (w.room === action.room || now - w.locked > ABANDONED_MS ? 0 : null) : w.room === action.room ? null : w.amount));
    case 'wagerSettle': {
      let paid = 0;
      const ended = wagerEnd(p, (w) => {
        if (w.room !== action.room) return null;
        const came = wagerWon(w, action.facts);
        // What nobody can judge waits for more, and at the last gives the stake back.
        if (came === null) return action.final ? w.amount : null;
        if (!came) return 0;
        paid += wagerPays(w);
        return wagerPays(w);
      });
      // Winning bets teach too, so someone who only watches can still level up.
      const had = p.wagerXp?.room === action.room ? p.wagerXp.xp : 0;
      const xp = wagerXp(paid, had);
      if (xp) p.wagerXp = { room: action.room, xp: had + xp };
      grantXp(p, xp, random);
      return ended;
    }
    case 'ttt':
      if (!Object.hasOwn(NOUGHTS_PAYS, action.beat)) return no('That is not a game.');
      p.rolls += NOUGHTS_PAYS[action.beat];
      return { ok: true };
    case 'mines':
      return mines(p, action.size, action.won);
    case 'scratch':
      return scratch(p, action.card, random);
    case 'hilodeal':
      return dealHiLo(p, action.bet, random);
    case 'hilo':
      return playHiLo(p, action, random);
    case 'wheel':
      return wheel(p, action.bet, now, random);
    case 'merge':
      if (action.from === action.into) return no('That is the same player.');
      setSame(p, [...Object.entries(p.same ?? {}).filter(([from]) => from !== action.into && from !== action.from), [action.from, action.into]]);
      return { ok: true };
    case 'unmerge':
      setSame(p, Object.entries(p.same ?? {}).filter(([from]) => !action.from.includes(from)));
      return { ok: true };
  }
}
