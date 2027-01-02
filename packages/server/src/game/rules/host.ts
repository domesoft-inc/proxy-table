// The rules engine in a room (docs/RULES-ENGINE.md section 6, Stage 3): the card data each seat
// sends, the engine's game once it starts, undo, the away and leave rules, and what each seat is
// sent. The only game information that leaves is viewFor(state, lib, seat) and the events whose
// visibility includes the seat, with the public log lines describeEvent gives.
//
// Card text stays in memory here for the room's lifetime: it is never written anywhere or logged.
import type { CardRef, RulesCard, RulesCardReport, RulesSeatSummary, RulesServerMsg, Look, Print } from '@proxytable/shared';
import { LIMITS, RULES_LIMITS, RULES_PROTOCOL_VERSION, profileOf, satOut, tokenNames, undoLine, wasPlayed, type DeckProfile, type Mvp, type Unearned } from '@proxytable/shared';
import {
  apply,
  defaultAnswer,
  goOn,
  loopUnderWay,
  defKey,
  extendLibrary,
  findDef,
  checkDeck,
  describeEvent,
  eventsFor,
  makeLibrary,
  canSee,
  newGame,
  seedFrom,
  setupEvents,
  takesLate,
  glimpse,
  validateOverrides,
  viewFor, whyNot,
  waitingOn,
  withOneBoard,
  type Action,
  type ApplyResult,
  type CardDef,
  type CardLibrary,
  type DefKey,
  type GameEvent,
  type GameState as EngineState,
  type Glimpse,
  type OverrideFile,
  type Seat,
  type SeatView,
} from '@proxytable/rules';
import { countEvents, countView, finalStats, mvpOf, newCount, placeOf, type Count } from '../../profiles/counter.js';
import { decidedByHand, finalTally, newTally, tallyEvents, tallyView, type Tally } from '../../profiles/tally.js';
import * as v from '../../validate.js';
import { libraryOf } from '../lobby.js';
import type { GameCount, RulesHost, RulesWaiting } from '../rulesApi.js';
import { appendLog, log, name, send } from '../seats.js';
import { player, Refused, type GameState } from '../state.js';
import { cardBytes, deckReport, nameKey, readSeat, rulesCard, type SeatRead } from './cards.js';

/** One seat's card data before the start, and the reading of it. */
interface SeatCards {
  cards: Map<string, RulesCard>;
  /** null: read again when next needed (the cards or the override file changed). */
  read: SeatRead | null;
  /** The compile report on the seat's deck, as it is sent; null without a deck. */
  report: ReportMsg | null;
}

/**
 * A started game. Dropped when the room closes. Whether it is over is the engine state's `result`
 * and nothing else here; what was handed out to whom is the room's (rooms.ts Settlement).
 */
interface Running {
  lib: CardLibrary;
  state: EngineState;
  /** The state before the last action, for its seat to undo (one step, as the manual table). */
  undo: { seat: Seat; state: EngineState; counts: Count[]; tally: Tally; beforeCast?: Counted; /** The loop a fix broke off: undoing the fix goes on with it. */ loop?: NonNullable<Running['loop']> } | null;
  /** A loop being agreed on or played: the table before it was proposed, which its player's undo goes back to. null: hidden cards were shown since. */
  loop?: { undo: Running['undo'] };
  /** The versions before this one, newest last, for a "pass until" pressed on one of them: at most PAST_KEPT. */
  past: Glimpse[];
  /** What each seat has done, to tell its player at the end. */
  counts: Count[];
  /** The advanced statistics of the whole table. */
  tally: Tally;
  /** The printings of the cards brought in from outside the game, by physical card: the deck may hold another of that name. */
  brought: Map<string, Print>;
  /** The printing each seat chose for its tokens. */
  tokens: readonly (readonly CardRef[])[];
  /**
   * The counts as they were when the cast now being paid for began, for a cancel to put back.
   * Present only while the state has a cast in progress (CR 601.2), so it is never an earlier cast's.
   */
  beforeCast?: Counted;
}

type Counted = Pick<Running, 'counts' | 'tally'>;
const counted = ({ counts, tally }: Counted): Counted => structuredClone({ counts, tally });

type ViewMsg = Extract<RulesServerMsg<SeatView>, { t: 'rulesView' }>;
type ReportMsg = Extract<RulesServerMsg, { t: 'rulesReport' }>;

/** "Beast Token " and "Beast" are one name: card files tell tokens apart by such endings. */
const tokenBase = (name: string): string => name.trim().replace(/ token$/i, '').trim().toLowerCase();

/** The owner's chosen art for a token: the entry it was made from, else one of its name. */
export function tokenPrint(chosen: readonly CardRef[], def: { name: string; entry?: string } | undefined, id: string): CardRef | undefined {
  if (!def) return undefined;
  const exact = def.entry ?? def.name;
  let found = chosen.filter((c) => c.name === exact);
  if (found.length === 0) {
    // By the looser name: one entry is taken, so that two entries' printings are not one pool.
    const near = chosen.find((c) => tokenBase(c.name) === tokenBase(def.name));
    found = near ? chosen.filter((c) => c.name === near.name) : [];
  }
  // Several printings sent for one name is a choice of random art: the token's id picks, so that
  // each token keeps its own from view to view.
  let pick = 0;
  for (const ch of id) pick = (pick * 31 + ch.charCodeAt(0)) >>> 0;
  return found[pick % found.length];
}

