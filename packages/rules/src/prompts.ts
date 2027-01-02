// Prompts: every decision the game asks a player for, besides what to do with priority, and the
// shape of each answer. Types only, plus a structural check of answers.
//
// Every prompt is plain JSON and carries a default answer that is always legal, so a game can
// never deadlock on an absent player (CR 101.4 and docs/RULES-ENGINE.md sections 2.4, 7).
// Whether an answer is LEGAL is decided by the module that asked (contracts.PROMPT_OWNER);
// isAnswerShape below only checks that it is the right kind of answer and well formed.
import type { Alike, CostIR, ObjectFilter, TargetReq } from './ir.js';
import type { ManaType, ObjId, Seat, Target, ZoneName } from './state.js';
import type { Color } from '@proxytable/shared';

/**
 * A concrete way to pay a cost (CR 601.2g-h), from payment.planPayment or edited by the player:
 * mana abilities to activate first, then which mana of the pool to spend.
 */
export interface PaymentPlan {
  /** Mana abilities to activate, in order: the source, the ability's index in its Derived.abilities, and the mana to take when the ability offers a choice. */
  taps: { source: ObjId; ability: number; produce: ManaType[] }[];
  /** Indexes into the player's pool, as it will be after the taps, of the mana to spend. */
  fromPool: number[];
  /** Life paid for Phyrexian symbols (CR 107.4f). */
  life: number;
  /** The value of X the plan pays for. */
  x: number | null;
}

/** One attacker's choices in a declare-attackers prompt: what it may attack (CR 508.1b). */
export interface AttackOption { id: ObjId; targets: Target[];
  /** What attacking targets[i] costs its controller (CR 508.1g), null where it is free; absent when no target costs anything. */
  costs?: (CostIR | null)[] }
/** One potential blocker: which attackers it may block and how many at once (CR 509.1a-b). */
export interface BlockOption { id: ObjId; canBlock: ObjId[]; maxBlocks: number;
  /** It blocks if able (CR 509.1c); the declaration is checked as a whole. */
  must?: true;
  /** What blocking with it costs its controller (CR 509.1d). */
  cost?: CostIR }
/** One waiting trigger in an ordering prompt. */
export interface TriggerOption { id: string; source: ObjId | null; text: string }

