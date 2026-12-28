// The computer player at a rules table: a seat's connection with nobody behind it. The room sends it
// the messages it would send a person's screen and nothing else (Room.sendState(its own seat)), and
// what it does goes through Game.applyMessage like anyone's. How it plays is packages/rules/src/bot;
// this file only holds its memory, its pace and its chair. docs/COMPUTER-PLAYER.md.
import { decide, notDoneRemark, newMemory, newTalk, refused, remark, type BotLevel, type OwnCard } from '@proxytable/rules/bot';
import type { Action, SeatView } from '@proxytable/rules';
import type { Aim, AnyClientMsg, AnyServerMsg, RulesCard } from '@proxytable/shared';
import type { TimerId, Timers } from './clock.js';

/** The first computer player at a table. Any more are his colleagues. */
export const BOT_NAME = 'J.A.R.V.I.S.';
export const COLLEAGUES = ['Veronica', 'E.D.I.T.H.', 'F.R.I.D.A.Y.'] as const;

/** A name for one more computer player that nobody in `taken` has; `dice` decides which colleague comes. */
export function botName(taken: readonly string[], dice: () => number = () => 0): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  const free = (names: readonly string[]): string[] => names.filter((n) => !used.has(n.toLowerCase()));
  if (free([BOT_NAME]).length > 0) return BOT_NAME;
  const others = free(COLLEAGUES);
  return others[Math.min(others.length - 1, Math.floor(dice() * others.length))] ?? free(['II', 'III', 'IV', 'V'].map((n) => `${BOT_NAME} ${n}`))[0]!;
}

/** Milliseconds it takes over a move, so that a person can follow it. */
const PACE = { pass: 250, answer: 350, play: 900, attack: 1100 } as const;
/** Refusals in a row, with nothing accepted between, before it stops asking and leaves the answer to the game. */
const MAX_REFUSALS = 6;

/** How long the table waits on one person before it may ring their bell (give or take, so that two of them do not ring together). */
const RING_AFTER_MS = 45_000;
const RING_SPREAD_MS = 30_000;
/** The least time between two rings at the table, whoever rang, before it rings again. */
const RING_COOLDOWN_MS = 180_000;

/** Where its pointer is, without the seat, which only the room knows. */
export type BotAim = Omit<Aim, 'seat'>;

/** The card as it lies in its hand or elsewhere, for a watcher to find it. */
function aimOn(view: SeatView, id: string): BotAim {
  const index = view.hand.findIndex((c) => c.id === id);
  const zone = index >= 0 ? 'hand' : view.command.some((c) => c.id === id) ? 'command' : 'battlefield';
  return { zone, iid: id, ...(index >= 0 ? { index } : {}), x: 0.5, y: 0.5 };
}

/**
 * What a watcher sees its mouse do on the way to a move, spread over the time it takes anyway: a
 * card played is picked up and carried to the table; attackers are pointed at one after another.
 */
function gestureOf(view: SeatView, action: Action): BotAim[] {
  if (action.t === 'cast' || action.t === 'playLand') return [aimOn(view, action.obj), { zone: 'battlefield', drag: action.obj, x: 0.5, y: 0.5 }];
  if (action.t === 'answer' && action.answer.k === 'attackers') return action.answer.attacks.map((a) => aimOn(view, a.id));
  return [];
}

const cardKey = (name: string): string => name.trim().toLowerCase();

function paceOf(action: Action): number {
  if (action.t === 'cast' || action.t === 'activate' || action.t === 'playLand') return PACE.play;
  if (action.t === 'answer') return action.answer.k === 'attackers' || action.answer.k === 'blockers' ? PACE.attack : PACE.answer;
  return PACE.pass;
}

export interface BotSeatOptions {
  level: BotLevel;
  timers: Timers;
  /** Uniform [0, 1). */
  rng(): number;
  /** Sends a message from its seat, as a person's client would. */
  act(msg: AnyClientMsg): void;
  /** Where its pointer is, for watchers; null: nowhere. */
  point?(aim: BotAim | null): void;
  /** Gives the game's default answer for its seat; the last resort when its own are refused. Should that fail too, the room says so in the log. */
  giveUp(v: number): void;
  /** Whether anyone is there to play with: it does nothing at an empty table. */
  company(): boolean;
  /** Rings the bell of the person in that seat. */
  ring?(seat: number): void;
}

export class BotSeat {
  level: BotLevel;
  quiet = false;
  /** Watchers may see its hand: so unless the host says otherwise. */
  open = true;
  private readonly cards = new Map<string, OwnCard>();
  private memory = newMemory();
  private talk = newTalk();
  private names: string[] = [];
  private view: SeatView | null = null;
  private v = -1;
  private timer: TimerId | undefined;
  private gesture: TimerId[] = [];
  private pointing = 'null';
  private nudge: TimerId | undefined;
  /** A bell rang a short while ago, so it leaves people alone. */
  private rang: TimerId | undefined;
  private refusals = 0;
  private closed = false;

  constructor(private readonly o: BotSeatOptions) {
    this.level = o.level;
  }

  /** The cards of its own deck, as they were sent for its seat: the only cards it knows by name. */
  learn(cards: readonly RulesCard[], reset: boolean): void {
    if (reset) this.cards.clear();
    for (const { name, manaCost, typeLine, text } of cards) this.cards.set(cardKey(name), { manaCost, typeLine, text });
  }