/** The best card of a game with the printing its player brought it as. A token is no card of the deck. */
export function printedMvp(mvp: Mvp | null, deck: { cards: CardRef[]; commanders: CardRef[] } | null | undefined): Mvp | null {
  if (!mvp || mvp.token || !deck) return mvp;
  const print = [...deck.commanders, ...deck.cards].find((c) => c.name === mvp.name);
  return print ? { ...mvp, set: print.set, num: print.num } : mvp;
}

/** Defaults the timers may give in a row with nobody acting; then they wait for a player. */
const MAX_AUTOMATIC_IN_A_ROW = 200;
const MAX_REPORTED_PROBLEMS = 20;
/** How many versions back a press may come from: far more than go by while a message is on its way. */
const PAST_KEPT = 32;

const emptySeat = (): SeatCards => ({ cards: new Map(), read: null, report: null });

export class RulesRoom implements RulesHost {
  private seats: SeatCards[] = [];
  private overrideFile: OverrideFile | null = null;
  private game: Running | null = null;
  private spectatorOut: RulesServerMsg[] = [];
  private automaticInARow = 0;
  /** Views of the current state, by viewer (-1 for a spectator), built at most once per state. */
  private views = new Map<number, ViewMsg>();
  private viewsOf: EngineState | null = null;
  private printed: { byCard: Map<string, Print>; byDef: Map<DefKey, Print>; only: Map<DefKey, Print> } | null = null;

  constructor(
    private readonly g: GameState,
    /** The clock, for how long turns took. */
    private readonly now: () => number = Date.now,
  ) {}

  // ---- lobby -----------------------------------------------------------------------------------

  private seat(seat: number): SeatCards {
    let s = this.seats[seat];
    if (!s) {
      s = emptySeat();
      this.seats[seat] = s;
    }
    return s;
  }

  cards(seat: number, m: Record<string, unknown>): void {
    if (this.g.table.started) throw new Refused('Card data can only be sent before the game starts.');
    if (!Array.isArray(m.cards) || (m.reset !== undefined && typeof m.reset !== 'boolean')) throw new Refused('Malformed card data.');
    const parsed: RulesCard[] = [];
    for (const [i, raw] of m.cards.entries()) {
      const card = rulesCard(raw);
      if (!card) throw new Refused('Card data entry ' + (i + 1) + ' is malformed.');
      parsed.push(card);
    }
    const s = this.seat(seat);
    const next = m.reset === true ? new Map<string, RulesCard>() : new Map(s.cards);
    for (const card of parsed) next.set(nameKey(card.name), card);
    if (next.size > RULES_LIMITS.maxCardsPerSeat || cardBytes(next.values()) > RULES_LIMITS.maxCardBytesPerSeat) {
      throw new Refused('Too much card data: at most ' + RULES_LIMITS.maxCardsPerSeat + ' cards and ' + RULES_LIMITS.maxCardBytesPerSeat / 1024 + ' KiB per player.');
    }
    s.cards = next;
    s.read = null;
    const p = player(this.g, seat);
    if (m.reset === true && p.deck) {
      // New card data starts over: the deck is chosen again once its cards are there.
      p.deck = null;
      s.report = null;
    } else if (p.deck) {
      this.deckChanged(seat);
    }
  }

  private readOf(seat: number): SeatRead {
    const s = this.seat(seat);
    s.read ??= readSeat(seat, s.cards, this.overrideFile);
    return s.read;
  }

  checkDeck(seat: number, m: Record<string, unknown>): void {
    if (this.g.table.started) return; // the lobby's own check refuses it
    const cards = v.cardRefs(m.cards, LIMITS.maxDeckSize);
    const commanders = v.cardRefs(m.commanders, LIMITS.maxCommanders);
    if (!cards || !commanders) return;
    const read = this.readOf(seat);
    const missing = [...new Set([...commanders, ...cards].filter((r) => !read.defs.has(defKey(seat, r.name))).map((r) => r.name.trim()))];
    if (missing.length > 0) {
      throw new Refused('No card data for ' + missing.length + ' card' + (missing.length === 1 ? '' : 's') + ' of this deck (' + missing.slice(0, 3).join(', ') + (missing.length > 3 ? ', ...' : '') + '). Send its cards first.');
    }
  }

  deckChanged(seat: number): void {
    const deck = player(this.g, seat).deck;
    if (!deck) {
      this.seat(seat).report = null;
      return;
    }
    const cards: RulesCardReport[] = deckReport(seat, this.readOf(seat), deck);
    const count = (r: string): number => cards.filter((c) => !c.token && c.reading === r).length;
    // Deck-building warnings (CR 903.5). They are shown, never enforced: the players stay in charge.
    const key = (r: CardRef): DefKey => defKey(seat, r.name);
    const warnings = checkDeck(makeLibrary([...this.readOf(seat).defs.values()]), { commanders: deck.commanders.map(key), cards: libraryOf(deck).map(key) });
    this.seat(seat).report = { t: 'rulesReport', cards, full: count('full'), partly: count('partly'), none: count('none'), warnings };
  }

