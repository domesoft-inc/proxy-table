// The contract between the Stage 1 modules: the functions each module exports, as types.
//
// The modules were built in parallel against this file (docs/RULES-ENGINE.md section 6, items
// A-F) and then integrated; contracts.test.ts checks every module against its interface here.
// A module may export more, but keeps these names and signatures, because the others call them.
//
// Conventions for every function below:
//  - (state, lib, ...): state is the DRAFT GameState of the action being applied and is
//    mutated in place; lib is the immutable CardLibrary. Nothing keeps a reference to state.
//  - Never throw for something a player did: return a Refusal. Throw only for bugs (a missing
//    object the caller should have checked). apply() discards the draft when anything throws.
//  - Record what happened with events.emit() at the moment it happens; move objects only with
//    zones.moveObject (never edit state.zones directly); ask players only with agenda.ask().
//  - Data copied from the library into state (a token's values, an ability put on the stack)
//    must be cloned first: library data is frozen.
//  - CR numbers say which rules the function is responsible for getting right.
//
// DECISIONS MADE AT INTEGRATION. Each settles a gap or an open question from the Stage 1
// reports; the types and comments named in brackets carry the detail.
//
// Tasks and prompts
//  1. A task that asks comes back one stage on, and run one stage back it asks the same
//     question again [agenda.ask, "the stage rule"]. A task whose answer is no longer legal
//     when it runs (the board was fixed meanwhile) asks again; it never guesses.
//  2. Every prompt's default is a legal answer at all times. One prompt is kept up to date
//     for that: a waiting 'pay' prompt gets a fresh proposal after every accepted action
//     [costs.refreshPayPrompt], because the payer may make mana while it waits (CR 605.3a).
//  3. A cost that cannot be paid as things stand is asked with plan null. Answering it pays
//     nothing and asks again (CR 601.2h); engine.defaultAnswer returns { t: 'cancel' } for it,
//     so taking defaults can never spin [costs.ts, engine.defaultAnswer].
//  4. A cost with no mana in it and nothing left to choose ({T}, life, a sacrifice already
//     chosen) is paid without a question [costs.runTask]. The 'pay' prompt's for is the stack
//     object being paid for.
//  5. Prompt titles say what the player is doing, to be read after their name ("paying a
//     cost"): engine.waitingOn hands them to everyone.
//
// Priority and the driver
//  6. A seat never passes by itself while its own spell or ability is on top of the stack,
//     unless it set passUntil or yields to it (CR 117.3c: holding priority is the caster's
//     choice) [priority.ts autoPass].
//  7. Automatic passes leave no event. 'pass' is emitted only for a player's own pass action;
//     'priority' only by advance, once, when the game stops at a holder and either the holder
//     changed or something happened on the way [events.ts].
//  8. priority.moveOn is the one place that turns a round of passes into 'resolveTop'
//     (always { phase: 'check', step: 0 }) or 'endStep'; multiplayer.ts calls it when the
//     player holding priority leaves.
//  9. turn.ts owns turn.combat: it makes it at the beginning of combat (state.makeCombat) and
//     nulls it as the end of combat step ends. combat.ts fills it in, and only makes one
//     itself when a fix jumped into a combat step. The combat tasks never touch priority:
//     turn.stepTurnBasedActions gives it to the active player once a step's tasks are done.
// 10. newGame queues the mulligan task; commander.setup queues nothing and asks nothing.
// 11. skipWhenNothingToDo does not count mana abilities as something to do.
//
// Casting
// 12. Cancel (CR 734.1) puts the state back to the checkpoint EXCEPT v and the event history:
//     seqs are never reused. The undone events stay in the ring, a public 'cancelled' event
//     follows them, and triggerCursor skips past them so nothing triggers on what was undone
//     [casting.endCast]. Clients drop what they showed for the cancelled object.
// 13. A cast that turns out to be illegal while a choice is made (no legal target) is a
//     Refusal that leaves the state as it was before the action; apply recognises it by the
//     'cancelled' event of the object being cast.
// 14. A triggered or manual stack item with no ability data resolves by hand. Stage 1 has no
//     built-in rule triggers (PendingTrigger.builtin is unused); Stage 4 keywords that make
//     them must carry out their effect in triggers.ts or give the item an ability.
//
// Objects and zones
// 15. GameObject.controller is the BASE controller. Who controls a permanent now is
//     characteristics.controllerOf / controlledBy or chars().controller (layer 2, CR 613.1b).
//     When a control effect ends, the permanent leaves combat and is summoning sick again.
// 16. An attacker whose planeswalker left combat attacks nothing: CombatAttacker.target is
//     null and CombatAttacker.defender keeps its defending player (CR 506.4c, 508.5).
//     zones.ts calls combat.removeFromCombat BEFORE it deletes the object.
// 17. Per-object rule markers have typed fields (GameObject.commanderStays); GameObject.chosen
//     is card data only ("as it enters, choose a colour").
// 18. Objects moved in one zones.moveObjects call left at the same time: their zone events
//     share a batch number, which triggers.ts reads for leaves-the-battlefield abilities
//     that see each other (CR 603.10a) [events.ts].
// 19. A token ceases to exist when it leaves the battlefield for anywhere, and so does every
//     object owned by a player who has left, from any zone (CR 111.7, 800.4a) [zones.ts].
// 20. An ability on the stack has no name of its own: the log and the views name its source
//     only when that source was public when the ability was made, or is visible to the
//     viewer now [view.knownSource].
// 21. A delayed trigger sees only events at or after DelayedTrigger.created (CR 603.7a).
// 22. Effects from characteristic-defining abilities apply first within their layer
//     (ContinuousEffect.cda, CR 613.3).
//
// Players
// 23. CR 704.5i applies as written: a planeswalker with no loyalty goes to the graveyard.
//     There is no switch and no exemption (owner decision, 2026-12-20).
// 24. Nobody waits for a player who is out of the game. When a player leaves, their unanswered
//     prompts get the prompts' defaults so the waiting task can go on (every task tolerates
//     an answer from a player who is out), and a cast or payment whose object is gone is
//     dropped with its prompt [multiplayer.ts]; a question asked of one later is answered
//     with its default at once [agenda.ask].
// 25. payCost names the stack object it pays for (forObj): spending restrictions are checked
//     against it (CR 106.6). There is no hidden "the cast in progress" default.
import type { Glimpse } from './passing.js';
import type { Chosen } from './chosen.js';
import type { Color } from '@proxytable/shared';
import type { Action, FixOp } from './actions.js';
import type { GameEvent } from './events.js';
import type { AbilityIR, Confidence, CostIR, KeywordId } from './ir.js';
import type { CardLibrary, DefKey } from './library.js';
import type { LoopOffer } from './loops.js';
import type { Answer, AttackOption, BlockOption, PaymentPlan, Prompt, PromptKind } from './prompts.js';
import type { RngState } from './rng.js';
import type {
  GameObject, CardKey, CombatState, Derived, GameResult, GameState, LossReason, ManaType, ManaUnit, MoveRequest, ObjId, PassStop,
  ObjectKind, PaidRecord, PlayerState, RulesSettings, Seat, StackKind, Step, StopPrefs, Target, TaskKind,
  TaskOf, TokenDef, ZoneName, Binding,
} from './state.js';