/** What is being asked. The comment on each line is the rule and the answer it takes. */
export type PromptBody =
  /**
   * CR 103.5: keep the hand of handSize cards or mulligan; free: this mulligan costs no card (103.5c).
   * bottom: how many of them keeping puts on the bottom; not there from an older engine, nor when none.
   */
  | { k: 'mulligan'; handSize: number; free: boolean; bottom?: number }
  /** CR 103.5: put n cards from hand on the bottom of the library, in the order answered. */
  | { k: 'bottom'; n: number; from: ObjId[] }
  /** CR 601.2c: choose targets; legal[i] lists the candidates for reqs[i]. */
  /** now: new targets are being chosen (CR 115.7d), and these are the present ones: each may stay, legal or not. */
  | { k: 'targets'; reqs: TargetReq[]; legal: Target[][]; now?: Target[][] }
  /** CR 601.2b, 700.2: choose between min and max of these modes. orNone: or none at all ("you may choose two"). */
  | { k: 'modes'; min: number; max: number; texts: string[]; orNone?: true; /** What each mode is worth: those chosen are worth no more than max together (CR 700.2i). */ worth?: number[] }
  /** CR 107.3a: announce X. max is the most the player could pay; null when unbounded. */
  /** min: "X can't be 0". */
  /** only: X is one of these, as the mana value of something given for it ("discard a card with mana value X"). */
  | { k: 'x'; max: number | null; min?: number; only?: number[] }
  /** CR 601.2d: divide total among the targets, at least min each; most[i], when given, is all that among[i] can take. */
  | { k: 'divide'; total: number; among: Target[]; min: number; /** Not all of it has to be given out. */ upTo?: true; most?: number[]; /** What of among[i] the share is taken from, when that has to be said (its shield counters, its charge counters). */ of?: string[] }
  /**
   * CR 601.2g-h: pay a cost. plan is the engine's proposal, null when it found none. While this
   * prompt is up the player may activate mana abilities (CR 605.3a) or cancel (CR 734.1).
   */
  | { k: 'pay'; cost: CostIR; plan: PaymentPlan | null;
      /** What changed the cost of the spell being paid for, each in words ("{1} less (Sky Warden)"), CR 601.2f; absent when nothing did. */
      changes?: string[];
      /** What the plan takes besides tapping, for each source that costs more ("Test Staff: pay 2 life"); absent when it only taps. */
      takes?: string[];
      /**
       * The cost is for a declaration of attackers or blockers (CR 508.1g-j, 509.1d-g), not for
       * anything on the stack: the answer may then be back, which takes the declaration back.
       */
      declaring?: 'attack' | 'block' }
  /** CR 603.3b: order the triggers you control that are going on the stack; the first answered goes on first (resolves last). */
  | { k: 'orderTriggers'; items: TriggerOption[] }
  /** CR 508.1: declare attackers. must lists creatures required to attack if able (508.1d). */
  | { k: 'attackers'; options: AttackOption[]; must: ObjId[]; /** When one attacks, all that can must. */ together?: true }
  /** CR 509.1: declare blockers, for one defending player (802.4). */
  | { k: 'blockers'; options: BlockOption[];
      /** Attackers one creature alone can't block, and how many it takes (menace, "except by three or more creatures", CR 509.1b). */
      needs?: Record<ObjId, number> }
  /**
   * CR 510.1c-d: assign one attacker's (or blocker's) combat damage among what it may damage.
   * recipients are in the suggested order; lethal[i] is what recipients[i] still needs to be
   * destroyed; trample: the last recipient is the player or planeswalker attacked (702.19).
   */
  | { k: 'assignDamage'; source: ObjId; total: number; recipients: Target[]; lethal: number[]; trample: boolean }
  /** CR 616.1: choose which replacement effect applies first. */
  | { k: 'replacement'; options: string[] }
  /** CR 903.9b (as it would move) or 704.6d (from graveyard or exile): put your commander in the command zone? */
  | { k: 'commanderToCommand'; obj: ObjId; from: ZoneName; to: ZoneName }
  /** "You may ...". */
  /** pick: the answer is the player's own to give (a card played for free would be lost by a No they did not mean): a client offers no ready answer on its one-key button. */
  /** loop: whether another player's loop may be repeated (loops.ts); no is "I want to respond". Players are "Seat 1". */
  | { k: 'yesNo'; text: string; pick?: true; loop?: { by: Seat; times: number; steps: string[]; changes: string[]; /** The loop never ends: yes agrees that the game is a draw (CR 104.4b); times is then the most it can run before somebody stops it. */ draw?: true; /** Somebody said they could stop it, and three rounds went by. */ again?: true } }
  /** Choose between min and max of these objects: discard, sacrifice, search. */
  | { k: 'chooseObjects'; from: ObjId[]; min: number; max: number; text: string;
      /** Crew (CR 702.122a): the objects chosen must have this much power between them, or more (crew.ts checks the answer). */
      totalPower?: number;
      /** With totalPower: for teamwork (CR 702.194a), not to crew. */
      team?: true;
      /** With totalPower: to saddle a Mount (CR 702.171a), not to crew. */
      saddle?: true;
      /** "may put two": as many as there may be, or none (CR 608.2d, 609.3). */
      allOrNone?: true;
      /** "that each have different names" (CR 201.2a): an answer with two cards of one name is refused (answers.ts). */
      differentNames?: true | 'power' | 'toughness' | 'manaValue';
      /** With differentNames of a number: what each of them has (a power may be below 0), as the answer is judged by. */
      numbers?: Record<ObjId, number>;
      /** "For each of those permanents, a card with the same name as that permanent": how many of each name, in lower case, an answer may have (answers.ts). */
      perName?: Record<string, number>;
      /** "with total mana value 4 or less" (CR 608.2d): what those chosen have between them; values says what each has (answers.ts checks it). */
      atMost?: { stat: 'power' | 'toughness' | 'manaValue'; n: number; values: Record<ObjId, number> }
      /** Collect evidence (CR 701.59a): what those chosen must have between them, or more; values as for atMost. */
      atLeast?: { stat: 'power' | 'toughness' | 'manaValue'; n: number; values: Record<ObjId, number> }
      /** "that share a land type" (CR 205.3i): an answer whose cards have no land type in common is refused (answers.ts). */
      shareLandType?: true;
      /** "Two that share a card type" (CR 205.2a), "three with different names": an answer whose cards do not go together is refused (answers.ts). */
      alike?: Alike;
      /** A swarm that is chosen stays whole, where any other answer takes one token out of it (swarm.ts). */
      whole?: true }
  /**
   * CR 400.11b: choose up to max cards you own from outside the game. The engine holds only the cards the
   * game was given, so the client looks through the player's own card files with filter (outside.ts
   * outsideFits) and its server adds the chosen cards' definitions to the library before the answer is applied.
   */
  | { k: 'outside'; filter: ObjectFilter; max: number; text: string;
      /** The color identity of their commanders (CR 903.4): a client says which cards are outside it, nothing is refused for it. */
      identity: Color[];
      /** "... or choose a face-up card you own in exile": the ones that fit. */
      exile?: ObjId[] }
  | { k: 'choosePlayer'; options: Seat[]; text: string }
  | { k: 'chooseColor'; options: Color[]; text: string }
  | { k: 'chooseNumber'; min: number; max: number; text: string }
  /** Choose a card type, a creature type or any other word from a list; free: any text is allowed. */
  | { k: 'chooseType'; options: string[]; free: boolean; text: string }
  /** CR 704.5j: choose which of your legendary permanents with the same name to keep. */
  | { k: 'legend'; objs: ObjId[] }
  /** A partly understood stack object: apply the reading shown, or resolve by hand (docs 2.6). */
  | { k: 'confirmReading'; obj: ObjId; explained: string }
  /** The manual fallback: the controller carries the text out with fixes, then says done. obj is null for the loop guard's prompt. */
  | { k: 'resolveByHand'; obj: ObjId | null; text: string };