  overrides(seat: number, m: Record<string, unknown>): void {
    const answer = (ok: boolean, messages: string[]): void => send(this.g, seat, { t: 'rulesOverridesResult', ok, messages: messages.slice(0, MAX_REPORTED_PROBLEMS) });
    if (seat !== 0) return answer(false, ['Only the host (the first seat) can set the card-reading file.']);
    if (this.g.table.started) return answer(false, ['The card-reading file can only be set before the game starts.']);
    if (!Object.hasOwn(m, 'file')) return answer(false, ['Malformed message: file is missing.']);
    let file: OverrideFile | null = null;
    let warnings: string[] = [];
    if (m.file !== null) {
      if (JSON.stringify(m.file).length > RULES_LIMITS.maxOverrideBytes) return answer(false, ['The file is larger than ' + RULES_LIMITS.maxOverrideBytes + ' bytes.']);
      const checked = validateOverrides(m.file);
      if (!checked.ok) return answer(false, checked.errors);
      file = checked.value;
      warnings = checked.warnings;
    }
    this.overrideFile = file;
    this.seats.forEach((s, i) => {
      s.read = null;
      if (s.report) this.deckChanged(i);
    });
    const counts = this.overrideCounts();
    log(this.g, counts
      ? name(this.g, seat) + ' set the card-reading file (' + counts.cards + ' cards, ' + counts.keywords + ' keywords, ' + counts.typos + ' typos)'
      : name(this.g, seat) + ' removed the card-reading file');
    answer(true, warnings);
  }

  private overrideCounts(): { cards: number; keywords: number; typos: number } | null {
    const f = this.overrideFile;
    if (!f) return null;
    return { cards: Object.keys(f.cards ?? {}).length, keywords: Object.keys(f.keywords ?? {}).length, typos: Object.keys(f.typos ?? {}).length };
  }

  removeSeat(seat: number): void {
    this.seats.splice(seat, 1);
    // A seat's DefKeys carry its number, so later seats are read again under their new one.
    for (const s of this.seats) if (s) s.read = null;
    this.seats.forEach((s, i) => {
      if (s?.report) this.deckChanged(i);
    });
  }

  // ---- the game --------------------------------------------------------------------------------

  start(): void {
    const g = this.g;
    if (g.table.started) throw new Refused('The game has already started.');
    if (g.seats.length < 2) throw new Refused('A rules game needs at least 2 players.');
    const waiting = g.seats.filter((_, i) => !g.table.players[i]?.deck).map((s) => s.name);
    if (waiting.length) throw new Refused('Waiting for decks from: ' + waiting.join(', '));
    const defs: CardDef[] = [];
    const decks = g.seats.map((_, seat) => {
      const read = this.readOf(seat);
      defs.push(...read.defs.values());
      const deck = player(g, seat).deck!;
      const key = (r: CardRef): DefKey => defKey(seat, r.name);
      const setup = { commanders: deck.commanders.map(key), cards: libraryOf(deck).map(key) };
      if ([...setup.commanders, ...setup.cards].some((k) => !read.defs.has(k))) throw new Refused(name(g, seat) + ' must choose their deck again: its card data changed.');
      return setup;
    });
    const lib = makeLibrary(defs);
    // The engine is seeded once, from the server's randomness; it is deterministic from then on.
    const seed = seedFrom(Array.from({ length: 4 }, () => Math.floor(g.rng() * 2 ** 32)));
    const s = g.chosen;
    let state: EngineState;
    try {
      state = newGame(lib, { decks, settings: { startingLife: s.startingLife, skipFirstDraw: s.skipFirstDraw ?? true, ...(s.freeMulligans !== undefined ? { freeMulligans: s.freeMulligans } : {}) }, startingPlayer: null }, seed);
    } catch {
      throw new Refused('The rules engine could not set up this game.');
    }
    g.table.started = true;
    g.table.turn = null;
    g.undoSlot = null;
    this.game = { lib, state, undo: null, past: [], counts: g.seats.map(newCount), tally: newTally(g.seats.length), brought: new Map(), tokens: g.seats.map((_, seat) => player(g, seat).deck!.tokens ?? []) };
    this.automaticInARow = 0;
    log(g, 'The game starts with the rules engine. ' + name(g, viewFor(state, lib, null).turn.active) + ' goes first.');
    // The setup's shuffles and opening draws, once, to every seat as the first events (a reconnect does not get them again).
    this.send(setupEvents(state));
  }

  private refuse(seat: number, reason: string, extra: Partial<Extract<RulesServerMsg, { t: 'rulesRefused' }>> = {}): false {
    send(this.g, seat, { t: 'rulesRefused', reason, v: this.running().state.v, ...extra });
    return false;
  }

