// One player's rules game in the browser: the engine's latest view, sending actions with its version,
// refusals ("Do it anyway"), undo, "pass until", answering for an away player, and the prompt
// being answered. No DOM: the rules features draw from it (docs/RULES-ENGINE.md section 6, Stage 3,
// "What the client does with a view").
import type { Card, ClientMsg, PlayerView, Print } from '@proxytable/shared';
import type { Action, ActionHint, Answer, FixOp, GameEvent, ObjectView, Prompt, SeatView, StopPrefs, Target } from '@proxytable/rules';
import type { ClientOut, RulesIn } from '../../net/rulesTypes.js';
import type { RulesRoomState } from '../../net/roomClient.js';
import { outsideCards } from '../../net/rulesCards.js';
import { commanderSeatsOf, objectsById } from './adapter.js';
import { PromptDraft } from './draft.js';
import { STEP, STEP_WORDS } from './logLines.js';
import { loadTokenReader, withTokenReader } from './tokenText.js';
import { translateManual, type TranslateContext } from './translate.js';
import { answerText, passStopText, type Names } from './words.js';

/** The part of the room client the controller uses. */
export interface RulesLink {
  readonly rules: RulesRoomState;
  readonly view: PlayerView | null;
  readonly spectator: boolean;
  send(m: ClientOut): boolean;
  onRules(cb: (m: RulesIn) => void): () => void;
}

/** Where the player acted, to show a refusal there: an element, or a point in the window. */
export type Anchor = { el: Element } | { x: number; y: number } | null;

export interface Refusal {
  reason: string;
  /** The action that does it anyway, when the engine offered one. */
  fix: Action | null;
  stale: boolean;
  anchor: Anchor;
}

/** How long the game waits on the viewer before the dock says so in as many words. */
export const NAG_MS = 30_000;

export const COLOR_WORD: Readonly<Record<string, string>> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

/**
 * The words on the big button for an answer it would send. own: the answer is the player's own
 * picks; otherwise it is the prompt's default (also when the picks cannot be sent as they are).
 */
export function primaryLabel(names: Names, prompt: Prompt, answer: Answer, own: boolean): string {
  const a = answer as Answer & { k: string };
  switch (a.k) {
    case 'mulligan':
    case 'yesNo':
    case 'resolveByHand':
    case 'pay':
    case 'legend':
    case 'choosePlayer':
      return answerText(names, a);
    case 'commanderToCommand':
      return a.move ? 'To the command zone' : 'Leave it there';
    case 'confirmReading':
      return a.apply ? 'Apply this reading' : 'Resolve by hand';
    case 'chooseColor':
      return COLOR_WORD[a.color] ?? a.color;
    case 'outside':
      return answerText(names, a);
    case 'attackers':
      return a.attacks.length === 0 ? 'No attacks' : 'Attack with ' + a.attacks.length;
    case 'blockers':
      return a.blocks.length === 0 ? 'No blocks' : 'Block with ' + a.blocks.length;
    default:
      break;
  }
  const picked = ['targets', 'orderTriggers', 'assignDamage', 'x', 'chooseNumber', 'chooseType', 'chooseObjects', 'bottom', 'modes', 'divide'];
  if (prompt.body.k !== a.k || !picked.includes(a.k)) return 'OK';
  if (!own) return 'Use the suggestion';
  switch (a.k) {
    case 'targets':
      return 'Confirm targets';
    case 'orderTriggers':
      return 'Confirm order';
    case 'assignDamage':
      return 'Assign damage';
    case 'x':
      return 'X = ' + a.x;
    case 'chooseNumber':
      return 'Choose ' + a.n;
    case 'chooseType':
      return 'Choose ' + a.type;
    case 'chooseObjects':
      return a.objs.length === 0 ? 'Choose none' : 'Confirm';
    case 'bottom':
    case 'modes':
    case 'divide':
      return 'Confirm';
    default:
      return 'OK';
  }
}

/** How much of the public log, and how many of the player's fixes, a card report can look back on. */
const LOG_KEPT = 30;
/** Lines the rules events have confirmed, to tell them from chat: more than are reported, as chat lies between them. */
const LOG_CONFIRMED = 200;
const FIXES_KEPT = 20;
const FIXES_REPORTED = 5;