// ---------------------------------------------------------------------------------------------
// Shared result types
// ---------------------------------------------------------------------------------------------

/** "No", with a sentence for the player and, when there is one, the fix that would do it anyway (docs section 0.2). */
export interface Refusal { ok: false; reason: string; fix: FixOp | null }
export type Outcome = { ok: true } | Refusal;

/** Runs one task popped from the agenda. It may push tasks, ask prompts, and mutate anything. */
export type TaskRunner<K extends TaskKind = TaskKind> = (state: GameState, lib: CardLibrary, task: TaskOf<K>) => void;

/**
 * Says why an answer to a prompt this module asked is illegal, or null when it is legal. The
 * answer already has the right shape (prompts.isAnswerShape) and passed the generic checks
 * against the prompt body (answers.validateAnswer calls this last). Must not mutate state.
 */
export type AnswerChecker = (state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer) => string | null;

/** The Stage 1 modules, by file name without ".ts". */
export type ModuleName =
  | 'zones' | 'view' | 'log' | 'fix'                                   // A
  | 'turn' | 'priority' | 'stack' | 'casting' | 'engine'               // B
  | 'mana' | 'costs' | 'payment'                                       // C
  | 'combat' | 'keywords'                                              // D
  | 'sba' | 'triggers' | 'commander' | 'mulligan' | 'multiplayer'      // E
  | 'characteristics' | 'layers' | 'answers';                          // F

/** Who builds each module (docs section 6). */
export const MODULE_ITEM: Readonly<Record<ModuleName, 'A' | 'B' | 'C' | 'D' | 'E' | 'F'>> = {
  zones: 'A', view: 'A', log: 'A', fix: 'A',
  turn: 'B', priority: 'B', stack: 'B', casting: 'B', engine: 'B',
  mana: 'C', costs: 'C', payment: 'C',
  combat: 'D', keywords: 'D',
  sba: 'E', triggers: 'E', commander: 'E', mulligan: 'E', multiplayer: 'E',
  characteristics: 'F', layers: 'F', answers: 'F',
};

/**
 * The module whose runTask handles each task kind; priority.advance dispatches by this table.
 * A 'custom' task goes to the module its own "module" field names.
 */
export const TASK_OWNER: Readonly<Record<Exclude<TaskKind, 'custom'>, ModuleName>> = {
  mulligan: 'mulligan',
  commanderColor: 'turn',
  beginGame: 'turn',
  turnBasedAction: 'turn',
  cleanup: 'turn',
  endStep: 'turn',
  declareAttackers: 'combat',
  declareBlockers: 'combat',
  combatDamage: 'combat',
  cast: 'casting',
  pay: 'costs',
  resolveTop: 'stack',
  putTriggers: 'triggers',
  sbaChoice: 'sba',
  move: 'zones',
  loopStopped: 'priority',
};

/**
 * The module whose checkAnswer knows the game rules behind a prompt kind. Kinds not listed are
 * fully checked against their own body by answers.validateAnswer.
 */
export const PROMPT_OWNER: Readonly<Partial<Record<PromptKind, ModuleName>>> = {
  mulligan: 'mulligan',
  bottom: 'mulligan',
  targets: 'casting',
  // Modes chosen while an ability is being activated: one that was chosen earlier this turn may be shut (turnFacts.ts).
  modes: 'casting',
  pay: 'costs',
  attackers: 'combat',
  blockers: 'combat',
  assignDamage: 'combat',
};

// ---------------------------------------------------------------------------------------------
// A: zones, view, log, fix
// ---------------------------------------------------------------------------------------------

/** What moveObject did. */
export type MoveResult =
  /** Moved. obj is the NEW object (CR 400.7), or null if it ceased to exist; to is where it really went, after replacement. */
  | { k: 'moved'; old: ObjId; obj: ObjId | null; to: ZoneName;
    /** The other cards of a melded permanent, which went the same way (CR 712.21). */
    also?: ObjId[];
    /** A stack of tokens that did not all go the same way (zones.ts, apartForLimits): each part of it, this one first. */
    parts?: { was: ObjId; lki: Derived; obj: ObjId | null; to: ZoneName }[] }
  /**
   * Not moved yet: the owner must first choose whether their commander goes to the command
   * zone instead (CR 903.9b). zones queued a 'move' task and a prompt; the move happens when
   * the agenda runs. The object is still where it was: the caller must not assume it left.
   */
  | { k: 'deferred' }
  /** Nothing to move: the id names no object (it already changed zones). */
  | { k: 'gone' };