  act(seat: number, m: Record<string, unknown>): void {
    const action = v.isObject(m.action) ? m.action : {};
    // Cards from outside the game come with their data, or not at all (outside, below).
    if (action.t === 'answer' && v.isObject(action.answer) && action.answer.k === 'outside' && Array.isArray(action.answer.defs) && action.answer.defs.length > 0) {
      return void this.refuse(seat, 'A card from outside the game must be sent with its data.');
    }
    this.carryOut(seat, m, this.running().lib);
  }

  /**
   * Cards from outside the game (CR 400.11b): the data of what the player picked is checked and read as
   * a deck's is, and the engine judges the cards themselves as it takes the answer. Until it has, they
   * are in a library of their own: a refused pick leaves nothing behind.
   */
  outside(seat: number, m: Record<string, unknown>): void {
    const game = this.running();
    const open = game.state.pending;
    const asked = open?.prompts.find((p, i) => p.id === m.prompt && p.seat === seat && open.answers[i] === null);
    if (asked?.body.k !== 'outside') return void this.refuse(seat, 'The game is not asking you for a card from outside the game.');
    const picks = v.cardRefs(m.picks, asked.body.max);
    if (!picks || picks.length === 0) return void this.refuse(seat, 'Choose at most ' + asked.body.max + (asked.body.max === 1 ? ' card.' : ' cards.'));
    if (!Array.isArray(m.cards) || m.cards.length > RULES_LIMITS.maxOutsideCards) return void this.refuse(seat, 'Malformed card data.');
    const sent = new Map<string, RulesCard>();
    for (const raw of m.cards) {
      const card = rulesCard(raw);
      if (!card) return void this.refuse(seat, 'The data of that card is malformed.');
      sent.set(nameKey(card.name), card);
    }
    // Only the cards picked, their other faces and tokens, and a card whose name is all they say of a token
    // they create (CR 111.11): nothing else gets into the game's library.
    const chosen = picks.map((r) => sent.get(nameKey(r.name)));
    const backs = new Set(chosen.flatMap((c) => (c?.transform === undefined ? [] : [nameKey(c.transform)])));
    if (chosen.some((c) => c === undefined || c.isToken || c.side === 'back')) return void this.refuse(seat, 'The data of the card you chose is missing.');
    const makers = [...chosen, ...[...backs].map((key) => sent.get(key)).filter((c) => c?.side === 'back')];
    const made = new Set(makers.flatMap((c) => tokenNames(c?.text ?? '')).map(nameKey));
    const known = (key: string, card: RulesCard): boolean => chosen.includes(card) || card.isToken || (card.side === 'back' ? backs.has(key) : made.has(key));
    for (const [key, card] of sent) if (!known(key, card)) return void this.refuse(seat, 'Card data of a card you did not choose: ' + card.name + '.');

    const s = this.seat(seat);
    // What the seat's cards say already stays as it is: the game is played with it.
    const next = new Map([...sent, ...s.cards]);
    if (next.size > RULES_LIMITS.maxCardsPerSeat || cardBytes(next.values()) > RULES_LIMITS.maxCardBytesPerSeat) return void this.refuse(seat, 'Too much card data for one game.');
    const read = readSeat(seat, next, this.overrideFile);
    const lib = extendLibrary(game.lib, [...read.defs.values()].filter((d) => !findDef(game.lib, d.key)));
    const defs = picks.map((r) => defKey(seat, r.name));
    const action = { t: 'answer', prompt: asked.id, answer: { k: 'outside', defs, objs: [] } } satisfies Action;
    this.carryOut(seat, { v: m.v, action }, lib, (after) => {
      game.lib = lib;
      s.cards = next;
      s.read = read;
      // The new cards were made in the order they were picked.
      const fresh = Object.keys(after.cards).filter((key) => !Object.hasOwn(game.state.cards, key));
      picks.forEach(({ set, num }, i) => { if (fresh[i]) game.brought.set(fresh[i], { set, num }); });
      this.printed = null;
    });
  }

