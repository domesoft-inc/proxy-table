// The computer player at a rules table: a seat's connection with nobody behind it. The room sends it
// the messages it would send a person's screen and nothing else (Room.sendState(its own seat)), and
// what it does goes through Game.applyMessage like anyone's. How it plays is packages/rules/src/bot;
// this file only holds its memory, its pace and its chair. docs/COMPUTER-PLAYER.md.
import type { ExtraLines } from '@proxytable/shared';
import { answer, dinged, visibleCard, decide, hearing, notDoneRemark, newMemory, newTalk, refused, remark, type BotLevel, type OwnCard } from '@proxytable/rules/bot';
import type { Action, SeatView } from '@proxytable/rules';
import { emotesFor, type Aim, type AnyClientMsg, type AnyServerMsg, type BotKit, type PersonaId, type RulesCard } from '@proxytable/shared';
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

/** The ones who will ring a player's bell to get on their nerves. */
const PESTS: readonly PersonaId[] = ['rude', 'mean', 'evil'];
/** How long it waits on a slow player before ringing, the gap between rings, and between bursts. */
const PATIENCE_MS = 12_000;
const RING_GAP_MS = 450;
const BURST_REST_MS = 30_000;

/** Milliseconds it takes over a move, so that a person can follow it. */
const PACE = { pass: 250, answer: 350, play: 900, attack: 1100 } as const;
/** How long it leaves the board to the people at the table before it says "done" to a part to be carried out by hand; counted again from each change they make. */
export const BY_HAND_MS = 15_000;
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
  /** Uniform [0, 1). What it plays with. */
  rng(): number;
  /** For talk, emotes and bells only, so that none of them can shift what it plays. */
  chatter?(): number;
  /** Sends a message from its seat, as a person's client would. */
  act(msg: AnyClientMsg): void;
  /** Where its pointer is, for watchers; null: nowhere. */
  point?(aim: BotAim | null): void;
  /** Gives the game's default answer for its seat; the last resort when its own are refused. Should that fail too, the room says so in the log. */
  giveUp(v: number): void;
  /** Whether anyone is there to play with: it does nothing at an empty table. */
  company(): boolean;
  /** Whether the player of this name is another computer player. */
  isBot?(name: string): boolean;
  /** The group's own lines. */
  extra?(): ExtraLines;
  /** Rings the bell of the person in that seat, saying why. */
  ring?(seat: number, why: 'slow' | 'insult'): void;
}

export class BotSeat {
  level: BotLevel;
  quiet = false;
  /** How it talks, and what it has to show: set by the room when it sits down. */
  persona: PersonaId = 'butler';
  kit: BotKit | null = null;
  /** The deck it was last given, as it was sent, and whether the room dressed it: for dressing it again when the room's choices change. */
  given: Record<string, unknown> | null = null;
  wears = false;
  /** The room's choices: off, it talks like the butler, says nothing, or wears nothing. */
  options = { personalities: true, chat: true, cosmetics: true };
  private heard: readonly string[] | null = null;
  /** Answers to other computer players since a person last spoke, so that two of them cannot go on for ever. */
  private chain = 0;
  /** Lines on their way to the chat; each leaves the list as it is said. */
  private readonly replies = new Set<TimerId>();
  private nag: TimerId | undefined;
  private rings: TimerId[] = [];
  private resting = false;
  /** Watchers may see its hand: so unless the host says otherwise. */
  open = true;
  private readonly cards = new Map<string, OwnCard>();
  private memory = newMemory();
  private talk = newTalk();
  private names: string[] = [];
  private seat = -1;
  /** Waiting out the last answer to the bell, so that ringing fast gets one line, not ten. */
  private answered: TimerId | undefined;
  private view: SeatView | null = null;
  private v = -1;
  private timer: TimerId | undefined;
  private gesture: TimerId[] = [];
  private pointing = 'null';
  private nudge: TimerId | undefined;
  /** A bell rang a short while ago, so it leaves people alone. */
  private rang: TimerId | undefined;
  private refusals = 0;
  /** The question to carry something out by hand it has spoken of, by its id. */
  private spokenOf: string | null = null;
  /** The table (its version) at which it is giving people a moment to do that. */
  private holding = -1;
  private closed = false;

  constructor(private readonly o: BotSeatOptions) {
    this.level = o.level;
  }

  /** The cards of its own deck, as they were sent for its seat: the only cards it knows by name. */
  learn(cards: readonly RulesCard[], reset: boolean): void {
    if (reset) this.cards.clear();
    for (const { name, manaCost, typeLine, text, layout } of cards) this.cards.set(cardKey(name), { manaCost, typeLine, text, layout });
  }

