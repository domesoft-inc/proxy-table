// Game events: what happened, in order, each with who may know about it.
//
// Events serve three readers. triggers.ts scans them for triggered abilities (CR 603.2), using
// the last known information a zone-change event carries (CR 603.10). log.ts turns the public
// ones into log lines. apply() returns the ones an action produced, for cues and tests.
//
// state.events is a bounded ring, not a history: old events fall off once triggers have read them.
import type { DungeonName } from './dungeons.js';
import { namedWords } from './ownWords.js';
import type { FixOp } from './actions.js';
import type { CardKey, Derived, GameState, LossReason, MoveCause, ObjId, Seat, Step, Target, ZoneName } from './state.js';
import { HIDDEN_ZONES } from './state.js';

/** Who may learn of an event: everyone, or only these seats (a draw is public, the card drawn is not). */
export type Visibility = 'public' | Seat[];

export interface GameEvent {
  /** Counts up from 0 for the whole game; never reused. */
  seq: number;
  /** Gates the log and cues. Triggers see every event whatever its visibility. */
  vis: Visibility;
  e: EventBody;
  /** The card that made it happen (the source of a resolving effect or of damage); the log names it. */
  source?: ObjId;
  /** Done as these permanents entered, one as part of another's entering: none of them was there yet to see it (CR 603.6d, 614.12). */
  asEnters?: ObjId[];
  /** What the log says of the moment itself, which may be gone by the time the line is written. */
  was?: EventDetail;
}

/**
 * Taken as the event happens. It holds only what everyone may read (never an object id): a spell
 * or ability leaves the stack and totals move on before the public line is made.
 */
export interface EventDetail {
  /** Of a spell or ability put on the stack: its source's name, when the table knows it. */
  name?: string;
  /** Its rules text, when its source is public. */
  text?: string;
  x?: number;
  from?: ZoneName;
  way?: string;
  kicked?: true;
  /** The life total or number of counters afterwards. */
  total?: number;
  /** After a draw: how many cards the player holds and has left. */
  hand?: number;
  library?: number;
  /** After cards were revealed to everyone: which card each was (null for what is no card), as a card of a hand is hidden again by the time the line is written (CR 701.20a). */
  shown?: (string | null)[];
}

function detailOf(state: GameState, body: EventBody): EventDetail | null {
  switch (body.k) {
    case 'cast':
    case 'activate':
    case 'trigger': {
      const obj = state.objects[body.obj];
      const st = obj?.stack;
      if (!obj || !st) return null;
      const lki = st.sourceLki;
      // The rule view.knownSource follows: a source that was face down or hidden stays unnamed.
      if (obj.status.faceDown || (lki && (lki.faceDown || HIDDEN_ZONES.includes(lki.zone)))) return null;
      return {
        ...(lki && lki.kind !== 'ability' && lki.name !== '' ? { name: lki.name } : {}),
        ...(st.text !== '' ? { text: namedWords(st.text, lki?.name || 'this permanent') } : {}),
        ...(st.x !== null ? { x: st.x } : {}),
        ...(st.castFrom !== null ? { from: st.castFrom } : {}),
        ...(st.way && st.way.label !== '' ? { way: st.way.label } : {}),
        ...(st.kicked?.some((i) => i !== st.buybackAt) ? { kicked: true as const } : {}),
      };
    }
    case 'life': {
      const p = state.players[body.seat];
      return p ? { total: p.life } : null;
    }
    case 'counters': {
      if ('obj' in body.on) {
        const obj = state.objects[body.on.obj];
        return obj ? { total: obj.counters[body.kind] ?? 0 } : null;
      }
      const p = state.players[body.on.player];
      return p ? { total: body.kind === 'poison' ? p.poison : (p.counters[body.kind] ?? 0) } : null;
    }
    case 'reveal': return body.to !== 'all' ? null : { shown: body.objs.map((id) => { const o = state.objects[id]; return o?.revealedTo === 'all' ? state.cards[o.card ?? '']?.def ?? null : null; }) };
    case 'draw': {
      const hand = state.zones.hand[body.seat];
      const library = state.zones.library[body.seat];
      return hand && library ? { hand: hand.length, library: library.length } : null;
    }
    default:
      return null;
  }
}