  /** One action of a seat's, with this library; accepted: run before its result is kept and sent. False when it was refused. */
  private carryOut(seat: number, m: Record<string, unknown>, lib: CardLibrary, accepted?: (after: EngineState) => void): boolean {
    const game = this.running();
    const refuse = (reason: string, extra: Partial<Extract<RulesServerMsg, { t: 'rulesRefused' }>> = {}): false => this.refuse(seat, reason, extra);
    if (typeof m.v !== 'number' || !Number.isInteger(m.v)) return refuse('An action must carry the v of the view it was chosen from.');
    if (!v.isObject(m.action) || typeof m.action.t !== 'string') return refuse('That is not an action.');
    const action = m.action as unknown as Action;
    const from = game.past.find((p) => p.v === m.v);
    if (m.v !== game.state.v && !takesLate(game.state, seat, action, from ?? null)) {
      return refuse('The table changed before that arrived. This is how it is now.', { stale: true, view: viewFor(game.state, game.lib, seat) });
    }
    const r = apply(game.state, lib, seat, action, m.v, from);
    if (!r.ok) return refuse(r.reason, r.fix ? { fix: { t: 'fix', op: r.fix } satisfies Action } : {});
    accepted?.(r.state);
    // Leaving is for good; anything that showed a hidden card or was random is final (CR 701.24).
    const broken = action.t === 'fix' ? game.loop : undefined;
    if (action.t === 'fix' || action.t === 'concede') delete game.loop;
    // Settings somebody changes meanwhile are not part of the loop: taking it back keeps them.
    if (action.t === 'setStops' && game.loop?.undo) {
      const undo = game.loop.undo;
      const stops = r.state.players[seat]!.stops;
      game.loop.undo = { ...undo, state: { ...undo.state, players: undo.state.players.map((p, i) => (i === seat ? { ...p, stops: { ...stops, passUntil: p.stops.passUntil } } : p)) } };
    }
    this.commit(r, r.final || action.t === 'concede' ? null : seat, action.t === 'fix');
    if (broken && game.undo) game.undo.loop = broken;
    // (A pile of triggers that is played in parts too.)
    if ((action.t === 'loop' || (!game.loop && loopUnderWay(r.state))) && game.undo) game.loop = { undo: game.undo };
    this.automaticInARow = 0;
    return true;
  }

  undo(seat: number): void {
    const game = this.game;
    if (!game) throw new Refused('Nothing to undo before the game starts.');
    if (!game.undo || game.undo.seat !== seat) {
      throw new Refused("Nothing to undo: only your own last action can be undone, until another player acts or a card is drawn, shuffled or revealed.");
    }
    // The table goes back, but its version keeps counting up, so a click made on the undone
    // table is stale rather than applied to the one that replaces it.
    const undone = game.undo.state.v;
    game.state = { ...game.undo.state, v: game.state.v + 1 };
    // A press on the undone table says nothing of this one.
    game.past = game.past.filter((p) => p.v <= undone);
    // What was undone is not counted, or doing it again would count it twice.
    game.counts = game.undo.counts;
    game.tally = game.undo.tally;
    // Back in the middle of a cast, that cast's own start is the one a cancel puts back.
    if (game.state.casting && game.undo.beforeCast) game.beforeCast = game.undo.beforeCast;
    else delete game.beforeCast;
    const loop = game.undo.loop;
    game.undo = loop?.undo ?? null;
    if (loop) game.loop = loop; else delete game.loop;
    // A card brought in and taken back: its key goes to the next card made.
    for (const key of game.brought.keys()) if (!Object.hasOwn(game.state.cards, key)) game.brought.delete(key);
    this.printed = null;
    log(this.g, undoLine(name(this.g, seat)));
    const msg: RulesServerMsg = { t: 'rulesUndone', seat, v: game.state.v };
    this.g.seats.forEach((_, i) => send(this.g, i, msg));
    this.spectatorOut.push(msg);
  }

  why(seat: number, m: Record<string, unknown>): void {
    const game = this.game;
    if (!game || typeof m.obj !== 'string') return;
    send(this.g, seat, { t: 'rulesWhy', obj: m.obj, reasons: whyNot(game.state, game.lib, seat, m.obj), v: game.state.v });
  }

  actFor(seat: number, m: Record<string, unknown>): void {
    this.running();
    const target = m.seat;
    if (!v.intIn(target, 0, this.g.seats.length - 1) || target === seat) throw new Refused('Name another player\'s seat.');
    if (this.g.seats[target]?.connected) throw new Refused('You can only answer for a player who is disconnected.');
    if (!this.answerFor(target, name(this.g, seat) + ' answered for ' + name(this.g, target) + ', who is away')) {
      throw new Refused('The game is not waiting for ' + name(this.g, target) + '.');
    }
  }

  timeout(seat: number, version: number, present: boolean): boolean {
    if (!this.game || this.game.state.v !== version) return false;
    const done = this.answerFor(seat, present ? name(this.g, seat) + ' ran out of time' : name(this.g, seat) + ' is away');
    if (done) this.automaticInARow += 1;
    return done;
  }

  /** Applies the seat's default answer (engine.defaultAnswer); false when there is none to give. */
  private answerFor(seat: number, why: string): boolean {
    const game = this.game;
    if (!game) return false;
    const action = defaultAnswer(game.state, game.lib, seat);
    if (!action) return false;
    const what = waitingOn(game.state).find((w) => w.seat === seat)?.what ?? 'has priority';
    const r = apply(game.state, game.lib, seat, action, game.state.v);
    if (!r.ok) return false;
    log(this.g, why + ': the game gave their default answer (' + what + ').');
    this.commit(r, null);
    return true;
  }

  goOn(): boolean {
    const game = this.game;
    const r = game && goOn(game.state, game.lib);
    if (!r) return false;
    this.commit(r, null);
    return true;
  }

  playing(): boolean {
    return this.game !== null && loopUnderWay(this.game.state) && this.game.state.pending === null;
  }