interface MadeFix {
  turn: number;
  /** The objects it named, and what each became since. */
  ids: string[];
  /** The commander card key the fix named, if it named one. */
  key: string | null;
  op: Record<string, string | number | boolean>;
}

/** Every string anywhere in a value: a fix names objects under several keys. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(stringsIn) : [];
}

/** How long a changed card glows after an event. */
export const FLASH_MS = 1600;

/** Events that make an action impossible to undo (the server's rule: draws, shuffles, reveals, ...). */
export function isFinalEvent(e: GameEvent): boolean {
  const k = e.e.k;
  if (k === 'draw' || k === 'shuffle' || k === 'reveal' || k === 'mulligan') return true;
  return k === 'zone' && (e.e as { from: string }).from === 'library';
}

/**
 * A sound for a rules event that the table's own sounds (worked out from the change between two
 * views) cannot hear: the engine gives a card a new id when it changes zones, so a creature dying
 * or being exiled, and an instant or sorcery being cast, look like nothing to them.
 */
/**
 * The commander tax the view carries (newer engines: players[].commanderTax, in generic mana, CR 903.8);
 * null when no player has it, so the client falls back to counting casts.
 */
export function viewTax(view: SeatView | null): Map<string, number> | null {
  if (!view) return null;
  let out: Map<string, number> | null = null;
  for (const p of view.players) {
    const tax = (p as { commanderTax?: unknown }).commanderTax;
    if (!tax || typeof tax !== 'object') continue;
    out ??= new Map();
    for (const [k, n] of Object.entries(tax as Record<string, unknown>)) if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out.set(k, n);
  }
  return out;
}

export function soundFor(e: GameEvent): 'destroyed' | 'exiled' | 'instant' | 'sorcery' | 'combat' | 'phase' | null {
  const b = e.e as { k: string; from?: string; to?: string; step?: string; combat?: boolean; n?: number; lki?: { types?: string[] } | null };
  if (b.k === 'damage') return b.combat && (b.n ?? 0) > 0 ? 'combat' : null;
  // The steps a player would call a new phase; the turn's own sound covers its beginning.
  if (b.k === 'step') return b.step === 'beginCombat' || b.step === 'main2' || b.step === 'end' ? 'phase' : null;
  if (b.k !== 'zone') return null;
  if (b.from === 'battlefield' && b.to === 'graveyard') return 'destroyed';
  if (b.from === 'battlefield' && b.to === 'exile') return 'exiled';
  if (b.to === 'stack' && b.from !== 'stack') {
    const types = b.lki?.types ?? [];
    if (types.includes('instant')) return 'instant';
    if (types.includes('sorcery')) return 'sorcery';
  }
  return null;
}

/** The objects and players an event touches, for the table to flash. */
export function touched(e: GameEvent): { objs: string[]; seats: number[] } {
  const b = e.e as Record<string, unknown>;
  const objs: string[] = [];
  const seats: number[] = [];
  const obj = (x: unknown): void => {
    if (typeof x === 'string') objs.push(x);
  };
  const target = (t: unknown): void => {
    if (t && typeof t === 'object') {
      const r = t as { obj?: unknown; player?: unknown };
      obj(r.obj);
      if (typeof r.player === 'number') seats.push(r.player);
    }
  };
  obj(b.obj);
  obj(b.new);
  obj(b.src);
  obj(b.attacker);
  target(b.to);
  target(b.on);
  target(b.target);
  if ((b.k === 'life' || b.k === 'lost' || b.k === 'mana') && typeof b.seat === 'number') seats.push(b.seat);
  return { objs, seats };
}