export interface ZonesModule {
  /**
   * The ONLY way an object changes zones. CR 400-408, 400.7, 111.8, 903.9b, 506.4.
   * Guarantees, for a 'moved' result:
   *  - the old object is deleted and a new one with a fresh random id and timestamp exists in
   *    the destination (CR 400.7), except: a token leaving the battlefield for anywhere but
   *    the battlefield, an ability or a spell copy leaving the stack, and anything owned by a
   *    player who left, cease to exist (CR 111.8, 800.4a); a card going to its owner's hand,
   *    library or graveyard always goes to the OWNER's (CR 400.3);
   *  - PhysicalCard.obj follows the card; battlefield state (tapped, damage, counters,
   *    attachments, combat role) is dropped, things attached to it are detached, and it is
   *    removed from combat (CR 506.4); revealedTo is cleared;
   *  - entering the battlefield sets controller (request.controller, else owner),
   *    controlSinceTurn, the entering counters and tapped flag; entering the stack is done by
   *    casting.ts, which then fills obj.stack;
   *  - one 'zone' event is emitted, carrying the old object's Derived as last known
   *    information (computed BEFORE the move) and a visibility that never reveals a hidden
   *    card (a draw is visible to its owner only);
   *  - a commander going to its owner's hand or library asks the owner first (prompt
   *    'commanderToCommand', default yes; answered at once from StopPrefs.autoCommanderToCommand)
   *    unless request.commanderChoiceMade: the result is then 'deferred'.
   * Library position: request.pos. No shuffling here.
   */
  moveObject(state: GameState, lib: CardLibrary, request: MoveRequest): MoveResult;
  /**
   * Several moves that happen at the same time (CR 704.3 state-based actions, combat deaths,
   * 800.4a): every lki is computed before any object moves, then all move. Results are in
   * request order.
   */
  moveObjects(state: GameState, lib: CardLibrary, requests: readonly MoveRequest[], /** The batch number of the moves these are made together with (events.ts); their own without it. */ moment?: number): MoveResult[];
  /**
   * Creates n tokens on the battlefield under controller (CR 111.1-111.4), each a new object
   * with def cloned into tokenDef; emits 'created' events. Refuses nothing: the caller checks
   * LIMITS.maxBattlefield. Returns the new ids.
   */
  createToken(state: GameState, lib: CardLibrary, def: TokenDef, controller: Seat, opts: { n: number; tapped: boolean; attacking: Target | null; copied?: true; /** The copy of a permanent spell the token is as it resolves (CR 608.3f): how it enters may ask for the X and the times it was kicked. */ spell?: GameObject; /** What the same instruction created before these: they enter together (CR 614.12). */ beside?: readonly ObjId[]; /** The door of a Room that is unlocked as it enters (CR 709.5e). */ door?: 0 | 1; /** Counters each of them enters with (CR 122.6). */ counters?: { kind: string; n: number } }): ObjId[];
  /**
   * Creates an 'ability' object on top of the stack (CR 113.3b-c, 405.1, 603.3, 602.2a) with
   * the given stack data and a fresh timestamp. No event: the caller emits 'activate' or 'trigger'.
   */
  createStackAbility(state: GameState, lib: CardLibrary, init: StackAbilityInit): ObjId;
  /**
   * A player draws n cards one at a time (CR 121.1-121.4). Drawing from an empty library sets
   * PlayerState.drewFromEmpty (CR 704.5b) and draws nothing. Emits one public 'draw' event.
   * Returns the new hand object ids.
   */
  draw(state: GameState, lib: CardLibrary, seat: Seat, n: number): ObjId[];
  /** Shuffles a library with the state generator (CR 701.24); every card gets a new id. Emits 'shuffle'. */
  shuffleLibrary(state: GameState, lib: CardLibrary, seat: Seat): void;
  /** Runs a 'move' task: takes the commander answer and completes the move. */
  runTask: TaskRunner<'move'>;
}

export interface StackAbilityInit {
  kind: Exclude<StackKind, 'spell'>;
  controller: Seat;
  source: ObjId | null;
  /** Cloned into the stack object. null for a manual item. */
  ability: AbilityIR | null;
  abilityIndex: number | null;
  text: string;
  confidence: Confidence;
  bindings: Record<string, Binding>;
  /**
   * The source as it was when the ability triggered (CR 603.10: a leaves-the-battlefield
   * trigger's source is already gone). null: zones takes it from the source as it is now.
   */
  sourceLki: Derived | null;
}

/** Everything one seat may see. Built only by view.viewFor: the engine's single exit for information. */
export interface SeatView {
  /** GameState.v; the client sends it back with every action. */
  v: number;
  /** null: a spectator, who sees only what everyone sees. */
  viewer: Seat | null;
  stage: GameState['stage'];
  result: GameResult | null;
  turn: { number: number; active: Seat; step: Step; priority: Seat | null;
    /** The seat that chose this step by hand and has not moved on yet. */
    held?: Seat;
    /** TurnState.offset: what to add to number when counting rounds of the table. */
    offset?: number;
    /** The turn is an extra one (CR 500.7), the phase being played is an extra one (CR 500.8); absent when neither. */
    extra?: { turn?: true; phase?: true } };
  /** Day or night (CR 732), for everyone to see; absent while it is neither. */
  dayNight?: 'day' | 'night';
  players: PlayerView[];
  /** Public zones in full, in zone order. A face-down object the viewer may not look at has def null. */
  battlefield: ObjectView[];
  /** The phased-out permanents (CR 702.26), each under the player who controlled it when it did; absent when there are none. */
  phased?: ObjectView[];
  exile: ObjectView[];
  command: ObjectView[];
  graveyards: ObjectView[][];
  /** Top first; spells and abilities are public once on the stack (CR 601.2a). */
  stack: StackItemView[];
  /** The viewer's own hand; empty for a spectator. */
  hand: ObjectView[];
  /** Objects in hidden zones (other hands, any library) that are revealed to the viewer. */
  revealed: ObjectView[];
  combat: CombatView | null;
  /** The prompt the viewer may answer now, in full; null when there is none. */
  myPrompt: Prompt | null;
  /** Who the game is waiting for, with public-safe text: "choosing blockers", "has priority". */
  waiting: { seat: Seat; what: string }[];
  /** The viewer's own loop, just played for the third time, which the 'loop' action may repeat (loops.ts); absent otherwise. */
  loop?: LoopOffer;
  /** What the viewer can do right now (engine.legalActions); empty for a spectator. */
  myActions: ActionHint[];
  /** How the engine reads each card the viewer can see, by def key. */
  readings: Record<DefKey, ReadingView>;
}