  // ---- Peer ------------------------------------------------------------------------------------

  send(msg: AnyServerMsg): void {
    if (this.closed) return;
    if (msg.t === 'state') {
      this.names = msg.view.players.map((p) => p.name);
      this.seat = msg.view.seat;
      this.listen(msg.view.log, msg.view.seat);
    }
    else if (msg.t === 'rulesView') {
      const before = this.view;
      this.view = msg.view as SeatView;
      if (msg.v !== this.v) this.refusals = 0;
      this.v = msg.v;
      this.speak(before, this.view);
      this.watchForSlowness(this.view);
      this.wake();
    } else if (msg.t === 'cue' && msg.cue === 'ding') {
      this.hush();
      this.rung(msg.from, msg.to);
    } else if (msg.t === 'rulesRefused') {
      this.refusals += 1;
      if (msg.view) this.view = msg.view as SeatView;
      if (!msg.stale) refused(this.memory);
      this.wake();
    }
  }

  private rung(by: number, to: number): void {
    const from = this.names[by];
    if (to !== this.seat || from === undefined || this.silent || this.answered !== undefined || this.o.isBot?.(from) === true) return;
    const reply = dinged(from, this.talk, this.voice());
    this.sayIn(700 + Math.floor(this.flavor() * 1500), reply, () => !this.silent);
    this.answered = this.o.timers.setTimeout(() => (this.answered = undefined), 8000);
  }

  /** Nobody can take its seat over; asked to go, it goes. */
  evict(): void {
    this.close();
  }

  close(): void {
    this.closed = true;
    for (const timer of [...this.replies, ...this.rings, this.nag, this.answered]) this.o.timers.clearTimeout(timer);
    this.replies.clear();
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
    this.holding = -1;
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
    // The same table sent again (somebody chatted): the moment it is giving them goes on.
    if (this.timer !== undefined && this.holding === this.v && this.refusals === 0) return;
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
    const byHand = this.refusals === 0 && this.mention(view, action);
    if (byHand) this.holding = v;
    const pace = byHand ? BY_HAND_MS : paceOf(action);
    this.gesture = steps.slice(1).map((aim, i) => this.o.timers.setTimeout(() => this.o.company() && this.point(aim), Math.round((pace * (i + 1)) / steps.length)));
    this.timer = this.o.timers.setTimeout(() => {
      this.timer = undefined;
      if (this.closed) return;
      // Nobody left to play with: the move waits, and whoever still watches sees no card held in the air.
      if (!this.o.company()) return this.point(null);
      if (this.refusals >= MAX_REFUSALS) return this.o.giveUp(v);
      this.memory = memory;
      this.o.act({ t: 'rules', action, v });
    }, pace);
  }

  /** The table waits on somebody else: after a good while it rings for them, now and then and never when it is quiet or the room has "Bot chat" off. */
  private wait(view: SeatView): void {
    const to = view.waiting.find((w) => w.seat !== view.viewer)?.seat;
    if (to === undefined || view.result || this.silent || this.pest || this.rang !== undefined || !this.o.ring) return;
    this.nudge = this.o.timers.setTimeout(() => {
      this.nudge = undefined;
      if (this.closed || this.silent || this.rang !== undefined || !this.o.company()) return;
      this.hush();
      this.o.ring?.(to, 'slow');
    }, RING_AFTER_MS + Math.floor(this.flavor() * RING_SPREAD_MS));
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
    if (line !== null) this.sayIn(400, line);
  }

  /** Says it after a while, if `still` holds then; never once it has left. */
  private sayIn(ms: number, text: string, still: () => boolean = () => true): void {
    const timer = this.o.timers.setTimeout(() => {
      this.replies.delete(timer);
      if (still()) this.o.act({ t: 'chat', text });
    }, ms);
    this.replies.add(timer);
  }

  private speak(before: SeatView | null, now: SeatView): void {
    if (this.silent) return;
    const line = remark(before, now, this.talk, this.voice());
    this.say(line);
    // Now and then one of its emotes follows.
    if (line !== null && this.options.cosmetics && this.kit && this.flavor() < 0.25) {
      const wheel = emotesFor(this.kit.items, this.flavor);
      if (wheel[0] !== undefined) this.say(`:${wheel[0]}:`);
    }
  }

  private readonly flavor = (): number => (this.o.chatter ?? Math.random)();

