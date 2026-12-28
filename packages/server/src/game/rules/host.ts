// The rules engine in a room (docs/RULES-ENGINE.md section 6, Stage 3): the card data each seat
// sends, the engine's game once it starts, undo, the away and leave rules, and what each seat is
// sent. The only game information that leaves is viewFor(state, lib, seat) and the events whose
// visibility includes the seat, with the public log lines describeEvent gives.
//
// Card text stays in memory here for the room's lifetime: it is never written anywhere or logged.
import type { CardRef, RulesCard, RulesCardReport, RulesSeatSummary, RulesServerMsg, Look } from '@proxytable/shared';
import { LIMITS, RULES_LIMITS, RULES_PROTOCOL_VERSION, profileOf, type DeckProfile, type Mvp } from '@proxytable/shared';
import {
  apply,
  defaultAnswer,
  defKey,
  checkDeck,
  describeEvent,
  eventsFor,
  makeLibrary,
  canSee,
  knownSource,
  newGame,
  seedFrom,
  setupEvents,
  validateOverrides,
  viewFor, whyNot,
  waitingOn,
  type Action,
  type ApplyResult,
  type CardDef,
  type CardLibrary,
  type DefKey,
  type GameEvent,
  type GameState as EngineState,
  type OverrideFile,
  type Seat,
  type SeatView,
} from '@proxytable/rules';
import { countEvents, countView, finalStats, mvpOf, newCount, placeOf, type Count } from '../../profiles/counter.js';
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
  undo: { seat: Seat; state: EngineState; counts: Count[]; beforeCast?: Count[] } | null;
  /** What each seat has done, to tell its player at the end. */
  counts: Count[];
  /** The printing each card was brought as, and the first one of each name for what comes from it. */
  prints: ReadonlyMap<string, CardRef>;
  byDef: ReadonlyMap<DefKey, CardRef>;
  /** The printing each seat chose for its tokens. */
  tokens: readonly (readonly CardRef[])[];
  /**
   * The counts as they were when the cast now being paid for began, for a cancel to put back.
   * Present only while the state has a cast in progress (CR 601.2), so it is never an earlier cast's.
   */
  beforeCast?: Count[];
}

type ViewMsg = Extract<RulesServerMsg<SeatView>, { t: 'rulesView' }>;
type ReportMsg = Extract<RulesServerMsg, { t: 'rulesReport' }>;

/** "Beast Token " and "Beast" are one name: card files tell tokens apart by such endings. */
const tokenBase = (name: string): string => name.trim().replace(/ token$/i, '').trim().toLowerCase();

/** The owner's chosen art for a token: the entry it was made from, else one of its name. */
function tokenPrint(chosen: readonly CardRef[], def: { name: string; entry?: string } | undefined): CardRef | undefined {
  if (!def) return undefined;
  return chosen.find((c) => c.name === def.entry) ?? chosen.find((c) => tokenBase(c.name) === tokenBase(def.name));
}

/** The best card of a game with the printing its player brought it as. A token is no card of the deck. */
export function printedMvp(mvp: Mvp | null, deck: { cards: CardRef[]; commanders: CardRef[] } | null | undefined): Mvp | null {
  if (!mvp || mvp.token || !deck) return mvp;
  const print = [...deck.commanders, ...deck.cards].find((c) => c.name === mvp.name);
  return print ? { ...mvp, set: print.set, num: print.num } : mvp;
}

/**
 * Which printing each of the game's cards is. The engine knows a card by name only, so the copies of
 * one name take the deck's printings of that name in turn: which copy gets which does not matter.
 */