export interface PlayerView {
  seat: Seat;
  life: number;
  poison: number;
  counters: Record<string, number>;
  status: PlayerState['status'];
  lossReason: LossReason | null;
  handCount: number;
  libraryCount: number;
  /** Mana pools are public (CR 106.4). */
  pool: { type: ManaType; snow: boolean; restricted: boolean }[];
  landsPlayed: number;
  landDrops: number;
  /** Combat damage taken from each commander (CR 903.10a). */
  commanderDamage: Record<CardKey, number>;
  /**
   * The commander tax of each commander this player owns, in generic mana, as the next cast from
   * the command zone would pay it (CR 903.8). Public: every cast from the command zone was seen.
   */
  commanderTax?: Record<CardKey, number>;
  mulligans: number;
  kept: boolean;
  /**
   * At 0 life or less and still in the game because of this card (CR 101.2 over CR 704.5a): its
   * name, for the shield by the life total. Public. Absent otherwise.
   */
  keptAliveBy?: string;
  /** This player is the monarch (CR 726.1). Public. Absent when not. */
  monarch?: true;
  /** They have the initiative (CR 727.1). Public. Absent when not. */
  initiative?: true;
  /** The dungeon they are in, the room their venture marker is on and what it did, and the rooms it leads to (CR 309). Public. Absent when they are in none. */
  dungeon?: { name: string; room: string; text: string; next: { name: string; text: string }[] };
  /** The dungeons they have completed (CR 309.7). Public. Absent when none. */
  dungeonsDone?: string[];
  /** Their speed (CR 702.179), 1 to 4. Public. Absent when they have none. */
  speed?: number;
  /** This player has the city's blessing (CR 702.131c). Public. Absent when not. */
  blessing?: true;
  /** This player has an enduring story (CR 702.195). Public. Absent when not. */
  story?: true;
  /** The emblems this player has (CR 114), oldest first, each with the words of its abilities. Public. Absent when none. */
  emblems?: { id: ObjId; text: string[] }[];
  /** The viewer's own stops; null for other seats. */
  stops: StopPrefs | null;
  /** Why the viewer's "pass until" stopped or waits; absent for other seats, and when it did not. */
  passStop?: PassStop;
}

export interface ObjectView {
  id: ObjId;
  kind: ObjectKind;
  zone: ZoneName;
  owner: Seat;
  controller: Seat;
  /**
   * Which card and face this is; null when the viewer may not know (face down).
   * entry: for a token, the name of the card-database entry it is ("Beast Token" for a Beast), when
   * the room has one (tokenDefs.ts): the entry whose picture to show.
   * made: for a token, what it was made as (CR 111.4), before any effect changed it: what a client
   * compares with its own card database to find a picture when the room has no entry for it.
   */
  def: { key: DefKey; name: string; face: 'front' | 'back'; entry?: string; made?: TokenPrint } | null;
  /** The physical card, for commander bookkeeping; null for tokens and for hidden cards. */
  card: CardKey | null;
  tapped: boolean;
  faceDown: boolean;
  /** For a token that stands for this many alike (swarm.ts): how many. Absent for one. */
  many?: number;
  counters: Record<string, number>;
  /** What was chosen for the permanent as it entered ("choose a color", CR 614.12): public, like the permanent. Absent when nothing was, and for an object the viewer may not know. */
  chosen?: Chosen;
  /** The engine's reading of the object (CardView.rules in docs section 5.2); null when def is null. */
  rules: ObjectRulesView | null;
  /**
   * For a card in exile: the permanent on the battlefield whose ability exiled it and still speaks
   * of it ("until ~ leaves the battlefield", "exiled with ~", CR 607.2a, 610.3). Public also for a
   * card exiled face down: which card it is stays hidden (def null), that it lies under that
   * permanent does not (CR 406.3). Absent for every other object.
   */
  exiledWith?: ObjId;
  /**
   * A merged permanent (CR 731, mutate): the cards and tokens under the one def names, the upper ones
   * first. Public like the permanent; null for one that lies face down, to those who may not know it, and
   * faceDown for one to those who may: it gives the permanent no abilities (CR 708.2a).
   */
  under?: ({ key: DefKey; name: string; face: 'front' | 'back'; faceDown?: true } | null)[];
  /** A battle on the battlefield: the seat that protects it (CR 310.9). */
  protector?: Seat;
}

/** A token as it was made (CR 111.4): its own characteristics, as card data writes them. */
export interface TokenPrint {
  supertypes: string[];
  types: string[];
  subtypes: string[];
  colors: Color[];
  /** "3/3"; a star where the effect computes the number ("*" + "/" + "*"); null for a token that is no creature. */
  pt: string | null;
  /** One entry per ability, as its text was written. */
  text: string[];
}

export interface ObjectRulesView {
  name: string;
  /** Designations it has: solved, monstrous, renowned and the like (CR 720.3b, 701.37, 702.112). Public. Absent when it has none. */
  marks?: string[];
  types: string[];
  subtypes: string[];
  supertypes: string[];
  colors: Color[];
  /** [power, toughness] after all effects, and before counters and pumps (CR 208.4b). */
  pt: [number, number] | null;
  basePt: [number, number] | null;
  loyalty: number | null;
  damage: number;
  /** Summoning sick (CR 302.6) and without haste. */
  sick: boolean;
  commander: boolean;
  token: boolean;
  attacking: Target | null;
  /** Of an attacker: the combat damage it assigns, where that is not its power (by its toughness, or none at all, CR 510.1a). Absent otherwise. */
  assigns?: number;
  blocking: ObjId[];
  attachedTo: Target | null;
  keywords: KeywordId[];
  /** The least understood ability on the object. */
  conf: Confidence;
  abilities: { i: number; text: string; conf: Confidence; usable: boolean }[];
  /** Two effects may depend on each other (CR 613.8): "check this". */
  partial: boolean;
  /**
   * On the battlefield, while a copy effect gives the permanent its values (CR 707.2, 613.1a):
   * `name` and the rest here are then the copied ones, and `ObjectView.def` still names the card or
   * token it is by itself. As public as the permanent. Absent otherwise.
   */
  copy?: true;
}

export interface StackItemView {
  id: ObjId;
  kind: StackKind;
  controller: Seat;
  /** The spell's card, or the ability's source as it was. */
  /** part: of a card written in two parts (split, adventurer, omen, preparation), the name of the one this is; name is then the whole card's. */
  source: { key: DefKey; name: string; part?: string } | null;
  text: string;
  targets: Target[][];
  x: number | null;
  modes: number[];
  confidence: Confidence;
  /** Still being cast or activated (CR 601.2a-h). */
  inProgress: boolean;
  /** A copy of a spell (CR 707.10): not a card, and it ceases to exist when it leaves the stack. Absent otherwise. */
  copy?: true;
  /** It triggered so many times: one item for all of them (piles.ts). Absent for one. */
  many?: number;
}

export type CombatView = CombatState;

export interface ReadingView { name: string; conf: Confidence; lines: { text: string; conf: Confidence; reads: string | null }[] }

/** One thing a seat can do now. label is short text for a menu ("Cast", "{T}: Add {G}"). */
export interface ActionHint { action: Action; obj: ObjId | null; label: string }