export type EventBody =
  /**
   * An object changed zones (CR 400.7): old is its id before, new its id after (null when it
   * ceased to exist: a token leaving the battlefield, an ability leaving the stack). lki is the
   * object as it last existed in the zone it left. seat is the owner, whose hand, library or
   * graveyard is meant.
   *
   * batch: zone changes that happen at the same time (CR 603.10a, 704.3: one zones.moveObjects
   * call) share a batch number, the seq the first event of the call would get; a move made
   * alone has its own. Objects leaving together see each other leave.
   *
   * held: what was attached to a permanent that left the battlefield and stays behind (CR 603.10a:
   * "when equipped creature dies" looks back at what it was attached to).
   */
  | { k: 'zone'; from: ZoneName; to: ZoneName; old: ObjId; new: ObjId | null; card: CardKey | null; seat: Seat; cause: MoveCause; lki: Derived; batch: number; held?: ObjId[];
      /** A discard: whose spell or ability caused it (MoveRequest.by). */
      by?: Seat;
      /** A discard for the card's own cycling: the X announced for it. */
      x?: number;
      /** Sacrificed as this permanent entered (MoveRequest.asEnters). */
      asEnters?: ObjId;
      /** One of the cards that lay under a merged permanent that has just left (MoveRequest.part). */
      part?: true }
  /** A token was created (CR 111.2) or an emblem or copy came to be. */
  /** with: the event of the first of several tokens that were created at the same time, on those after it (CR 603.6a). many: it stands for so many tokens (swarm.ts); the same with an attack and a block. */
  | { k: 'created'; obj: ObjId; zone: ZoneName; controller: Seat; copied?: true; with?: number; many?: number }
  /** A spell was cast (CR 601.2i), an ability activated (CR 602.2b) or a trigger put on the stack (CR 603.3). */
  /** x: on a cast, the value announced for the spell's X (CR 601.2b). */
  | { k: 'cast' | 'activate' | 'trigger'; obj: ObjId; controller: Seat; x?: number; /** It triggered so many times, as one object on the stack (piles.ts). */ many?: number }
  /** A stack object resolved (CR 608), was countered (CR 701.6), or was removed for having no legal target (CR 608.2b). */
  | { k: 'resolve' | 'countered' | 'fizzled'; obj: ObjId }
  /** The last chapter ability of a Saga has resolved (CR 715.2e). */
  | { k: 'chapterResolved'; saga: ObjId }
  /**
   * Damage dealt (CR 120.3). commander: the card key when it is combat damage from a commander to a player (CR 903.10a).
   * with: on all but the first of what one source deals at the same time (CR 510.2, 608.2f), the seq of that first event.
   * shares: of a source that stands for many (swarm.ts), what each of them dealt of n, in order.
   */
  | { k: 'damage'; src: ObjId; to: Target; n: number; combat: boolean; commander: CardKey | null; with?: number; shares?: [n: number, tokens: number][]; /** to is a swarm of so many, and each was dealt n. */ many?: number }
  | { k: 'life'; seat: Seat; delta: number; cause: 'damage' | 'gain' | 'loss' | 'payment' | 'fix';
      /** Paid as this permanent entered: it was not there yet (CR 614.12). */
      asEnters?: ObjId;
      /** Lost to damage of a source that stands for many: what each of them dealt, as in 'damage'. Each of them made the player lose life once. Also of life gained so many times at once. */
      shares?: [n: number, tokens: number][] }
  /** A player drew n cards (CR 121); the cards themselves are zone events visible to the drawer. */
  | { k: 'draw'; seat: Seat; n: number }
  /** A player proliferated (CR 701.34), with or without choosing anything. */
  | { k: 'proliferated'; seat: Seat }
  /** A player scried or surveilled (CR 701.22, 701.25). */
  | { k: 'scried'; seat: Seat; surveil?: true; /** How many cards were looked at. */ n?: number }
  /** A player waterbent, earthbent, firebent or airbent (CR 701.65-701.67, 702.189). */
  /** Cards were exiled to collect evidence (CR 701.59a). */
  | { k: 'evidence'; seat: Seat }
  /** A player foretold a card (CR 702.143c): which card is not said. */
  | { k: 'foretold'; seat: Seat }
  | { k: 'bent'; seat: Seat; kind: 'water' | 'earth' | 'fire' | 'air' }
  | { k: 'tap' | 'untap'; obj: ObjId; /** Tapped by an effect: whose (CR 701.26a). */ by?: Seat }
  /** A permanent phased out, or in again (CR 702.26): no zone change, and nothing triggers on it. */
  | { k: 'phase'; obj: ObjId; out: boolean }
  | { k: 'counters'; on: Target; kind: string; delta: number; /** on is a swarm of so many, and each got or lost them. */ many?: number;
      /** The player who put them on or took them off, when a player did (CR 122.1, 122.6); absent for state-based actions, damage and fixes. */
      by?: Seat }
  | { k: 'mana'; seat: Seat; source: ObjId | null; added: string[];
      /** The player whose ability it was, when that is not seat: "a player of your choice adds {C}". */
      by?: Seat;
      /** The mana came from activating a mana ability of source (CR 605.1a, 605.3b), which is an activation though it never uses the stack. */
      activated?: true;
      /** With {T} in the cost of that ability: the permanent was tapped for mana (CR 106.12). */
      tapped?: true }
  | { k: 'attack'; obj: ObjId; target: Target; many?: number }
  | { k: 'block'; obj: ObjId; attacker: ObjId; many?: number }
  /** No creature was declared as a blocker for this attacker (CR 509.3g); said only while an ability on the battlefield asks. */
  | { k: 'unblocked'; obj: ObjId; target: Target }
  /** from: the permanent it was on until now, when it was on one (CR 701.3d). */
  | { k: 'attach'; obj: ObjId; to: Target | null; from?: ObjId }
  /** A shield that is used up prevented n damage to something (CR 615.7, 615.13); shield is PreventionShield.id. */
  | { k: 'prevented'; shield: string; to: Target; n: number }
  /** A regeneration shield something waits on was used up (CR 701.19a). */
  | { k: 'regenerated'; shield: string; obj: ObjId }
  | { k: 'control'; obj: ObjId; from: Seat; to: Seat }
  /** A step or phase began (CR 500.1, 501-514). */
  | { k: 'step'; step: Step; turn: number; active: Seat }
  /**
   * A player the game now waits for received priority (CR 117.3). Not emitted for a seat that
   * passes at once by its stops: automatic passes leave no 'priority' and no 'pass' event.
   */
  | { k: 'priority'; seat: Seat }
  /** A player passed priority by an action of their own (CR 117.3d). */
  | { k: 'pass'; seat: Seat }
  /**
   * A spell or ability being cast or activated was taken back (CR 734.1). Everything since it
   * began is undone in the state; the events already emitted for it keep their seqs (a seq is
   * never reused) and this event tells the log and the clients that they no longer hold.
   */
  | { k: 'cancelled'; seat: Seat; obj: ObjId }
  | { k: 'landPlayed'; obj: ObjId; seat: Seat }
  | { k: 'mulligan'; seat: Seat; keep: boolean; handSize: number }
  | { k: 'lost'; seat: Seat; why: LossReason }
  | { k: 'left'; seat: Seat; why: LossReason }
  | { k: 'gameOver'; winners: Seat[]; draw: boolean }
  | { k: 'shuffle'; seat: Seat }
  /** A player flipped a coin for a spell or ability (CR 705); won: they won the flip, null: coins nobody wins or loses, one for each of several things. heads: only what the coin shows counts, so nobody called it or lost it (CR 705.2). */
  | { k: 'coin'; seat: Seat; won: boolean | null; heads?: boolean }
  /** Players clashed (CR 701.30): who revealed a card, and who won, if anybody. */
  | { k: 'clash'; seats: Seat[]; won: Seat | null }
  /** A player rolled a die for a spell or ability (CR 706.1): sides is the kind of die, result the number it showed. */
  | { k: 'roll'; seat: Seat; sides: number; result: number; /** What the die shows, where the result is another number (CR 706.2). */ natural?: number }
  /**
   * The game's generator picked for a spell or ability: its mode ("choose one at random", text is
   * the mode in the card's words) or which cards a player discards (n of them, CR 701.9b; the
   * cards themselves are the zone events that follow).
   */
  | { k: 'random'; seat: Seat; what: 'mode' | 'discard' | 'reveal' | /** A choice made as a permanent enters (CR 614.12). */ 'enters'; obj: ObjId | null; text?: string; n?: number }
  /** A player chose a value for a resolving spell or ability ("choose a number", "your choice of ...", CR 608.2d): text is the choice in words. */
  | { k: 'choice'; seat: Seat; text: string; /** A choice made between two parts of one instruction: what is done before and after it is done together (triggers.ts). */ within?: true }
  /** How a spell or ability on the stack divides its amount among its targets (CR 601.2d): amounts[i] goes to among[i]. */
  | { k: 'divided'; obj: ObjId; controller: Seat; among: Target[]; amounts: number[] }
  /** A player chose a player for a resolving spell or ability ("choose an opponent", CR 608.2d). */
  /** chance: the generator chose, not the player (also of a note): a loop with it is not one that repeats (loops.ts). */
  | { k: 'chosen'; seat: Seat; player: Seat; chance?: true }
  | { k: 'reveal'; to: Seat[] | 'all'; objs: ObjId[] }
  /** A spell or ability on the stack, cast or put there complete, has these targets (CR 115.1, 601.2c, 603.3d). */
  | { k: 'target'; obj: ObjId; controller: Seat; targets: Target[] }
  /** A permanent turned to its other face (CR 701.27). */
  /** flipped: a flip card's permanent was flipped, which is no transforming (CR 710.4, 701.27). */
  | { k: 'transform'; obj: ObjId; flipped?: true }
  /** A permanent did a keyword action: it explored or connived (CR 701.44, 701.50); still said when it has left meanwhile. */
  | { k: 'acted'; obj: ObjId; act: 'explores' | 'connives' | 'exploits' | 'exerted' | 'turnedFaceUp' | 'mutates' | 'fights' | 'evolves' | 'trains' | 'becomesRenowned' | 'dealtExcess' | 'saddled' | 'mentors' | 'champions' | 'echoPaid' | 'upkeepPaid' | 'teamsUp';
      /** Turned face up: by whom, when a player did it. */
      by?: Seat;
      /** Exploits: the creature sacrificed for it, still as it is. */
      given?: ObjId;
      /** dealtExcess: it was combat damage; x is how much was excess. */
      combat?: boolean;
      /** Turned face up for a cost with {X}: the X chosen (CR 702.37f). */
      x?: number;
      /** Explores: the card revealed was a land card, or was none (CR 701.44a). */
      land?: boolean }
  /** A player searched their own library (CR 701.23f), or chose modes for a triggered ability as it was put on the stack (CR 700.17). */
  | { k: 'did'; act: 'searches' | 'facesDilemma' | 'discovers' | 'manifestsDread' | 'finishVoting' | 'solvesCase' | 'forages' | 'investigates' | 'givesGift'; seat: Seat; /** Who voted for what, once all votes are in. */ votes?: [Seat, string][]; /** The value discovered for. */ n?: number; /** The card manifesting dread put into the graveyard. */ obj?: ObjId }
  /** Enlist (CR 702.154a): obj attacks, and tapped was tapped for it. */
  | { k: 'acted'; obj: ObjId; act: 'enlists'; tapped: ObjId }
  /** What an attacking creature attacks was chosen again (CR 508.7); it did not attack a second time. */
  | { k: 'reselected'; obj: ObjId; target: Target }
  /** The Ring tempted a player, whose Ring-bearer is now that creature; null: they had none to choose (CR 701.54). */
  | { k: 'ringTempts'; seat: Seat; bearer: ObjId | null }
  /** A card was exiled by its madness as it was discarded (CR 702.35a). */
  | { k: 'madness'; obj: ObjId }
  /** An instant or sorcery with haunt was put into a graveyard as it resolved (CR 702.55a). */
  | { k: 'spellBuried'; obj: ObjId }
  /** A card was revealed as it was drawn because these permanents said so ("reveal the first card you draw each turn"). */
  | { k: 'shownDrawn'; obj: ObjId; by: ObjId[] }
  /** A card was revealed with its miracle as it was drawn (CR 702.94a). */
  | { k: 'miracle'; obj: ObjId }
  /** A player's venture marker moved into a room (an index; CR 309.4c), of the dungeon that is their run-th. */
  | { k: 'venture'; seat: Seat; dungeon: DungeonName; room: number; run: number }
  /** A player completed a dungeon (CR 309.7). */
  | { k: 'dungeonDone'; seat: Seat; dungeon: string }
  /** A player's speed became n (CR 702.179); 0: they have none, by a fix. */
  | { k: 'speed'; seat: Seat; n: number }
  /** It became day or night, or by a fix neither (CR 732.1); was: what it had been. */
  | { k: 'dayNight'; is: 'day' | 'night' | null; was: 'day' | 'night' | null }
  /** A card in exile became plotted (CR 702.170). */
  | { k: 'plotted'; obj: ObjId }
  /** A permanent became monstrous (CR 701.37b). */
  | { k: 'monstrous'; obj: ObjId; /** The X of the ability that made it so (CR 701.37c). */ x?: number }
  /** The loop guard stopped automation (docs/RULES-ENGINE.md section 2.1). */
  | { k: 'loop' }
  /**
   * Something the engine did that the table should read in the log and that no other event says:
   * what a "go to a step" fix did to the combat and to the question that was open. text is a
   * whole sentence, written by the engine, that names no card and no player.
   */
  /** level: the Class that has just become that level (CR 717.2b). */
  | { k: 'note'; text: string; chance?: true; level?: { obj: ObjId; n: number } }
  /**
   * A designation of a player changed (CR 726, 702.131c): seat became the monarch (null: there is
   * no monarch any more), or got the city's blessing (null with from: a fix took it from that seat).
   */
  | { k: 'designation'; as: 'monarch' | 'cityBlessing' | 'initiative' | 'enduringStory'; seat: Seat | null; from?: Seat }
  /**
   * A spell or ability with instructions was carried out and the game is as it was before: no
   * card moved, no number changed, no effect began. Often that is right (nothing to destroy, X is
   * 0); when it is not, this line is how the table finds out and fixes it.
   */
  | { k: 'noEffect'; obj: ObjId }
  /**
   * A creature that had to attack or block if able (CR 508.1d, 509.1c) was left out, and the engine
   * let the declaration through without working out whether it could have been obeyed.
   */
  | { k: 'requirement'; obj: ObjId; what: 'attack' | 'block' }
  /** An attacking creature became blocked by an effect, with no creature blocking it (CR 509.1h). */
  | { k: 'becameBlocked'; obj: ObjId }
  /** A seat tapped creatures to crew a Vehicle (CR 702.122a). */
  | { k: 'crew'; seat: Seat; obj: ObjId; crew: ObjId[]; /** A Mount saddled (CR 702.171c). */ saddle?: true }
  /** A triggered ability of an attacking creature that its attacking set off is on the stack. */
  | { k: 'attackTriggered'; obj: ObjId; source: ObjId; /** Not its attacking: its entering the battlefield. */ entering?: true }
  /** A door of a Room was unlocked (CR 709.5). */
  | { k: 'unlocked'; obj: ObjId; door: number; /** With this both doors are unlocked (CR 709.5i). */ full?: true }
  /** A crew ability of this permanent resolved. */
  | { k: 'crewed'; obj: ObjId; /** How many creatures were tapped for it. */ n?: number }
  /** A manual correction (docs section 5.4); always public. */
  | { k: 'fix'; seat: Seat; op: FixOp };