  leave(seat: number): boolean {
    const game = this.game;
    if (!game) return false;
    const r = apply(game.state, game.lib, seat, { t: 'concede' }, game.state.v);
    if (!r.ok) return false;
    log(this.g, name(this.g, seat) + ' left the game and conceded.');
    delete game.loop;
    this.commit(r, null);
    return true;
  }

  private running(): Running {
    if (!this.game) throw new Refused('The game has not started yet.');
    return this.game;
  }

  /**
   * Keeps an accepted action's state, and sends each seat the events it may know of with the
   * public log lines. undoBy: the seat that may undo it, or null when it cannot be undone.
   */
  private commit(r: Extract<ApplyResult, { ok: true }>, undoBy: Seat | null, byHand = false): void {
    const game = this.game!;
    const before = game.beforeCast;
    if (!game.state.casting && r.state.casting) game.beforeCast = counted(game);
    game.undo = undoBy === null ? null : { seat: undoBy, state: game.state, ...counted(game), ...(before ? { beforeCast: before } : {}) };
    game.past = [...game.past, glimpse(game.state)].slice(-PAST_KEPT);
    game.state = r.state;
    if (game.loop) {
      // The others agreeing and the rounds played are all part of what the proposer may take back.
      if (r.final) game.loop.undo = null;
      game.undo = game.loop.undo;
      if (!loopUnderWay(r.state)) delete game.loop;
    }
    // A cancelled cast never happened (CR 601.2), the mana made for it included. What came after it did: the spell
    // that offered the cast goes on.
    const cancelled = game.beforeCast ? r.events.map((x) => x.e.k).lastIndexOf('cancelled') : -1;
    if (game.beforeCast && cancelled >= 0) Object.assign(game, counted(game.beforeCast));
    this.send(r.events, byHand, r.events.slice(cancelled + 1));
    // The cast is over, cancelled or made: its snapshot must not serve a later one.
    if (!r.state.casting) delete game.beforeCast;
  }

  /** Each seat gets the events it may know of, and everyone the public log lines. `counts`: those of them that count in the statistics. */
  private send(all: readonly GameEvent[], byHand = false, counts = all): void {
    // Every seat is told of the same state, so what is on the board is worked out once for all of them.
    withOneBoard(this.game!.state, this.game!.lib, () => this.sendAll(all, byHand, counts));
  }

  private sendAll(all: readonly GameEvent[], byHand: boolean, counts: readonly GameEvent[]): void {
    const game = this.game!;
    const names = this.g.seats.map((s) => s.name);
    const lines: string[] = [];
    for (const event of all) {
      const line = describeEvent(game.state, game.lib, event, names);
      if (line !== null) lines.push(appendLog(this.g, line));
    }
    this.g.seats.forEach((_, seat) => {
      const events = eventsFor(game.state, game.lib, seat, all);
      if (events.length > 0 || lines.length > 0) send(this.g, seat, { t: 'rulesEvents', events, lines });
      const count = game.counts[seat];
      if (count) {
        // Counted with the key of each card, which the events sent above leave out: the count is the host's own.
        countEvents(count, seat, eventsFor(game.state, game.lib, seat, counts, 'kept'), byHand, this.now());
        countView(count, this.viewMsg(seat).view, seat);
      }
    });
    const events = eventsFor(game.state, game.lib, null, all);
    if (events.length > 0 || lines.length > 0) this.spectatorOut.push({ t: 'rulesEvents', events, lines });
    const details = new Map(counts.flatMap((ev) => (ev.was && ev.vis === 'public' ? [[ev.seq, ev.was] as const] : [])));
    // With the key of each card too, as above.
    tallyEvents(game.tally, eventsFor(game.state, game.lib, null, counts, 'kept'), byHand, this.now(), details);
    tallyView(game.tally, this.viewMsg(null).view, this.now());
  }

  // ---- what the room sends -----------------------------------------------------------------------

  standing(seat: number | null): RulesServerMsg[] {
    const out: RulesServerMsg[] = [this.summary()];
    const own = seat === null ? null : this.seats[seat]?.report;
    if (own) out.push(own);
    if (this.game) out.push(this.viewMsg(seat));
    return out;
  }

  private viewMsg(seat: number | null): ViewMsg {
    const game = this.game!;
    if (this.viewsOf !== game.state) {
      this.views.clear();
      this.viewsOf = game.state;
    }
    const k = seat ?? -1;
    let msg = this.views.get(k);
    if (!msg) {
      msg = { t: 'rulesView', view: viewFor(game.state, game.lib, seat), v: game.state.v };
      // Whether this seat may undo now: the undo slot changes only with the state, so the cache holds.
      if (seat !== null) msg.undo = game.undo?.seat === seat;
      const looks = this.looksFor(seat, game.state);
      if (looks) msg.looks = looks;
      const prints = this.printsIn(msg.view, game.state);
      if (prints) msg.prints = prints;
      this.views.set(k, msg);
    }
    return msg;
  }