export interface ViewModule {
  /**
   * What seat may see of state, and nothing more: no card in another hand or in a library
   * unless revealed to the viewer, no face-down identity, no private prompt of another seat,
   * no id of a hidden object. Pure: state is not changed. This and log.describe are the only
   * functions whose output leaves the server.
   */
  viewFor(state: GameState, lib: CardLibrary, seat: Seat | null): SeatView;
}

export interface LogModule {
  /**
   * One public log line for an event, or null when the event is not for the log or not public
   * (events.visibleTo(event, null) is false). names[seat] is each player's display name. A
   * card is named only if everyone can see it; the wording follows label() in the server's
   * game/cards.ts.
   */
  describe(state: GameState, lib: CardLibrary, event: GameEvent, names: readonly string[]): string | null;
}

export interface FixModule {
  /**
   * Applies a manual correction (docs section 5.4) for seat. Never refused for being against
   * the rules; refused only when it names an object the seat cannot see or a seat or zone that
   * does not exist, or would reveal hidden information. Moves go through zones.moveObject (so
   * triggers, the commander rule and state-based actions follow), characteristic changes
   * become ContinuousEffects with origin 'fix'. Emits a public 'fix' event.
   */
  applyFix(state: GameState, lib: CardLibrary, seat: Seat, op: FixOp): Outcome;
  /**
   * The fix that has the same effect as an action the engine refused ("Do it anyway"), or null
   * when there is no sensible one. For example a refused cast becomes a move to the stack.
   */
  fixFor(state: GameState, lib: CardLibrary, seat: Seat, action: Action): FixOp | null;
}

// ---------------------------------------------------------------------------------------------
// B: engine, priority, turn, stack, casting
// ---------------------------------------------------------------------------------------------

export interface DeckSetup {
  /** One or two commanders (partners, CR 702.124); they start in the command zone (CR 903.6). */
  commanders: DefKey[];
  /** The rest of the deck, one entry per card. */
  cards: DefKey[];
}

export interface GameSetup {
  /** One deck per seat, in seat order; 2 to MAX_SEATS of them. */
  decks: DeckSetup[];
  settings: Partial<RulesSettings>;
  /** null: chosen at random (CR 103.1). */
  startingPlayer: Seat | null;
}

export type ApplyResult =
  | { ok: true; state: GameState; events: GameEvent[]; final: boolean }
  | Refusal;

export interface EngineModule {
  /**
   * A new game ready for its first decision: makeState, commander.setup (cards, command zone,
   * shuffle, opening hands), then the first 'mulligan' task and advance. CR 103.
   */
  newGame(lib: CardLibrary, setup: GameSetup, seed: RngState): GameState;
  /**
   * Applies one action for seat (docs section 2.1). Refuses when v is not state.v or the seat
   * may not do that now. Otherwise: clone the state, validate, mutate the clone, bump v, run
   * priority.advance, return the clone and the events emitted. state itself is NEVER changed,
   * whatever happens. final: the action cannot be undone, because it showed someone a hidden
   * card or was random: a draw, a shuffle, a reveal or look, a mulligan. (Do not derive this
   * from the RNG state: ids and prompt ids use the generator on almost every action.)
   * seen: passing.glimpse of version v, for a "pass until" that arrives late (engine.takesLate).
   */
  apply(state: GameState, lib: CardLibrary, seat: Seat, action: Action, v: number, seen?: Glimpse): ApplyResult;
  /**
   * What seat can do right now: pass, lands to play, spells to cast, abilities to activate,
   * cancel. Not listed: answers to prompts, fix, concede, setStops (always available). Uses
   * the quick affordability check, so a listed cast may still fail to find a payment.
   */
  legalActions(state: GameState, lib: CardLibrary, seat: Seat): ActionHint[];
  /**
   * The action that moves the game on for a seat it is waiting for: the default answer to its
   * open prompt, or a pass if it holds priority. null when the game is not waiting for that
   * seat. Used for disconnected players and by the "all defaults" test policy; it is always legal.
   */
  defaultAnswer(state: GameState, lib: CardLibrary, seat: Seat): Action | null;
  /** Every seat the game is waiting for, with public-safe text. Empty only when the game is over. */
  waitingOn(state: GameState): { seat: Seat; what: string }[];
}

export interface PriorityModule {
  /**
   * The only driver (docs section 2.1): loops until the game needs a player. Each round: stop
   * if the game is over or a prompt is unanswered; else run the top agenda task (by
   * TASK_OWNER); else, when nobody has priority, turn.stepTurnBasedActions; else the CR 117.5
   * sequence: sba.performSBAs until nothing happens (CR 704.3), triggers.collect and
   * triggers.putPendingTriggers (CR 603.3), repeating if anything changed; then auto-pass by
   * StopPrefs (CR 117.3d, with no event) or return, emitting 'priority' when the game now
   * waits for someone new or something happened. Guarded: the rounds of one step are counted
   * (priority.MAX_ROUNDS; a new step starts the count again, so a table that passes for many
   * turns never trips it), and in some of them hashState(state, LOOP_HASH_OMIT) is compared;
   * at the cap or a repeated hash it pushes a 'loopStopped' task, which asks the active
   * player to sort the loop out by hand (CR 104.4b, 733.4). It always returns.
   */
  advance(state: GameState, lib: CardLibrary): void;
  /**
   * seat passes priority (CR 117.3d, 117.4). If every player still in the game has now passed
   * in succession: with a non-empty stack push a 'resolveTop' task, else an 'endStep' task.
   * Otherwise priority goes to the next player in turn order.
   */
  pass(state: GameState, lib: CardLibrary, seat: Seat): void;
  /** Gives a player priority and clears the passes (CR 117.3a-c): after a spell, an ability, a resolution, a step's actions. */
  givePriority(state: GameState, seat: Seat): void;
  /** Runs 'loopStopped': asks the active player the resolveByHand prompt of docs section 2.1. */
  runTask: TaskRunner<'loopStopped'>;
}