export class RulesController {
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  private pending: { v: number; action: Action; anchor: Anchor } | null = null;
  private finalSeen = false;
  /**
   * What to send once the action just sent is accepted. It hangs on that action: the first newer
   * view either shows the action taken (accepted) and the follow-up is sent on it, or it is of a
   * table another seat changed first, which the player has not seen, and the follow-up is dropped.
   * mine: the server's word that the newest action on the table is this seat's own and can be
   * taken back, when it says.
   */
  private follow: { afterV: number; accepted: (mine: boolean | undefined) => boolean; next: (view: SeatView) => Action | null; rest?: Action[] } | null = null;
  /** Since when the game has been waiting on the viewer without them acting; null when it is not. */
  private waitSince: number | null = null;
  /** The permanent the viewer last tapped for mana, while that can still be taken back with undo. */
  lastManaTap: string | null = null;
  private draftOf: PromptDraft | null = null;
  /** The prompt last compared with the draft's: `draft` is read many times for every card. */
  private comparedPrompt: object | null = null;
  /** Tokens asked for before their texts could be read (tokenText.ts), oldest first. */
  private readonly tokens: { msg: ClientMsg; anchor: Anchor }[] = [];
  private namesFor: { of: SeatView; players: readonly unknown[] | undefined; names: Names } | null = null;
  private seats = new Map<string, number>();
  private readonly castsFromCommand = new Map<string, number>();
  private readonly castObj = new Map<string, string>();
  readonly flashObjs = new Map<string, number>();
  readonly flashSeats = new Map<number, number>();

  /** The last refusal, until it is dismissed or the table changes. */
  refusal: Refusal | null = null;
  private readonly ruleLines: string[] = [];
  /** The last refusal, also once it is gone: what a card report looks back on. */
  lastRefusal: { reason: string; turn: number } | null = null;
  private fixes: MadeFix[] = [];
  /**
   * The fixes sent and not answered yet, oldest first, as the server answers them in that order: a
   * refused one is forgotten, and one was made once its own event says so.
   */
  private sentFixes: MadeFix[] = [];
  /**
   * Whether the server will take an undo now. A server that says so with each view (rulesView.undo)
   * is believed; an older one is guessed at: the viewer acted last and nothing final happened.
   */
  undoable = false;
  /** The highest event seq seen; -1 after an undo (the server's seqs go back). */
  lastSeq = -1;
  /** A line to show the player (a stale click, an action that is not available). */
  notice: string | null = null;
  /** Called with sounds the table should play for events (slot ids of audio/slots.ts). */
  onSound: ((slots: string[]) => void) | null = null;
  /** The table shows what happened: every batch of events, for the keyword effects. */
  onEvents: ((events: GameEvent[]) => void) | null = null;

  constructor(
    private readonly link: RulesLink,
    /** The card database, for tokens made with the fix tool. */
    private readonly translateContext: Pick<TranslateContext, 'card'> & { knows?: (name: string, print: Print) => boolean } = {},
    private readonly now: () => number = () => Date.now(),
  ) {
    this.off = link.onRules((m) => this.take(m));
    void loadTokenReader();
  }

  destroy(): void {
    this.off();
    this.listeners.clear();
  }

  /** Something the features draw changed (not a new view: that comes through the room). */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  private changed(): void {
    for (const cb of [...this.listeners]) cb();
  }

  private readonly whys = new Map<string, { asked: number; reasons: string[] }>();

  /**
   * Why the card cannot be played, as last answered; empty when it can or nothing is known yet.
   * Asks the server once per card and state of the table.
   */
  why(obj: string): string[] {
    const view = this.view;
    if (!view || this.spectator) return [];
    const known = this.whys.get(obj);
    if (known?.asked !== view.v && this.link.send({ t: 'rulesWhy', obj })) this.whys.set(obj, { asked: view.v, reasons: known?.reasons ?? [] });
    return this.whys.get(obj)?.reasons ?? [];
  }

  /**
   * The cards under a merged permanent (CR 731), the upper ones first: the name, null for one that lies face
   * down and is not this player's to know, and whether it gives the permanent its abilities (nothing face
   * down does, CR 708.2a).
   */
  under(obj: string): { name: string | null; gives: boolean }[] {
    const whole = this.object(obj);
    return whole?.under?.map((u) => ({ name: u?.name ?? null, gives: u !== null && !u.faceDown && !whole.faceDown })) ?? [];
  }

  /** The printing of the card a stack item is of, when the server says and this player's database knows it. */
  printOf(id: string, name: string): Print {
    const print = this.link.rules.prints?.[id];
    return print && this.translateContext.knows?.(name, print) !== false ? print : { set: '', num: '' };
  }