  private get pest(): boolean {
    return !this.silent && this.options.personalities && PESTS.includes(this.persona);
  }

  /** Rings a few times in a row, then leaves off for a while. */
  private pester(name: string, why: 'slow' | 'insult'): void {
    if (!this.pest || this.resting || this.o.isBot?.(name) === true) return;
    this.resting = true;
    const times = 3 + Math.floor(this.flavor() * 4);
    // A bell for being slow means nothing once they have moved, or the game is over.
    const due = (): boolean => why !== 'slow' || (!!this.view && !this.view.result && this.view.waiting.some((w) => this.names[w.seat] === name));
    this.rings = Array.from({ length: times }, (_, i) => this.o.timers.setTimeout(() => this.closed || !due() || this.o.ring?.(this.names.indexOf(name), why), 600 + i * RING_GAP_MS));
    this.rings.push(this.o.timers.setTimeout(() => (this.resting = false), BURST_REST_MS));
  }

  /** A person the game has been waiting on for a while gets their bell rung. */
  private watchForSlowness(view: SeatView): void {
    this.o.timers.clearTimeout(this.nag);
    this.nag = undefined;
    if (!this.pest || view.result) return;
    const slow = view.waiting.map((w) => this.names[w.seat]).find((n) => n !== undefined && this.o.isBot?.(n) !== true);
    if (slow === undefined) return;
    this.nag = this.o.timers.setTimeout(() => this.pester(slow, 'slow'), PATIENCE_MS + Math.floor(this.flavor() * PATIENCE_MS));
  }

  private get silent(): boolean {
    return this.quiet || !this.options.chat;
  }

  private voice() {
    return { names: this.names, dice: this.flavor, extra: this.o.extra?.() ?? {}, ...(this.options.personalities ? { persona: this.persona } : {}) };
  }

  /** Reads what is new in the log for chat, and sometimes answers it. */
  private listen(log: readonly string[], seat: number): void {
    const before = this.heard;
    this.heard = log;
    const me = this.names[seat];
    if (before === null || me === undefined) return;
    // The log grows at the end and drops off the front: what is new is past the longest overlap.
    let kept = Math.min(before.length, log.length);
    while (kept > 0 && !before.slice(before.length - kept).every((line, i) => line === log[i])) kept -= 1;
    for (const line of log.slice(kept)) {
      const from = this.names.find((n) => line.startsWith(`${n}: `));
      if (from === undefined || from === me) continue;
      const text = line.slice(from.length + 2);
      if (/^:[\w-]+:$/.test(text)) continue;
      const bot = this.o.isBot?.(from) === true;
      this.chain = bot ? this.chain + 1 : 0;
      const named = text.toLowerCase().includes(me.toLowerCase().replaceAll('.', '')) || text.toLowerCase().includes(me.toLowerCase());
      if (this.silent || this.chain > 2) continue;
      if (this.flavor() > (named ? 0.5 : bot ? 0.15 : 0.375)) continue;
      const reply = answer(text, from, this.talk, this.voice(), this.view ? visibleCard(this.view, this.flavor) : undefined, me);
      // A run of bells answers an insult only when it was said to this player by name: "you suck" may be for anyone at the table.
      if (named && hearing(text, me) === 'insult' && this.flavor() < 0.4) this.pester(from, 'insult');
      this.sayIn(1200 + Math.floor(this.flavor() * 2000), reply, () => !this.silent);
    }
  }

  /**
   * It never types a fix, so whatever it is asked to carry out by hand (a part of an effect, or a
   * whole card the engine did not read) is not carried out. It says so every time, even when it is
   * quiet, with the card's name and the words, so that the table can do it with a fix: it never
   * pretends. The words are those of a spell or ability on the stack, which everyone may read.
   * It says so as soon as it is asked, once, and answers a while later (BY_HAND_MS): what follows
   * in the same effect is then carried out on a board they could set right. True for such an answer.
   */
  private mention(view: SeatView, action: Action): boolean {
    const prompt = view.myPrompt;
    const body = prompt?.body;
    if (action.t !== 'answer' || action.answer.k !== 'resolveByHand' || body?.k !== 'resolveByHand') return false;
    if (this.spokenOf === prompt?.id) return true;
    this.spokenOf = prompt?.id ?? null;
    // The spell's card, or the ability's source (StackItemView.source): public, like the words themselves.
    const item = body.obj === null ? undefined : view.stack.find((x) => x.id === body.obj);
    this.say(notDoneRemark(item?.source?.name ?? null, body.text));
    return true;
  }
}
