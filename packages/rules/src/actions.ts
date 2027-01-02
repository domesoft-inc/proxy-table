// Actions: everything a player can send to the engine. Types only; engine.apply dispatches them.
//
// Who may send what (docs/RULES-ENGINE.md section 2.1): pass, playLand, cast and activate need
// priority (CR 117.1); manaAbility needs priority or an open pay prompt (CR 605.3a); cancel is
// for the player who is casting (CR 734.1); answer is for the seat a waiting prompt names; fix,
// concede and setStops are for anyone at any time.
import type { DungeonName } from './dungeons.js';
import type { Chosen } from './chosen.js';
import type { HandMark, KeywordId } from './ir.js';
import type { Answer } from './prompts.js';
import type { CardKey, ManaType, ObjId, Seat, Step, StopPrefs, Target, TokenDef, ZoneName } from './state.js';

export type Action =
  /** Pass priority (CR 117.3d). */
  | { t: 'pass' }
  /** Play a land from hand as a special action (CR 116.2a, 305.1). face: the back face of a two-faced land. */
  | { t: 'playLand'; obj: ObjId; face: 'front' | 'back' }
  /** Begin casting a spell (CR 601.2a): a card in hand, or your commander in the command zone (CR 903.8). */
  | { t: 'cast'; obj: ObjId; face: 'front' | 'back' }
  /** Begin activating an ability (CR 602.2a); ability is its index in the object's Derived.abilities. */
  | { t: 'activate'; obj: ObjId; ability: number }
  /**
   * Activate a mana ability (CR 605.3); it resolves at once. choice picks among what the
   * ability can produce (its index in the addMana choices, or in WUBRG order for any color);
   * null when there is nothing to choose.
   */
  | { t: 'manaAbility'; obj: ObjId; ability: number; choice: number | null }
  /** Take back the spell or ability being cast or activated (CR 734.1): back to before it began. */
  | { t: 'cancel' }
  /** Answer a waiting prompt, by its id. */
  | { t: 'answer'; prompt: string; answer: Answer }
  /** A manual correction. Never refused for being against the rules, only for naming what the sender cannot see. */
  | { t: 'fix'; op: FixOp }
  /** Leave the game (CR 104.3a, 800.4a). */
  | { t: 'concede' }
  /** Repeat the loop offered in SeatView.loop (its id) this many times, if nobody wants to respond (CR 733.2, loops.ts). */
  | { t: 'loop'; id: string; times: number }
  /** Replace the sender's stop and auto-pass preferences. */
  | { t: 'setStops'; stops: StopPrefs };

export type ActionType = Action['t'];
export type ActionOf<T extends ActionType> = Extract<Action, { t: T }>;

/** How long a fix that changes characteristics lasts. */
export type FixDuration = 'endOfTurn' | 'permanent';

/**
 * Manual corrections (docs section 5.4): the players' escape hatch for anything the engine
 * got wrong or cannot do. Every fix is logged publicly, goes through zones.ts so triggers,
 * the commander replacement and state-based actions still see it, and can be undone like any
 * action. The manual table's messages (move, tap, counter, life, token, ...) translate to these.
 */