  /** The player is out and watches the others: the game is then shown and answered as a spectator's. */
  onlooking = false;
  private onlooked: { of: SeatView; as: SeatView } | null = null;

  get view(): SeatView | null {
    const view = this.link.rules.view;
    if (!this.onlooking || !view || view.viewer === null) return view;
    if (this.onlooked?.of !== view) this.onlooked = { of: view, as: { ...view, viewer: null, hand: [], myPrompt: null, myActions: [] } };
    return this.onlooked.as;
  }

  get spectator(): boolean {
    return this.link.spectator || this.view?.viewer === null;
  }

  get seat(): number | null {
    return this.view?.viewer ?? null;
  }

  /** Names of players and objects for the current view. */
  get names(): Names {
    const view = this.view;
    if (!view) return { players: [], objects: new Map(), stack: [] };
    // By the view itself, not its number: a player who is out has two of the same number, with and without a hand.
    if (this.namesFor?.of !== view || this.namesFor.players !== this.link.view?.players) {
      this.seats = commanderSeatsOf(view, this.seats);
      this.namesFor = { of: view, players: this.link.view?.players, names: { players: (this.link.view?.players ?? []).map((p) => p.name), objects: objectsById(view), stack: view.stack } };
    }
    return this.namesFor.names;
  }

  /** The seat each commander card key belongs to, as far as the views have shown. */
  get commanderSeats(): ReadonlyMap<string, number> {
    void this.names;
    return this.seats;
  }

  /**
   * Commander tax in mana by card key: from the view when the engine sends it (players[].commanderTax),
   * else counted from the casts this client saw.
   */
  get tax(): ReadonlyMap<string, number> {
    const fromView = viewTax(this.view);
    if (fromView) return fromView;
    return new Map([...this.castsFromCommand].map(([k, n]) => [k, 2 * n]));
  }

  object(id: string): ObjectView | undefined {
    return this.names.objects.get(id);
  }

  /** The viewer's card database entry for a card name, when the controller was given the database. */
  cardData(name: string): Card | undefined {
    return this.translateContext.card?.(name);
  }

  /** The legal actions for one object (play, cast, abilities, mana). */
  hintsFor(id: string): ActionHint[] {
    return (this.view?.myActions ?? []).filter((h) => h.obj === id && h.action.t !== 'pass' && h.action.t !== 'cancel');
  }

  /** The prompt being answered, with what the player has picked so far. */
  get draft(): PromptDraft | null {
    const prompt = this.view?.myPrompt ?? null;
    if (!prompt) {
      this.draftOf = null;
      return null;
    }
    if (this.draftOf && this.comparedPrompt === prompt) return this.draftOf;
    this.comparedPrompt = prompt;
    if (this.draftOf?.id !== prompt.id || JSON.stringify(this.draftOf.prompt.body) !== JSON.stringify(prompt.body)) this.draftOf = new PromptDraft(prompt, (id) => this.view?.battlefield.find((o) => o.id === id)?.rules?.pt?.[0] ?? 0);
    return this.draftOf;
  }

  // ---- sending -----------------------------------------------------------------------------------

  /** Sends one engine action for the current view. */
  act(action: Action, anchor: Anchor = null): boolean {
    const view = this.view;
    if (!view) return false;
    if (this.spectator) return this.say('Spectators can only watch.');
    this.refusal = null;
    this.notice = null;
    this.follow = null;
    const picked = this.outsidePick(action, view.v);
    if (picked === 'tooLarge') return this.say('The cards you chose have too much text to send at once. Choose fewer of them.');
    // Noted before the send: the answer may come back at once, with the card already moved.
    const fix = action.t === 'fix' ? this.noteFix(action.op) : null;
    if (fix) this.sentFixes.push(fix);
    const sent = this.link.send(picked ?? { t: 'rules', action, v: view.v });
    if (!sent && fix) {
      this.fixes = this.fixes.filter((f) => f !== fix);
      this.sentFixes = this.sentFixes.filter((f) => f !== fix);
    }
    if (sent) {
      this.lastManaTap = action.t === 'manaAbility' ? action.obj : null;
      this.waitSince = null;
      this.pending = { v: view.v, action, anchor };
      this.finalSeen = action.t === 'concede' || (action.t === 'fix' && ['draw', 'mill', 'shuffle', 'reveal', 'look'].includes(action.op.op));
    }
    this.changed();
    return sent;
  }