export interface TurnModule {
  /**
   * Called when nobody has priority and the agenda is empty. Performs the current step's
   * turn-based actions if not yet done (CR 703.4; sets turn.tbaDone), queueing tasks for the
   * ones that take decisions (declareAttackers, declareBlockers, combatDamage, cleanup); then
   * gives the active player priority, or in the untap step and a quiet cleanup step ends the
   * step (CR 502.4, 514.3). CR 500-514.
   */
  stepTurnBasedActions(state: GameState, lib: CardLibrary): void;
  /**
   * Ends the current step: mana.emptyPools (CR 500.5), ends "until end of step" effects
   * (CR 500.4), then moves to the next step or the next turn. Skips combat steps with no
   * attackers (CR 508.8) and the first-strike step when no creature needs it (CR 510.4);
   * repeats cleanup when turn.extraCleanup (CR 514.3a); a new turn goes to the next living
   * player or the first of turn.extraTurns, skips players who left (CR 800.4k), bumps
   * turn.number, sets that player's lastTurn, resets landsPlayed and usedAbilities, and emits
   * 'step'. Leaves priority null so the new step's actions run.
   */
  nextStep(state: GameState, lib: CardLibrary): void;
  /** Runs beginGame (turn 1, CR 103.8), turnBasedAction, cleanup (CR 514) and endStep tasks. */
  runTask: TaskRunner<'commanderColor' | 'beginGame' | 'turnBasedAction' | 'cleanup' | 'endStep'>;
}

export interface StackModule {
  /**
   * Runs a 'resolveTop' task (CR 608). Rechecks targets (CR 608.2b; all illegal: 'fizzled').
   * By StackData.confidence: understood resolves by itself; partial asks 'confirmReading'
   * unless settings.trustPartial; none asks 'resolveByHand' (docs section 2.6). Then a
   * permanent spell enters the battlefield under its controller (CR 608.3), an instant or
   * sorcery goes to its owner's graveyard (CR 608.2n), an ability ceases to exist; emits
   * 'resolve'; the active player gets priority (CR 117.3b).
   */
  resolveTop: TaskRunner<'resolveTop'>;
  /**
   * Takes an object off the stack without resolving it: countered (CR 701.6: a card goes to
   * the graveyard), fizzled (CR 608.2b), or removed by a fix (to the given zone). Emits the
   * matching event.
   */
  removeFromStack(state: GameState, lib: CardLibrary, obj: ObjId, how: 'countered' | 'fizzled' | 'fix', to: ZoneName, more?: Partial<Pick<MoveRequest, 'pos' | 'controller' | 'by'>>): void;
}

export interface CastingModule {
  /**
   * Begins casting a spell (CR 601.2a). Checks the seat has priority, the card is theirs to
   * cast from that zone (hand, or command zone for their commander, CR 903.8) and the timing
   * (CR 307.1, 117.1a; instants and flash any time). Saves state.casting (the cancel
   * checkpoint), moves the card to the stack, fills obj.stack, and queues the 'cast' tasks.
   */
  startCast(state: GameState, lib: CardLibrary, seat: Seat, obj: ObjId, face: 'front' | 'back'): Outcome;
  /**
   * Begins activating a non-mana ability (CR 602.2a): checks priority, control, timing, the
   * once-per-turn limit and {T} with summoning sickness (CR 302.6, 602.5); saves
   * state.casting; creates the stack ability (zones.createStackAbility); queues 'cast' tasks.
   */
  startActivate(state: GameState, lib: CardLibrary, seat: Seat, obj: ObjId, ability: number): Outcome;
  /**
   * Runs one 'cast' task, a sub-step of CR 601.2b-i (602.2b for abilities), asking prompts as
   * needed and queueing the next. totalCost uses costs.totalCost and queues a 'pay' task; finish
   * marks StackData.complete, counts a cast from the command zone (PhysicalCard.castsFromCommand),
   * ends the cast (casting.endCast), emits 'cast' or 'activate' and gives the caster priority (CR 117.3c).
   */
  continueCast: TaskRunner<'cast'>;
  /**
   * Plays a land (CR 116.2a, 305.1-305.3): needs priority, an empty stack, the seat's own
   * main phase, and landsPlayed below landDrops. Moves it to the battlefield, emits 'landPlayed'.
   */
  playLand(state: GameState, lib: CardLibrary, seat: Seat, obj: ObjId, face: 'front' | 'back'): Outcome;
  /**
   * Whether seat may cancel the cast or activation in progress (CR 734.1). casting.endCast does
   * the restoring, and is the only way a cast in progress ends: finished, cancelled or abandoned.
   */
  canCancel(state: GameState, seat: Seat): boolean;
  /** Game-rule check of 'targets' answers (CR 601.2c, 115). */
  checkAnswer: AnswerChecker;
}

// ---------------------------------------------------------------------------------------------
// C: mana, costs, payment
// ---------------------------------------------------------------------------------------------

/** One way a seat could make mana right now. */
export interface ManaSource {
  source: ObjId;
  /** Index in the source's Derived.abilities. */
  ability: number;
  /** Each entry is one possible result of activating it once. */
  produces: ManaType[][];
  /** Activating it costs more than tapping (a sacrifice, life, mana): the planner avoids it. */
  costly: boolean;
  isLand: boolean;
}

export interface ManaModule {
  /**
   * Activates a mana ability and resolves it at once (CR 605.3b), adding ManaUnits to the
   * seat's pool. Allowed with priority, or while the seat has a 'pay' prompt open (CR 605.3a).
   * Refuses when the source is tapped, not controlled by the seat, or a creature with
   * summoning sickness and no haste using {T} (CR 302.6). Emits 'tap' and 'mana'.
   */
  activateManaAbility(state: GameState, lib: CardLibrary, seat: Seat, obj: ObjId, ability: number, choice: number | null): Outcome;
  /** Every mana ability the seat could activate now, untapped and legal (CR 605.1). No state change. */
  manaSources(state: GameState, lib: CardLibrary, seat: Seat): ManaSource[];
  /** Adds mana to a pool (CR 106.4). */
  addMana(state: GameState, seat: Seat, units: readonly ManaUnit[]): void;
  /** Empties every player's pool, as each step and phase ends (CR 500.5, 106.4). */
  emptyPools(state: GameState): void;
}

/** How a cost is to be paid: the mana plan, the announced X, and the objects chosen for each cost part by index. */
export interface PaymentChoices {
  /** null: spend from the pool as it stands, choosing the mana automatically. */
  plan: PaymentPlan | null;
  x: number | null;
  /** chosen[i] are the objects for cost.parts[i] (what to sacrifice, discard, ...); [] where the part needs none. */
  chosen: ObjId[][];
  /** Paid because an effect of this player's asked for it ("unless you discard a card"): who caused the discard (MoveRequest.by). */
  by?: Seat;
  /** What is given belongs to one moment with what others give for the same instruction (CR 608.2f): its batch number (events.ts). */
  moment?: number;
}