  /**
   * The printing of every card a view names: read off the view itself, so nothing can be told of a
   * card its reader may not see. A deck with several printings of a card has each of them in the
   * game, one to a physical card.
   */
  private printsIn(view: ViewMsg['view'], state: EngineState): Record<string, Print> | undefined {
    const of = this.printsOf(state);
    const out: Record<string, Print> = {};
    for (const o of [...view.battlefield, ...view.exile, ...view.command, ...view.graveyards.flat(), ...view.hand, ...view.revealed]) {
      // The view does not say which physical card an object is; whether it names the card at all is what counts.
      const card = o.def && state.objects[o.id]?.card;
      if (!o.def || !card || state.cards[card]?.def !== o.def.key) continue;
      const print = of.byCard.get(card);
      if (print) out[o.id] = print;
    }
    for (const item of view.stack) {
      if (!item.source) continue;
      // An ability is no card: its picture is that of the very card it is of, or, when that is gone,
      // of a deck that has only one printing of it.
      const obj = state.objects[item.id];
      const from = obj?.card ?? (obj?.stack?.source ? state.objects[obj.stack.source]?.card : undefined);
      const print = (from && state.cards[from]?.def === item.source.key ? of.byCard.get(from) : undefined) ?? of.only.get(item.source.key);
      if (print) out[item.id] = print;
    }
    // A token is no card of a deck: it shows what its owner chose for it.
    for (const token of view.battlefield) {
      if (token.kind !== 'token' || !token.def) continue;
      const print = tokenPrint(this.game?.tokens[token.owner] ?? [], token.def, token.id);
      if (print) out[token.id] = { set: print.set, num: print.num };
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** The deck lines' printings by physical card, and the first of each card. Worked out again when a card comes in from outside the game. */
  private printsOf(state: EngineState): { byCard: Map<string, Print>; byDef: Map<DefKey, Print>; only: Map<DefKey, Print> } {
    if (this.printed) return this.printed;
    const lines = new Map<DefKey, Print[]>();
    this.g.table.players.forEach((p, owner) => {
      if (!p.deck) return;
      for (const { name, set, num } of [...p.deck.commanders, ...libraryOf(p.deck)]) {
        if (!set && !num) continue;
        const key = defKey(owner, name);
        lines.set(key, [...(lines.get(key) ?? []), { set, num }]);
      }
    });
    const byDef = new Map([...lines].map(([key, prints]) => [key, prints[0]!]));
    // A card brought in from outside the game may be another printing of one the deck holds.
    const all = new Map(lines);
    for (const [card, print] of this.game?.brought ?? []) {
      const def = state.cards[card]?.def;
      if (def !== undefined && (print.set || print.num)) all.set(def, [...(all.get(def) ?? []), print]);
    }
    const only = new Map([...all].filter(([, prints]) => prints.every((p) => p.set === prints[0]!.set && p.num === prints[0]!.num)).map(([key, prints]) => [key, prints[0]!]));
    const byCard = new Map<string, Print>();
    for (const card of Object.values(state.cards)) {
      const brought = this.game?.brought.get(card.key);
      if (brought) {
        if (brought.set || brought.num) byCard.set(card.key, brought);
        continue;
      }
      const left = lines.get(card.def);
      const print = left?.shift() ?? byDef.get(card.def);
      if (print) byCard.set(card.key, print);
    }
    return (this.printed = { byCard, byDef, only });
  }

  /** What the cards this seat may see wear, by object id: the battlefield, and its own hand and command zone. */
  private looksFor(seat: number | null, state: EngineState): Record<string, Look> | undefined {
    const byDef = new Map<DefKey, Look>();
    this.g.table.players.forEach((p, owner) => {
      for (const [card, look] of Object.entries(p.deck?.looks ?? {})) byDef.set(defKey(owner, card), look);
    });
    if (!byDef.size) return undefined;
    const out: Record<string, Look> = {};
    for (const obj of Object.values(state.objects)) {
      const own = obj.owner === seat;
      const shown = obj.zone === 'battlefield' ? canSee(state, obj, seat) : own && (obj.zone === 'hand' || obj.zone === 'command');
      const card = shown && obj.kind === 'card' && obj.card !== null ? state.cards[obj.card] : undefined;
      const look = card && byDef.get(card.def);
      if (look) out[obj.id] = look;
    }
    return Object.keys(out).length ? out : undefined;
  }

  private summary(): RulesServerMsg {
    const seats: RulesSeatSummary[] = this.g.seats.map((info, seat) => {
      const report = this.seats[seat]?.report;
      const counts = report ? { full: report.full, partly: report.partly, none: report.none } : { full: 0, partly: 0, none: 0 };
      return { seat, name: info.name, hasDeck: this.g.table.players[seat]?.deck != null, cards: counts.full + counts.partly + counts.none, ...counts, warnings: report?.warnings?.length ?? 0 };
    });
    return { t: 'rulesSummary', protocol: RULES_PROTOCOL_VERSION, seats, overrides: this.overrideCounts() };
  }

  turnNumber(): number | null {
    // Turn 0 is the mulligans (CR 103.5): no turn to name yet.
    const turn = this.game ? this.viewMsg(null).view.turn.number : 0;
    return turn > 0 ? turn : null;
  }

  takeSpectatorMessages(): RulesServerMsg[] {
    const out = this.spectatorOut;
    this.spectatorOut = [];
    return out;
  }

  waiting(): RulesWaiting | null {
    const game = this.game;
    if (!game || this.verdict() !== null || this.automaticInARow >= MAX_AUTOMATIC_IN_A_ROW) return null;
    const absentMs = (this.g.chosen.absentSeconds ?? 0) * 1000;
    const turnMs = (this.g.chosen.turnTimerSeconds ?? 0) * 1000;
    if (absentMs === 0 && turnMs === 0) return null;
    const seats = [...new Set(waitingOn(game.state).map((w) => w.seat))].filter((s) => defaultAnswer(game.state, game.lib, s) !== null);
    return seats.length > 0 ? { v: game.state.v, seats, absentMs, turnMs } : null;
  }

  onClock(): number[] {
    if (!this.game || this.verdict() !== null) return [];
    return [...new Set(waitingOn(this.game.state).map((w) => w.seat))].sort();
  }

  boardName(id: string): string | null {
    if (!this.game) return null;
    const card = this.viewMsg(null).view.battlefield.find((o) => o.id === id);
    if (!card) return null;
    // A copy goes by the name of what it copies, as on the table (CR 707.2).
    if (card.def && !card.faceDown && card.rules?.copy && card.rules.name) return card.rules.name;
    return card.def?.name ?? 'a face-down card';
  }

  /** The seat's chosen deck as the challenge board sees it; null without one. */
  private deckProfile(seat: number): DeckProfile | null {
    const deck = player(this.g, seat).deck;
    if (!deck) return null;
    const cards = this.seat(seat).cards;
    const named = [...deck.commanders, ...libraryOf(deck)];
    return profileOf(deck.commanders.map((c) => c.name).join(' & ') || 'Your deck', named, { byName: { get: (n) => cards.get(nameKey(n)) } });
  }

  hand(seat: number): { objects: ViewMsg['view']['hand']; prints: Record<string, Print> } {
    if (!this.game) return { objects: [], prints: {} };
    const { view, prints } = this.viewMsg(seat);
    return { objects: view.hand, prints: Object.fromEntries(view.hand.flatMap((o) => (prints?.[o.id] ? [[o.id, prints[o.id]!]] : []))) };
  }

  shownIds(): Set<string> {
    if (!this.game) return new Set();
    const view = this.viewMsg(null).view;
    return new Set([...view.battlefield, ...view.exile, ...view.command, ...view.graveyards.flat(), ...view.revealed, ...view.stack].map((o) => o.id));
  }

  verdict(): string | null {
    // The engine keeps stage 'over' and a result together (its own invariant check), so this is the one reading of both.
    const result = this.game?.state.result ?? null;
    return result ? JSON.stringify(result) : null;
  }

  isOut(seat: number): boolean {
    const state = this.game?.state;
    const status = state?.players[seat]?.status;
    return state !== undefined && state.result === null && status !== undefined && status !== 'playing';
  }

  count(computers: readonly number[] = []): GameCount | null {
    const game = this.game;
    if (!game) return null;
    // Read off the table as it is, and remembered nowhere: the room tells a new ending from one it has handed out.
    const view = this.viewMsg(null).view;
    const over = view.result;
    if (!over) return null;
    const advanced = finalTally(game.tally, this.g.seats.map((s) => s.name), over.winners, this.now());
    const byHand = this.g.seats.map((_, seat) => decidedByHand(game.tally, seat, over.winners, computers));
    const stats = game.counts.map((count, seat) => finalStats(count, seat, view.turn.number, this.now()));
    const unearned = (seat: number): Unearned | null => (!wasPlayed(stats[seat]!.turns) ? 'short' : satOut(stats[seat]!) ? 'idle' : byHand[seat] ? 'byHand' : null);
    return {
      table: this.g.seats.map((info, seat) => ({
        name: info.name,
        ...(info.playerId === undefined ? {} : { playerId: info.playerId }),
        deck: player(this.g, seat).deck?.commanders.map((c) => c.name).join(' & ') ?? '',
        life: view.players[seat]!.life,
        won: over.winners.includes(seat),
        ...(byHand[seat] ? { byHand: true as const } : {}),
      })),
      seats: game.counts.map((count, seat) => ({
        seat,
        stats: stats[seat]!,
        advanced: advanced[seat]!,
        mvp: printedMvp(mvpOf(count, seat, view.turn.number), player(this.g, seat).deck),
        won: over.winners.includes(seat),
        draw: over.draw,
        players: game.counts.length,
        place: placeOf(count, seat, game.counts.length, over),
        ...(unearned(seat) ? { unearned: unearned(seat)! } : {}),
        deck: this.deckProfile(seat),
      })),
    };
  }

  close(): void {
    this.game = null;
    this.printed = null;
    this.seats = [];
    this.overrideFile = null;
    this.spectatorOut = [];
    this.views.clear();
    this.viewsOf = null;
  }
}