  /** The message for an answer that brings in cards from outside the game: the room needs their data with it. */
  private outsidePick(action: Action, v: number): ClientOut | 'tooLarge' | null {
    if (action.t !== 'answer' || action.answer.k !== 'outside' || action.answer.defs.length === 0) return null;
    const brought = this.draft?.brought ?? [];
    const message = { t: 'rulesOutside' as const, prompt: action.prompt, picks: brought.map((b) => b.ref), v };
    const cards = outsideCards(brought.map((b) => b.cards), message);
    return cards === null ? 'tooLarge' : { ...message, cards };
  }

  /**
   * The newest public lines of the rules log. The room's log has chat in it, which is always
   * "Name: words": a line of that shape is kept only when the rules events have said it too, or it
   * is a turn's step. So it also reaches back to before a reload. A step must name a player and a
   * real step, so that a chat line shaped like one can say nothing of its own.
   */
  get publicLog(): string[] {
    const confirmed = new Set(this.ruleLines);
    const players = new Set(this.names.players);
    // Chat starts with its speaker's name: "Turn 7 (Bob): upkeep." is chat if a player is called "Turn 7 (Bob)".
    const isStep = (line: string): boolean => {
      if ([...players].some((name) => line.startsWith(name + ': '))) return false;
      const step = STEP.exec(line);
      return step !== null && players.has(step[2]!) && STEP_WORDS.has(step[3]!);
    };
    return (this.link.view?.log ?? []).filter((l) => confirmed.has(l) || isStep(l) || !l.includes(': ')).slice(-LOG_KEPT);
  }

  private noteFix(op: FixOp): MadeFix {
    const known = new Set([...this.names.objects.keys(), ...this.names.stack.map((s) => s.id)]);
    const ids = [...new Set(stringsIn(op).filter((s) => known.has(s)))];
    // Only the plain settings of the fix: never an id, so never which other cards it named.
    const plain = Object.entries(op).filter((e): e is [string, string | number | boolean] => e[0] !== 'obj' && e[0] !== 'card' && ['string', 'number', 'boolean'].includes(typeof e[1]) && !known.has(String(e[1])));
    // Commander fixes name the card by its key, which stays with it from zone to zone.
    const key = 'card' in op && typeof op.card === 'string' ? op.card : null;
    const made: MadeFix = { turn: this.view?.turn.number ?? 0, ids, key, op: Object.fromEntries(plain) };
    this.fixes = [...this.fixes, made].slice(-FIXES_KEPT);
    return made;
  }

  /** The fixes this player just made to a card. */
  fixesOn(id: string): { turn: number; op: MadeFix['op'] }[] {
    const key = this.object(id)?.card;
    return this.fixes.filter((f) => f.ids.includes(id) || (f.key !== null && f.key === key)).slice(-FIXES_REPORTED).map((f) => ({ turn: f.turn, op: { ...f.op } }));
  }

  /** A line for the player, such as "Report saved". */
  tell(text: string): void {
    this.notice = text;
    this.changed();
  }

  answer(answer: Answer, anchor: Anchor = null): boolean {
    const prompt = this.view?.myPrompt;
    if (!prompt) return false;
    return this.act({ t: 'answer', prompt: prompt.id, answer }, anchor);
  }

  fix(op: FixOp, anchor: Anchor = null): boolean {
    return this.act({ t: 'fix', op }, anchor);
  }

  /** The question must be answered on its own buttons: Space, pressed to move the game along, would turn down a free card. */
  get mustPick(): boolean {
    const body = this.view?.myPrompt?.body;
    return body?.k === 'yesNo' && body.pick === true;
  }