export type PromptKind = PromptBody['k'];
export type PromptBodyOf<K extends PromptKind> = Extract<PromptBody, { k: K }>;

/** The answer to each kind of prompt; an Answer's k always equals its prompt body's k. */
export type Answer =
  | { k: 'mulligan'; keep: boolean }
  | { k: 'bottom'; objs: ObjId[] }
  | { k: 'targets'; chosen: Target[][] }
  | { k: 'modes'; modes: number[] }
  | { k: 'x'; x: number }
  /** amounts[i] goes to among[i]. */
  | { k: 'divide'; amounts: number[] }
  /** A plan to carry out (the proposed one or the player's own); null: pay from the pool as it stands. */
  | { k: 'pay'; plan: PaymentPlan | null;
      /** Only for a payment that is 'declaring': do not pay, and declare again (CR 508.1, 509.1: an unpaid declaration is not made). */
      back?: true }
  /** The trigger ids, first on the stack first. */
  | { k: 'orderTriggers'; order: string[] }
  | { k: 'attackers'; attacks: { id: ObjId; target: Target }[] }
  | { k: 'blockers'; blocks: { id: ObjId; attackers: ObjId[] }[] }
  /** amounts[i] goes to recipients[i]. */
  | { k: 'assignDamage'; amounts: number[] }
  /** The index of the chosen option. */
  | { k: 'replacement'; choice: number }
  | { k: 'commanderToCommand'; move: boolean }
  /** after: only with a no to a loop: let it run so many times first, fewer than were asked for (CR 733.2b). */
  | { k: 'yesNo'; yes: boolean; after?: number }
  | { k: 'chooseObjects'; objs: ObjId[] }
  /** The definitions chosen (DefKey, of the player's own cards in the library), and what was chosen in exile; both empty: none. */
  | { k: 'outside'; defs: string[]; objs: ObjId[] }
  | { k: 'choosePlayer'; seat: Seat }
  | { k: 'chooseColor'; color: Color }
  | { k: 'chooseNumber'; n: number }
  | { k: 'chooseType'; type: string }
  | { k: 'legend'; keep: ObjId }
  /** apply: use the reading; false: resolve by hand instead. */
  | { k: 'confirmReading'; apply: boolean }
  | { k: 'resolveByHand'; done: true };

export type AnswerOf<K extends PromptKind> = Extract<Answer, { k: K }>;

export interface Prompt {
  /** Random (rng.newId with prefix "p"); the answer action names it. */
  id: string;
  /** Who must answer. */
  seat: Seat;
  /** The object the prompt is about, for the UI to point at. Only ever an object the seat may see. */
  for: ObjId | null;
  /** Text safe to show everyone ("choosing blockers"); it must not give away hidden information. */
  title: string;
  body: PromptBody;
  /** Always legal. Applied for a disconnected player and by the all-default test policy. */
  default: Answer;
  /** The body and the answer are for the seat only (a hand discard); others see just the title. */
  private: boolean;
}

/**
 * The prompts the game is waiting on. sequential: asked one at a time in the listed order
 * (APNAP, CR 101.4), each seat seeing earlier public answers; only the first unanswered prompt
 * may be answered. parallel: all at once, allowed only when the choices are hidden from each
 * other (CR 101.4a) so order cannot matter. answers is parallel to prompts; null is "not yet".
 * When every answer is in, the task on top of the agenda takes them (agenda.takeAnswers).
 */
