// All state types of the rules engine, the invariants checker and small pure accessors.
//
// Conventions every module relies on:
//  - GameState is plain JSON: objects, arrays, strings, finite numbers, booleans and null. No Map,
//    Set, Date, class instance, function or undefined value ever goes into it (clone.ts rejects
//    them, invariants() reports them).
//  - "No value" in state is always null, never a missing key: state types have no optional
//    fields, so two equal states always serialise and hash the same. (The ability IR in ir.ts is
//    authored data that is never mutated; it does use optional fields.)
//  - Engine functions take the draft state first and MUTATE it. apply() clones once at entry.
//  - "Top" of an ordered zone is the LAST array element: library, graveyard and stack alike, so
//    drawing and resolving are a pop().
//  - Hand, library and graveyard always belong to the object's owner (CR 400.3), so a zone is
//    named by a ZoneName alone and the seat comes from GameObject.owner.
import type { DungeonName } from './dungeons.js';
import type { Color, CostSymbol } from '@proxytable/shared';
import { isOfSubtype } from './creatureTypes.js';
import { findNonJson } from './clone.js';
import type { GameEvent } from './events.js';
import type {
  AbilityIR,
  Confidence,
  CostIR,
  EffectIR,
  EventFilter,
  KeywordId,
  ObjectFilter,
  PlayerRuleIR,
  Quantity,
  ReplacedEvent,
  ReplacementOutcome,
  StepIR,
  SkipWhat,
  SpendRestrictionIR,
  TriggerIR,
  ManaSpentIR,
  ReplacementIR,
} from './ir.js';
import type { CardLibrary, DefKey } from './library.js';
import type { PromptGroup } from './prompts.js';
import type { RngState } from './rng.js';

// ---------------------------------------------------------------------------------------------
// Ids and vocabulary
// ---------------------------------------------------------------------------------------------

/** A seat index, 0..seats-1. Seating order is turn order (CR 103.1). */
export type Seat = number;
/** An object id: random, drawn from the state RNG (rng.newObjId), new on every zone change (CR 400.7). */
export type ObjId = string;
/** A physical card, stable for the whole game: commander status, tax and damage hang on it. */
export type CardKey = string;
/** Any JSON value; the type of free-form scratch data kept in state. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The zones (CR 400.1). The ante zone is not supported. */
export type ZoneName = 'library' | 'hand' | 'graveyard' | 'battlefield' | 'stack' | 'exile' | 'command'
  /** No zone of the rules: where the engine keeps phased-out permanents, which are treated as though they do not exist (CR 702.26b; phasing.ts). Not in ZONE_NAMES. */
  | 'phased';
export const ZONE_NAMES: readonly ZoneName[] = ['library', 'hand', 'graveyard', 'battlefield', 'stack', 'exile', 'command'];
/** Zones each player has their own of (CR 400.2). */
export type PlayerZone = 'library' | 'hand' | 'graveyard';
export const PLAYER_ZONES: readonly PlayerZone[] = ['library', 'hand', 'graveyard'];
/** Zones shared by all players. */
export type SharedZone = 'battlefield' | 'stack' | 'exile' | 'command';
export const SHARED_ZONES: readonly SharedZone[] = ['battlefield', 'stack', 'exile', 'command'];
/** Zones whose contents are hidden by default (CR 400.2). */
export const HIDDEN_ZONES: readonly ZoneName[] = ['library', 'hand'];

/** The five colors plus colorless, as a type of mana (CR 106.1). */
export type ManaType = Color | 'C';
export const MANA_TYPES: readonly ManaType[] = ['W', 'U', 'B', 'R', 'G', 'C'];
export const COLORS: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

/** Card types (CR 205.2a), lower case. Only the first nine can be in a Commander deck. */
export type CardType =
  | 'artifact' | 'battle' | 'creature' | 'enchantment' | 'instant' | 'kindred' | 'land' | 'planeswalker' | 'sorcery'
  | 'conspiracy' | 'dungeon' | 'phenomenon' | 'plane' | 'scheme' | 'vanguard';
/** Supertypes (CR 205.4a), lower case. */
export type Supertype = 'basic' | 'legendary' | 'ongoing' | 'snow' | 'world';

/** The steps of a turn in order (CR 500.1). The two main phases have no steps and count as one each. */
export type Step =
  | 'untap' | 'upkeep' | 'draw' | 'main1' | 'beginCombat' | 'declareAttackers' | 'declareBlockers'
  | 'firstStrikeDamage' | 'combatDamage' | 'endCombat' | 'main2' | 'end' | 'cleanup';
export const STEPS: readonly Step[] = [
  'untap', 'upkeep', 'draw', 'main1', 'beginCombat', 'declareAttackers', 'declareBlockers',
  'firstStrikeDamage', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup',
];
export type PhaseName = 'beginning' | 'main1' | 'combat' | 'main2' | 'ending';
/** The phase a step belongs to (CR 500.1). */
export function phaseOf(step: Step): PhaseName {
  switch (step) {
    case 'untap': case 'upkeep': case 'draw': return 'beginning';
    case 'main1': return 'main1';
    case 'main2': return 'main2';
    case 'end': case 'cleanup': return 'ending';
    default: return 'combat';
  }
}

/** A player or an object, wherever the rules allow either: targets, attack targets, damage recipients. */
export type Target = { obj: ObjId } | { player: Seat };

// ---------------------------------------------------------------------------------------------
// Characteristics
// ---------------------------------------------------------------------------------------------

/**
 * A printed power, toughness or loyalty (CR 208, 209). star marks a value that a
 * characteristic-defining ability completes ("*", "1+*", "X"): n is then only the fixed part,
 * and is the whole value while the ability cannot be evaluated (CR 208.2a: use 0 for the star).
 */
export interface StatValue { n: number; star: boolean }

/**
 * The copiable values of an object (CR 707.2): what a card, token or copy "is" before any
 * continuous effect. characteristics.chars() starts from these and applies the layers.
 */
export interface CopiableValues {
  /** Exceptions of the copy effects on a Room, applied again when its doors are chosen (CR 707.9). */
  except?: Modification[];
  /** The card these are a Room's values of (CR 709.5): a copy unlocks its own doors. */
  room?: string;
  /** With room: the name a copy effect says it keeps, whatever doors are unlocked (CR 707.9b). */
  ownName?: string;
  name: string;
  manaCost: CostSymbol[];
  /** With an empty manaCost: it is {0}, which can be paid, and not no mana cost at all (CR 202.1b, 118.6). */
  zeroCost?: true;
  colors: Color[];
  supertypes: Supertype[];
  types: CardType[];
  /** As written, in title case ("Bird", "Assembly-Worker", "Time Lord"). Compare with hasSubtype(). */
  subtypes: string[];
  power: StatValue | null;
  toughness: StatValue | null;
  loyalty: StatValue | null;
  abilities: AbilityIR[];
  /** The prepare spell of a preparation card (CR 723.2b). */
  inset?: InsetSpell;
  /** The lower half of a flip card (CR 710.1b): what counts instead once the permanent is flipped. */
  lower?: LowerHalf;
}

/** The alternative characteristics of a flip card; its colors and mana cost are those of the card (CR 710.1c). */
export type LowerHalf = Pick<CopiableValues, 'name' | 'supertypes' | 'types' | 'subtypes' | 'power' | 'toughness' | 'loyalty' | 'abilities'>;

/** The spell in the inset frame of a preparation card (CR 723.2): what a copy of it is cast as. */
export interface InsetSpell {
  values: CopiableValues;
  text: string;
  noManaCost: boolean;
}

/**
 * What a token is (CR 111.3, 111.4): defined by the effect that made it. def names the card
 * definition it came from when there is one (a related token, a built-in Treasure), for art
 * and for the view; the values, not the def, are what the engine reads.
 */
export interface TokenDef {
  values: CopiableValues;
  /** The other face of a double-faced token (CR 111.10i, 701.27); turning it over puts each in the other's place. */
  back?: CopiableValues;
  /** With back: values are those of its back face, which is up (CR 707.8a). */
  up?: 'back';
  def: DefKey | null;
  /** Embalm made it (CR 702.128a): no part of what it is, so a copy of it is none. */
  embalmed?: true;
}

/** Where a derived ability comes from; the key a player's "yield" and once-per-turn limits use. */
export type AbilityOrigin =
  | { k: 'printed'; index: number }            // index into the copiable values' abilities
  | { k: 'intrinsic'; subtype: string }        // a basic land type's mana ability (CR 305.6)
  | { k: 'effect'; effect: string }            // granted by ContinuousEffect.id (layer 6)
  | { k: 'rule'; rule: string };               // built into the rules

export interface DerivedAbility { ir: AbilityIR; origin: AbilityOrigin }

/**
 * The computed characteristics of one object at one moment: copiable values after all layers
 * (CR 613), plus the facts about the object that last-known information needs (CR 608.2h,
 * 603.10). characteristics.chars() returns one; zone-change events and stack objects keep one
 * as the object's last known information.
 *
 * An action names an ability by its index in abilities, so the order must be deterministic
 * for a given state: printed, then intrinsic, then granted in timestamp order.
 */