  /** What the big button does now: the prompt's default, cancel a payment that cannot be made, or pass. Null: nothing. */
  primaryAction(): { action: Action; label: string } | null {
    const view = this.view;
    if (!view || this.spectator || this.mustPick) return null;
    const prompt = view.myPrompt;
    if (prompt) {
      // A cost to attack or block is no cast to cancel: its default takes the declaration back.
      if (prompt.body.k === 'pay' && prompt.body.plan === null && !prompt.body.declaring) return { action: { t: 'cancel' }, label: 'Cancel' };
      const draft = this.draft;
      const own = draft?.answer() ?? null;
      const answer = own && draft?.problem() === null ? own : prompt.default;
      return { action: { t: 'answer', prompt: prompt.id, answer }, label: primaryLabel(this.names, prompt, answer, answer !== prompt.default) };
    }
    const pass = view.myActions.find((h) => h.action.t === 'pass');
    // A step chosen by hand waits for this: with something on the stack, a pass only resolves it.
    const moves = view.turn.held === this.seat && view.stack.length === 0;
    return pass ? { action: pass.action, label: moves ? 'Move to Next Step' : 'Pass' } : null;
  }

  /**
   * Sends several actions one after another, each on the view that follows the one before (an
   * action names the version it was chosen on). It stops at the first that the game no longer offers
   * or refuses. For a pile of lands tapped at once, and a fix made to several cards: the same actions as one on each.
   */
  actEach(actions: readonly Action[], anchor: Anchor = null): boolean {
    const [first, ...rest] = actions;
    const view = this.view;
    if (!first || !view) return false;
    const sent = this.act(first, anchor);
    const next = rest[0];
    if (sent && next) {
      const wanted = JSON.stringify(next);
      this.follow = { afterV: view.v, accepted: (mine) => mine !== false, next: (v) => (next.t === 'fix' || v.myActions.some((h) => JSON.stringify(h.action) === wanted) ? next : null), rest: rest.slice(1) };
    }
    return sent;
  }

  /** How long the game has been waiting on the viewer, in ms; null when it is not waiting on them. */
  waitingOnMeFor(): number | null {
    const view = this.view;
    const me = this.seat;
    if (!view || me === null || view.result || !view.waiting.some((w) => w.seat === me)) {
      this.waitSince = null;
      return null;
    }
    this.waitSince ??= this.now();
    return this.now() - this.waitSince;
  }

  /** Something only the screen shows changed (a typed number): the features draw again. */
  touch(): void {
    this.changed();
  }

  primary(anchor: Anchor = null): boolean {
    const p = this.primaryAction();
    return p ? this.act(p.action, anchor) : false;
  }

  /**
   * Passes now and keeps passing: to the end of this turn, until the viewer's next one, or until
   * something happens. One setting is all it takes: the engine does the passing (rules passing.ts).
   */
  passUntil(kind: 'endOfTurn' | 'myTurn' | 'change', anchor: Anchor = null): boolean {
    const view = this.view;
    const me = this.seat;
    if (!view || me === null) return false;
    const stops = view.players[me]?.stops;
    if (!stops) return false;
    const passUntil: StopPrefs['passUntil'] = kind !== 'change' ? { k: kind, turn: view.turn.number } : { k: 'change', sinceSeq: Math.max(0, this.lastSeq + 1) };
    return this.act({ t: 'setStops', stops: { ...stops, passUntil } }, anchor);
  }

  /** Why the viewer's "pass until" stopped, or what it waits at; null when it did not. */
  get passStopped(): string | null {
    const view = this.view;
    const me = this.seat;
    const why = me === null ? undefined : view?.players[me]?.passStop;
    if (!view || !why) return null;
    return passStopText(this.names, why, view.combat?.attackers.some((a) => a.defender === me && a.target !== null && 'player' in a.target) ?? true);
  }

  stopPassing(): boolean {
    const view = this.view;
    const me = this.seat;
    const stops = me === null ? null : view?.players[me]?.stops;
    return stops ? this.act({ t: 'setStops', stops: { ...stops, passUntil: null } }) : false;
  }

  setStops(stops: StopPrefs): boolean {
    return this.act({ t: 'setStops', stops });
  }

  undo(): boolean {
    if (this.spectator) return this.say('Spectators can only watch.');
    this.refusal = null;
    this.lastManaTap = null;
    return this.link.send({ t: 'undo' });
  }

  /** Gives the default answer for a disconnected seat the game is waiting on. */
  actFor(seat: number): boolean {
    if (this.spectator) return this.say('Spectators can only watch.');
    return this.link.send({ t: 'rulesActFor', seat });
  }