export interface CostsModule {
  /**
   * The total cost of the spell or ability on the stack (CR 601.2f): its mana cost or
   * activation cost with X filled in, plus commander tax (commander.tax, as generic mana),
   * plus and minus cost changes from rule mods. The result is locked in: later changes to the
   * board do not alter it.
   */
  totalCost(state: GameState, lib: CardLibrary, obj: ObjId, assemble?: (cost: CostIR) => CostIR): CostIR;
  /**
   * Pays a cost in full or not at all (CR 601.2h, 118.3): validates everything first, and on a
   * Refusal the state is untouched. Carries out plan.taps through mana.activateManaAbility,
   * spends mana (honouring restrictions, CR 106.6), pays life, taps or untaps the source
   * (source is the object whose {T} is meant), and moves sacrificed, discarded and exiled
   * objects through zones. forObj is the spell or ability on the stack being paid for: spending
   * restrictions are checked against it (CR 106.6); null for a cost tied to no stack object,
   * which only unrestricted mana can pay. Returns what was paid.
   */
  payCost(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null, choices: PaymentChoices, forObj: ObjId | null): { ok: true; paid: PaidRecord } | Refusal;
  /** Whether the seat could pay the cost now, by any means (the planner finds a way). No state change. */
  canPay(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, source: ObjId | null): boolean;
  /**
   * Runs a 'pay' task: asks the 'pay' prompt with payment.planPayment's proposal as default
   * (if there is no way to pay, the default is unpayable and the prompt stays until the
   * player cancels, CR 601.2h has no partial payment), then pays and records StackData.paid.
   */
  runTask: TaskRunner<'pay'>;
  /** Game-rule check of 'pay' answers: the plan really covers the cost. */
  checkAnswer: AnswerChecker;
}

export interface PaymentModule {
  /**
   * A concrete way to pay the mana of a cost (docs section 2.5): pool mana first, one-color
   * sources before flexible ones, lands before creatures, costly sources and Phyrexian life
   * only when nothing else works. Handles hybrid, Phyrexian, snow, X (x) and spend
   * restrictions (forObj: what is being paid for). null when the cost cannot be paid. No
   * state change. CR 601.2g-h, 107.4, 118.
   */
  planPayment(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, opts: { x: number | null; forObj: ObjId | null }): PaymentPlan | null;
}

// ---------------------------------------------------------------------------------------------
// D: combat, keywords
// ---------------------------------------------------------------------------------------------

export interface CombatModule {
  /**
   * Runs 'declareAttackers' (CR 508.1). First run: builds the options (untapped creatures the
   * active player controls, not summoning sick unless haste, no defender; each may attack any
   * opponent or a planeswalker they control, CR 802) and asks; with no possible attacker it
   * declares none. Second run: taps attackers without vigilance, fills turn.combat, emits
   * 'attack' events.
   */
  declareAttackers: TaskRunner<'declareAttackers'>;
  /**
   * Runs 'declareBlockers' (CR 509.1, 802.4): one prompt per defending player in APNAP order,
   * then records blocks, marks attackers blocked, emits 'block' events.
   */
  declareBlockers: TaskRunner<'declareBlockers'>;
  /**
   * Runs 'combatDamage' (CR 510): asks 'assignDamage' where there is a real choice (several
   * blockers, or trample), then deals all damage at once (CR 510.2) for this step's creatures
   * (first strike and double strike, CR 510.4, 702.4, 702.7). Applies deathtouch, lifelink
   * and trample (CR 702.2, 702.15, 702.19); marks damage on creatures, lowers life, removes
   * loyalty, adds PlayerState.commanderDamage (CR 903.10a); emits 'damage' and 'life' events.
   */
  dealCombatDamage: TaskRunner<'combatDamage'>;
  /** What the active player's creatures may attack right now (CR 508.1a-c). No state change. */
  attackOptions(state: GameState, lib: CardLibrary): AttackOption[];
  /** What a defending player's creatures may block (flying and reach, CR 509.1a-b, 702.9, 702.17). No state change. */
  blockOptions(state: GameState, lib: CardLibrary, defender: Seat): BlockOption[];
  /** Whether this combat needs a first-strike damage step (CR 510.4). */
  needsFirstStrikeStep(state: GameState, lib: CardLibrary): boolean;
  /** Removes a permanent from combat (CR 506.4); zones calls it for anything leaving the battlefield. Safe when not in combat. */
  removeFromCombat(state: GameState, obj: ObjId): void;
  /** Dispatches the three combat task kinds to the functions above. */
  runTask: TaskRunner<'declareAttackers' | 'declareBlockers' | 'combatDamage'>;
  /** Game-rule check of 'attackers', 'blockers' (menace, CR 702.111; requirements, CR 508.1d, 509.1c) and 'assignDamage' (CR 510.1c-d) answers. */
  checkAnswer: AnswerChecker;
}

/** What the engine knows about one keyword (CR 702). */
export interface KeywordInfo {
  id: KeywordId;
  /** As printed: "First strike". */
  name: string;
  /** The rule, for comments and the reading panel: "702.7". */
  cr: string;
  /** The stage that implements it (docs section 3.4). */
  stage: 1 | 4;
  /** Takes a number, a cost or a quality after the word ("Ward {2}", "Crew 3", "Protection from red"). */
  takes: 'nothing' | 'number' | 'cost' | 'quality' | 'name';
}

export interface KeywordsModule {
  /** The table, one entry for every KeywordId. */
  KEYWORDS: Readonly<Record<KeywordId, KeywordInfo>>;
  /** The keyword a printed word or phrase names ("first strike", "Double Strike"), or null. Case and spacing do not matter. */
  keywordByName(name: string): KeywordId | null;
}

// ---------------------------------------------------------------------------------------------
// E: sba, triggers, commander, mulligan, multiplayer
// ---------------------------------------------------------------------------------------------

export interface SbaModule {
  /**
   * One pass of state-based actions (CR 704.3): finds everything that applies, then does it
   * all at once (zones.moveObjects). Stage 1 covers CR 704.5a-d, f-j, m, n, q and 704.6c-d
   * (docs section 2.3); indestructible stops 704.5g-h but not 704.5f. The legend rule and the
   * commander return need a choice: they queue an 'sbaChoice' task with its prompt. Clears
   * deathtouched and drewFromEmpty once handled. Returns true when anything was done or
   * asked, false when the state is stable. Calls multiplayer.eliminate for losses.
   */
  performSBAs(state: GameState, lib: CardLibrary): boolean;
  runTask: TaskRunner<'sbaChoice'>;
}