export type EventKind = EventBody['k'];
/** The event body (or bodies) of one kind; kinds that share a shape come back with their shared k. */
export type EventOf<K extends EventKind> = EventBody extends infer E ? (E extends { k: infer EK } ? (K extends EK ? E : never) : never) : never;

/**
 * The most events state.events keeps. Events triggers have not scanned yet are never dropped, so
 * the ring can run over while one action is being applied; anything older is gone for good.
 */
export const EVENT_RING = 512;

/**
 * Records an event: gives it the next seq, appends it, and trims the ring. Returns the event.
 * Call it at the moment the thing happens, after the state change it describes.
 */
export function emit(state: GameState, vis: Visibility, body: EventBody): GameEvent {
  const event: GameEvent = { seq: state.eventSeq, vis, e: body };
  const was = detailOf(state, body);
  if (was) event.was = was;
  if (body.k === 'untap') endTiedTo(state, body.obj);
  if (body.k === 'counters' && body.delta < 0 && 'obj' in body.on) endWithCounter(state, body.on.obj, body.kind);
  state.eventSeq += 1;
  state.events.push(event);
  trimEvents(state);
  return event;
}

/**
 * What lasts "for as long as ~ remains tapped" is over the moment ~ untaps, and tapping it again, even in the same
 * resolution, does not bring it back (CR 611.2b). Every untap is told here, so it is ended here; what follows from a
 * change of control is settled before anyone gets priority (control.settleControl).
 */