export interface Derived {
  id: ObjId;
  kind: ObjectKind;
  card: CardKey | null;
  def: DefKey | null;
  face: 'front' | 'back';
  zone: ZoneName;
  owner: Seat;
  controller: Seat;
  commander: boolean;
  name: string;
  manaCost: CostSymbol[];
  /** Its mana cost is {0}, as CopiableValues says it. */
  zeroCost?: true;
  /** CR 202.3. */
  manaValue: number;
  colors: Color[];
  supertypes: Supertype[];
  types: CardType[];
  subtypes: string[];
  /** null when the object has no power: a noncreature permanent (CR 208.3) or a card without one. */
  power: number | null;
  toughness: number | null;
  /** After layers 7a and 7b only (CR 208.4b). */
  basePower: number | null;
  baseToughness: number | null;
  /** Last known information of a creature that was attacking as it left (CR 608.2h). */
  leftAttacking?: true;
  /** The same of a blocking creature (CR 509.1g). */
  leftBlocking?: true;
  /** For a token: what made it, as GameObject.madeBy. */
  madeBy?: ObjId;
  /** How many times it has mutated (GameObject.mutated). */
  mutated?: number;
  /** How often the spell it was had been kicked (kicker.ts timesPaid), for an ability that outlives it (CR 608.2h). Absent for never. */
  kicks?: number;
  /** What it devoured (GameObject.devoured). */
  devoured?: Eaten[];
  /** And the player it was attacking, when it was a player. */
  leftAttacked?: Seat;
  /** Printed loyalty off the battlefield, loyalty counters on it (CR 209.1, 306.5c). */
  loyalty: number | null;
  abilities: DerivedAbility[];
  /** Every keyword among abilities, once each: the quick test for combat and targeting. */
  keywords: KeywordId[];
  tapped: boolean;
  faceDown: boolean;
  counters: Record<string, number>;
  damage: number;
  /** GameObject.many. */
  many?: number;
  attachedTo: Target | null;
  /** True when two effects in one layer may depend on each other (CR 613.8): show "check this". */
  partial: boolean;
  /** What was chosen for it as it entered (GameObject.chosen), so last known information has it (CR 608.2h); absent when nothing was. */
  chosen?: Record<string, Json>;
  /**
   * Set when its copiable values were not its own card's at that moment: a copy effect applied to it
   * (CR 707.2, 613.1a). The values themselves are not kept; absent otherwise. Only last known
   * information taken as an object moves has it (zones.ts).
   */
  copied?: true;
  /** What was attached to a permanent as it left the battlefield (CR 603.10a, 608.2h), also what left with it; absent when nothing was. */
  wore?: { id: ObjId; controller: Seat; subtypes: string[] }[];
  /**
   * Whether a permanent is every creature type (changeling, CR 702.73a), as the layers worked it
   * out, and kept only when that is not what its keywords say: true for one whose changeling was
   * removed after it had set the types (layer 4 before layer 6: CR 613.1d, 613.1f, 613.6), false
   * for one whose creature types an effect set afterwards ("becomes a Frog", CR 613.3). Absent
   * otherwise, and always off the battlefield: creatureTypes.everyCreatureType reads it.
   */
  everyCreatureType?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Cards and objects
// ---------------------------------------------------------------------------------------------

/** One physical card of a deck. Its object changes on every zone change; this record does not. */
export interface PhysicalCard {
  key: CardKey;
  owner: Seat;
  def: DefKey;
  /** CR 903.3: being a commander is an attribute of the card and survives every zone change. */
  commander: boolean;
  /** Times cast from the command zone, per commander (CR 903.8, 702.124d). The tax is twice this. */
  castsFromCommand: number;
  /** The color its owner chose for this commander before the game began (CR 607.2p, 903.4b): its color in every zone. Absent: none was asked for. */
  color?: Color;
  /** The object that represents the card now. null once the card has left the game (CR 800.4a). */
  obj: ObjId | null;
}

/**
 * card: a card in any zone, a permanent or a spell it represents. token: CR 111. spellCopy: a
 * copy of a spell on the stack (CR 707.10). ability: an activated or triggered ability on the
 * stack (CR 113.3). emblem: CR 114, in the command zone.
 */
export type ObjectKind = 'card' | 'token' | 'spellCopy' | 'ability' | 'emblem';

/** Status of a permanent (CR 110.5). flipped: the lower half of its flip card counts (CR 710.2), if what it is has one; phasedOut goes with the zone 'phased' (phasing.ts). */
export interface ObjectStatus { tapped: boolean; faceDown: boolean; phasedOut: boolean; flipped?: true }

/** A phased-out permanent (CR 702.26): who controlled it when it phased out, and the permanent it phased out along with, if it was attached to one that did (CR 702.26g). held: it stays so until what holds it says otherwise, not until an untap step. */
export interface PhasedOut { id: ObjId; seat: Seat; with?: ObjId; held?: true; /** It can't phase in until the end of this player's next turn after turn number since. */ after?: { seat: Seat; since: number } }

/** What a card of a hand is shown for (GameObject.shownFor). */
export type ShownFor = 'miracle' | 'upkeep' | 'now' | { stack: ObjId };

/** An object in a zone (CR 109.1). Everything in every zone is one of these. */
export interface GameObject {
  id: ObjId;
  kind: ObjectKind;
  /** The physical card, for kind 'card'. null otherwise. */
  card: CardKey | null;
  /** The modes already chosen for its "choose one that hasn't been chosen" abilities (CR 700.2), each as the ability's place and the mode's. */
  modesChosen?: string[];
  /** The creatures that convoked the spell it was, kept only where an ability of its own asks (Ref convoked, CR 702.51c). */
  convokedBy?: ObjId[];
  /** For a token: the permanent whose ability made it, kept only where an ability of that one asks (Trait madeBySource). */
  madeBy?: ObjId;
  /** That it has dealt damage since it became this object, and whether combat damage (TurnFactIR dealtEver); kept only for one whose abilities ask. */
  dealt?: 'any' | 'combat';
  /** For kind 'token'. null otherwise. */
  tokenDef: TokenDef | null;
  /** One token that stands for this many alike, 2 or more (swarm.ts). Absent: it is one. */
  many?: number;
  owner: Seat;
  /** Meaningful on the battlefield and the stack (CR 108.4); elsewhere it equals owner. */
  controller: Seat;
  /**
   * On the battlefield, while a control-changing effect gives the permanent to another player
   * than controller: that player, as control.settleControl last saw it (CR 613.1b). Who controls
   * it NOW is still characteristics.controllerOf; this is the memory a change is told by, and
   * what summoning sickness compares with. Absent: controller.
   */
  heldBy?: Seat;
  /** Who exiled it with a counter, for "exiled by an ability you controlled". */
  exiledBy?: Seat;
  /** The permanent whose ability put this one onto the battlefield, where that ability asks (Kodama's). */
  putBy?: ObjId;
  /** The unlocked doors of a Room permanent: 0 its left half, 1 its right (CR 709.5). */
  unlocked?: number[];
  /** An Aura that entered on a card in a graveyard, which alone may be attached off the battlefield (CR 303.4a). */
  onGraveyard?: true;
  /** An Aura that now enchants only the permanent it put onto the battlefield, by that permanent's id (CR 303.4). */
  enchantsPut?: ObjId;
  /** Soulbond: the creature this one is paired with, and who controlled both as they paired (CR 702.95). */
  paired?: { with: ObjId; seat: Seat };
  /** For a battle on the battlefield: who protects it (CR 310.9). Absent on anything else. */
  protector?: Seat;
  /** The zone the object is in; always consistent with GameState.zones (checked by invariants). */
  zone: ZoneName;
  /** Which face is up (CR 712). */
  face: 'front' | 'back';
  /** Of the copy of a double-faced permanent spell: its face that is not up (CR 707.10g). */
  copyBack?: CopiableValues;
  /** The timestamp it got as it last transformed (CR 613.7g, 701.27f). */
  turnedAt?: number;
  /** A split card on the stack, or looked at as it would be cast: only the half that face names (CR 709.3b). Absent on anything else. */
  half?: true;
  /** Layer 1 (CR 707.2): set when the object is a copy. null: values come from the def or tokenDef. */
  copyOf: CopiableValues | null;
  status: ObjectStatus;
  /** Counters by kind (CR 122): '+1/+1', '-1/-1', 'loyalty', anything a card names. Only positive entries. */
  counters: Record<string, number>;
  /** Damage marked on a permanent (CR 120.3). 0 off the battlefield. */
  damage: number;
  /** Dealt damage by a source with deathtouch since SBAs were last checked (CR 704.5h). */
  deathtouched: boolean;
  /** Regeneration shields made this turn (CR 701.19a); they go with the turn. */
  regeneration?: { turn: number; n: number; /** "It can't be regenerated this turn": the shields do nothing (CR 701.19c). */ cant?: true; /** Those among them a delayed trigger waits on, by id; their controller says which is used (CR 616.1, destruction.ts). how: two with the same words come to the same; by: whose effect it is. */ told?: { id: string; how: string; by: string }[] };
  /** CR 613.7: from stamp(), set when the object enters its zone. */
  timestamp: number;
  /**
   * The turn number on which the current controller gained control (or the object entered).
   * Summoning sickness (CR 302.6) compares it with the controller's last turn: see isSummoningSick().
   * -1: "always controlled", for objects placed by a test scenario.
   */
  controlSinceTurn: number;
  /** What an Aura, Equipment or Fortification is attached to (CR 303.4, 301.5). */
  attachedTo: Target | null;
  /** Seats that may see the object where it would be hidden (CR 701.20 reveal, look). */
  revealedTo: Seat[] | 'all';
  /** In exile, foretold: the foretell cost another card gave it, which it keeps (CR 702.143a, 702.143d); its own is on the card. */
  foretoldFor?: CostIR;
  /** In a hand, shown to everyone for a while, until each of these is over (hidden.ts hideShown): for its miracle, until that ability has left the stack (CR 702.94b); for its forecast, until a step that is no upkeep begins (CR 702.57b); to pay for a spell or ability, while that is on the stack; by an effect ('now'), until it has resolved (CR 701.20a). Absent otherwise. */
  shownFor?: ShownFor[];
  /** With shownFor: the seats that knew the card before it was shown, and go on knowing it. */
  shownBefore?: Seat[];
  /** Turned face down by an effect that says what else it is then ("it's a 2/2 Cyberman artifact creature", CR 708.2a). */
  downAs?: DownAs;
  /** The turn in which it adapts once as though it had no +1/+1 counters on it. */
  adaptsFresh?: number;
  /** In exile face down: only these players may look at it, whoever owns it (CR 406.3). Absent: its owner. */
  onlyFor?: Seat[];
  /** Present exactly while the object is on the stack. */
  stack: StackData | null;
  /**
   * Choices made as the permanent entered ("choose a color", CR 614.12c), by a name the ability
   * uses. Card data only: the engine's own per-object marks are typed fields (commanderStays).
   */
  chosen: Record<string, Json>;
  /**
   * CR 704.6d, 903.9a: the owner of this commander, in a graveyard or in exile, chose to leave
   * it there, so the state-based action does not ask again for this object. A new object (any
   * zone change, CR 400.7) starts false.
   */
  commanderStays: boolean;
  /** Indexes (into Derived.abilities) of once-per-turn abilities already activated this turn (CR 606.3, 602.5b). */
  usedAbilities: number[];
  /** Indexes of exhaust abilities already activated: never again for this object (CR 702.177a). */
  exhausted?: number[];
  /** The mana the spell this permanent was had been cast with, kept only when its own text asks about it (spent.ts, CR 106.4); absent otherwise. */
  castMana?: ManaUnit[];
  /**
   * Markers of a permanent that last until it leaves the battlefield (a new object has none, CR
   * 400.7): 'renowned' (CR 702.112b), and 'kicked' for a permanent whose spell was kicked (CR
   * 702.33d-e), 'gifted' for one whose spell had its gift promised (CR 702.174), and 'evoked' for one
   * whose spell was cast for its evoke cost (CR 702.74a). Absent when it
   * has none.
   */
  designations?: string[];
  /** The turn whose upkeep is the first of its controller's since it came under their control; kept only for a permanent with echo (CR 702.30a). */
  echoTurn?: number;
  /** The last turn it attacked, and the last it blocked or was blocked; kept only in a game with a card that asks. */
  foughtOn?: { attack?: number; block?: number };
  /** How often the squad or multikicker cost of the spell that became it was paid (CR 702.157a, 702.33c). */
  paidTimes?: number;
  /** The same for each instance of such a keyword, where it had several (StackData.timesEach). */
  paidEach?: { kw: string; n: number }[];
  /** The X announced for the spell that became it, for its own "when it enters" (CR 107.3m). */
  announcedX?: number;
  /** A melded permanent (CR 712.4): the other cards it stands for, as the objects that wait in exile, which go where it goes (CR 712.21; meld.ts). One that was moved meanwhile is another object (CR 400.7) and is left alone. */
  melded?: ObjId[];
  /** A merged permanent (CR 731; merged.ts): the parts under the one it shows, the upper ones first. Absent when nothing lies under it. */
  pile?: MergedPart[];
  /** With pile: when the part on top came, among the parts (MergedPart.nth). */
  nth?: number;
  /** With pile: the id the token on top had by itself (MergedPart.token), where that is not this permanent's own. */
  topToken?: ObjId;
  /** With pile: the copy effects that were on it before parts merged with it, by their ids, and the last part (MergedPart.nth) there was then. Later parts are on top of or under what the effect makes of it (CR 613.2, 731.2a). */
  copiedAt?: Record<string, number>;
  /** How many times it has mutated (CR 702.140d). */
  mutated?: number;
  /** What it devoured as it entered, as each was then (CR 702.82b). */
  devoured?: Eaten[];
  /** A card that was part of a merged permanent with others until all left the battlefield: what the other cards became, which are found with it (CR 731.3c). */
  together?: ObjId[];
  /** For a card in exile: the creature it haunts (CR 702.55b, effects/haunt.ts). Absent otherwise. */
  haunting?: ObjId;
  /** For a permanent: the cards in exile that are encoded on it (CR 702.99, effects/cipher.ts). Absent when there are none. */
  encoded?: ObjId[];
  /** What this permanent's linked abilities exiled or chose (CR 607.2; linked.ts). A new object has none (CR 400.7). Absent when it has none. */
  linked?: LinkedObjects;
}

/** Something devoured (CR 702.82): what is asked of it later. */
export interface Eaten { types: string[]; subtypes: string[]; /** Every creature type (CR 702.73a). */ everyCreatureType: boolean }

/** One part of a merged permanent (CR 731.2): the card, token or copy it is by itself. nth: the order the parts came in, for the order of their abilities. marks: designations that belong to the card (cast prototyped). */
export interface MergedPart {
  kind: 'card' | 'token';
  card: CardKey | null;
  tokenDef: TokenDef | null;
  copyOf: CopiableValues | null;
  face: 'front' | 'back';
  faceDown: boolean;
  nth: number;
  marks?: string[];
  /** For a token: the id it had as a permanent of its own, by which it is still known to be the same one (learned.ts). */
  token?: ObjId;
}

/**
 * The objects a permanent's linked abilities speak of (CR 607.2a, 607.2d), by the ids they had
 * when they were exiled or chosen: one that changed zones since is a new object and no longer
 * meant (CR 400.7). held: the exiled cards that come back when the permanent leaves the
 * battlefield, and the zone each returns to (CR 610.3).
 */
export interface LinkedObjects {
  exiled?: ObjId[];
  chosen?: ObjId[];
  /** The cards exiled to pay for the craft ability that put it here (CR 702.167c). */
  crafted?: ObjId[];
  held?: { id: ObjId; to: ZoneName; tapped?: true }[];
  /** Of the exiled ones, those that lie face down and the controller of this permanent may look at (hideaway, CR 702.75a). */
  hidden?: ObjId[];
}

/** What kind of thing a stack object is. */
export type StackKind = 'spell' | 'activated' | 'triggered' | 'manual';

/** Everything paid for a spell or ability (CR 601.2h), for "mana spent", refunds on cancel and bindings. */
export interface PaidRecord {
  mana: ManaUnit[];
  life: number;
  /** How many Phyrexian mana symbols life was paid for, when any was (CR 107.4f, 702.150a). */
  phyrexian?: number;
  /** Commander tax included in the total cost, in generic mana (CR 903.8). */
  tax: number;
  /** Ids (as they were when paid) of objects tapped, sacrificed, discarded, exiled or returned as a cost. */
  tapped: ObjId[];
  sacrificed: ObjId[];
  discarded: ObjId[];
  exiled: ObjId[];
  returned: ObjId[];
  /** The cards revealed from a hand as a cost, as they were then (CR 608.2h): all have seen them. */
  revealed?: Derived[];
  /** What was beheld or revealed from a hand for it, when anything was (CR 701.4a). */
  beheld?: ObjId[];
  /** What a cost exiled for the permanent the spell becomes to speak of, as it is in exile (CR 607.2a). */
  linked?: ObjId[];
  /** What the source itself became, where the cost moved it to a public zone: the ability finds it there (CR 400.7j). */
  source?: ObjId;
  /** What a creature returned as a cost was attacking as it left (ninjutsu, CR 702.49c). */
  attacked?: Target;
}

/** A value bound while an ability triggers or resolves: "that creature", "the sacrificed creature's power". */
export type Binding = { obj: ObjId } | { player: Seat } | { n: number } | { lki: Derived };

/** The stack-only part of an object: a spell, an ability or a manual item (CR 405, 113.7a). */
export interface StackData {
  kind: StackKind;
  /** The opponent who chooses the targets "of an opponent's choice" (aims.ts). */
  picker?: Seat;
  /** That opponent has chosen them, be it none. */
  aimed?: true;
  /** Counters an effect said the permanent this spell becomes enters with (CR 614.12). */
  enterWith?: Record<string, number>;
  /** An effect said that it can't be countered (CR 101.2). */
  uncounterable?: true;
  /** Given rebound while on the stack (CR 702.88a). */
  rebound?: true;
  /** Exiled as it resolves, and in this player's hand again at the next end step (StepIR backAfterwards). */
  backTo?: Seat;
  /** The targeted objects that were already illegal as it began to resolve (CR 608.2b). */
  lostTargets?: ObjId[];
  /** The same of the players targeted. One who was legal then stays affected, also when this very effect gives them protection (CR 608.2b). */
  lostPlayers?: Seat[];
  /** The object the ability came from. null for a spell (it is its own source) and for rule-made items. */
  source: ObjId | null;
  /** The source as it was when the ability was put on the stack: it exists independently (CR 113.7a). */
  sourceLki: Derived | null;
  /** The card an Aura became in the graveyard, for its ability that triggered as the enchanted permanent left (CR 400.7f, auraYard.ts). */
  auraCard?: ObjId;
  /**
   * The ability itself, copied here so resolution never depends on the source or on a later
   * re-reading of the card. null for a spell (its effect comes from its characteristics) and
   * for a manual item.
   */
  ability: AbilityIR | null;
  /** The ability's index in the source's Derived.abilities when it was activated or triggered. */
  abilityIndex: number | null;
  /** Public text shown in the stack panel: the rules text of the ability, or what the player typed. */
  text: string;
  /** Chosen modes, by index (CR 601.2b), of the first list of modes in the effect. Empty when not modal. */
  modes: number[];
  /** The same for the second list and on, when the effect has more than one (CR 700.2; modes.ts). A list not asked about yet is not there. */
  moreModes?: number[][];
  /** "Choose up to two" or "any number" was answered with none (CR 700.2): said, so that nobody is asked again for the first list as it resolves. */
  noModes?: true;
  /** The announced value of X (CR 107.3a). */
  x: number | null;
  /** One list per target requirement, in the order the requirements appear (CR 601.2c). */
  targets: Target[][];
  /** How a divided amount is split, parallel to the flattened targets (CR 601.2d). Empty when nothing is divided. */
  division: number[];
  paid: PaidRecord;
  /** The zone a spell was cast from. null for abilities. */
  castFrom: ZoneName | null;
  /** It was cast during its caster's main phase; noted only for a card that asks (ConditionIR castHow yourMain). */
  castInMain?: true;
  /** It was cast when a sorcery couldn't have been; noted only for a card that asks (RuleModIR flashIf ifLate). */
  castLate?: true;
  /** A mana ability carrying out what it says: it is never on the stack for the players, and its controller has priority again after it (CR 605.3b; manaRider.ts). */
  /** 'part': what a replacement or prevention effect does instead or besides; whatever it was a part of goes on after it (atOnce.ts). */
  atOnce?: true | 'part';
  /** What this does is part of this permanent's entering, which does not see it (CR 603.6d, 614.12; enterDeed.ts). */
  asEnters?: ObjId;
  /** The permanents as part of whose entering that one enters (atOnce.ts). */
  asAlso?: ObjId[];
  /** The effects on draws that do not apply to what this draws (CR 614.5; atOnce.ts). */
  without?: string[];
  /** Decides at resolution: automatic, confirm the reading first, or resolve by hand. */
  confidence: Confidence;
  bindings: Record<string, Binding>;
  /** False while the spell is being cast or the ability activated (CR 601.2a-h); true from 601.2i on. */
  complete: boolean;
  /**
   * The kicker costs its caster chose to pay, by their order on the card (CR 702.33d): kicked when
   * there is one or more. Absent before the caster has said, and for a spell without kicker.
   */
  kicked?: number[];
  /** The same costs in words, for "if it was kicked with its {G} kicker" (CR 702.33f): only for a spell with two or more. */
  kickedBy?: string[];
  /** The index in kicked that is the buyback cost (CR 702.27a), when it was paid. */
  buybackAt?: number;
  /** How often squad, replicate or multikicker was paid (CR 702.157a, 702.56a, 702.33c); absent for never. */
  times?: number;
  /** Casualty X: the X chosen as its cost was announced (CR 702.153a, 601.2b). */
  casualtyX?: number;
  /** The same for each instance of such a keyword in the order it has them, where it has several (CR 702.56b, 702.157b). */
  timesEach?: { kw: string; n: number }[];
  /** Which of the ways of an "A or B" additional cost was chosen (CR 601.2b). */
  either?: number;
  /** What the cards spliced onto it add, in that order (CR 702.47; splice.ts). */
  spliced?: { name: string; cost: CostIR; steps: StepIR[] }[];
  /** The players chosen as friends, all others being foes, and which of the two "each player" means now (StepIR friendOrFoe, side). */
  sides?: { friends: Seat[]; now?: 'friend' | 'foe' };
  /** The opponent a gift was promised to (CR 702.174a); null once its caster has declined. */
  giftTo?: Seat | null;
  /** The creatures tapped to convoke it (CR 702.51); absent before its caster has said. */
  convoked?: ObjId[];
  /** The card was a foretold card before it was cast (CR 702.143c; foretell.ts). */
  foretold?: true;
  /** Amounts worked out as the spell was cast (Quantity asCast), by the amount asked for. */
  asCast?: Record<string, number>;
  /** How many artifacts were tapped to improvise it (CR 702.126) and cards exiled to delve (CR 702.66): each pays for {1}. */
  genericHelp?: number;
  /** The creature tapped for its harmonize cost, and how much generic mana that took off (CR 702.180a; it is part of genericHelp). */
  harmonized?: { obj: ObjId; n: number };
  /** Which of convoke, improvise and delve its caster has been asked about, so that each is asked once. */
  helpAsked?: string[];
  /** The artifacts and creatures tapped to waterbend for it (CR 701.67); absent before its caster has said. */
  waterbent?: ObjId[];
  /**
   * How the spell is cast when it is not simply for its mana cost from where a card is normally
   * cast (CR 601.2b, 118.9; castWays.ts): another cost, no cost, or by a permission. Absent otherwise.
   */
  way?: CastWay;
  /** Which offers of "you may pay 2 life; it costs {G} less" its caster took, by their key, one of a stack each (CR 118.8, 601.2b; lifeForLess.ts). Absent before the caster has said. */
  lifeFor?: string[];
  /** The optional additional costs its caster chose to pay, by their order on the card (CR 118.8, 601.2b). Absent before the caster has said. */
  extras?: number[];
  /**
   * On a copy of a spell (CR 707.10; the object's kind is 'spellCopy'): the card definition the
   * spell it copies had, so a view can show its picture. Absent on everything else.
   */
  copy?: { def: DefKey | null };
  /** No copy at all: a spell still resolving whose own card it has put elsewhere (effects.ts goesOn). */
  left?: true;
  /** A copy that is itself cast and paid for: a prepare spell (CR 723.3c). A copy of that spell is not. */
  castCopy?: true;
  /** The name it was cast with, of a spell that asks about others of its name (foretell.ts noteAsCast). */
  ownName?: string;
}

/** How a spell is being cast (StackData.way, castWays.ts). */
export interface CastWay {
  /** What is paid: the mana cost, nothing in its place ("without paying its mana cost"), or another cost a rule gives (CR 118.9). */
  cost: 'normal' | 'free' | 'alt';
  /** With 'alt': that cost. */
  alt?: CostIR;
  /** Which alternative cost: 'flashback' (CR 702.34), 'escape' (CR 702.138), 'spectacle' (CR 702.137), 'own' for one the card words itself, or 'alternative' for one a rule or an effect gives. */
  tag?: string;
  /** Cast prototyped by this way, whatever it pays (CR 719.3): beside the tag, which says whose cost or leave it is. */
  prototyped?: true;
  /** "Spells you cast this way cost {2} less to cast" (CR 601.2f). */
  less?: CostSymbol[];
  /** This way may be used at any time the player could cast an instant, whenever the others may be (CR 601.3b, 702.48a). */
  quick?: true;
  /** "A spell cast this way costs {2} more to cast" (CR 601.2f), whatever else is paid for it. */
  more?: CostSymbol[];
  /** "Mana of any type can be spent to cast it" (CR 609.4b): what it costs is the same, any mana pays for it. */
  anyMana?: true;
  /** "If that spell would be put into a graveyard, exile it instead" (CR 614.1a). */
  exile?: true;
  /** "... put it on the bottom of its owner's library instead" (CR 614.1a). */
  bottom?: true;
  /** With anyMana: of any color only, so a colorless symbol still needs colorless. */
  anyColor?: true;
  /** The object whose ability or effect lets the card be cast from where it was ("a spell cast this way"). */
  via?: ObjId;
  /** What the permission has its caster pay on top (CR 118.8), and what becomes of the permanent the spell is (RuleModIR castFrom extra, then). */
  extra?: CostIR['parts'];
  then?: 'tapped' | 'haste';
  thenOf?: ObjectFilter;
  /** The counters the permanent it becomes enters with (CR 614.1c), and the creature types it has besides its own. */
  enterWith?: { kind: string; n: number; also?: string[] };
  gains?: AbilityIR[];
  /** The permission is good for one spell a turn ("once during each of your turns"): casting by it uses it up (castWays.usePermission). */
  once?: true;
  /** With once: which permission of that object it is (castWays.permissionKey), when the object has more than one. */
  perm?: string;
  /** A few words for the question that asks which way, the pay prompt and the log; '' when there is nothing to say. */
  label: string;
}

// ---------------------------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------------------------

/** One mana in a pool (CR 106.4): its type, where it came from and what it may be spent on. */
export interface ManaUnit {
  type: ManaType;
  snow: boolean;
  /** The permanent that produced it. null for mana added by a fix. */
  source: ObjId | null;
  /** That permanent was an artifact as it made the mana (a Treasure is gone by the time the mana is spent). */
  artifact?: true;
  /** It was a Treasure as it made the mana, kept for the same reason. */
  treasure?: true;
  /** It was a creature, or a basic land, as it made the mana ("spend only mana produced by creatures"). */
  creature?: true;
  basicLand?: true;
  restriction: SpendRestrictionIR | null;
  /** Stays in the pool as steps and phases end, until the turn does (CR 500.5). */
  /** Mana a player keeps: true until the turn ends, 'combat' until the combat phase ends (CR 500.5). */
  keep?: true | 'combat';
  /** "When that mana is spent to cast ...": the delayed trigger this unit carries (spentRiders.ts). */
  whenSpent?: ManaSpentIR;
}

/**
 * Where a player wants priority and what answers itself. Part of state because auto-passing must
 * replay deterministically. Auto-pass never looks at the hand unless skipWhenNothingToDo is on,
 * because an instant pass tells opponents the hand is empty of plays.
 */
export interface StopPrefs {
  /** Steps of my own turn where I get priority even with an empty stack. */
  own: Step[];
  /** The same for other players' turns. */
  opponents: Step[];
  /** Stop whenever an opponent puts a spell or ability on the stack. */
  onOpponentStack: boolean;
  /** Stop in declare blockers when I am attacked. */
  whenAttacked: boolean;
  /** Opt-in: pass when I have nothing I could cast or activate. Leaks information; off by default. */
  skipWhenNothingToDo: boolean;
  /** Answer the commander zone-change prompts with "yes" for me (CR 903.9a, 903.9b). */
  autoCommanderToCommand: boolean;
  /**
   * "Pass until" (passing.ts has what each means and what interrupts it): endOfTurn until that turn
   * number ends; myTurn until my next turn after that number; change until something happens that I
   * could want to answer. sinceSeq only tells one press from the next.
   */
  passUntil: null | { k: 'endOfTurn'; turn: number } | { k: 'myTurn'; turn: number } | { k: 'change'; sinceSeq: number };
}

/**
 * Why a "pass until" stopped, or waits: only what the whole table can see, never a card's name. by: whose
 * spell, ability or attack. mine: a trigger of the player's own. question: something only this player can answer. moved: the step was chosen by hand.
 */
export type PassStop = { k: 'spell' | 'copy' | 'ability' | 'trigger' | 'attack'; by: Seat } | { k: 'mine' | 'question' | 'myTurn' | 'moved' };

/** The defaults of section 5.4 of docs/RULES-ENGINE.md. */
export function defaultStops(): StopPrefs {
  return {
    own: ['main1', 'declareAttackers', 'main2'],
    opponents: ['end'],
    onOpponentStack: true,
    whenAttacked: true,
    skipWhenNothingToDo: false,
    autoCommanderToCommand: false,
    passUntil: null,
  };
}

/** Why a player is out (CR 104.3, 704.5a-c, 704.6c, 800.4a). */
export type LossReason = 'life' | 'drewFromEmpty' | 'poison' | 'commanderDamage' | 'conceded' | 'effect' | 'left';

export interface PlayerState {
  seat: Seat;
  life: number;
  /** Poison counters (CR 704.5c). */
  poison: number;
  /** Other player counters: energy, experience (CR 122.1). */
  counters: Record<string, number>;
  pool: ManaUnit[];
  /** Whom their creatures attacked in the last combat phase of theirs that ended ("during your last combat"); absent when no player was attacked. */
  lastCombat?: { obj: ObjId; seat: Seat }[];
  /** Lands played this turn and how many the player may play (CR 305.2). */
  landsPlayed: number;
  landDrops: number;
  /** Tried to draw from an empty library since SBAs were last checked (CR 704.5b). */
  drewFromEmpty: boolean;
  /** Such a draw that won them the game instead, by a rule there was as they would have drawn (CR 614.1a); it has not been acted on yet. */
  wonByDraw?: true;
  /** Combat damage taken from each commander, by physical card (CR 903.10a, 704.6c). */
  commanderDamage: Record<CardKey, number>;
  /** Mulligans taken (CR 103.5) and whether the opening hand is kept. */
  mulligans: number;
  kept: boolean;
  /** Maximum hand size (CR 402.2). null: no maximum. */
  maxHandSize: number | null;
  /** The number of this player's most recent turn; 0 before their first. See isSummoningSick(). */
  lastTurn: number;
  /** The number of this player's turn before that one, and how many turns they have taken this game; absent before their first. */
  prevTurn?: number;
  /** While the last upkeep step of theirs was skipped: the number of the turn of the last one they did have (CR 702.30a). Absent otherwise: it was in prevTurn. */
  lastUpkeep?: number;
  turnsTaken?: number;
  /** The last turn this player was dealt combat damage; kept only in a game with a card that asks. */
  hurtOn?: number;
  /** The total power of the creatures this player last declared as attackers, as they were declared (CR 508.1). */
  attackedPower?: number;
  /** Whom this player attacked (the player, not a planeswalker of theirs; CR 508.1b) and in which turn: this turn or their one before. */
  attackedPlayers?: { seat: Seat; turn: number }[];
  /** The creatures that attacked on this player's turns, for "attacked during your last turn" (CR 508.1): the turn being played and the one before it. */
  attackersOf?: { turn: number; ids: ObjId[] }[];
  /** playing; lost: out by a rule; left: conceded or removed. Both are out of the game (CR 800.4a). */
  status: 'playing' | 'lost' | 'left';
  lossReason: LossReason | null;
  stops: StopPrefs;
  /** While passUntil is set: the turn it was asked in, the stack objects the player has passed, and whether they have passed the attack on them. */
  passing?: { turn: number; seen: ObjId[]; attack: boolean };
  /** Why their passing last stopped, until they act or the game moves past them. Theirs alone to know. */
  passStop?: PassStop;
  /** "Always yield to this ability": keys from yieldKey(). */
  yields: string[];
  /** How many times the Ring has tempted this player (CR 701.54c); absent for never. */
  ring?: number;
  /** The dungeon they are in, the room their venture marker is on (an index) and which of their dungeons it is, counted (CR 309; dungeons.ts). Absent: none. */
  dungeon?: { name: DungeonName; room: number; run: number };
  /** The dungeons they have completed, in order (CR 309.7). */
  dungeons?: string[];
  dungeonRuns?: number;
  /** Their speed, 1 to 4 (CR 702.179; speed.ts); absent while they have none. */
  speed?: number;
  /** The number of the event in which they first had speed: no life lost before it raises it (CR 702.179d). */
  speedSince?: number;
  /** How often they have cast a spell of this name this game: of spells that ask about it only (foretell.ts noteAsCast). */
  castNames?: Record<string, number>;
  /** The first spell they cast this game: kept only in a game with a card that asks (foretell.ts noteAsCast). */
  firstSpell?: ObjId;
  /** The number of the last turn in which their speed went up by itself (CR 702.179d). */
  spedUp?: number;
  /** Designations a player keeps for the rest of the game: 'cityBlessing' (CR 702.131c), 'enduringStory' (CR 702.195b). Absent when there is none. */
  designations?: string[];
}

// ---------------------------------------------------------------------------------------------
// Turn and combat
// ---------------------------------------------------------------------------------------------

/** A turn of seat's begins (CR 500.1), or is made theirs by a fix. */
export function countTurn(state: GameState, seat: Seat, n: number): void {
  const p = playerOf(state, seat);
  if (p.lastTurn === n) return;
  p.prevTurn = p.lastTurn;
  p.lastTurn = n;
  p.turnsTaken = (p.turnsTaken ?? 0) + 1;
  if (p.attackersOf) p.attackersOf = p.attackersOf.filter((a) => a.turn >= (p.prevTurn ?? 0));
  if (p.attackedPlayers) p.attackedPlayers = p.attackedPlayers.filter((a) => a.turn >= (p.prevTurn ?? 0));
}

/** The players who attacked seat during their last turn: the last one they finished. */
export function attackersLastTurn(state: GameState, seat: Seat): Seat[] {
  return state.players.filter((p) => p.seat !== seat && p.status === 'playing'
    && (p.attackedPlayers ?? []).some((a) => a.seat === seat && a.turn === (state.turn.active === p.seat ? p.prevTurn : p.lastTurn))).map((p) => p.seat);
}

/** Whether this object attacked during the last turn its controller finished (CR 508.1). */
export function attackedLastTurn(state: GameState, id: ObjId): boolean {
  const obj = state.objects[id];
  const p = state.players[obj?.heldBy ?? obj?.controller ?? -1];
  return p?.attackersOf?.some((a) => a.turn === (state.turn.active === p.seat ? p.prevTurn : p.lastTurn) && a.ids.includes(id)) ?? false;
}

/** The amounts of Quantity yours. */
export function yourNumber(state: GameState, seat: Seat, what: 'turnsTaken' | 'ringTimes' | 'attackedPower' | 'attackedYouLast' | 'speed' | 'dungeons'): number {
  if (what === 'dungeons') return new Set(state.players[seat]?.dungeons ?? []).size;   // CR 309.7
  if (what === 'speed') return state.players[seat]?.speed ?? 0;   // CR 702.179f
  if (what === 'ringTimes') return state.players[seat]?.ring ?? 0;
  if (what === 'turnsTaken') return playerOf(state, seat).turnsTaken ?? 0;
  if (what === 'attackedPower') return state.turn.active === seat && state.turn.combat?.attackersDeclared ? playerOf(state, seat).attackedPower ?? 0 : 0;
  return attackersLastTurn(state, seat).length;
}

export interface CombatAttacker {
  id: ObjId;
  /**
   * The player, planeswalker or battle attacked (CR 508.1b). null: it attacks nothing, because
   * the planeswalker it attacked was removed from combat (CR 506.4c). It is still an attacking
   * creature and may be blocked, but deals no combat damage while unblocked (CR 510.1b) and
   * none past its blockers with trample (CR 702.19f).
   */
  target: Target | null;
  /**
   * The defending player for this attacker (CR 506.2, 508.5, 802.2a): the player attacked, or
   * the controller of the planeswalker attacked as it was declared. It stays when target
   * becomes null (CR 508.5): that player's creatures are the ones that may block it.
   */
  defender: Seat;
  /** Blockers, in the order they were declared. */
  blockedBy: ObjId[];
  /** Stays true once blocked, even if every blocker leaves (CR 509.1h). */
  blocked: boolean;
}
export interface CombatBlocker { id: ObjId; blocking: ObjId[] }

/**
 * Present from the beginning of combat to the end of combat step (CR 506.1). OWNER: turn.ts
 * creates it (makeCombat) as the beginning of combat step starts and sets it to null as the end
 * of combat step ends; combat.ts fills it in and only creates one itself when a fix jumped
 * straight into a combat step. Everything else reads it or goes through combat.ts.
 */
export interface CombatState {
  attackers: CombatAttacker[];
  blockers: CombatBlocker[];
  /** Which player each creature declared attacking a player attacks (CR 508.1); absent when none does. */
  declared?: { obj: ObjId; seat: Seat }[];
  /** CR 508.1 and 509.1 have been completed this combat. */
  attackersDeclared: boolean;
  blockersDeclared: boolean;
  /** This combat has a first-strike damage step (CR 510.4). */
  firstStrikeStep: boolean;
  /** Creatures that dealt damage in the first-strike step (CR 510.4, 702.7c). */
  dealtFirstStrike: ObjId[];
  /**
   * Attackers and blockers that are creatures only through an effect (a land that became one):
   * noted while they are, so that one that stops being a creature is removed from combat (CR
   * 506.4) and a permanent a fix put there, creature or not, is left alone. Absent when there is none.
   */
  animated?: ObjId[];
  /** Attackers that enlisted a creature as they were declared (CR 702.154). Absent when none did. */
  enlisted?: ObjId[];
}

export interface TurnState {
  /** 0 before the first turn (mulligans), then counts every turn taken. */
  number: number;
  /** Whose turn it is. Stays on a player who left mid-turn (CR 800.4j). */
  active: Seat;
  step: Step;
  /** Who holds priority. null: nobody (untap, cleanup, while turn-based actions or the agenda run). */
  priority: Seat | null;
  /** Seats that passed in succession since the last action (CR 117.4). */
  passes: Seat[];
  /** The current step's turn-based actions have been performed (CR 703.3). */
  tbaDone: boolean;
  /** The active player has drawn a card in this draw step ("except the first one you draw in each of your draw steps"). */
  drewInStep?: true;
  combat: CombatState | null;
  /** Another cleanup step follows this one (CR 514.3a). */
  extraCleanup: boolean;
  /** How many combat phases have begun this turn, the present one included ("if it's the first combat phase of the turn", CR 500.8); absent for none. */
  combats?: number;
  /** The end step being played is not the first one of the turn ("if it's the first end step of the turn", CR 500.9). */
  laterEnd?: true;
  /** End steps still to come after this one (CR 500.9). */
  extraEnds?: number;
  /** Upkeep steps still to come after this one (CR 500.9). */
  extraUpkeeps?: number;
  /**
   * The step was chosen by hand by this seat: it does not pass by itself here, whatever its stops
   * say, until it moves on with a pass of its own (or the step ends).
   */
  held?: Seat;
  /**
   * What makes turn.number count whole rounds of the table: one more for each turn passed by (a
   * player who left, a skipped turn), one less for each extra turn; absent while that is nothing.
   */
  offset?: number;
  /** While it is day or night, from the start of a turn to its check in the untap step (CR 502.2): how many spells the player of the turn before cast in it. */
  castBefore?: number;
  /** Seats with extra turns waiting, next first (CR 500.7). */
  extraTurns: Seat[];
  /**
   * What was set up for each waiting extra turn ("at the beginning of that turn's end step"),
   * entry for entry with extraTurns; absent while no waiting turn has anything. turnOrder.ts keeps
   * the two lists in step.
   */
  extraTurnRiders?: (ExtraTurnRider | null)[];
  /** The turn being played is an extra one (CR 500.7); after: the seat the normal turn order goes on from when it is over. */
  extra?: { after: Seat };
  /** How things stood as the turn began (CR 500.1), by seat; kept only in a game with a card that asks. */
  began?: { hands: number[]; life: number[]; untappedLands: number[]; monarch: Seat | null; untapped: ObjId[] };
  /** Extra phases still to come directly after the phase being played, next first (CR 500.8: the most recently made first). */
  extraPhases?: ExtraPhase[];
  /** An extra phase has begun this turn. */
  hadExtraPhase?: true;
  /** The phase being played is an extra one (CR 500.8); resume: the step the turn goes on with once no extra phase is left. */
  extraPhase?: { resume: Step; /** Nothing else can attack in it, as the controller of what made it says it. */ onlyAttack?: { filter: ObjectFilter; controller: Seat }; /** Of this beginning phase only the upkeep step is played. */ only?: true };
  /** Turns, steps and phases players are still to skip, each used up by one skip (CR 614.10a). */
  skips?: SkipEffect[];
  /** The player who took the first turn (CR 103.1). */
  startingPlayer: Seat;
  /** What has happened this turn, for "if you cast a spell this turn" and the like; absent until something has. */
  log?: TurnLog;
}

/** An extra phase waiting (CR 500.8). untap: permanents that untap as it begins. */
/**
 * untap: these as it begins. begins: "at the beginning of that combat", a delayed trigger made as that phase begins, so not when it is skipped (CR 500.11, 603.7).
 * mains: it waits until that many main phases more have ended ("after the second main phase this turn").
 */
/** upkeep: a beginning phase of which only that step is played (CR 500.10). */
export interface ExtraPhase { phase: 'combat' | 'main' | 'beginning' | 'upkeep'; untap?: ObjId[]; begins?: ExtraTurnRider; mains?: number; onlyAttack?: { filter: ObjectFilter; controller: Seat };
  /** These attack in it if able, and not that player nor planeswalkers that player controls. */ sent?: { objs: ObjId[]; controller: Seat } }
/** One turn, step or phase a player is still to skip (CR 614.10). turn: only in the turn of that number ("this turn"). by: the name of what said so, for the log. */
export interface SkipEffect { seat: Seat; what: SkipWhat; turn?: number; by: string; /** Every one of them in the seat's next turn; turn is filled in as that turn begins. */ all?: true }
/** A delayed trigger for the end step of one extra turn (CR 603.7), made when that turn begins; with no instructions, none. skips: what does not happen in that turn (CR 614.10). */
export type ExtraTurnRider = Pick<DelayedTrigger, 'controller' | 'source' | 'effect' | 'bindings' | 'confidence' | 'text'> & { skips?: Pick<SkipEffect, 'what' | 'by'> };

/** Where a spell was cast from, and whether mana from a Treasure was spent on it (spellKeywords.ts). */
/** artifact: mana from an artifact was spent on it; asked of the spell on the stack, and not kept in the turn's log. */
export interface CastHow { from: ZoneName | null; treasure?: true; artifact?: true }

/**
 * What has happened in one turn, kept by triggers.collect as it reads the events: enough for the
 * conditions cards ask about ("if a creature died this turn", "your second spell each turn",
 * "a creature dealt damage by ~ this turn"). Lists by seat are as long as the table.
 */
export interface TurnLog {
  /** TurnState.number of the turn it describes. */
  turn: number;
  /** Spells cast by each seat (CR 601.2i), and those that were not creature spells. */
  spells: number[];
  noncreatureSpells: number[];
  /** Instant and sorcery spells cast by each seat; absent until one is. */
  instantSorcerySpells?: number[];
  /** Life lost and gained by each seat (CR 119.3); paying life and damage are losses. */
  lifeLost: number[];
  lifeGained: number[];
  /** Creatures of each seat that died (CR 700.4). */
  creaturesDied: number[];
  /** The same by owner; absent before the first. */
  buried?: number[];
  /** The total toughness of the creatures of each seat that died, as they last were (CR 608.2h). */
  toughnessDied?: number[];
  /** Creatures each seat attacked with (CR 508.1), and the attackers themselves. */
  attackedWith: number[];
  attacked: ObjId[];
  /** Those that attacked more than once this turn: how many times (in another combat phase); absent until one does. */
  attackedAgain?: Record<ObjId, number>;
  /** The players each creature attacked this turn; absent until one attacks a player. */
  attackedWhom?: Record<ObjId, Seat[]>;
  /** By attacking player: whom they attacked this turn, in person or by a planeswalker of theirs (CR 508.1b). */
  attackedSeats?: Record<Seat, Seat[]>;
  /** The seats that attacked with a commander this turn (CR 903.3, 508.1); absent until one does. */
  commanderAttacked?: Seat[];
  /** The creatures that crewed each Vehicle this turn, by the Vehicle's id (CR 702.122c). */
  crewedBy?: Record<ObjId, ObjId[]>;
  /** For each object dealt damage this turn, the objects that dealt it (CR 120). */
  damagedBy: Record<ObjId, ObjId[]>;
  /** The same for combat damage only (CR 510.2); absent until combat damage is dealt to an object. */
  combatDamagedBy?: Record<ObjId, ObjId[]>;
  /** For each object that dealt combat damage to players this turn, those players (CR 510.2); absent until it happens. */
  combatDamagedPlayers?: Record<ObjId, Seat[]>;
  /** The "once during each of your turns, you may cast ..." permissions used this turn: each by its permanent and which of that permanent's it is (castWays.permissionKey). */
  castPermissionsUsed?: string[];
  /** What happened this turn of the kinds of event a card of the game asks the time of ("for the first time each turn"), in order: facts of triggers.ts, each with the number of its event. */
  timed?: { ev: string; seq?: number }[];
  // What turnFacts.ts keeps besides; each is absent until it first happens in the turn.
  /** Nonland permanents that left the battlefield, and spells cast for their warp cost (Happening void). */
  voided?: number;
  /** Cards each seat drew (CR 121.1). */
  cardsDrawn?: number[];
  /** Mana each seat spent to cast spells (CR 700.14). */
  manaOnSpells?: number[];
  /** How many times each seat lost life (CR 119.3), whatever the amounts. */
  lifeLossTimes?: number[];
  /** Tokens each seat created (CR 111.1). */
  tokensCreated?: number[];
  /** Crimes each seat committed (CR 700.13). */
  crimes?: number[];
  /** Loyalty abilities each seat activated (CR 606.1); absent until one is. */
  loyaltyActivated?: number[];
  /** How often each seat scried, and surveilled (CR 701.22, 701.25). */
  scried?: number[];
  surveilled?: number[];
  /** Permanents of each seat put into a graveyard from the battlefield, tokens included (CR 702.69a). */
  permanentsDied?: number[];
  /** What was put into graveyards from other zones (CR 404.1), in order: the event, whose graveyard, its card types then, whether a token. */
  intoGraveyard?: { seq: number; seat: Seat; types: CardType[]; token: boolean; /** A creature card, as it is there. */ creatureCard?: true; }[];
  /** Permanent cards put into each seat's graveyard (CR 700.11), and permanents that left the battlefield under each seat's control. */
  descended?: number[];
  leftBattlefield?: number[];
  /** Cards that left each seat's graveyard (CR 400.7). */
  leftGraveyard?: number[];
  /** How often each seat put counters on a creature (CR 122.6). */
  countersOnCreatures?: number[];
  /** The players each seat attacked (CR 508.1), each once. */
  playersAttacked?: Seat[][];
  /** Permanents each seat sacrificed (CR 701.21), by card type; '*' counts them all, 'artifact|creature' those that were either. */
  sacrificed?: Record<string, number>[];
  /** Damage dealt to players (CR 120.3): [the seat that controlled the source][the seat dealt it]. */
  damageToPlayers?: number[][];
  /** All damage each source dealt this turn, by who controlled it as it did (CR 120.7): one source's own total. */
  bySource?: Record<ObjId, Record<Seat, number>>;
  /** Damage that was no combat damage dealt to each player, whoever's source it was (CR 120.3). */
  noncombatTaken?: number[];
  /** For each object that dealt damage to players this turn, those players; and the same for combat damage only (CR 510.2). */
  dealtToPlayers?: Record<ObjId, Seat[]>;
  combatDealtToPlayers?: Record<ObjId, Seat[]>;
  /** How often each permanent (its id) and player ("p" and the seat) became a target this turn, by the seat that controls the spell or ability (CR 115.1). */
  targeted?: Record<string, number[]>;
  /** The activated abilities with targets, in order: who activated each, and the objects it targeted as they were then (CR 602.2b, 115.1). */
  aimedAbilities?: { seat: Seat; at: Derived[] }[];
  /** How many equip and cycling abilities each seat activated, abilities of artifacts on the battlefield (mana abilities too), and cards it foretold (costs.ts noteSort). */
  sorts?: Partial<Record<'equip' | 'cycling' | 'foretell' | 'powerUp' | 'exhaust' | 'ofArtifact', number[]>>;
  /** Those that died and those that entered this turn, as they were then, without their abilities (Quantity turned). */
  asDied?: Derived[];
  asEntered?: Derived[];
  /** The creatures declared as attackers this turn, as they were then (CR 508.1). */
  asAttacked?: Derived[];
  /** What left the battlefield for anywhere but a graveyard, and where it went, as it last was (CR 608.2h). */
  asGone?: { to: ZoneName; d: Derived }[];
  /** Damage dealt to a permanent whose own abilities ask how much it was (Quantity damageOn), by its id. */
  taken?: Record<ObjId, number>;
  /** The creatures a permanent whose own abilities ask dealt damage to (TurnFactIR hitCreature), by its id. */
  hitCreatures?: Record<ObjId, ObjId[]>;
  /** Those that dealt combat damage to a creature; kept only in a game with a card that asks. */
  hitInCombat?: ObjId[];
  /** By who played them: the zones other than a hand that lands were played from (CR 305.1). */
  landsFrom?: Record<Seat, ZoneName[]>;
  /** +1/+1 counters put on creatures: who put them, who controlled the creature (CR 122.6). */
  /** Energy counters each player paid or lost. */
  energySpent?: number[];
  plusPut?: { by: Seat | null; on: Seat; creature: boolean; n: number; /** What they were put on. */ at: ObjId }[];
  /** Dice rolled, as they count after what changed the roll (CR 706.2). */
  rolls?: { seat: Seat; result: number }[];
  /** Who flipped a coin, flip by flip (CR 705). */
  flips?: Seat[];
  /** The same of the spells cast this turn (CR 601.2i). */
  asCast?: Derived[];
  /** Of a spell cast this turn from somewhere other than a hand, or with mana from a Treasure: which it was (CR 601.2a, 601.2h). */
  castHow?: Record<ObjId, CastHow>;
  /** The zones each seat cast spells from this turn, one entry for each spell (CR 601.2a). */
  castFrom?: ZoneName[][];
  /** What dealt damage to a player this turn, as it was then: once for each player and kind of damage (CR 120.3). */
  asDealt?: { by: Derived; to: Seat; combat: boolean; /** It was a commander (CR 702.173a). */ commander?: true }[];
  /** Permanents counters were put on this turn (CR 122.6). */
  gotCounters?: ObjId[];
  /** Cards put into each seat's graveyard from their hand or library (CR 404.1). */
  buriedUnplayed?: number[];
  /** By owner: the cards put into exile from anywhere (CR 406.1). */
  exiledCards?: number[];
  /** Permanents that entered the battlefield this turn, by the ids they got there (CR 400.7). */
  entered?: ObjId[];
  /** How many cards each seat discarded this turn, and how often each permanent became tapped. */
  discards?: number[];
  tappedTimes?: Record<ObjId, number>;
  /** Cards discarded into a graveyard this turn, by the ids they have there (CR 701.9, 400.7). */
  discardedCards?: ObjId[];
  /** How each card put into a graveyard or into exile this turn came there, by the ids they have there (CR 400.7): milled, surveilled, otherwise from a library, or from elsewhere. */
  cameBy?: Record<ObjId, 'mill' | 'surveil' | 'library' | 'battlefield' | 'other' | /** Of a card in a hand, kept only when a card of the game asks. */ 'draw'>;
  /** Noncombat damage dealt by sources each seat controlled, with the source's colors as it dealt it (null: not known); kept only when a card of the game asks. */
  noncombatBy?: { seat: Seat; colors: Color[] | null; n: number }[];
  /** Cards put into a graveyard from the battlefield this turn, by the ids they have there (CR 400.7). */
  died?: ObjId[];
  /** For each attacker that became blocked this turn, the creatures that blocked it (CR 509.1). */
  blocks?: Record<ObjId, ObjId[]>;
  /** The same for the latest combat only: started again as a combat begins (CR 506.1), for what a creature that has left "was blocking or blocked by". */
  combatBlocks?: Record<ObjId, ObjId[]>;
  /** Each permanent dealt excess damage this turn (CR 120.10), as it was then: who controlled it and its card types. */
  excess?: { obj: ObjId; controller: Seat; types: CardType[] }[];
  /**
   * What is counted for the turn about one permanent's ability, by "<object id>:<key>": how often a
   * limited triggered ability triggered (CR 603.2h), how often an ability resolved, which modes
   * were chosen (turnFacts.ts).
   */
  counts?: Record<string, number>;
  /** The number of the next event the log has not counted: collect counts as it reads, and a resolving effect that asks about the turn brings the log up to date first (triggers.syncTurnLog). */
  noted?: number;
  /** Postcombat main phases begun this turn (CR 505.1a). */
  postcombatMains?: number;
  /** What the turn just before this one leaves behind for "last turn" (CR 500.1); absent when nothing of it happened. */
  before?: LastTurn;
}
/** What can be asked of the turn before. */
export type LastTurnThing = 'spell' | 'lifeLost' | 'cardDrawn' | 'creatureEntered' | 'noncombatDamage';
/** The part of a turn's log kept for one turn more. */
export type LastTurn = Pick<TurnLog, 'spells' | 'lifeLost' | 'cardsDrawn' | 'noncombatTaken'> & { /** The creatures that entered, and under whose control. */ came?: { id: ObjId; seat: Seat; /** GameObject.many. */ many?: number }[] };
/** The creatures that entered this turn, and under whose control (CR 603.6a). */
const cameOf = (log: TurnLog): NonNullable<LastTurn['came']> => (log.asEntered ?? []).filter((d) => d.types.includes('creature')).map((d) => ({ id: d.id, seat: d.controller, ...(d.many === undefined ? {} : { many: d.many }) }));

/** The log of the turn being played, started when asked for the first time in that turn. */
export function turnLog(state: GameState): TurnLog {
  const have = state.turn.log;
  if (have && have.turn === state.turn.number) return have;
  const zeros = (): number[] => Array.from({ length: state.seats }, () => 0);
  const fresh: TurnLog = {
    turn: state.turn.number, spells: zeros(), noncreatureSpells: zeros(), lifeLost: zeros(), lifeGained: zeros(),
    creaturesDied: zeros(), attackedWith: zeros(), attacked: [], damagedBy: {},
  };
  const before = lastTurnLog(state);
  if (before && (before.came !== undefined || [before.spells, before.lifeLost, before.cardsDrawn ?? [], before.noncombatTaken ?? []].some((list) => list.some((n) => n > 0)))) {
    fresh.before = { spells: [...before.spells], lifeLost: [...before.lifeLost], ...(before.cardsDrawn ? { cardsDrawn: [...before.cardsDrawn] } : {}), ...(before.noncombatTaken ? { noncombatTaken: [...before.noncombatTaken] } : {}), ...(before.came ? { came: [...before.came] } : {}) };
  }
  state.turn.log = fresh;
  return fresh;
}

/** What is kept of the turn just before this one, whoever's it was; null when nothing was (then none of it happened). */
function lastTurnLog(state: GameState): LastTurn | null {
  const have = state.turn.log;
  if (!have) return null;
  if (have.turn === state.turn.number) return have.before ?? null;
  if (have.turn !== state.turn.number - 1) return null;
  const came = cameOf(have);
  return came.length > 0 ? { ...have, came } : have;
}

/** The same without starting one: what conditions read. */
export function readTurnLog(state: GameState): TurnLog | null {
  const have = state.turn.log;
  return have && have.turn === state.turn.number ? have : null;
}

/** How many permanents an object is: more than one for a swarm of tokens (swarm.ts). */
export const howMany = (d: { many?: number } | null | undefined): number => d?.many ?? 1;
/** How many permanents these are together, kept to what is exact. Whatever counts permanents counts with this, not with length. */
export const tally = (found: readonly { many?: number }[]): number => Math.min(Number.MAX_SAFE_INTEGER, found.reduce((n, d) => n + howMany(d), 0));
/** A life total after gaining this much: no further than it is exact, or losing 1 of it would change nothing. */
export const lifeAfter = (life: number, gain: number): number => Math.min(Number.MAX_SAFE_INTEGER, life + gain);

/** How many of these are of the one name most of them have (CR 201.2; an object without a name shares it with nothing, 201.2b). */
export function mostOfAName(all: readonly { name: string; many?: number }[]): number {
  const by = new Map<string, number>();
  for (const d of all) if (d.name !== '') by.set(d.name, (by.get(d.name) ?? 0) + howMany(d));
  return Math.max(0, ...by.values());
}

/** How many different names there are among these; what has no name has no different one either (CR 201.2b). */
export const differentNames = (names: readonly string[]): number => new Set(names.filter((n) => n !== '')).size;

/** How much of something happened this turn, for a seat or for everyone. */
function happenedCount(state: GameState, what: import('./ir.js').Happening, seats: readonly Seat[], of?: string): number {
  if (what === 'landPlayed') return seats.reduce((n, s) => n + (state.players[s]?.landsPlayed ?? 0), 0);
  const log = readTurnLog(state);
  if (!log) return 0;
  // What turnFacts.ts keeps: lists by seat, and the table of damage to players.
  if (what === 'void') return log.voided ?? 0;
  if (what === 'toYourYard') return seats.reduce((n, s) => n + (log.buried?.[s] ?? 0), 0);
  if (what === 'descended' || what === 'leftBattlefield') return seats.reduce((n, s) => n + (log[what]?.[s] ?? 0), 0);
  if (what === 'toughnessDied') return Math.max(0, seats.reduce((n, s) => n + (log.toughnessDied?.[s] ?? 0), 0));   // CR 107.1b
  if (what === 'cardExiled') return seats.reduce((n, s) => n + (log.exiledCards?.[s] ?? 0), 0);
  if (what === 'creatureCardBuried') return (log.intoGraveyard ?? []).filter((x) => x.creatureCard && seats.includes(x.seat)).length;
  if (what === 'dieRolled' || what === 'sixRolled') return (log.rolls ?? []).filter((x) => seats.includes(x.seat) && (what === 'dieRolled' || x.result === 6)).length;
  if (what === 'cardBuried') return (log.intoGraveyard ?? []).filter((x) => !x.token && seats.includes(x.seat)).length;
  if (what === 'hurtByCreatures') return new Set((log.asDealt ?? []).filter((x) => seats.includes(x.to) && x.by.types.includes('creature')).map((x) => x.by.id)).size;
  if (what === 'spellFromHand' || what === 'spellFromExile' || what === 'spellFromElsewhere') {
    const fits = (z: ZoneName): boolean => (what === 'spellFromHand' ? z === 'hand' : what === 'spellFromExile' ? z === 'exile' : z !== 'hand');
    return seats.reduce((n, s) => n + (log.castFrom?.[s] ?? []).filter(fits).length, 0);
  }
  if (what === 'landFromExile' || what === 'landFromElsewhere') return seats.reduce((n, s) => n + (log.landsFrom?.[s] ?? []).filter((z) => what === 'landFromElsewhere' || z === 'exile').length, 0);
  // plusYouPut: on creatures that player controls; plusOnYours: on any permanent of theirs, by anyone.
  if (what === 'energySpent') return seats.reduce((n, s) => n + (log.energySpent?.[s] ?? 0), 0);
  if (what === 'plusOnCreatures') return (log.plusPut ?? []).reduce((n, x) => n + (x.creature && x.by !== null && seats.includes(x.by) ? x.n : 0), 0);
  if (what === 'plusYouPut' || what === 'plusOnYours') return (log.plusPut ?? []).reduce((n, x) => n + (seats.includes(x.on) && (what === 'plusOnYours' || (x.creature && x.by === x.on)) ? x.n : 0), 0);
  // Each creature once, for who attacked with it (CR 508.1): the controller it had then; where that was not kept, the player whose turn it is.
  if (what === 'creatureAttacked') return log.attacked.reduce((n, id) => {
    const as = (log.asAttacked ?? []).filter((d) => d.id === id);
    const theirs = as.filter((d) => seats.includes(d.controller));
    // A stack counts for each of its tokens, as it attacked (swarm.ts).
    if (as.length > 0) return n + Math.max(0, ...theirs.map(howMany));
    return seats.includes(state.turn.active) ? n + howMany(findObject(state, id)) : n;
  }, 0);
  if (what === 'playersAttacked') return seats.reduce((n, s) => n + (log.playersAttacked?.[s]?.length ?? 0), 0);
  if (what === 'instantSorcerySpell') return seats.reduce((n, s) => n + (log.instantSorcerySpells?.[s] ?? 0), 0);
  if (what === 'cardLeftGraveyard') return seats.reduce((n, s) => n + (log.leftGraveyard?.[s] ?? 0), 0);
  if (what === 'cardDiscarded') return seats.reduce((n, s) => n + (log.discards?.[s] ?? 0), 0);
  if (what === 'counterOnCreature') return seats.reduce((n, s) => n + (log.countersOnCreatures?.[s] ?? 0), 0);
  if (what === 'buriedUnplayed') return seats.reduce((n, s) => n + (log.buriedUnplayed?.[s] ?? 0), 0);
  if (what === 'permanentDied') return seats.reduce((n, s) => n + (log.permanentsDied?.[s] ?? 0), 0);
  if (what === 'surveilled' || what === 'scriedOrSurveilled') return seats.reduce((n, s) => n + (log.surveilled?.[s] ?? 0) + (what === 'surveilled' ? 0 : log.scried?.[s] ?? 0), 0);
  if (what === 'loyaltyActivated') return seats.reduce((n, s) => n + (log.loyaltyActivated?.[s] ?? 0), 0);
  if (what === 'crime') return seats.reduce((n, s) => n + (log.crimes?.[s] ?? 0), 0);
  if (what === 'tokenCreated') return seats.reduce((n, s) => n + (log.tokensCreated?.[s] ?? 0), 0);
  if (what === 'artifactOrCreatureSacrificed') return happenedCount(state, 'sacrificed', seats, 'artifact|creature');
  if (what === 'sacrificed') return seats.reduce((n, s) => n + (log.sacrificed?.[s]?.[of ?? '*'] ?? 0), 0);
  if (what === 'damageToOpponents') return seats.reduce((n, s) => n + (log.damageToPlayers?.[s] ?? []).reduce((m, d, to) => m + (to === s ? 0 : d), 0), 0);
  if (what === 'noncombatTaken') return seats.reduce((n, s) => n + (log.noncombatTaken?.[s] ?? 0), 0);
  if (what === 'damageTaken') return seats.reduce((n, s) => n + (log.damageToPlayers ?? []).reduce((m, row) => m + (row[s] ?? 0), 0), 0);
  if (what === 'cardDrawn' || what === 'lifeLossTimes') return seats.reduce((n, s) => n + ((what === 'cardDrawn' ? log.cardsDrawn : log.lifeLossTimes)?.[s] ?? 0), 0);
  const list = what === 'spell' ? log.spells : what === 'noncreatureSpell' ? log.noncreatureSpells : what === 'lifeLost' ? log.lifeLost
    : what === 'lifeGained' ? log.lifeGained : what === 'creatureDied' ? log.creaturesDied : log.attackedWith;
  let n = 0;
  for (const s of seats) n += list[s] ?? 0;
  return n;
}

/** What happened during the turn before this one, for one player or the most among the players asked: "a player cast two or more spells last turn" is one of them. */
export function happenedLastTurn(state: GameState, what: LastTurnThing, who: 'you' | 'opponent' | 'aPlayer', you: Seat, butNot: ObjId | null = null): number {
  const log = lastTurnLog(state);
  if (what === 'creatureEntered') return (log?.came ?? []).filter((x) => who === 'aPlayer' || (x.seat === you) === (who === 'you'))
    // The others of butNot's own stack still count.
    .reduce((n, x) => n + howMany(x) - (x.id === butNot ? 1 : 0), 0);
  const list = (what === 'spell' ? log?.spells : what === 'lifeLost' ? log?.lifeLost : what === 'noncombatDamage' ? log?.noncombatTaken : log?.cardsDrawn) ?? [];
  return who === 'you' ? list[you] ?? 0 : Math.max(0, ...list.filter((_, s) => who === 'aPlayer' || s !== you));
}

/** What happened this turn, as a number: for one player, or the most among the opponents, or for all. */
/** Counters of a kind the players still in the game have, all of them together (CR 122.1, 800.4a). */
export function countersOnPlayers(state: GameState, kind: string): number {
  return state.players.reduce((n, p) => n + (p.status !== 'playing' ? 0 : kind === 'poison' ? p.poison : p.counters[kind] ?? 0), 0);
}

export function happened(state: GameState, what: import('./ir.js').Happening, who: 'you' | 'opponent' | 'opponents' | 'anyone', you: Seat, of?: string): number {
  const all = Array.from({ length: state.seats }, (_, s) => s);
  if (who === 'you') return happenedCount(state, what, [you], of);
  if (who === 'anyone') return happenedCount(state, what, all, of);
  if (who === 'opponents') return happenedCount(state, what, all.filter((s) => s !== you), of);
  // "an opponent cast two or more spells": one of them did.
  return Math.max(0, ...all.filter((s) => s !== you).map((s) => happenedCount(state, what, [s], of)));
}

/**
 * Untaps a permanent, or removes a stun counter from it instead (CR 122.1d). True when it untapped.
 * The caller reports the untap.
 */
export function untapOrUnstun(obj: GameObject): boolean {
  if (!obj.status.tapped) return false;
  const stun = obj.counters.stun ?? 0;
  if (stun > 0) {
    if (stun === 1) delete obj.counters.stun;
    else obj.counters.stun = stun - 1;
    return false;
  }
  obj.status.tapped = false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Continuous effects, replacement effects, triggers
// ---------------------------------------------------------------------------------------------

/** The layers of CR 613.1; '3' (text changes) exists so data can name it, but no Modification uses it yet. */
export type Layer = '1' | '2' | '3' | '4' | '5' | '6' | '7a' | '7b' | '7c' | '7d';
export const LAYERS: readonly Layer[] = ['1', '2', '3', '4', '5', '6', '7a', '7b', '7c', '7d'];

/**
 * One change a continuous effect makes, each belonging to one layer (noted per line). Anything
 * the engine cannot express here does not become an effect: it stays manual (docs section 7).
 */
export type Modification =
  | { k: 'copy'; values: CopiableValues }                                            // 1
  | { k: 'control'; to: Seat; /** Of a static ability: whoever is the monarch (CR 726.1), and to says nothing. */ who?: 'monarch' }                                                       // 2
  /** "... named Plain Citizen": it loses every name it had and has this one (CR 612.8). */
  | { k: 'setName'; name: string }                                                   // 3
  | { k: 'setTypes'; supertypes: Supertype[] | null; types: CardType[] | null; subtypes: string[] | null;   // 4 (CR 205.1a)
      /** With subtypes: only the creature types are replaced ("becomes a Frog"); the subtypes of its other card types stay (CR 205.1a). */
      creatureTypes?: true;
      /** With subtypes: only the land types are replaced ("becomes an Island"), and with them the abilities of its rules text (CR 305.7). */
      landTypes?: true;
      /** "Creatures you control are the chosen type": what was chosen for the source (statics.ts). */
      chosen?: true; /** As of addTypes. */ elsewhere?: 'creature' | 'nonlandPermanent' }
  /** "Are every creature type" (CR 205.3m). elsewhere: also its controller's creature spells and owned creature cards off the battlefield. */
  | { k: 'everyCreatureType'; elsewhere?: true }
  /** "Have all activated abilities of all creature cards exiled with ~": statics.ts turns it into addAbilities. */
  /** cards: "of all land cards exiled with ~"; creature cards when absent. */
  | { k: 'addLinkedActivated'; cards?: CardType | 'any' }
  /**
   * "Has all activated abilities of all legendary creatures you control" (CR 613.1f): of permanents, with what other
   * effects gave them (layers.ts reads them last in layer 6, as it depends on all of those, CR 613.8a); 'topCard': of
   * the top card of its controller's library (statics.ts). except: "except mana abilities".
   */
  | { k: 'addActivatedOf'; of: ObjectFilter | 'topCard'; except?: 'mana' | 'loyalty'; /** "All loyalty abilities of ...": no others (CR 606). */ only?: 'loyalty' }
  /**
   * "As long as a card exiled with ~ has protection, ~ has protection": every keyword ability of that kind the named
   * cards have, each with its own quality (CR 702.14a, 702.16a); cards off the battlefield only. statics.ts turns it
   * into addAbilities.
   */
  | { k: 'addKeywordsOf'; of: ObjectFilter; kind: import('./ir.js').SharedKind }
  /**
   * "Has the power, toughness, and creature types of the last creature card exiled with it" (CR 607.2a,
   * 613.1d, 613.4b): statics.ts turns it into setPT and setTypes. keep: the creature types it still has.
   */
  | { k: 'asLastExiled'; what: 'size' | 'creatureTypes'; keep?: string[] }
  | { k: 'addTypes'; supertypes: Supertype[]; types: CardType[]; subtypes: string[]; /** And the creature type chosen for the permanent itself (chosen.ts), or, said of a group, for the source (statics.ts). */ chosen?: true;
      /** "The same is true for creature spells you control and creature cards you own that aren't on the battlefield" (characteristics.ts). */ elsewhere?: 'creature' | 'graveyard' | 'nonlandPermanent' | 'land' }                       // 4 (CR 205.1b)
  | { k: 'removeTypes'; supertypes: Supertype[]; types: CardType[]; subtypes: string[] }                    // 4
  | { k: 'setColors'; colors: Color[]; /** "Are the chosen color" (CR 614.12): that of the source, put in by statics.ts. */ chosenColor?: true;
      /** "All cards that aren't on the battlefield, spells, and permanents are colorless": every player's, of any kind (CR 105.3). */ elsewhere?: 'all' }                                              // 5
  | { k: 'addColors'; colors: Color[]; /** As of setColors. */ chosenColor?: true; elsewhere?: 'all' }                                              // 5
  | { k: 'addAbilities'; /** Of a copy's exceptions: not where what it copies has this keyword (CR 707.9). */ unlessHas?: string; /** Of a copy's exceptions: only where what it copies is of this type (CR 707.9). */ ifType?: CardType; abilities: AbilityIR[] }                                    // 6
  | { k: 'noManaCost' }                                                              // 1: a copy's exception (CR 702.129a)
  /** barred: "can't have hexproof" (CR 113.11): nothing gives it to them later either. */
  | { k: 'removeAbilities'; which: 'all' | KeywordId[]; barred?: true; /** With all: "except mana abilities" (CR 605.1). */ exceptMana?: true }                                         // 6
  | { k: 'setPT'; power: Quantity | null; toughness: Quantity | null }               // 7a when from a CDA, else 7b
  | { k: 'addPT'; power: Quantity; toughness: Quantity }                             // 7c
  /** "can't have its power or toughness increased": what 7c would add from then on is left out; counters: those it had as the effect began. */
  | { k: 'noIncrease'; counters?: Record<string, number> }                           // 7c
  | { k: 'switchPT' };                                                               // 7d

/** How long a continuous or replacement effect lasts (CR 611.2). */
export type EffectDuration =
  | 'untilEOT'              // ends in the cleanup step (CR 514.2)
  | 'untilYourNextTurn'     // ends when the controller's next turn begins, or would have (CR 800.4m)
  | 'whileSource'           // as long as the source stays where it was
  | 'whileAttached'         // as long as the source stays attached to the same object
  | 'permanent'             // rest of the game
  | { untilStep: Step; turn: number }   // ends as that step of that turn ends (CR 500.4)
  /**
   * Ends in the first turn of that player numbered above after, as that step begins; 'cleanup' is
   * "until the end of your next turn" and ends with the turn's "until end of turn" effects (CR 514.2). later.ts.
   */
  | { untilTurnOf: Seat; step: Step; after: number };

/**
 * A continuous effect from a resolved spell or ability, or from a fix (CR 611.2). Effects of
 * static abilities (CR 611.3) are NOT stored: characteristics derives them from permanents.
 */
export interface ContinuousEffect {
  id: string;
  layer: Layer;
  timestamp: number;
  source: ObjId | null;
  controller: Seat;
  /** locked: the set fixed when the effect began (CR 611.2c). filter: re-evaluated every time. */
  affected: ({ locked: ObjId[] } | { filter: ObjectFilter }) & { /** Of those, only what fits this too as the effect applies (StaticIR fits). */ fits?: ObjectFilter };
  modify: Modification;
  /**
   * From a characteristic-defining ability (CR 604.3): within its layer it applies before every
   * effect that is not (CR 613.3). A setPT from a CDA belongs to layer 7a.
   */
  cda: boolean;
  duration: EffectDuration;
  /** The turn it was created on. */
  createdTurn: number;
  /** static: derived from a static ability of a permanent (never stored in GameState.effects). */
  origin: 'resolved' | 'fix' | 'static';
  /**
   * "For as long as you control ~" (CR 611.2b): with duration 'whileSource', it also ends when
   * controller no longer controls source. control.settleControl ends it.
   */
  youControl?: true;
  /** "For as long as ~ remains tapped" (CR 611.2b): it also ends as source untaps. */
  sourceTapped?: true;
  /** "For as long as it has a flood counter on it" (CR 611.2b): of each of the objects, over once it has none of this kind (control.settleControl). */
  whileCounter?: string;
  /** "Until this card is cast from exile": the card in exile; it ends as that is cast (casting.ts), and is the spell while that is being cast. */
  untilCast?: ObjId;
}

/** A replacement or prevention effect that is not derived from a static ability (CR 614, 615). */
export interface ReplacementEffect {
  id: string;
  source: ObjId | null;
  controller: Seat;
  event: ReplacedEvent;
  match: EventFilter;
  apply: ReplacementOutcome;
  /** The affected player may decline ("you may ... instead"). */
  optional: boolean;
  /** A self-replacement effect: applied first (CR 614.15, 616.1a). */
  self: boolean;
  /** May apply to the same event again: only the commander rule (CR 903.9b, an exception to 614.5). */
  repeatable: boolean;
  duration: EffectDuration;
  createdTurn: number;
  /** The objects the event must be about, fixed when the effect began (CR 611.2c); absent: match alone says. */
  objs?: ObjId[];
  /** For damage: the sources it speaks of, fixed the same way. */
  sources?: ObjId[];
  /** "The next time you would draw a card this turn": gone once it has applied (CR 614.5, 611.2). Of draws alone. */
  once?: true;
  /** What made it, by name, for the question about the order (CR 616.1). */
  sourceName?: string;
}

/**
 * A rule change made by a resolved effect for a while (CR 611.2, 613.11): "target creature can't
 * block this turn", "it doesn't untap during its controller's next untap step", "you may play
 * the exiled card this turn". objs is fixed when the effect begins (CR 611.2c).
 */
export interface RuleEffect {
  id: string;
  rule: 'cantBlock' | 'cantAttack' | 'cantBeBlocked' | 'mustAttack' | 'doesntUntap' | 'mayPlay' | 'cantActivate' | 'ignoresDefender' | 'assignsNone' | 'cantBeSacrificed';
  objs: ObjId[];
  /** Instead of objs: whatever fits when it is asked, of this player's only with matchSeat (CR 611.2c, an effect that changes no characteristic). */
  match?: import('./ir.js').ObjectFilter;
  matchSeat?: Seat;
  /** With duration 'whileSource': the permanent it ends with; youControl: and once controller no longer controls that (control.ts). */
  source?: ObjId;
  youControl?: true;
  /** And once source is untapped. */
  sourceTapped?: true;
  /** For 'mustAttack': the creatures are goaded by controller (CR 701.15). */
  goad?: true;
  /** Who made it; for 'mayPlay', who may play the cards. */
  controller: Seat;
  /**
   * nextUntap: ends once the untap step it speaks of has passed. untilEndOfYourNextTurn: ends in
   * the cleanup step of the controller's first turn after the one it was made in (CR 611.2b, 514.2).
   */
  duration: EffectDuration | 'nextUntap' | 'untilEndOfYourNextTurn';
  createdTurn: number;
  /** "During its controller's next turn": it holds only in the turn of that player after the one it was made in (CR 611.2b). */
  inTurnOf?: Seat;
  /** With mustAttack: it attacks a player other than the controller if able (CR 508.1d). */
  elsewhere?: true;
  /** With nextUntap, of one object: how many more untap steps of its controller's it lasts after the next (CR 502.3). */
  untapsAfter?: number;
  /** With nextUntap: that player's next untap step, whoever controls the permanent then (exert, CR 701.43a); its controller's when not said. */
  untapOf?: Seat;
  /**
   * For 'mayPlay', what the permission says beyond "you may play them" (castWays.ts): free, "without
   * paying its mana cost" (CR 118.9); less, a cost reduction for spells cast by it; source, the
   * object whose ability gave it; spellsOnly, "you may cast" (a land is not cast, CR 305.1).
   */
  cast?: { /** For life equal to its mana value, and no other way (CR 118.9a). */ payLife?: true; free?: true; /** "A spell cast this way costs {2} more to cast" (CR 601.2f). */ more?: CostSymbol[]; /** Cast for this cost rather than the mana cost, and no other way (CR 118.9a). */ cost?: CostSymbol[]; less?: CostSymbol[]; source?: ObjId; spellsOnly?: true;
    /** "Mana of any type can be spent to cast it" (CR 609.4b). anyColor: of any color only. */
    anyMana?: true; anyColor?: true;
    /** Where the spell goes instead of a graveyard (CR 614.1a). */
    after?: 'exile' | 'bottom';
    /** Only spells of this description; and only so many more of the cards (castWays.ts usePermission counts down). */
    only?: ObjectFilter; uses?: number;
    /** One spell of each nonland card type: those a spell was cast as already. */
    eachType?: string[];
    /** Ends as source exiles another card with its ability (effects/cards.ts impulse). */
    untilNext?: true; /** Only on turns the player attacked with a commander. */ commanderTurns?: true; /** Only while the player controls one of these. */ whileYou?: ObjectFilter; /** Only on turns the player attacked with so many of these. */ attackTurns?: { with: ObjectFilter; n: number };
    /** Not as an Adventure: the leave to play a card that went on one (CR 716.3d). */ frontOnly?: true;
    /** As an Adventure, and no other way (CR 716.3a). */ backOnly?: true;
    /** "Until end of turn, you may play cards exiled with ~": whatever source has exiled, also after this began (CR 607.2a, 611.2c); objs is then empty. */
    linked?: true;
    /** Not on the turn it was given ("on a later turn", CR 702.185a). */ laterTurn?: true; /** Only on a turn of that player's own ("during your next turn"). */ ownTurn?: true;
    /** Only as its caster could cast a sorcery (CR 702.170d). */ asSorcery?: true };
}

/**
 * A rule about players from a resolved spell or ability (CR 611.2): extra land drops, a "can't",
 * a cost change, for as long as duration says. seats is fixed when the effect begins (CR 611.2c).
 */
export interface PlayerRuleEffect {
  id: string;
  rule: PlayerRuleIR;
  seats: Seat[];
  /** Who made it ("until your next turn" is theirs), and from what, as it was named then. */
  controller: Seat;
  source: ObjId | null;
  sourceName: string;
  duration: EffectDuration;
  /** Applies only during the turn the duration ends with, not while waiting for it. */
  thatTurnOnly?: true;
  createdTurn: number;
  /** When it was made, where the order among effects matters: a maximum hand size (CR 613.7, 613.11). */
  at?: number;
}

/**
 * A game-ending effect the table was asked to confirm (CR 104.2b, 104.3e; effects/gameEnd.ts).
 * applied: the answer was yes; checkpoint is then the whole game as it stood with the question
 * open (engine.apply keeps it), and the 'undoVerdict' fix goes back to it, so that a yes given by
 * mistake can be taken back by anyone, also once the game is over. Dropped with the next action
 * that is not a fix, and by a fix that draws, shuffles or reveals.
 */
export interface GameVerdict {
  text: string;
  applied: boolean;
  checkpoint?: GameState;
}

/**
 * A combat rule made by a resolved effect for a while (CR 611.2, StepIR combatRule): objs is fixed
 * when the effect begins (CR 611.2c). whom is the creature a mustBlock speaks of. combat: it ends
 * with the combat phase it was made in. Ended like a RuleEffect otherwise (turn.ts).
 */
export interface CombatRuleEffect {
  id: string;
  rule: Exclude<import('./ir.js').CombatRuleIR, { k: 'mustBlock' | 'cantBlockIt' }> | { k: 'mustBlock'; whom: ObjId | null } | { k: 'cantBlockIt'; whom: ObjId };
  objs: ObjId[];
  /** Instead of objs: whatever fits when it is asked (CR 611.2c, an effect that changes no characteristic). */
  match?: import('./ir.js').ObjectFilter;
  /** With duration 'whileSource': the permanent it ends with; youControl: and only while the effect's controller controls that. */
  source?: ObjId;
  youControl?: true;
  /** And once source is untapped. */
  sourceTapped?: true;
  /** Of each of objs, only while it has a counter of this kind ("for as long as it has a vow counter on it"). */
  whileCounter?: string;
  /** With match: only what this player controls ("creatures that player controls"). */
  matchSeat?: Seat;
  /** With cantBeBlockedBy: only the blockers this player controls ("can't be blocked by creatures that player controls"). */
  bySeat?: Seat;
  controller: Seat;
  duration: EffectDuration;
  createdTurn: number;
  combat?: true;
  /** With rule mustAttackYou: the player to attack, when it is not controller. */
  whom?: Seat;
  /** With rule mustAttackYou about its source: that permanent. */
  attacked?: ObjId;
  /** Only in the next turn of this player, after the one it was made in ("during their next turn"). */
  inTurnOf?: Seat;
}

/**
 * A prevention effect from a resolved spell or ability that lasts for the turn it was made in
 * (CR 615.1): all damage, or all combat damage, to and/or by some objects, or to and by everything.
 */
export interface PreventionShield {
  /** The turn it lasts for. */
  turn: number;
  /** "Until your next turn": it lasts until this player's next turn begins, whatever turn says (CR 611.2a, 800.4m). */
  until?: Seat;
  combat: boolean;
  /** null: everything. */
  objs: ObjId[] | null;
  /**
   * Instead of objs: whatever fits as the damage would be dealt, for this player, of matchSeat's only, but for except
   * (CR 611.2c, an effect that changes no characteristic).
   */
  match?: import('./ir.js').ObjectFilter;
  you?: Seat;
  matchSeat?: Seat;
  except?: ObjId[];
  /** Damage dealt to the objects, by them, or either. */
  side: 'to' | 'by' | 'both';
  /** A shield that is used up (CR 615.7): how much damage it still prevents. Absent: all of it. */
  left?: number;
  /** What the shield is called by the delayed trigger that waits on it and in the 'prevented' event. */
  id?: string;
  /** With left: damage that would be dealt to these players is prevented too. */
  seats?: Seat[];
  /** With seats: and damage to the permanents those players control ("to you and/or permanents you control"). */
  withPermanents?: true | 'planeswalkers' | 'creatures';
  /** Only damage from a source that fits, for the player who made the shield ("by sources you don't control"). */
  sources?: { filter: import('./ir.js').ObjectFilter; you: Seat; /** This one object and no other. */ only?: ObjId };
  /** "By a red source of your choice": this one only (CR 609.7a), and only while it is what was asked for (609.7b), for this player. */
  from?: { id: ObjId; filter: import('./ir.js').ObjectFilter; you: Seat };
  /** With left and from: the next damage of that source, however much, uses it up (CR 615.8); left is then ALL_OF_IT until it has. */
  nextTime?: true;
  /** "this combat": gone when the combat phase ends. */
  thisCombat?: true;
  /** What follows the damage it prevents, at once (CR 615.5): counters on what was protected, or a token for each 1 damage, for this player. */
  after?: ({ counters: string; eachPrevented?: true } | { tokens: import('./ir.js').TokenSpec } | { life: true }
    /** That much damage by this source, as it was when the shield was made, to these or to the controller of what the damage came from. */
    | { strikes: 'sourceController' | Target[]; src: Derived }) & { you: Seat; source: ObjId | null; from?: import('./ir.js').ObjectFilter };
  /** With seats: their planeswalkers too, and the damage prevented is dealt back by this source (CR 615.5). */
  avenge?: Derived;
}

/** Damage to a player and the creatures they control that is dealt to one creature instead (CR 614.9), for one turn. */
export interface DamageRedirect { turn: number; seat: Seat; to: ObjId;
  /** To this player instead of a permanent (to is then ''). */
  toSeat?: Seat;
  /** For the next damage only: what it covers and how much is left, kept as a prevention shield is (shields.ts covers). */
  next?: PreventionShield & { left: number; id: string } }

/** A delayed triggered ability (CR 603.7). */
export interface DelayedTrigger {
  id: string;
  /**
   * GameState.eventSeq when it was created: only events with seq at or after this can trigger
   * it (CR 603.7a: it does not look back), and it orders delayed triggers made in one action.
   */
  created: number;
  controller: Seat;
  source: ObjId | null;
  /** Made by a spell, when what it does later includes damage: the spell as it was while it resolved, for it is the source and is gone by then (CR 603.7d, 608.2h). */
  spell?: Derived;
  when: TriggerIR;
  effect: EffectIR;
  bindings: Record<string, Binding>;
  /** Triggers once and is then removed (CR 603.7b); false for "whenever ... this turn". */
  once: boolean;
  /** Ends once state-based actions have next been checked and their triggers collected: "if it is destroyed this way" after damage (CR 704.5g). */
  untilChecked?: true;
  duration: EffectDuration;
  confidence: Confidence;
  text: string;
  /** Made by paradigm: the name of the spell, for which its controller has only one (CR 702.192a). */
  paradigm?: string;
}

/** An ability that has triggered and waits to be put on the stack (CR 603.3). */
export interface PendingTrigger {
  id: string;
  controller: Seat;
  source: ObjId | null;
  /** The source as it was when the ability triggered (leaves-the-battlefield abilities look back, CR 603.10). */
  sourceLki: Derived | null;
  /** The triggered ability. null for a built-in rule trigger and for a manual one. */
  ability: AbilityIR | null;
  /** It triggered so many times: one object on the stack stands for all of them (piles.ts). Absent: once. */
  many?: number;
  abilityIndex: number | null;
  /** The id of the DelayedTrigger that fired, if any. */
  delayed: string | null;
  /** A built-in rule trigger, by a name triggers.ts knows. */
  builtin: string | null;
  /** seq of the event that triggered it. */
  event: number;
  /** An ability of a creature or another permanent that its own entering set off. */
  ownEntry?: true;
  bindings: Record<string, Binding>;
  confidence: Confidence;
  text: string;
}

// ---------------------------------------------------------------------------------------------
// The agenda
// ---------------------------------------------------------------------------------------------

/** The sub-steps of casting a spell or activating an ability, in order (CR 601.2b-i, 602.2b). */
export type CastStage =
  | 'modes'       // 601.2b: modes, X, optional costs
  | 'targets'     // 601.2c
  | 'divide'      // 601.2d
  | 'legality'    // 601.2e
  | 'totalCost'   // 601.2f: total cost locked in, commander tax included
  | 'pay'         // 601.2g-h: chance to activate mana abilities, then payment
  | 'finish';     // 601.2i: the spell becomes cast, the ability activated
export const CAST_STAGES: readonly CastStage[] = ['modes', 'targets', 'divide', 'legality', 'totalCost', 'pay', 'finish'];

/** What an effect says a face-down permanent is (CR 708.2a): a 2/2 creature with these types besides, or no creature at all. */
export interface DownAs { types: CardType[]; subtypes: string[]; /** "It's a Forest land." */ noCreature?: true; /** "They're 5/5 artifact creatures": a size other than 2/2. */ power?: number; toughness?: number }

/** A request to move an object; see zones.moveObject in contracts.ts for the meaning of each field. */
export interface MoveRequest {
  obj: ObjId;
  to: ZoneName;
  /** Library position: top, bottom, or n cards down from the top. Ignored for other zones. */
  pos: 'top' | 'bottom' | number;
  cause: MoveCause;
  /** On the battlefield: under whose control it enters. null: the owner (CR 110.2a). */
  controller: Seat | null;
  tapped: boolean;
  faceDown: boolean;
  /** With faceDown, to the battlefield: what it is there (CR 708.2a). */
  downAs?: DownAs;
  /** With faceDown, to exile: who may look at it there (GameObject.onlyFor). */
  onlyFor?: Seat[];
  /** On the battlefield: the spell it was had been cast bestowed (CR 702.103b, bestow.ts). */
  bestowed?: true;
  /** On the battlefield: the spell it was had been cast prototyped (CR 719.3b, prototype.ts). */
  prototyped?: true;
  /** On the battlefield: the side that is up as it enters, when it is not the front (CR 712.14a). */
  face?: 'back';
  /** On the battlefield: the door of a Room that is unlocked as it enters (CR 709.5e). */
  door?: 0 | 1;
  /** Counters it enters with. */
  counters: Record<string, number>;
  /** An effect that is part of putting it onto the battlefield ("return it. It's an enchantment"): in force as it enters (CR 614.12). */
  effect?: Omit<ContinuousEffect, 'id' | 'timestamp' | 'affected'>;
  /** With effect: the rest of what that instruction makes of it ("It's an Aura enchantment with ... and it loses all other abilities"). */
  alsoEffects?: Omit<ContinuousEffect, 'id' | 'timestamp' | 'affected'>[];
  attachTo: Target | null;
  /** The source of the ability putting it onto the battlefield (GameObject.putBy). */
  putBy?: ObjId;
  /** The commander zone-change choice was already made (CR 903.9b): do not ask again. */
  commanderChoiceMade: boolean;
  /** Where it was going before its owner chose the command zone: the other cards of a melded permanent still go there (CR 712.21). */
  asked?: ZoneName;
  /** One of the cards that lay under a merged permanent that has just left: it did not leave the battlefield by itself (CR 731.3). */
  part?: true;
  /** What its own text asks for before it may enter has been given (enterInstead.ts). */
  enterPaid?: true;
  /** What the controller of the object answered so far about the order of the replacement effects on this move (CR 616.1; replace.ts). */
  replPicks?: number[];
  /** The rest of a swarm of which as many as "once each turn" effects may save leave one by one: none of those is for these (zones.ts). */
  pastLimits?: true;
  /** The replacement effects of permanents that leave in the same event, and of what is attached to one of them (on; onPlayer: the player the source was attached to): they still apply to it, however the moves are carried out one by one (CR 614.4; zones.ts moveObjects). */
  wereThere?: { key: string; source: ObjId; controller: Seat; name: string; rep: ReplacementIR; on?: ObjId; onPlayer?: Seat }[];
  /** A replacement effect of this permanent is why the object goes to exile, and its card speaks of what it exiled (CR 607.2a; linked.ts). */
  linkTo?: ObjId;
  /** To a library, by "shuffle it into its owner's library instead": it is shown, and the library is shuffled once the move is done (CR 701.24). */
  shuffle?: true;
  /** A replacement effect shows the card as it moves it (CR 701.20a). */
  reveal?: true;
  /** With cause 'discard': the player whose spell or ability makes the owner discard it (CR 701.9); absent for a cost of one's own and at cleanup. */
  by?: Seat;
  /** With cause 'cycle': the X announced for the cycling ability (CR 107.3a), for "when you cycle ~". */
  x?: number;
  /** Sacrificed as this permanent enters (devour, CR 702.82a): neither of the two sees what becomes of the other (triggers.ts). */
  asEnters?: ObjId;
}
export type MoveCause =
  | 'draw' | 'play' | 'cast' | 'resolve' | 'countered' | 'destroy' | 'sacrifice' | 'discard' | 'mill'
  | 'sba' | 'cost' | 'effect' | 'cleanup' | 'mulligan' | 'commander' | 'left' | 'fix'
  /** A discard paid as the cost of the card's own cycling ability (CR 702.29a). */
  | 'cycle';

/** Fields every task has. */
interface TaskBase {
  /**
   * How many times the task has run; a task that asked a prompt and pushed itself back runs
   * again with stage + 1 (or any number its owner likes: the owner module gives it meaning).
   */
  stage: number;
  /** Scratch data private to the module that owns the task kind. JSON only. */
  memo: Record<string, Json>;
}

/**
 * One resumable piece of work. GameState.agenda is a stack of them: the LAST element runs next.
 * Tasks are data, never closures, so a state can be cloned, stored and replayed in the middle
 * of anything. A task that needs an answer pushes itself (or a successor) back and raises a
 * prompt with agenda.ask(); it runs again when every answer is in. contracts.TASK_OWNER names
 * the module whose runTask() handles each kind.
 */
export type Task = TaskBase & (
  /** One round of mulligans (CR 103.5): declare at once, redraw at once, bottom in parallel. */
  | { k: 'mulligan'; round: number; phase: 'declare' | 'redraw' | 'bottom' }
  /** Before the first hands are drawn: the colors of the commanders whose color is chosen (CR 903.4b; opening.ts). */
  | { k: 'commanderColor'; /** The commander the open question is about. */ card?: CardKey }
  /** Mulligans are over: begin turn 1 (CR 103.8). */
  | { k: 'beginGame'; /** The player whose question is open (opening.ts). */ asked?: Seat; /** It is the question which cards of their hand they exile, for that many they put onto the battlefield. */ exiling?: number }
  /** Perform the turn-based actions of this step (CR 703.4): untap, draw, and so on. */
  | { k: 'turnBasedAction'; step: Step }
  /** CR 508.1: the active player declares attackers. */
  | { k: 'declareAttackers' }
  /** CR 509.1, 802.4: defending players still to declare blockers, next first (APNAP order). */
  | { k: 'declareBlockers'; defenders: Seat[] }
  /** CR 510.1-510.2: assign (prompts where there is a choice), then deal, combat damage. */
  | { k: 'combatDamage'; firstStrike: boolean; phase: 'assign' | 'deal' }
  /** CR 514.1-514.3: discard to hand size, then remove damage and end "until end of turn" effects. */
  | { k: 'cleanup'; phase: 'discard' | 'finish' }
  /** The current step or phase ends (CR 500.4, 500.5) and the next begins. */
  | { k: 'endStep' }
  /** One sub-step of casting the spell or activating the ability obj (CR 601.2, 602.2). */
  | { k: 'cast'; obj: ObjId; sub: CastStage }
  /** Pay this locked-in total cost for obj; the pay prompt stays up until it is covered (CR 601.2h). */
  | { k: 'pay'; obj: ObjId; seat: Seat; cost: CostIR }
  /** Resolve the top object of the stack (CR 608): check, confirm or by hand, effects, then leave the stack. */
  | { k: 'resolveTop'; phase: 'check' | 'confirm' | 'byHand' | 'effects' | 'finish'; step: number }
  /** Put the waiting triggered abilities on the stack; seats still to order theirs, APNAP (CR 603.3b). */
  | { k: 'putTriggers'; seats: Seat[] }
  /** A state-based action that needs a choice: legend rule (CR 704.5j), commander return (CR 704.6d). */
  | { k: 'sbaChoice'; what: 'legend' | 'commander' | 'destroy'; objs: ObjId[] }
  /** A move waiting for its owner's commander choice (CR 903.9b). */
  | { k: 'move'; req: MoveRequest }
  /** The loop guard stopped automation (docs 2.1): the active player fixes the board by hand. */
  | { k: 'loopStopped' }
  /** Anything a later stage needs without changing this file: module is a contracts ModuleName. */
  | { k: 'custom'; module: string; name: string }
);
export type TaskKind = Task['k'];

/**
 * The spell or ability a queued task is a sub-step of casting or activating (CR 601.2b-i, 602.2b),
 * or null for any other task: the 'cast' and 'pay' tasks, and the questions asked before the modes
 * (which way it is cast, optional additional costs, kicker: custom tasks of the casting module).
 * These are queued exactly while GameState.casting names that object (invariants, casting.endCast).
 */
export function castTaskOf(t: Task): ObjId | null {
  if (t.k === 'cast' || t.k === 'pay') return t.obj;
  if (t.k === 'custom' && t.module === 'casting') return typeof t.memo.obj === 'string' ? t.memo.obj : null;
  return null;
}

/**
 * The spells and activated abilities on the stack that have not become cast or activated
 * (StackData.complete, CR 601.2i, 602.2b) and are not the one being cast: half-open casts nobody
 * can finish or cancel. Between two actions of a game there are none. Not part of invariants():
 * inside one action a module may pass through such a state (zones puts the card on the stack,
 * casting.ts then says it is being cast), and unit tests build them by hand.
 *
 * One that is on its way out is not counted: a fix took a commander off the stack in the middle
 * of its cast, the cast has ended (casting.endCast, 'abandoned'), and the card waits on the stack
 * only for its owner to say whether it goes to the command zone instead (CR 903.9b). The queued
 * 'move' task that holds that question takes it away as soon as it is answered.
 */
export function halfCast(state: GameState): ObjId[] {
  const leaving = new Set(state.agenda.flatMap((t) => (t.k === 'move' && t.req.to !== 'stack' ? [t.req.obj] : [])));
  return state.zones.stack.filter((id) => {
    const st = state.objects[id]?.stack;
    return st !== null && st !== undefined && (st.kind === 'spell' || st.kind === 'activated') && !st.complete && state.casting?.obj !== id && !leaving.has(id);
  });
}

/** The task of one kind. */
export type TaskOf<K extends TaskKind> = Extract<Task, { k: K }>;

// ---------------------------------------------------------------------------------------------
// The game
// ---------------------------------------------------------------------------------------------

export interface Zones {
  /** Per seat. Top of each library and graveyard is the last element. */
  library: ObjId[][];
  hand: ObjId[][];
  graveyard: ObjId[][];
  battlefield: ObjId[];
  /** Top of the stack is the last element (CR 405.2). */
  stack: ObjId[];
  exile: ObjId[];
  command: ObjId[];
}

/** Options fixed when the game is created. */
export interface RulesSettings {
  /** CR 903.7: 40. */
  startingLife: number;
  /** CR 103.5: 7. */
  startingHandSize: number;
  /** CR 103.5c: on in games of three or more. */
  freeFirstMulligan: boolean;
  /** The room's own number of free mulligans; absent: freeFirstMulligan decides. */
  freeMulligans?: number;
  /** CR 103.8a: on in two-player games. */
  skipFirstDraw: boolean;
  /** CR 704.6c: 21. */
  commanderDamageLoss: number;
  /** Skip the confirmation for partly understood readings (docs 2.6). */
  trustPartial: boolean;
}

/** The defaults for a game with this many players. */
export function defaultSettings(seats: number): RulesSettings {
  return {
    startingLife: 40,
    startingHandSize: 7,
    freeFirstMulligan: seats > 2,
    skipFirstDraw: seats <= 2,
    commanderDamageLoss: 21,
    trustPartial: false,
  };
}

/** A spell being cast or an ability being activated, with the state to return to on cancel (CR 734.1). */
export interface CastInProgress {
  obj: ObjId;
  seat: Seat;
  /** The whole state as it was before casting began; its own casting field is always null. */
  checkpoint: GameState;
  /** Cast while a spell or ability resolves (CR 608.2g): nobody receives priority when it has been cast; the effect goes on. */
  nested?: true;
}

export interface GameResult { winners: Seat[]; draw: boolean }

/** One action played by hand in this step, as the loop shortcut remembers it (loops.ts). */
export interface LoopEntry {
  seat: Seat;
  /** What was done, without ids: the same for the same action in another round. */
  key: string;
  /** The action with its objects described, to be played again. */
  act: Json;
  /** What was on the stack before it, and who controlled the top of it. */
  stack: string;
  top: Seat | null;
  /** The table after it, as counts (JSON in a string, which copies for nothing). */
  board: string;
  /** Public log lines of what it put on the stack. */
  said: string[];
}

/** An agreed loop: done of times rounds are played. respond: after those, on to the next priority of one of those seats. */
/** played: rounds played one by one since the last that were only counted. */
export interface LoopRun { times: number; done: number; played?: number; owner: Seat; delta: Record<string, number>; round: LoopEntry[]; respond?: Seat[]; /** What waits on the stack resolves first. */ settle?: true; /** A loop that goes on by itself (CR 104.4b): while it is played no setting passes for anybody, or it would run on. */ hold?: true }

/** The memory of the loop shortcut (loops.ts, CR 733.2); of one step only. */
export interface LoopTrack {
  place: string;
  entries: LoopEntry[];
  /** The last period actions were one round of a loop played for the third time; delta: what a round changes. */
  found?: { id: string; seat: Seat; period: number; delta: Record<string, number>; /** Nobody chooses to go on with it, and nothing in it comes to an end (CR 104.4b). */ endless?: true; /** The rounds played did not compare, so this one was tried on a copy: what waits on the stack resolves first, and then this is the round to repeat. */ round?: LoopEntry[] };
  /** Trials since the last thing anybody did found no loop: passing does not change that. */
  tried?: true;
  /** What the others are being asked to agree to. */
  proposal?: { seat: Seat; times: number; /** Of a loop that never ends: the round to play for one who stops it later. */ endless?: { delta: Record<string, number>; round: LoopEntry[] } };
  /** Agreed on, or somebody wants to respond: the engine is carrying it out. */
  run?: LoopRun;
  /** Who wants to respond, until they have acted: no setting passes for them. */
  ask?: Seat[];
  /** Who said they can stop a loop that never ends: they get each chance to while it goes on, and everyone is asked again after three rounds in which nobody did. */
  stops?: Seat[];
  /** While a loop that goes on by itself is played: no setting passes for anybody. */
  hold?: true;
}

/** The most permanents the engine makes tokens for: every one is read for each action, and sent in each view. */
export const MAX_BATTLEFIELD = 1000;
/** The most players of a game; the server's LIMITS.maxPlayers is the same. */
export const MAX_SEATS = 8;
/** The most mana a loop or a count of permanents fills a pool with: each is a thing of its own, which every view carries. */
export const MAX_POOL = 1000;

/** A pile of triggers of which one has resolved (piles.ts). */
export interface PileMark {
  /** What is left of the pile, and how many things were on the stack beneath it. */
  id: ObjId;
  base: number;
  /** The time stamp at which the first of it resolved: tokens as new as that came of it. */
  since: number;
  /** One of it resolved since the last time anybody looked. */
  fresh: boolean;
  /** The others follow by themselves. */
  busy?: true;
  /** What was answered on the way: who, which question, what; and which of them this round has used. */
  answers: { seat: Seat; q: string; a: Json }[];
  used: number[];
  /** What one of them changes; how many followed; how many of those since the last that were counted; when to try counting again. */
  delta?: Record<string, number>;
  /** Chance or hidden cards came into it: it is played, never counted. */
  chance?: true;
  done?: number;
  played?: number;
  /** How many passes and answers the one that is being played has taken. */
  long?: number;
  wait?: number;
  back?: number;
  name?: string;
}

export interface GameState {
  /** Bumps once for every applied action. Clients send it back with each action (stale-click guard). */
  v: number;
  rng: RngState;
  /** 2..MAX_SEATS. Players never leave the players array; a player who is out has a status. */
  seats: number;
  settings: RulesSettings;
  /** mulligan: before turn 1 (CR 103). playing. over: result is set. */
  stage: 'mulligan' | 'playing' | 'over';
  players: PlayerState[];
  cards: Record<CardKey, PhysicalCard>;
  /** Everything in every zone, stack abilities and emblems included. */
  objects: Record<ObjId, GameObject>;
  zones: Zones;
  turn: TurnState;
  /** From resolved spells and abilities and from fixes; effects of static abilities are derived. */
  effects: ContinuousEffect[];
  replacements: ReplacementEffect[];
  /** The "once each turn" replacement effects that applied in that turn (replace.ts), by source and ability; absent until one did. */
  usedReplacements?: { turn: number; keys: string[] };
  /** Rule changes from resolved effects; those of static abilities are derived (rules.ts). */
  ruleEffects: RuleEffect[];
  /** "Prevent all damage that would be dealt this turn ..." from resolved effects (CR 615.1); absent until one is made. */
  shields?: PreventionShield[];
  redirects?: DamageRedirect[];
  /** Rules about players from resolved effects ("you may play an additional land this turn"); absent until one is made. */
  playerRules?: PlayerRuleEffect[];
  /** The last "wins the game" or "loses the game" effect the table was asked about, kept so that a fix can take it back; absent when none. */
  verdict?: GameVerdict;
  /** What was done in this step, for noticing and repeating loops (loops.ts); absent when there is nothing to remember. */
  loops?: LoopTrack;
  /** Piles of triggers that are resolving, the innermost last (piles.ts); pileRun: the engine is in the middle of it. */
  piles?: PileMark[];
  pileRun?: true;
  /** Whether it is day or night (CR 732.1; dayNight.ts); absent while it is neither. */
  dayNight?: 'day' | 'night';
  /** Who has the initiative (CR 727.1; dungeons.ts); absent while nobody does. */
  initiative?: Seat;
  /** The monarch (CR 726.1): at most one player; absent while there is none (monarch.ts). */
  monarch?: Seat;
  /** What was exiled "until an opponent becomes the monarch", an opponent of controller, and where each goes back to (CR 610.3; monarch.ts). Absent with none. */
  untilMonarch?: { controller: Seat; held: { id: ObjId; to: ZoneName }[] }[];
  /** Combat rules from resolved effects (CR 611.2): blocking restrictions and requirements, attack and block costs; absent until one is made. */
  combatRules?: CombatRuleEffect[];
  /**
   * What permanents that have left the battlefield had exiled or chosen, by the id each had there,
   * for their abilities that still trigger or resolve ("When ~ leaves the battlefield, return the
   * exiled card", CR 603.10a, 607.2a; linked.ts). Absent until one left.
   */
  leftLinks?: Record<ObjId, LinkedObjects>;
  /**
   * State triggers (CR 603.8) whose win or loss the table said no to: source and ability index.
   * While its state goes on it would trigger again at once, and ask again without end; it is
   * offered again only once the state has been untrue in between (stateTriggers.ts).
   */
  refusedStates?: { source: ObjId; ability: number }[];
  /** The permanents that are phased out, in the order they did (CR 702.26; phasing.ts); absent when there are none. */
  phased?: PhasedOut[];
  /**
   * The copiable values of the permanents that left the battlefield most recently, by the id each
   * had there: what a copy of one "as it last existed" is made from (CR 608.2h, 707.2; zones.ts).
   * Face-down permanents are left out. Absent until one left.
   */
  leftValues?: Record<ObjId, TokenDef>;
  /**
   * "The next time one or more creatures enter this turn, they enter as copies of the chosen creature" (enterCopy.ts): of
   * model, or as it last was (values: as it was when this was said). taken: what has entered so; nothing else does then.
   */
  mirrors?: { model: ObjId; values: CopiableValues; entering: ObjectFilter; controller: Seat; turn: number; taken?: ObjId[] }[];
  /**
   * Spells that left the stack while an ability on the stack, or about to go there, was still to copy
   * them, each as it last was with its modes, X and targets (CR 608.2h, 707.10; zones.ts), by the id it
   * had there. Never a face-down one. Absent when there is none; gone once the stack is empty.
   */
  leftSpells?: Record<ObjId, GameObject>;
  /** What its controller chose to stand in for the destruction of a permanent by damage (destruction.ts), until the state-based actions that ask have been performed. */
  saves?: Record<ObjId, string>;
  delayed: DelayedTrigger[];
  /** Triggered, not yet on the stack (CR 603.3). */
  pendingTriggers: PendingTrigger[];
  /** The resumable work stack; the last element runs next. See Task. */
  agenda: Task[];
  /** The prompts the game waits on, besides priority. The task on top of the agenda takes the answers. */
  pending: PromptGroup | null;
  /** The spell or ability being cast or activated right now, for cancel. */
  casting: CastInProgress | null;
  /** Bounded ring of recent events (events.ts), the seq the next event gets, and how far triggers have read. */
  events: GameEvent[];
  eventSeq: number;
  triggerCursor: number;
  /** The next timestamp stamp() hands out (CR 613.7). */
  nextTimestamp: number;
  result: GameResult | null;
}

// ---------------------------------------------------------------------------------------------
// Builders: the one place that knows every field's starting value
// ---------------------------------------------------------------------------------------------

export function makePlayer(seat: Seat, settings: RulesSettings): PlayerState {
  return {
    seat,
    life: settings.startingLife,
    poison: 0,
    counters: {},
    pool: [],
    landsPlayed: 0,
    landDrops: 1,
    drewFromEmpty: false,
    commanderDamage: {},
    mulligans: 0,
    kept: false,
    maxHandSize: 7,
    lastTurn: 0,
    status: 'playing',
    lossReason: null,
    stops: defaultStops(),
    yields: [],
  };
}

/** An empty game: no cards, turn 0, stage 'mulligan', nobody with priority. */
export function makeState(seats: number, rng: RngState, settings: RulesSettings = defaultSettings(seats)): GameState {
  const perSeat = (): ObjId[][] => Array.from({ length: seats }, () => []);
  return {
    v: 0,
    rng,
    seats,
    settings,
    stage: 'mulligan',
    players: Array.from({ length: seats }, (_, seat) => makePlayer(seat, settings)),
    cards: {},
    objects: {},
    zones: { library: perSeat(), hand: perSeat(), graveyard: perSeat(), battlefield: [], stack: [], exile: [], command: [] },
    turn: {
      number: 0, active: 0, step: 'untap', priority: null, passes: [], tbaDone: false,
      combat: null, extraCleanup: false, extraTurns: [], startingPlayer: 0,
    },
    effects: [],
    replacements: [],
    ruleEffects: [],
    delayed: [],
    pendingTriggers: [],
    agenda: [],
    pending: null,
    casting: null,
    events: [],
    eventSeq: 0,
    triggerCursor: 0,
    nextTimestamp: 1,
    result: null,
  };
}

/**
 * A new object with every field at its default, NOT yet in any zone list: the caller adds the
 * id to state.objects and to the zone (zones.ts does both). timestamp comes from stamp().
 */
export function makeObject(init: {
  id: ObjId; kind: ObjectKind; owner: Seat; zone: ZoneName; timestamp: number;
  card?: CardKey | null; tokenDef?: TokenDef | null; controller?: Seat; controlSinceTurn?: number;
}): GameObject {
  return {
    id: init.id,
    kind: init.kind,
    card: init.card ?? null,
    tokenDef: init.tokenDef ?? null,
    owner: init.owner,
    controller: init.controller ?? init.owner,
    zone: init.zone,
    face: 'front',
    copyOf: null,
    status: { tapped: false, faceDown: false, phasedOut: false },
    counters: {},
    damage: 0,
    deathtouched: false,
    timestamp: init.timestamp,
    controlSinceTurn: init.controlSinceTurn ?? 0,
    attachedTo: null,
    revealedTo: [],
    stack: null,
    chosen: {},
    commanderStays: false,
    usedAbilities: [],
  };
}

/** A combat with nothing declared (CR 506.1); see CombatState for who creates and ends it. */
export function makeCombat(): CombatState {
  return { attackers: [], blockers: [], attackersDeclared: false, blockersDeclared: false, firstStrikeStep: false, dealtFirstStrike: [] };
}

export function emptyPaid(): PaidRecord {
  return { mana: [], life: 0, tax: 0, tapped: [], sacrificed: [], discarded: [], exiled: [], returned: [] };
}

/** The binding of a triggered ability that holds the X announced for the spell it speaks of (CR 107.3k, 107.3m). */
export const ANNOUNCED_X = 'announcedX';
/** The binding of a delayed trigger that would transform something: the timestamp at which it was made (CR 701.27f). */
export const MADE_AT = 'madeAt';
/** Stack data with nothing chosen yet. */

export function makeStackData(init: { kind: StackKind; text: string; confidence: Confidence } & Partial<StackData>): StackData {
  return {
    source: null, sourceLki: null, ability: null, abilityIndex: null,
    modes: [], x: null, targets: [], division: [], paid: emptyPaid(), castFrom: null,
    bindings: {}, complete: false,
    ...init,
  };
}

export function makeMoveRequest(obj: ObjId, to: ZoneName, cause: MoveCause, over: Partial<MoveRequest> = {}): MoveRequest {
  return {
    obj, to, cause, pos: 'top', controller: null, tapped: false, faceDown: false, counters: {},
    attachTo: null, commanderChoiceMade: false, ...over,
  };
}

/** A task with stage 0 and an empty memo: task({ k: 'endStep' }). */
export function task<K extends TaskKind>(body: Omit<TaskOf<K>, 'stage' | 'memo'> & { k: K }): TaskOf<K> {
  return { stage: 0, memo: {}, ...body } as unknown as TaskOf<K>;
}

/** The next timestamp (CR 613.7). Every object entering a zone and every new effect takes one. */
export function stamp(state: GameState): number {
  const t = state.nextTimestamp;
  state.nextTimestamp += 1;
  return t;
}

// ---------------------------------------------------------------------------------------------
// Accessors
// ---------------------------------------------------------------------------------------------

/** The object, or undefined when the id names nothing (it changed zones or ceased to exist). */
export function findObject(state: GameState, id: ObjId): GameObject | undefined {
  return Object.hasOwn(state.objects, id) ? state.objects[id] : undefined;
}

/** The object; throws when the id names nothing. For ids the caller has just validated. */
export function getObject(state: GameState, id: ObjId): GameObject {
  const obj = findObject(state, id);
  if (!obj) throw new Error('no object ' + id);
  return obj;
}

/** The player; throws when the seat is out of range. */
export function playerOf(state: GameState, seat: Seat): PlayerState {
  const p = state.players[seat];
  if (!p) throw new Error('no seat ' + seat);
  return p;
}

export function isPlayerZone(zone: ZoneName): zone is PlayerZone {
  return zone === 'library' || zone === 'hand' || zone === 'graveyard';
}

/** Where an object is: its zone and, for a per-player zone, whose (always the owner's, CR 400.3). */
export function zoneOf(state: GameState, id: ObjId): { zone: ZoneName; seat: Seat | null } | null {
  const obj = findObject(state, id);
  if (!obj) return null;
  return { zone: obj.zone, seat: isPlayerZone(obj.zone) ? obj.owner : null };
}

/**
 * The live id list of a zone, in zone order: mutate it only inside zones.ts. seat is required
 * for a per-player zone and ignored for a shared one.
 */
export function zoneList(state: GameState, zone: ZoneName, seat?: Seat): ObjId[] {
  if (isPlayerZone(zone)) {
    const list = seat === undefined ? undefined : state.zones[zone][seat];
    if (!list) throw new Error('zone ' + zone + ' needs a seat in range');
    return list;
  }
  if (zone === 'phased') return (state.phased ?? []).map((p) => p.id);
  return state.zones[zone];
}

/** The objects of a zone, in zone order. A per-player zone without a seat gives every player's, by seat. */
export function objectsIn(state: GameState, zone: ZoneName, seat?: Seat): GameObject[] {
  const ids = isPlayerZone(zone) && seat === undefined ? state.zones[zone].flat() : zoneList(state, zone, seat);
  return ids.map((id) => getObject(state, id));
}

/**
 * Objects on the battlefield whose BASE controller is a seat. For "the permanents this player
 * controls now" (CR 110.2) use characteristics.controlledBy, which applies layer 2.
 */
export function permanentsOf(state: GameState, seat: Seat): GameObject[] {
  return objectsIn(state, 'battlefield').filter((o) => o.controller === seat);
}

/** CR 110.1: a card or token on the battlefield. */
export function isPermanent(obj: GameObject): boolean {
  return obj.zone === 'battlefield';
}
export function isOnStack(obj: GameObject): boolean {
  return obj.zone === 'stack';
}
export function isToken(obj: GameObject): boolean {
  return obj.kind === 'token';
}
/** The physical card behind an object, if it has one. */
export function cardOf(state: GameState, obj: GameObject): PhysicalCard | null {
  return obj.card === null ? null : state.cards[obj.card] ?? null;
}
/** CR 903.3; a merged permanent with a commander among its cards is that commander (CR 903.3c). */
export function isCommander(state: GameState, obj: GameObject): boolean {
  return cardOf(state, obj)?.commander === true || (obj.pile ?? []).some((p) => p.card !== null && state.cards[p.card]?.commander === true);
}
/** The top object of the stack, the next to resolve (CR 608.1). */
export function stackTop(state: GameState): GameObject | null {
  const id = state.zones.stack[state.zones.stack.length - 1];
  return id === undefined ? null : getObject(state, id);
}
/** The top card of a library, the next drawn (CR 121.1). */
export function libraryTop(state: GameState, seat: Seat): GameObject | null {
  const lib = zoneList(state, 'library', seat);
  const id = lib[lib.length - 1];
  return id === undefined ? null : getObject(state, id);
}
/** Permanents attached to an object or a player (CR 301.5, 303.4). */
export function attachmentsOf(state: GameState, to: Target): GameObject[] {
  return objectsIn(state, 'battlefield').filter((o) => o.attachedTo !== null && sameTarget(o.attachedTo, to));
}
export function sameTarget(a: Target, b: Target): boolean {
  if ('obj' in a) return 'obj' in b && a.obj === b.obj;
  return 'player' in b && a.player === b.player;
}

/** Still in the game (CR 800.4a). */
export function isPlaying(state: GameState, seat: Seat): boolean {
  return state.players[seat]?.status === 'playing';
}
/** Seats still in the game, in seat order. */
export function livingSeats(state: GameState): Seat[] {
  return state.players.filter((p) => p.status === 'playing').map((p) => p.seat);
}
/** Seats still in the game other than this one, in turn order after it. */
export function opponentsOf(state: GameState, seat: Seat): Seat[] {
  return apnapOrder(state, seat).filter((s) => s !== seat);
}
/** The highest or lowest life total among the players still in the game, or among this one's opponents (CR 119.1). */
export function lifeAmong(state: GameState, you: Seat, q: { opponentsLife: 'highest' | 'lowest'; all?: true; hand?: true }): number {
  const lives = (q.all ? livingSeats(state) : opponentsOf(state, you)).map((s) => (q.hand ? zoneList(state, 'hand', s).length : state.players[s]?.life ?? 0));
  return lives.length === 0 ? 0 : q.opponentsLife === 'highest' ? Math.max(...lives) : Math.min(...lives);
}
/** The next seat in turn order that is still in the game (CR 101.4, 800.4k); from itself if alone. */
export function nextSeat(state: GameState, from: Seat): Seat {
  for (let i = 1; i <= state.seats; i++) {
    const seat = (from + i) % state.seats;
    if (isPlaying(state, seat)) return seat;
  }
  return from;
}
/**
 * Seats still in the game in APNAP order (CR 101.4): the active player first, then turn order.
 * from replaces the active player as the start.
 */
export function apnapOrder(state: GameState, from: Seat = state.turn.active): Seat[] {
  const order: Seat[] = [];
  for (let i = 0; i < state.seats; i++) {
    const seat = (from + i) % state.seats;
    if (isPlaying(state, seat)) order.push(seat);
  }
  return order;
}

/**
 * CR 302.6: true when the controller has NOT controlled the permanent continuously since their
 * most recent turn began. Haste is the caller's business (it needs chars()).
 */
export function isSummoningSick(state: GameState, obj: GameObject): boolean {
  if (obj.controlSinceTurn < 0) return false;
  // The player who controls it now, also by a control-changing effect (heldBy, CR 613.1b).
  return obj.controlSinceTurn >= playerOf(state, obj.heldBy ?? obj.controller).lastTurn;
}

/** What a condition says of where the source is, or since when it is controlled (ir.ts ConditionIR where). The top card of a graveyard is the last of its list (CR 404.2). */
export function whereIs(state: GameState, obj: GameObject | undefined, c: { is: 'battlefield' | 'cameUnder' | 'above'; n?: number; directly?: true }, isCreature: (id: ObjId) => boolean): boolean {
  if (!obj) return false;
  if (c.is === 'battlefield') return obj.zone === 'battlefield';
  if (c.is === 'cameUnder') return obj.zone === 'battlefield' && obj.controlSinceTurn === state.turn.number;
  if (obj.zone !== 'graveyard') return false;
  const pile = objectsIn(state, 'graveyard', obj.owner).map((o) => o.id);
  const above = pile.slice(pile.indexOf(obj.id) + 1);
  return c.directly ? above[0] !== undefined && isCreature(above[0]) : above.filter(isCreature).length >= (c.n ?? 1);
}

/** CR 702.30a: whether the permanent came under its controller's control since the beginning of their last upkeep; asked in their upkeep (turn.ts notes it as the turn begins). */
export const sinceLastUpkeep = (state: GameState, obj: GameObject | undefined): boolean => obj?.echoTurn === state.turn.number;

export function hasKeyword(d: Derived, kw: KeywordId): boolean {
  return d.keywords.includes(kw);
}
export function hasType(d: { types: CardType[] }, type: CardType): boolean {
  return d.types.includes(type);
}
export function hasSupertype(d: { supertypes: Supertype[] }, supertype: Supertype): boolean {
  return d.supertypes.includes(supertype);
}
/** Case-insensitive, since card text and type lines disagree about capitals. */
export function hasSubtype(d: { subtypes: string[]; types?: readonly string[]; keywords?: readonly string[]; everyCreatureType?: boolean }, subtype: string): boolean {
  // (With changeling, every creature type: CR 702.73, creatureTypes.ts.)
  return isOfSubtype(d, subtype);
}
/** Counters of a kind on an object; 0 when none. */
export function countersOn(obj: { counters: Record<string, number> }, kind: string): number {
  return Object.hasOwn(obj.counters, kind) ? obj.counters[kind] ?? 0 : 0;
}

/** The key a "yield to this ability" preference is stored under: the card and ability, not the object. */
export function yieldKey(source: Derived | null, abilityIndex: number | null, text: string): string {
  return (source?.def ?? source?.name ?? '?') + '#' + (abilityIndex ?? text);
}

// ---------------------------------------------------------------------------------------------
// Invariants
// ---------------------------------------------------------------------------------------------

/**
 * Every way the state is malformed, as short English lines; empty when it is sound. It checks
 * structure, not rules: each object in exactly one zone, ids and back-references consistent,
 * stack data and stack order, seats in range, counters sane, plain JSON only. Pass the library
 * to also check that every card's def exists. Tests call it after every action (through
 * testing/scenario expectInvariants); the engine may call it in development.
 */
export function invariants(state: GameState, lib?: CardLibrary): string[] {
  const bad: string[] = [];
  const say = (line: string): void => { bad.push(line); };

  const nonJson = findNonJson(state);
  if (nonJson !== null) {
    say('not plain JSON: ' + nonJson);
    // The walks below assume plain data.
    return bad;
  }

  const seatOk = (s: unknown): s is Seat => typeof s === 'number' && Number.isInteger(s) && s >= 0 && s < state.seats;
  const count = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  const targetOk = (t: Target, what: string): void => {
    if ('obj' in t) {
      if (!Object.hasOwn(state.objects, t.obj)) say(what + ' names missing object ' + t.obj);
    } else if (!seatOk(t.player)) say(what + ' names seat ' + t.player + ' out of range');
  };

  // Swarms (swarm.ts).
  for (const o of Object.values(state.objects)) {
    if (o.many !== undefined && (!Number.isInteger(o.many) || o.many < 2 || (o.zone === 'stack' ? o.stack?.kind !== 'triggered' : o.kind !== 'token' || (o.zone !== 'battlefield' && o.zone !== 'phased')))) say('object ' + o.id + ' in ' + o.zone + ' stands for ' + o.many);
  }

  // Players.
  if (!Number.isInteger(state.seats) || state.seats < 2 || state.seats > MAX_SEATS) say('seats is ' + state.seats + ', not 2..' + MAX_SEATS);
  if (state.players.length !== state.seats) say('players has ' + state.players.length + ' entries for ' + state.seats + ' seats');
  state.players.forEach((p, i) => {
    if (p.seat !== i) say('players[' + i + '].seat is ' + p.seat);
    if (!Number.isInteger(p.life)) say('seat ' + i + ' life is not a whole number');
    if (!count(p.poison) || !count(p.landsPlayed) || !count(p.landDrops) || !count(p.mulligans) || !count(p.lastTurn)) {
      say('seat ' + i + ' has a negative or fractional count');
    }
    if ((p.status === 'playing') !== (p.lossReason === null)) say('seat ' + i + ' status ' + p.status + ' disagrees with lossReason');
    for (const [key, n] of Object.entries(p.commanderDamage)) {
      if (!Object.hasOwn(state.cards, key)) say('seat ' + i + ' has commander damage from unknown card ' + key);
      if (!count(n)) say('seat ' + i + ' commander damage from ' + key + ' is ' + n);
    }
    for (const [kind, n] of Object.entries(p.counters)) {
      if (!count(n) || n === 0) say('seat ' + i + ' has ' + n + ' ' + kind + ' counters');
    }
  });

  // Zones: shape, then each object in exactly one zone.
  for (const zone of PLAYER_ZONES) {
    if (state.zones[zone].length !== state.seats) say('zones.' + zone + ' has ' + state.zones[zone].length + ' lists for ' + state.seats + ' seats');
  }
  const seen = new Map<ObjId, string>();
  const visit = (id: ObjId, zone: ZoneName, seat: Seat | null): void => {
    const where = seat === null ? zone : zone + '[' + seat + ']';
    const before = seen.get(id);
    if (before !== undefined) {
      say('object ' + id + ' is in two places: ' + before + ' and ' + where);
      return;
    }
    seen.set(id, where);
    const obj = findObject(state, id);
    if (!obj) {
      say(where + ' lists missing object ' + id);
      return;
    }
    if (obj.zone !== zone) say('object ' + id + ' is listed in ' + where + ' but says zone ' + obj.zone);
    if (seat !== null && obj.owner !== seat) say('object ' + id + ' owned by seat ' + obj.owner + ' is in ' + where);
  };
  for (const zone of PLAYER_ZONES) state.zones[zone].forEach((list, seat) => list.forEach((id) => visit(id, zone, seat)));
  for (const zone of SHARED_ZONES) state.zones[zone].forEach((id) => visit(id, zone, null));
  for (const p of state.phased ?? []) {
    visit(p.id, 'phased', null);
    if (!seatOk(p.seat)) say('phased-out object ' + p.id + ' was controlled by seat ' + p.seat + ', out of range');
  }

  // Objects.
  for (const [id, obj] of Object.entries(state.objects)) {
    if (obj.id !== id) say('objects[' + id + '].id is ' + obj.id);
    if (!seen.has(id)) say('object ' + id + ' is in no zone');
    if (!seatOk(obj.owner)) say('object ' + id + ' owner ' + obj.owner + ' is out of range');
    if (!seatOk(obj.controller)) say('object ' + id + ' controller ' + obj.controller + ' is out of range');
    if (obj.zone !== 'battlefield' && obj.zone !== 'phased' && obj.zone !== 'stack' && obj.controller !== obj.owner) {
      say('object ' + id + ' in ' + obj.zone + ' has a controller other than its owner');
    }
    if ((obj.kind === 'card') !== (obj.card !== null)) say('object ' + id + ' of kind ' + obj.kind + ' has card ' + obj.card);
    if ((obj.kind === 'token') !== (obj.tokenDef !== null)) say('object ' + id + ' of kind ' + obj.kind + (obj.tokenDef ? ' has' : ' lacks') + ' a tokenDef');
    if ((obj.kind === 'ability' || obj.kind === 'spellCopy') && obj.zone !== 'stack') say(obj.kind + ' ' + id + ' is in ' + obj.zone + ', not on the stack');
    if (obj.kind === 'emblem' && obj.zone !== 'command') say('emblem ' + id + ' is in ' + obj.zone);
    if (obj.card !== null) {
      const card = Object.hasOwn(state.cards, obj.card) ? state.cards[obj.card] : undefined;
      if (!card) say('object ' + id + ' names missing card ' + obj.card);
      else {
        if (card.obj !== id) say('card ' + obj.card + ' points at ' + card.obj + ', but object ' + id + ' represents it');
        if (card.owner !== obj.owner) say('object ' + id + ' and its card ' + obj.card + ' disagree about the owner');
      }
    }
    for (const part of obj.pile ?? []) {
      if ((part.kind === 'card') !== (part.card !== null) || (part.kind === 'token') !== (part.tokenDef !== null)) say('object ' + id + ' has a part of kind ' + part.kind + ' that is none');
      const under = part.card === null ? undefined : state.cards[part.card];
      if (part.card !== null && under?.obj !== id) say('card ' + part.card + ' lies under object ' + id + ', but points at ' + under?.obj);
      if (under && under.owner !== obj.owner) say('object ' + id + ' and the card ' + part.card + ' under it disagree about the owner');
      if (obj.zone !== 'battlefield' && obj.zone !== 'phased') say('object ' + id + ' in ' + obj.zone + ' has something under it');
    }
    if ((obj.zone === 'stack') !== (obj.stack !== null)) say('object ' + id + ' in ' + obj.zone + (obj.stack ? ' has' : ' lacks') + ' stack data');
    if (obj.status.phasedOut !== (obj.zone === 'phased')) say('object ' + id + ' in ' + obj.zone + ' has phasedOut ' + obj.status.phasedOut);
    if (obj.zone !== 'battlefield' && obj.zone !== 'phased') {
      if (obj.status.tapped) say('object ' + id + ' is tapped in ' + obj.zone);
      if (obj.damage !== 0) say('object ' + id + ' has damage in ' + obj.zone);
      if (obj.attachedTo !== null) say('object ' + id + ' is attached in ' + obj.zone);
    }
    if (!count(obj.damage)) say('object ' + id + ' damage is ' + obj.damage);
    for (const [kind, n] of Object.entries(obj.counters)) {
      if (!count(n) || n === 0) say('object ' + id + ' has ' + n + ' ' + kind + ' counters');
    }
    // What is phased out may have been attached to something that has left since; it is settled as it phases in (CR 702.26i).
    if (obj.attachedTo !== null && obj.zone !== 'phased') {
      targetOk(obj.attachedTo, 'object ' + id + ' attachedTo');
      if ('obj' in obj.attachedTo) {
        if (obj.attachedTo.obj === id) say('object ' + id + ' is attached to itself');
        // An Aura may sit on a card in a graveyard ("enchant creature card in a graveyard", CR 303.4a).
        else if (findObject(state, obj.attachedTo.obj)?.zone !== obj.zone && !(obj.onGraveyard && findObject(state, obj.attachedTo.obj)?.zone === 'graveyard')) say('object ' + id + ' is attached to something off the battlefield');
      }
    }
    if (obj.revealedTo !== 'all' && !obj.revealedTo.every(seatOk)) say('object ' + id + ' is revealed to a seat out of range');
    if (!(obj.timestamp < state.nextTimestamp)) say('object ' + id + ' timestamp ' + obj.timestamp + ' is not below nextTimestamp');
    if (obj.stack) {
      obj.stack.targets.flat().forEach((t) => {
        if ('player' in t && !seatOk(t.player)) say('stack object ' + id + ' targets seat ' + t.player + ' out of range');
      });
      if (obj.stack.kind === 'spell' && obj.kind !== 'card' && obj.kind !== 'spellCopy') say('stack object ' + id + ' is a spell of kind ' + obj.kind);
      if (obj.stack.kind !== 'spell' && obj.kind !== 'ability') say('stack object ' + id + ' is a ' + obj.stack.kind + ' item of kind ' + obj.kind);
    }
  }

  // Stack order: objects put on the stack later are nearer the top and have later timestamps.
  let last = -Infinity;
  for (const id of state.zones.stack) {
    const obj = findObject(state, id);
    if (!obj) continue;
    if (obj.timestamp <= last) say('stack is out of order at ' + id + ': timestamps must rise from bottom to top');
    last = obj.timestamp;
  }

  // Cards.
  for (const [key, card] of Object.entries(state.cards)) {
    if (card.key !== key) say('cards[' + key + '].key is ' + card.key);
    if (!seatOk(card.owner)) say('card ' + key + ' owner ' + card.owner + ' is out of range');
    if (!count(card.castsFromCommand)) say('card ' + key + ' castsFromCommand is ' + card.castsFromCommand);
    const by = card.obj === null ? undefined : findObject(state, card.obj);
    if (card.obj !== null && by?.card !== key && !by?.pile?.some((p) => p.card === key)) say('card ' + key + ' points at ' + card.obj + ', which does not represent it');
    if (lib && !Object.hasOwn(lib.defs, card.def)) say('card ' + key + ' has unknown def ' + card.def);
  }

  // Turn.
  const turn = state.turn;
  if (!seatOk(turn.active)) say('turn.active ' + turn.active + ' is out of range');
  if (!seatOk(turn.startingPlayer)) say('turn.startingPlayer ' + turn.startingPlayer + ' is out of range');
  if (turn.priority !== null && !seatOk(turn.priority)) say('turn.priority ' + turn.priority + ' is out of range');
  if (turn.priority !== null && seatOk(turn.priority) && !isPlaying(state, turn.priority)) say('turn.priority is with seat ' + turn.priority + ', who is out of the game');
  if (!STEPS.includes(turn.step)) say('turn.step is ' + turn.step);
  if (!count(turn.number)) say('turn.number is ' + turn.number);
  if (!turn.passes.every(seatOk) || new Set(turn.passes).size !== turn.passes.length) say('turn.passes has a seat out of range or twice');
  if (!turn.extraTurns.every(seatOk)) say('turn.extraTurns has a seat out of range');
  if (turn.extraTurnRiders && turn.extraTurnRiders.length !== turn.extraTurns.length) say('turn.extraTurnRiders is not as long as turn.extraTurns');
  if (turn.extra && !seatOk(turn.extra.after)) say('turn.extra.after is out of range');
  if (turn.skips && !turn.skips.every((s) => seatOk(s.seat))) say('turn.skips has a seat out of range');
  if (turn.extraPhase && !STEPS.includes(turn.extraPhase.resume)) say('turn.extraPhase.resume is ' + turn.extraPhase.resume);
  if (turn.combat) {
    const ids = [...turn.combat.attackers.map((a) => a.id), ...turn.combat.blockers.map((b) => b.id)];
    if (new Set(ids).size !== ids.length) say('combat lists a creature twice');
    for (const id of ids) {
      if (findObject(state, id)?.zone !== 'battlefield') say('combat lists ' + id + ', which is not on the battlefield');
    }
    const attacking = new Set(turn.combat.attackers.map((a) => a.id));
    const blocking = new Set(turn.combat.blockers.map((b) => b.id));
    for (const a of turn.combat.attackers) {
      if (a.target !== null) targetOk(a.target, 'attacker ' + a.id + ' target');
      if (!seatOk(a.defender)) say('attacker ' + a.id + ' has defender ' + a.defender + ' out of range');
      for (const b of a.blockedBy) if (!blocking.has(b)) say('attacker ' + a.id + ' is blocked by ' + b + ', which is not a blocker');
    }
    for (const b of turn.combat.blockers) {
      for (const a of b.blocking) if (!attacking.has(a)) say('blocker ' + b.id + ' blocks ' + a + ', which is not attacking');
    }
  }

  // Effects, triggers, prompts, events.
  const ids = new Set<string>();
  const unique = (id: string, what: string): void => {
    if (ids.has(what + id)) say('two ' + what + 's share the id ' + id);
    ids.add(what + id);
  };
  for (const e of state.effects) {
    unique(e.id, 'effect');
    if (!seatOk(e.controller)) say('effect ' + e.id + ' controller is out of range');
    if (!(e.timestamp < state.nextTimestamp)) say('effect ' + e.id + ' timestamp is not below nextTimestamp');
  }
  for (const r of state.replacements) {
    unique(r.id, 'replacement');
    if (!seatOk(r.controller)) say('replacement ' + r.id + ' controller is out of range');
  }
  for (const d of state.delayed) {
    unique(d.id, 'delayed trigger');
    if (!seatOk(d.controller)) say('delayed trigger ' + d.id + ' controller is out of range');
  }
  for (const t of state.pendingTriggers) {
    unique(t.id, 'pending trigger');
    if (!seatOk(t.controller)) say('pending trigger ' + t.id + ' controller is out of range');
  }
  if (state.pending) {
    const group = state.pending;
    if (group.prompts.length === 0) say('pending has no prompts');
    if (group.answers.length !== group.prompts.length) say('pending has ' + group.answers.length + ' answers for ' + group.prompts.length + ' prompts');
    if (state.agenda.length === 0) say('pending prompts have no task on the agenda to take the answers');
    for (const p of group.prompts) {
      unique(p.id, 'prompt');
      if (!seatOk(p.seat)) say('prompt ' + p.id + ' is for seat ' + p.seat + ' out of range');
    }
  }
  let seq = -1;
  for (const ev of state.events) {
    if (ev.seq <= seq) say('events are out of order at seq ' + ev.seq);
    seq = ev.seq;
    if (ev.vis !== 'public' && !ev.vis.every(seatOk)) say('event ' + ev.seq + ' is visible to a seat out of range');
  }
  if (seq >= state.eventSeq) say('eventSeq ' + state.eventSeq + ' is not above the last event ' + seq);
  if (state.triggerCursor > state.eventSeq || !count(state.triggerCursor)) say('triggerCursor ' + state.triggerCursor + ' is beyond eventSeq ' + state.eventSeq);

  // Game.
  // A cast in progress goes together with its sub-steps on the agenda and its object on the stack,
  // not yet cast (CR 601.2, 602.2): one without the other is a cast nobody can finish or cancel.
  // (A 'pay' task counts as queued work of the cast, but is not held to the converse: it is the
  // costs module's, which runs it for a stack object without asking who is casting.)
  const castTasks = new Set<ObjId>();
  const castSteps = new Set<ObjId>();
  for (const t of state.agenda) {
    const of = castTaskOf(t);
    if (of === null) continue;
    castTasks.add(of);
    if (t.k !== 'pay') castSteps.add(of);
  }
  if (state.casting) {
    const cast = state.casting;
    if (cast.checkpoint.casting !== null) say('casting.checkpoint is nested');
    if (!seatOk(cast.seat)) say('casting.seat is out of range');
    const obj = findObject(state, cast.obj);
    if (!obj || obj.zone !== 'stack' || !obj.stack) say('casting names ' + cast.obj + ', which is not on the stack');
    else if (obj.stack.complete) say('casting names ' + cast.obj + ', which has already been cast');
    if (!castTasks.has(cast.obj)) say('casting names ' + cast.obj + ', but none of its sub-steps is queued');
  }
  for (const id of castSteps) {
    if (state.casting?.obj !== id) say('a casting sub-step is queued for ' + id + ', which is not being cast');
  }
  if ((state.stage === 'over') !== (state.result !== null)) say('stage ' + state.stage + ' disagrees with result');
  if (state.result && !state.result.winners.every(seatOk)) say('result names a seat out of range');
  if (!count(state.v)) say('v is ' + state.v);

  return bad;
}

/** Half of an amount, or a third, rounded as the card says (CR 107.1a). */
export const partOf = (q: { up?: true; parts?: number }, n: number): number => (q.up ? Math.ceil(n / (q.parts ?? 2)) : Math.floor(n / (q.parts ?? 2)));

/** Whether a card in a graveyard or in exile came to be there this turn, in this way: from a library however ('library'), from anywhere but the battlefield ('elsewhere'), or however at all ('anywhere', 'thisTurn'). By the id it has there (CR 400.7). */
export function cameThisTurn(state: GameState, id: ObjId, way: 'milled' | 'surveilled' | 'library' | 'elsewhere' | 'anywhere' | 'thisTurn'): boolean {
  const how = readTurnLog(state)?.cameBy?.[id];
  if (how === undefined) return false;
  switch (way) {
    case 'milled': return how === 'mill';
    case 'surveilled': return how === 'surveil';
    case 'library': return how === 'mill' || how === 'surveil' || how === 'library';
    case 'elsewhere': return how !== 'battlefield';
    default: return true;
  }
}