export type FixOp =
  /** Move an object to a zone of its owner (or the battlefield, under controller). */
  | { op: 'move'; obj: ObjId; to: ZoneName; pos: 'top' | 'bottom'; controller: Seat | null; tapped: boolean }
  | { op: 'tap'; obj: ObjId; tapped: boolean }
  /** Add (or with a negative delta remove) counters on a permanent or a player; poison is a player counter. */
  | { op: 'counters'; on: Target; kind: string; delta: number }
  /** Set, change or (with nothing in it) clear what was chosen for a permanent as it entered ("choose a color", CR 614.12; chosen.ts). */
  | { op: 'choice'; obj: ObjId; chosen: Chosen }
  /** Give a permanent a designation (solved, monstrous, ...) or take it away; nothing triggers. */
  | { op: 'mark'; obj: ObjId; as: HandMark; on: boolean }
  /** Say which creature a card in exile haunts (CR 702.55), or that it haunts none. */
  | { op: 'haunt'; obj: ObjId; on: ObjId | null }
  /** Say on which creature a card in exile is encoded (CR 702.99), or that it is on none. */
  | { op: 'encode'; obj: ObjId; on: ObjId | null }
  /** Set the damage marked on a permanent. */
  | { op: 'damage'; obj: ObjId; set: number }
  /** Change power and toughness: add to them (layer 7c) or set them (layer 7b). */
  | { op: 'pt'; obj: ObjId; mode: 'add' | 'set'; power: number; toughness: number; until: FixDuration }
  | { op: 'keyword'; obj: ObjId; kw: KeywordId; grant: boolean; until: FixDuration }
  | { op: 'control'; obj: ObjId; to: Seat; until: FixDuration }
  /** Attach to an object or player; null detaches. */
  | { op: 'attach'; obj: ObjId; to: Target | null }
  /** Turn a two-faced permanent over (CR 701.27). */
  | { op: 'transform'; obj: ObjId }
  /** Put a card or token on top of a permanent with the same owner, or underneath: they are one permanent (CR 731.2). */
  | { op: 'merge'; obj: ObjId; onto: ObjId; over: boolean }
  /** Take the cards from under a merged permanent and put them beside it, as permanents of their own. */
  | { op: 'split'; obj: ObjId }
  /** One more of a token, for the same player: its copiable values (CR 707.2), so no counters and untapped. */
  | { op: 'duplicateToken'; obj: ObjId }
  /** Takes n out of a stack of tokens shown as one (swarm.ts): the object then stands for n, and a new one for the others. */
  | { op: 'separate'; obj: ObjId; n: number }
  | { op: 'removeFromCombat'; obj: ObjId }
  | { op: 'addAttacker'; obj: ObjId; target: Target }
  | { op: 'addBlocker'; obj: ObjId; blocking: ObjId }
  /** Take a spell or ability off the stack: a card goes to "to" (graveyard by default), an ability just goes. */
  | { op: 'removeStackItem'; obj: ObjId; to: ZoneName }
  /** Put an ability on the stack by hand, for text the engine did not read; resolves "by hand". */
  | { op: 'addStackItem'; source: ObjId | null; text: string }
  /** Create n tokens under a player's control. */
  | { op: 'token'; def: TokenDef; controller: Seat; n: number; tapped: boolean }
  | { op: 'life'; seat: Seat; set: number }
  /** Set the combat damage a player has taken from one commander (CR 903.10a). */
  | { op: 'commanderDamage'; seat: Seat; card: CardKey; set: number }
  /** Set how many times a commander has been cast from the command zone (CR 903.8). */
  | { op: 'commanderCasts'; card: CardKey; set: number }
  | { op: 'addMana'; seat: Seat; mana: ManaType[] }
  | { op: 'draw'; seat: Seat; n: number }
  | { op: 'mill'; seat: Seat; n: number }
  | { op: 'shuffle'; seat: Seat }
  /** Show objects (your own hidden cards, or public ones) to some seats or to all. */
  | { op: 'reveal'; objs: ObjId[]; to: Seat[] | 'all' }
  /** Look at the top n cards of a library (your own, unless everyone could see them anyway). */
  | { op: 'look'; seat: Seat; n: number }
  /** Jump to a step, optionally of another player's turn; clears the stack of nothing and skips nothing else. */
  | { op: 'setStep'; step: Step; active: Seat | null }
  | { op: 'setPriority'; seat: Seat | null }
  /** Who has the initiative (CR 727), or nobody; nothing triggers. */
  | { op: 'initiative'; seat: Seat | null }
  /** The dungeon a player is in and the room of their venture marker, counted from 1 (CR 309); null: none. No room ability triggers. */
  | { op: 'dungeon'; seat: Seat; name: DungeonName | null; room: number }
  /** That a player has completed a dungeon, or has not (CR 309.7). */
  | { op: 'dungeonDone'; seat: Seat; name: DungeonName; done: boolean }
  /** A player's speed (CR 702.179), 0 to 4; 0 is having none. */
  | { op: 'speed'; seat: Seat; set: number }
  /** Day, night, or neither (CR 732). No rule is asked. */
  | { op: 'dayNight'; is: 'day' | 'night' | null }
  /** Who the monarch is (CR 726): a player, or nobody. No rule is asked. */
  | { op: 'monarch'; seat: Seat | null }
  /** Give or take the city's blessing (CR 702.131). */
  | { op: 'blessing'; seat: Seat; has: boolean }
  /** Give or take an enduring story (CR 702.195). */
  | { op: 'story'; seat: Seat; has: boolean }
  /** Give a player an emblem with these words (CR 114); they are read as card text is. */
  | { op: 'emblem'; seat: Seat; text: string }
  /** Take an emblem away: it stops existing. */
  | { op: 'removeEmblem'; obj: ObjId }
  /** Throw the waiting prompt away and ask it again from the current board. */
  | { op: 'reaskPrompt' }
  /** Take back the last "wins the game" or "loses the game" effect the table said yes to: the game is as it was when the question was asked, and the question is open again. */
  | { op: 'undoVerdict' }
  /** End the game: a draw when winners is empty (CR 104.4). */
  | { op: 'endGame'; winners: Seat[] };

export type FixKind = FixOp['op'];
export type FixOf<K extends FixKind> = Extract<FixOp, { op: K }>;