export interface TriggersModule {
  /**
   * Reads the events from state.triggerCursor on (events.eventsSince), adds a PendingTrigger
   * for every ability that triggered (CR 603.2; leaves-the-battlefield abilities use the
   * event's lki, CR 603.10; intervening "if" checked now, CR 603.4), fires delayed triggers
   * (CR 603.7), and moves the cursor to eventSeq. Returns how many were added. Stage 1 knows
   * built-in rule triggers only; triggered abilities given as data are matched from Stage 4.
   */
  collect(state: GameState, lib: CardLibrary): number;
  /**
   * Puts the pending triggers on the stack (CR 603.3b): in APNAP order by controller; a
   * controller with two or more orders them first ('orderTriggers', default: the order they
   * triggered). Uses zones.createStackAbility and emits 'trigger'. Returns true when it put
   * anything on the stack or asked a prompt.
   */
  putPendingTriggers(state: GameState, lib: CardLibrary): boolean;
  runTask: TaskRunner<'putTriggers'>;
}

export interface CommanderModule {
  /**
   * Sets the table (CR 103.2c, 103.3, 103.4, 903.6, 903.7): creates every PhysicalCard and its
   * object, commanders face up in the command zone, the rest shuffled into libraries, life
   * from settings, turn.startingPlayer (random when setup has none, CR 103.1), and each
   * player's opening hand drawn. Does not start mulligans (engine.newGame queues that).
   */
  setup(state: GameState, lib: CardLibrary, setup: GameSetup): void;
  /** The commander tax of a card, in generic mana: twice its casts from the command zone (CR 903.8, 702.124d). 0 for other cards. */
  tax(state: GameState, card: CardKey): number;
  /** The combined color identity of a deck's commanders (CR 903.4, 702.124c). */
  identity(lib: CardLibrary, commanders: readonly DefKey[]): Color[];
  /**
   * Deck-building warnings for the lobby, never refusals (CR 903.5a-d, 903.3, 702.124): 100
   * cards with the commanders, singleton except basic lands and "any number" cards, every card
   * within the commanders' identity, each commander a legendary creature (or says it can be
   * one), two commanders only with partner. Empty when the deck is fine.
   */
  checkDeck(lib: CardLibrary, deck: DeckSetup): string[];
}

export interface MulliganModule {
  /**
   * Runs a 'mulligan' task (CR 103.5): declare, players who have not kept decide, all
   * at the same time (parallel 'mulligan' prompts, default keep); redraw, those who
   * mulligan shuffle their hand in and draw a new one, all at once; bottom, each puts as many
   * cards on the bottom as mulligans taken, minus one if the first was free (103.5c), in
   * parallel 'bottom' prompts. Queues the next round while anyone has not kept, then 'beginGame'.
   */
  runTask: TaskRunner<'mulligan'>;
  /** How many cards a player must bottom after keeping (CR 103.5, 103.5c). */
  cardsToBottom(state: GameState, seat: Seat): number;
  /** Game-rule check of 'mulligan' and 'bottom' answers. */
  checkAnswer: AnswerChecker;
}

export interface MultiplayerModule {
  /**
   * A player leaves the game (CR 800.4a): status 'lost' or 'left' with the reason; every
   * object they own leaves the game (PhysicalCard.obj null), spells and abilities they
   * control on the stack cease to exist, objects they control but do not own are exiled,
   * effects giving them control end, their prompts are dropped, they are removed from combat
   * and priority moves on (CR 800.4a-h). Their turn, if it is theirs, carries on without them
   * (CR 800.4j). Emits 'lost' or 'left', then calls checkGameEnd.
   */
  eliminate(state: GameState, lib: CardLibrary, seat: Seat, why: LossReason): void;
  /** A player concedes (CR 104.3a): eliminate with 'conceded'. Allowed at any time. */
  concede(state: GameState, lib: CardLibrary, seat: Seat): Outcome;
  /** Ends the game when one or no player is left (CR 104.2a, 104.4a): sets result and stage 'over', emits 'gameOver'. */
  checkGameEnd(state: GameState): void;
}

// ---------------------------------------------------------------------------------------------
// F: characteristics, layers, answers
// ---------------------------------------------------------------------------------------------

export interface CharacteristicsModule {
  /**
   * The characteristics of an object as they are in state RIGHT NOW (CR 109.3, 613): its
   * library.printedValues, the intrinsic mana ability of each basic land type it has
   * (CR 305.6), then the layers. Throws when the id names no object. Pure. Any cache must be
   * impossible to observe: state changes many times within one action while state.v stays the
   * same, so a cache keyed by v alone is wrong.
   */
  chars(state: GameState, lib: CardLibrary, id: ObjId): Derived;
  /** chars for every object of a zone (default: the battlefield), computed together. */
  allChars(state: GameState, lib: CardLibrary, zone?: ZoneName): Derived[];
}

export interface LayersModule {
  /**
   * Applies continuous effects to battlefield objects in layer and timestamp order (CR 613.1-
   * 613.7). Stage 1: layer 6 keyword grants and layer 7c counters (+1/+1, -1/-1) and addPT
   * effects; the stored state.effects and nothing derived from statics yet. base maps each
   * object to its starting Derived and is changed in place.
   */
  applyLayers(state: GameState, lib: CardLibrary, base: Record<ObjId, Derived>): void;
}

export interface AnswersModule {
  /**
   * Whether an answer to an open prompt is legal, as a reason or null. First the checks any
   * prompt body allows by itself (chosen items are among those offered, counts within min and
   * max, amounts add up to the total, an order is a permutation, a number is within range),
   * then the asking module's checkAnswer for the kinds in PROMPT_OWNER. Every prompt's default
   * must pass. Does not change state.
   */
  validateAnswer(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null;
}

/** Every module's contract by name; contracts.test.ts checks the real modules against it. */
export interface Modules {
  zones: ZonesModule; view: ViewModule; log: LogModule; fix: FixModule;
  turn: TurnModule; priority: PriorityModule; stack: StackModule; casting: CastingModule; engine: EngineModule;
  mana: ManaModule; costs: CostsModule; payment: PaymentModule;
  combat: CombatModule; keywords: KeywordsModule;
  sba: SbaModule; triggers: TriggersModule; commander: CommanderModule; mulligan: MulliganModule; multiplayer: MultiplayerModule;
  characteristics: CharacteristicsModule; layers: LayersModule; answers: AnswersModule;
}