function printingsOf(state: EngineState, decks: readonly { cards: CardRef[]; commanders: CardRef[] }[]): Pick<Running, 'prints' | 'byDef'> {
  const waiting = new Map<DefKey, CardRef[]>();
  const byDef = new Map<DefKey, CardRef>();
  decks.forEach((deck, seat) => {
    for (const ref of [...deck.commanders, ...libraryOf(deck)]) {
      const key = defKey(seat, ref.name);
      const list = waiting.get(key);
      if (list) list.push(ref);
      else waiting.set(key, [ref]);
      if (!byDef.has(key)) byDef.set(key, ref);
    }
  });
  const prints = new Map<string, CardRef>();
  for (const card of Object.values(state.cards)) {
    const ref = waiting.get(card.def)?.shift();
    if (ref) prints.set(card.key, ref);
  }
  return { prints, byDef };
}

/** Defaults the timers may give in a row with nobody acting; then they wait for a player. */
const MAX_AUTOMATIC_IN_A_ROW = 200;
const MAX_REPORTED_PROBLEMS = 20;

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
    if (g.seats.length < 2) throw new Refused('A rules game needs 2 to 4 players.');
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
    this.game = { lib, state, undo: null, counts: g.seats.map(newCount), tokens: g.seats.map((_, seat) => player(g, seat).deck!.tokens ?? []), ...printingsOf(state, g.seats.map((_, seat) => player(g, seat).deck!)) };
    this.automaticInARow = 0;
    log(g, 'The game starts with the rules engine. ' + name(g, viewFor(state, lib, null).turn.active) + ' goes first.');
    // The setup's shuffles and opening draws, once, to every seat as the first events (a reconnect does not get them again).
    this.send(setupEvents(state));
  }

  act(seat: number, m: Record<string, unknown>): void {
    const game = this.running();
    const refuse = (reason: string, extra: Partial<Extract<RulesServerMsg, { t: 'rulesRefused' }>> = {}): void =>
      send(this.g, seat, { t: 'rulesRefused', reason, v: game.state.v, ...extra });
    if (typeof m.v !== 'number' || !Number.isInteger(m.v)) return refuse('An action must carry the v of the view it was chosen from.');
    if (!v.isObject(m.action) || typeof m.action.t !== 'string') return refuse('That is not an action.');
    if (m.v !== game.state.v) {
      return refuse('The table changed before that arrived. This is how it is now.', { stale: true, view: viewFor(game.state, game.lib, seat) });
    }
    const action = m.action as unknown as Action;
    const r = apply(game.state, game.lib, seat, action, m.v);
    if (!r.ok) return refuse(r.reason, r.fix ? { fix: { t: 'fix', op: r.fix } satisfies Action } : {});
    // Leaving is for good; anything that showed a hidden card or was random is final (CR 701.24).
    this.commit(r, r.final || action.t === 'concede' ? null : seat, action.t === 'fix');
    this.automaticInARow = 0;
  }

  undo(seat: number): void {
    const game = this.game;
    if (!game) throw new Refused('Nothing to undo before the game starts.');
    if (!game.undo || game.undo.seat !== seat) {
      throw new Refused("Nothing to undo: only your own last action can be undone, until another player acts or a card is drawn, shuffled or revealed.");
    }
    // The table goes back, but its version keeps counting up, so a click made on the undone
    // table is stale rather than applied to the one that replaces it.
    game.state = { ...game.undo.state, v: game.state.v + 1 };
    // What was undone is not counted, or doing it again would count it twice.
    game.counts = game.undo.counts;
    // Back in the middle of a cast, that cast's own start is the one a cancel puts back.
    if (game.state.casting && game.undo.beforeCast) game.beforeCast = game.undo.beforeCast;
    else delete game.beforeCast;
    game.undo = null;
    log(this.g, name(this.g, seat) + ' undoes their last action');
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

  leave(seat: number): boolean {
    const game = this.game;
    if (!game) return false;
    const r = apply(game.state, game.lib, seat, { t: 'concede' }, game.state.v);
    if (!r.ok) return false;
    log(this.g, name(this.g, seat) + ' left the game and conceded.');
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
    if (!game.state.casting && r.state.casting) game.beforeCast = structuredClone(game.counts);
    game.undo = undoBy === null ? null : { seat: undoBy, state: game.state, counts: structuredClone(game.counts), ...(before ? { beforeCast: before } : {}) };
    game.state = r.state;
    this.send(r.events, byHand);
    // A cancelled cast never happened (CR 601.2), the mana made for it included.
    if (game.beforeCast && r.events.some((x) => x.e.k === 'cancelled')) game.counts = structuredClone(game.beforeCast);
    // The cast is over, cancelled or made: its snapshot must not serve a later one.
    if (!r.state.casting) delete game.beforeCast;
  }

  /** Each seat gets the events it may know of, and everyone the public log lines. */
  private send(all: readonly GameEvent[], byHand = false): void {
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
        countEvents(count, seat, events, byHand, this.now());
        countView(count, this.viewMsg(seat).view, seat);
      }
    });
    const events = eventsFor(game.state, game.lib, null, all);
    if (events.length > 0 || lines.length > 0) this.spectatorOut.push({ t: 'rulesEvents', events, lines });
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
      const prints = this.printsFor(seat, game, msg.view);
      if (prints) msg.prints = prints;
      this.views.set(k, msg);
    }
    return msg;
  }

  /**
   * The printing of every card this seat may see, by object id. An ability or a copy on the stack
   * shows the printing of the card it came from.
   */
  private printsFor(seat: number | null, game: Running, view: SeatView): Record<string, CardRef> | undefined {
    const { state } = game;
    const out: Record<string, CardRef> = {};
    for (const obj of Object.values(state.objects)) {
      if (!canSee(state, obj, seat)) continue;
      let print: CardRef | undefined;
      if (obj.kind === 'card' && obj.card !== null) print = game.prints.get(obj.card);
      else {
        const source = knownSource(state, obj, seat);
        if (source) print = game.byDef.get(source.key);
      }
      if (print) out[obj.id] = print;
    }
    // Tokens are on the battlefield alone, and the view already says what each may be told to be.
    for (const token of view.battlefield) {
      if (token.kind !== 'token' || !token.def) continue;
      const print = tokenPrint(game.tokens[token.owner] ?? [], token.def);
      if (print) out[token.id] = print;
    }
    return Object.keys(out).length ? out : undefined;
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

  /** The seat's chosen deck as the challenge board sees it; null without one. */
  private deckProfile(seat: number): DeckProfile | null {
    const deck = player(this.g, seat).deck;
    if (!deck) return null;
    const cards = this.seat(seat).cards;
    const named = [...deck.commanders, ...libraryOf(deck)];
    return profileOf(deck.commanders.map((c) => c.name).join(' & ') || 'Your deck', named, { byName: { get: (n) => cards.get(nameKey(n)) } });
  }

  hand(seat: number): ViewMsg['view']['hand'] {
    return this.game ? this.viewMsg(seat).view.hand : [];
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

  count(): GameCount | null {
    const game = this.game;
    if (!game) return null;
    // Read off the table as it is, and remembered nowhere: the room tells a new ending from one it has handed out.
    const view = this.viewMsg(null).view;
    const over = view.result;
    if (!over) return null;
    return {
      table: this.g.seats.map((info, seat) => ({
        name: info.name,
        deck: player(this.g, seat).deck?.commanders.map((c) => c.name).join(' & ') ?? '',
        life: view.players[seat]!.life,
        won: over.winners.includes(seat),
      })),
      seats: game.counts.map((count, seat) => ({
        seat,
        stats: finalStats(count, seat, view.turn.number, this.now()),
        mvp: printedMvp(mvpOf(count, seat, view.turn.number), player(this.g, seat).deck),
        won: over.winners.includes(seat),
        draw: over.draw,
        players: game.counts.length,
        place: placeOf(count, seat, game.counts.length, over),
        deck: this.deckProfile(seat),
      })),
    };
  }

  close(): void {
    this.game = null;
    this.seats = [];
    this.overrideFile = null;
    this.spectatorOut = [];
    this.views.clear();
    this.viewsOf = null;
  }
}