export interface PromptGroup {
  order: 'sequential' | 'parallel';
  prompts: Prompt[];
  answers: (Answer | null)[];
}

// ---------------------------------------------------------------------------------------------
// Structural validation
// ---------------------------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isArrayOf = <T>(v: unknown, item: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(item);
const keysAre = (v: Record<string, unknown>, keys: string[]): boolean => {
  const own = Object.keys(v);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(v, k));
};

function isTarget(v: unknown): v is Target {
  if (!isRecord(v)) return false;
  if (keysAre(v, ['obj'])) return isString(v.obj);
  return keysAre(v, ['player']) && isCount(v.player);
}

function isPlan(v: unknown): v is PaymentPlan {
  if (!isRecord(v) || !keysAre(v, ['taps', 'fromPool', 'life', 'x'])) return false;
  const isTap = (t: unknown): t is PaymentPlan['taps'][number] =>
    isRecord(t) && keysAre(t, ['source', 'ability', 'produce']) && isString(t.source) && isCount(t.ability) && isArrayOf(t.produce, isString);
  return isArrayOf(v.taps, isTap) && isArrayOf(v.fromPool, isCount) && isCount(v.life) && (v.x === null || isCount(v.x));
}

/**
 * Whether answer is a well-formed answer to this prompt body: the same kind, exactly the
 * fields that kind has, each of the right type, and lists as long as the body fixes them
 * (one target list per requirement, one amount per recipient). It never looks at the game: an
 * answer that passes may still be illegal (too many targets, an object not offered), which is
 * for the asking module's validateAnswer to say. Safe on any input, including hostile JSON.
 */
export function isAnswerShape(body: PromptBody, answer: unknown): answer is Answer {
  if (!isRecord(answer) || answer.k !== body.k) return false;
  const a = answer;
  const has = (...keys: string[]): boolean => keysAre(a, ['k', ...keys]);
  switch (body.k) {
    case 'mulligan': return has('keep') && isBool(a.keep);
    case 'bottom': return has('objs') && isArrayOf(a.objs, isString);
    case 'targets':
      return has('chosen') && Array.isArray(a.chosen) && a.chosen.length === body.reqs.length
        && a.chosen.every((list) => isArrayOf(list, isTarget));
    case 'modes': return has('modes') && isArrayOf(a.modes, isCount);
    case 'x': return has('x') && isCount(a.x);
    case 'divide': return has('amounts') && isArrayOf(a.amounts, isCount) && a.amounts.length === body.among.length;
    case 'pay': return (has('plan') || (body.declaring !== undefined && has('plan', 'back') && a.back === true)) && (a.plan === null || isPlan(a.plan));
    case 'orderTriggers': return has('order') && isArrayOf(a.order, isString);
    case 'attackers':
      return has('attacks') && isArrayOf(a.attacks, (x): x is { id: ObjId; target: Target } =>
        isRecord(x) && keysAre(x, ['id', 'target']) && isString(x.id) && isTarget(x.target));
    case 'blockers':
      return has('blocks') && isArrayOf(a.blocks, (x): x is { id: ObjId; attackers: ObjId[] } =>
        isRecord(x) && keysAre(x, ['id', 'attackers']) && isString(x.id) && isArrayOf(x.attackers, isString));
    case 'assignDamage': return has('amounts') && isArrayOf(a.amounts, isCount) && a.amounts.length === body.recipients.length;
    case 'replacement': return has('choice') && isCount(a.choice);
    case 'commanderToCommand': return has('move') && isBool(a.move);
    case 'yesNo':
      return (has('yes') && isBool(a.yes)) || (body.loop !== undefined && has('yes', 'after') && a.yes === false && isCount(a.after));
    case 'chooseObjects': return has('objs') && isArrayOf(a.objs, isString);
    case 'outside': return has('defs', 'objs') && isArrayOf(a.defs, isString) && isArrayOf(a.objs, isString);
    case 'choosePlayer': return has('seat') && isCount(a.seat);
    case 'chooseColor': return has('color') && isString(a.color) && ['W', 'U', 'B', 'R', 'G'].includes(a.color);
    case 'chooseNumber': return has('n') && typeof a.n === 'number' && Number.isInteger(a.n);
    case 'chooseType': return has('type') && isString(a.type);
    case 'legend': return has('keep') && isString(a.keep);
    case 'confirmReading': return has('apply') && isBool(a.apply);
    case 'resolveByHand': return has('done') && a.done === true;
  }
}