function endTiedTo(state: GameState, id: ObjId): void {
  const goesOn = (e: { sourceTapped?: true; source?: ObjId | null }): boolean => !e.sourceTapped || e.source !== id;
  if (!state.effects.every(goesOn)) state.effects = state.effects.filter(goesOn);
  if (!state.ruleEffects.every(goesOn)) state.ruleEffects = state.ruleEffects.filter(goesOn);
  if (state.combatRules && !state.combatRules.every(goesOn)) {
    const left = state.combatRules.filter(goesOn);
    if (left.length > 0) state.combatRules = left; else delete state.combatRules;
  }
}

/**
 * What lasts "for as long as it has a flood counter on it" is over for that object the moment the last one leaves it, and
 * another counter, even in the same resolution, does not bring it back (CR 611.2b). For the others it is said of it goes on.
 */
function endWithCounter(state: GameState, id: ObjId, kind: string): void {
  if ((state.objects[id]?.counters[kind] ?? 0) > 0) return;
  if (state.effects.some((e) => e.whileCounter === kind && 'locked' in e.affected && e.affected.locked.includes(id))) {
    state.effects = state.effects.flatMap((e) => {
      if (e.whileCounter !== kind || !('locked' in e.affected) || !e.affected.locked.includes(id)) return [e];
      const locked = e.affected.locked.filter((x) => x !== id);
      return locked.length > 0 ? [{ ...e, affected: { locked } }] : [];
    });
  }
  if (state.combatRules?.some((e) => e.whileCounter === kind && e.objs.includes(id))) {
    const left = state.combatRules.flatMap((e) => {
      if (e.whileCounter !== kind || !e.objs.includes(id)) return [e];
      const objs = e.objs.filter((x) => x !== id);
      return objs.length > 0 || e.match !== undefined ? [{ ...e, objs }] : [];
    });
    if (left.length > 0) state.combatRules = left; else delete state.combatRules;
  }
}

/** Drops the oldest events beyond EVENT_RING, but none at or after triggerCursor. */
export function trimEvents(state: GameState): void {
  let drop = state.events.length - EVENT_RING;
  if (drop <= 0) return;
  let n = 0;
  while (n < drop && (state.events[n] as GameEvent).seq < state.triggerCursor) n++;
  drop = n;
  if (drop > 0) state.events.splice(0, drop);
}

/**
 * The events with seq at or after from, oldest first. apply() notes eventSeq before an action
 * and returns eventsSince(draft, thatSeq); triggers.collect reads eventsSince(state, triggerCursor).
 */
export function eventsSince(state: GameState, from: number): GameEvent[] {
  const events = state.events;
  // Seqs are consecutive, so the position is a subtraction.
  const first = events[0];
  if (!first) return [];
  const at = Math.max(0, from - first.seq);
  return events.slice(at);
}

/** Whether a seat may know of the event. null is a spectator, who sees only public events. */
export function visibleTo(event: GameEvent, seat: Seat | null): boolean {
  return event.vis === 'public' || (seat !== null && event.vis.includes(seat));
}