  /** "Do it anyway": the refused action's fix. */
  doItAnyway(): boolean {
    const fix = this.refusal?.fix;
    if (!fix) return false;
    const anchor = this.refusal?.anchor ?? null;
    this.refusal = null;
    return this.act(fix, anchor);
  }

  dismissRefusal(): void {
    this.refusal = null;
    this.changed();
  }

  /** A manual table control used in a rules room (menus, drag and drop, life buttons). */
  sendManual(msg: ClientMsg, anchor: Anchor = null): boolean {
    if (msg.t !== 'token' || !this.view) return this.sendNow(msg, anchor);
    this.tokens.push({ msg, anchor });
    let sent = true;
    withTokenReader(() => (sent = this.sendTokens()));
    return sent;
  }

  /** The tokens asked for while their texts could not be read yet: the first call sends them all, each on the view that shows the one before. */
  private sendTokens(): boolean {
    const tokens = this.tokens.splice(0);
    const [first] = tokens;
    if (!first) return true;
    const view = this.view;
    const actions = view ? tokens.map((t) => this.translate(t.msg, view)).flatMap((out) => (out.kind === 'action' ? [out.action] : [])) : [];
    return actions.length > 1 ? this.actEach(actions, first.anchor) : this.sendNow(first.msg, first.anchor);
  }

  private translate(msg: ClientMsg, view: SeatView): ReturnType<typeof translateManual> {
    return translateManual(msg, view, {
      ...this.translateContext,
      commanderOf: (seat) => [...this.commanderSeats].find(([, s]) => s === seat)?.[0] ?? null,
      casts: (key) => {
        const tax = viewTax(this.view)?.get(key);
        return tax === undefined ? (this.castsFromCommand.get(key) ?? 0) : Math.round(tax / 2);
      },
    });
  }

  private sendNow(msg: ClientMsg, anchor: Anchor): boolean {
    const view = this.view;
    if (!view) return this.link.send(msg);
    const out = this.translate(msg, view);
    if (out.kind === 'action') return this.act(out.action, anchor);
    if (out.kind === 'room') {
      if (this.spectator) return this.say('Spectators can only watch.');
      if (out.msg.t === 'undo') return this.undo();
      return this.link.send(out.msg);
    }
    if (out.why) this.say(out.why);
    return false;
  }

  /** A player clicked an object on the table while a prompt wants objects: true when the draft took it. */
  pickObject(id: string): boolean {
    const draft = this.draft;
    if (!draft?.clickObj(id)) return false;
    this.changed();
    return true;
  }

  pickPlayer(seat: number): boolean {
    const draft = this.draft;
    if (!draft?.clickPlayer(seat)) return false;
    this.changed();
    return true;
  }

  private say(text: string): false {
    this.tell(text);
    return false;
  }

  /** Whether an object glows from a recent event. */
  flashing(id: string): boolean {
    const until = this.flashObjs.get(id);
    return until !== undefined && until > this.now();
  }

  seatFlashing(seat: number): boolean {
    const until = this.flashSeats.get(seat);
    return until !== undefined && until > this.now();
  }

  // ---- what the room says ----------------------------------------------------------------------

  private take(m: RulesIn): void {
    switch (m.t) {
      case 'rulesView':
        this.viewArrived(m.view, m.undo);
        if (typeof m.undo === 'boolean') this.undoable = m.undo;
        break;
      case 'rulesEvents':
        this.ruleLines.push(...(m.lines ?? []));
        this.ruleLines.splice(0, this.ruleLines.length - LOG_CONFIRMED);
        this.events(m.events);
        break;
      case 'rulesRefused': {
        const anchor = this.pending?.anchor ?? null;
        this.pending = null;
        this.follow = null;
        const refused = this.sentFixes.shift();
        this.fixes = this.fixes.filter((f) => f !== refused);
        if (!m.stale) this.lastRefusal = { reason: m.reason, turn: this.view?.turn.number ?? 0 };
        if (m.stale) {
          // The view in it already replaced ours: the click was for a table that is gone.
          this.undoable = false;
          this.refusal = { reason: m.reason, fix: null, stale: true, anchor };
          this.draftOf = null;
        } else this.refusal = { reason: m.reason, fix: m.fix ?? null, stale: false, anchor };
        this.changed();
        break;
      }
      case 'rulesWhy': {
        const asked = this.whys.get(m.obj)?.asked ?? m.v;
        this.whys.set(m.obj, { asked, reasons: m.reasons });
        this.changed();
        break;
      }
      case 'rulesSummary':
        // This comes with a new connection, whose old answers will never arrive, and also when another
        // player's name changes. The list is cleared for both: a fix still unanswered at that moment and
        // then refused stays in the card report, which the player can see and take out by hand.
        this.sentFixes = [];
        break;
      case 'rulesUndone':
        this.undoable = false;
        this.pending = null;
        this.follow = null;
        this.lastSeq = -1;
        this.draftOf = null;
        this.refusal = null;
        break;
      default:
        break;
    }
  }