  // ---- Peer ------------------------------------------------------------------------------------

  send(msg: AnyServerMsg): void {
    if (this.closed) return;
    if (msg.t === 'state') this.names = msg.view.players.map((p) => p.name);
    else if (msg.t === 'rulesView') {
      const before = this.view;
      this.view = msg.view as SeatView;
      if (msg.v !== this.v) this.refusals = 0;
      this.v = msg.v;
      this.speak(before, this.view);
      this.wake();
    } else if (msg.t === 'cue' && msg.cue === 'ding') {
      this.hush();
    } else if (msg.t === 'rulesRefused') {
      this.refusals += 1;
      if (msg.view) this.view = msg.view as SeatView;
      if (!msg.stale) refused(this.memory);
      this.wake();
    }
  }

  /** Nobody can take its seat over; asked to go, it goes. */
  evict(): void {
    this.close();
  }

  close(): void {
    this.closed = true;
    this.stop();
    this.o.timers.clearTimeout(this.rang);
    this.point(null);
  }

  /** Drops the move it was about to make. */
  private stop(): void {
    this.o.timers.clearTimeout(this.timer);
    this.timer = undefined;
    this.o.timers.clearTimeout(this.nudge);
    this.nudge = undefined;
    for (const step of this.gesture) this.o.timers.clearTimeout(step);
    this.gesture = [];
  }

  private point(aim: BotAim | null): void {
    const text = JSON.stringify(aim);
    if (text === this.pointing) return;
    this.pointing = text;
    this.o.point?.(aim);
  }

  // ---- playing ---------------------------------------------------------------------------------

  /** Looks at the table again: after every change of it, and when somebody has come back to it. */
  wake(): void {
    this.stop();
    const { view, v } = this;
    if (this.closed || !view || !this.o.company()) return;
    // Decided now and done in a moment. Should the table change first, this was only a thought: the
    // memory it was thought with is dropped, and the new table is looked at afresh.
    const memory = structuredClone(this.memory);
    const action = decide(view, memory, { level: this.level, own: (name) => this.cards.get(cardKey(name)), dice: this.o.rng });
    const steps = action ? gestureOf(view, action) : [];
    this.point(steps[0] ?? null);
    if (!action) return this.wait(view);
    const pace = paceOf(action);
    this.gesture = steps.slice(1).map((aim, i) => this.o.timers.setTimeout(() => this.o.company() && this.point(aim), Math.round((pace * (i + 1)) / steps.length)));
    this.timer = this.o.timers.setTimeout(() => {
      this.timer = undefined;
      if (this.closed) return;
      // Nobody left to play with: the move waits, and whoever still watches sees no card held in the air.
      if (!this.o.company()) return this.point(null);
      if (this.refusals >= MAX_REFUSALS) return this.o.giveUp(v);
      this.memory = memory;
      this.mention(view, action);
      this.o.act({ t: 'rules', action, v });
    }, pace);
  }

  /** The table waits on somebody else: after a good while it rings for them, now and then and never when it is quiet. */
  private wait(view: SeatView): void {
    const to = view.waiting.find((w) => w.seat !== view.viewer)?.seat;
    if (to === undefined || view.result || this.quiet || this.rang !== undefined || !this.o.ring) return;
    this.nudge = this.o.timers.setTimeout(() => {
      this.nudge = undefined;
      if (this.closed || this.quiet || this.rang !== undefined || !this.o.company()) return;
      this.hush();
      this.o.ring?.(to);
    }, RING_AFTER_MS + Math.floor(this.o.rng() * RING_SPREAD_MS));
  }

  /** No bell from it for a while. */
  private hush(): void {
    this.o.timers.clearTimeout(this.rang);
    this.o.timers.clearTimeout(this.nudge);
    this.nudge = undefined;
    this.rang = this.o.timers.setTimeout(() => {
      this.rang = undefined;
      // Still the same wait, with nothing of its own to do: it may ring again after another good while.
      if (!this.closed && this.view && this.timer === undefined && this.o.company()) this.wait(this.view);
    }, RING_COOLDOWN_MS);
  }

  // ---- talking ---------------------------------------------------------------------------------

  private say(line: string | null): void {
    // Out of the way of the broadcast this came from.
    if (line !== null) this.o.timers.setTimeout(() => this.closed || this.o.act({ t: 'chat', text: line }), 400);
  }

  private speak(before: SeatView | null, now: SeatView): void {
    if (!this.quiet) this.say(remark(before, now, this.talk, { names: this.names, dice: this.o.rng }));
  }

  /**
   * It never types a fix, so whatever it is asked to carry out by hand (a part of an effect, or a
   * whole card the engine did not read) is not carried out. It says so every time, even when it is
   * quiet, with the card's name and the words, so that the table can do it with a fix: it never
   * pretends. The words are those of a spell or ability on the stack, which everyone may read.
   */
  private mention(view: SeatView, action: Action): void {
    const body = view.myPrompt?.body;
    if (action.t !== 'answer' || action.answer.k !== 'resolveByHand' || body?.k !== 'resolveByHand') return;
    // The spell's card, or the ability's source (StackItemView.source): public, like the words themselves.
    const item = body.obj === null ? undefined : view.stack.find((x) => x.id === body.obj);
    this.say(notDoneRemark(item?.source?.name ?? null, body.text));
  }
}