  private viewArrived(view: SeatView, mine?: boolean): void {
    if (this.pending && view.v === this.pending.v + 1) this.undoable = !this.finalSeen;
    else if (!this.pending || view.v > this.pending.v + 1) this.undoable = false;
    if (this.pending && view.v > this.pending.v) this.pending = null;
    else if (!this.pending) this.lastManaTap = null;
    this.finalSeen = false;
    if (this.refusal && !this.refusal.stale) this.refusal = null;
    const follow = this.follow;
    if (follow && view.v > follow.afterV) {
      this.follow = null;
      // Not the answer to the action it hangs on: the table changed under it, so nothing more is sent.
      if (!follow.accepted(mine)) return;
      const next = follow.next(view);
      const rest = follow.rest ?? [];
      if (next) queueMicrotask(() => void (rest.length > 0 ? this.actEach([next, ...rest]) : this.act(next)));
    }
  }

  private events(events: GameEvent[]): void {
    this.onEvents?.(events);
    const until = this.now() + FLASH_MS;
    for (const [id, t] of this.flashObjs) if (t <= this.now()) this.flashObjs.delete(id);
    for (const e of events) {
      this.lastSeq = Math.max(this.lastSeq, e.seq);
      if (this.pending && isFinalEvent(e)) this.finalSeen = true;
      const b = e.e as Record<string, unknown> & { k: string };
      // A card that changes zone becomes a new object (CR 400.7): its fixes go with it.
      if (b.k === 'zone' && typeof b.new === 'string') {
        for (const f of this.fixes) if (f.ids.includes(String(b.old))) f.ids.push(b.new);
      }
      if (b.k === 'fix' && b.seat === this.seat) this.sentFixes.shift();
      if (b.k === 'cancelled') {
        // CR 734.1: the cast was taken back; what was shown for it no longer holds.
        const obj = String(b.obj);
        this.flashObjs.delete(obj);
        const key = this.castObj.get(obj);
        if (key !== undefined) {
          this.castsFromCommand.set(key, Math.max(0, (this.castsFromCommand.get(key) ?? 0) - 1));
          this.castObj.delete(obj);
        }
        if (this.draftOf?.prompt.for === obj) this.draftOf = null;
        continue;
      }
      if (b.k === 'zone' && b.from === 'command' && b.to === 'stack' && typeof b.card === 'string') {
        this.castsFromCommand.set(b.card, (this.castsFromCommand.get(b.card) ?? 0) + 1);
        if (typeof b.new === 'string') this.castObj.set(b.new, b.card);
      }
      if (b.k === 'fix' && (b.op as FixOp).op === 'commanderCasts') {
        const op = b.op as Extract<FixOp, { op: 'commanderCasts' }>;
        this.castsFromCommand.set(op.card, op.set);
      }
      const sound = soundFor(e);
      if (sound) this.onSound?.([sound]);
      if (b.k === 'attack' && this.seat !== null && (b.target as Target | null) && 'player' in (b.target as Target) && (b.target as { player: number }).player === this.seat) {
        this.onSound?.(['attacked']);
      }
      const t = touched(e);
      for (const id of t.objs) this.flashObjs.set(id, until);
      for (const s of t.seats) this.flashSeats.set(s, until);
    }
  }
}
