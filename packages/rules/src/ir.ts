// The ability IR: what the engine understands a card's rules text to say (CR 113).
//
// Stage 1 gets IR only as data (CardDef "extra" abilities and test builders); the text compiler
// that produces it from card text is Stage 2. IR is plain JSON and is never mutated after it is
// built, so unlike state types it uses optional fields: an absent field means "not said".
//
// Confidence travels with every ability: the engine only acts by itself on what it understood
// (docs/RULES-ENGINE.md sections 2.6 and 3.1).
import type { Color, CostSymbol, ManaChoice } from '@proxytable/shared';
import type { DefKey } from './library.js';
import type { CardType, Layer, Modification, Step, Supertype, ZoneName } from './state.js';

/** A triggered ability's limit of several times a turn, or of a number for each opponent (CR 603.2h). */
export interface TriggerLimitIR { perTurn: number; perOpponent?: true }

/** understood: resolves by itself. partial: the controller confirms the reading first. none: by hand. */
export type Confidence = 'understood' | 'partial' | 'none';

/** The lower of two confidences; an ability is as trustworthy as its least understood node. */
export function minConfidence(a: Confidence, b: Confidence): Confidence {
  if (a === 'none' || b === 'none') return 'none';
  return a === 'partial' || b === 'partial' ? 'partial' : 'understood';
}

/** What the compiler made of one card. */
export interface CompiledCard { def: DefKey; compilerVersion: number; faces: CompiledFace[]; notes: string[] }
export interface CompiledFace { abilities: AbilityIR[]; summary: Confidence }

/** Where in the card text an ability was read from; text is the original wording, for display. */
export interface Span { line: number; from: number; to: number; text: string }

// ---------------------------------------------------------------------------------------------
// Keywords (CR 702), by the stage that implements them (docs section 3.4)
// ---------------------------------------------------------------------------------------------

/** Supplied as data in Stage 1; enforced by combat.ts, sba.ts and casting.ts. */
export const STAGE1_KEYWORDS = [
  'flying', 'reach', 'haste', 'vigilance', 'firstStrike', 'doubleStrike', 'deathtouch', 'lifelink',
  'trample', 'menace', 'defender', 'indestructible',
] as const;
/** Stage 4. ward takes cost; protection takes filter; equip and crew take cost or n; partnerWith takes arg. */
export const STAGE4_KEYWORDS = [
  'hexproof', 'shroud', 'ward', 'protection', 'flash', 'equip', 'enchant', 'partner', 'partnerWith',
  'prowess', 'undying', 'persist', 'crew', 'cascade',
  // Added with the executors: toxic takes n; cycling and flashback take a cost.
  'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'infect', 'wither', 'toxic', 'cycling', 'flashback', 'overload', 'cleave', 'multikicker', 'buyback', 'devoid', 'exalted',
  // CR 702.73: every creature type, wherever the object is (creatureTypes.ts).
  'changeling',
] as const;
/**
 * Keywords the engine carries out through keywordAbilities.ts (the abilities they stand for),
 * keywordEnters.ts (riot's choice, vanishing's counters) and kicker.ts. rampage, renown and
 * vanishing take n (vanishing may have none, CR 702.63b); kicker takes a cost.
 */
export const MORE_KEYWORDS = [
  // A planeswalker that enters with less loyalty when its Phyrexian mana was paid with life (CR 702.150, zones.ts).
  'compleated',
  'riot', 'melee', 'rampage', 'renown', 'vanishing', 'kicker',
  // Alternative costs with a condition (castWays.ts): both take a cost.
  'spectacle', 'escape',
  // An alternative cost that gives haste and returns the permanent at the next end step (dash.ts, CR 702.109): takes a cost.
  'dash', 'warp',
  // A cast trigger that copies the spell (copyKeywords.ts, CR 702.40); cascade (CR 702.85) is carried out the same way.
  'storm',
  // The city's blessing (blessing.ts, CR 702.131).
  'ascend',
  // Suspend N—cost (suspend.ts): n and a cost; neither on a card that was given suspend in exile (CR 702.62).
  'suspend',
  // The group's own keyword (keywordAbilities.ts).
  'syphon',
  // Token copies attacking each other opponent (effects/myriad.ts, CR 702.116).
  'myriad',
  // Mobilize N (keywordAbilities.ts, CR 702.181) and hideaway N (effects/hideaway.ts, CR 702.75): both take n.
  'mobilize', 'hideaway', 'firebending',
  // Mentor (CR 702.134), evolve (CR 702.100) and fabricate (CR 702.123) through keywordAbilities.ts; landwalk (CR 702.14) in rules.ts.
  'mentor', 'evolve', 'fabricate', 'soulbond', 'station',
  // A cost paid any number of times: squad copies the permanent (CR 702.157), replicate the spell (CR 702.56). Both take a cost.
  'squad', 'replicate',
  // Creatures tapped to help pay (convoke.ts, CR 702.51).
  'convoke',
  // A card promised to an opponent as the spell is cast (kicker.ts, CR 702.174).
  'gift',
  // A Saga entered at a chosen chapter (keywordEnters.ts, CR 702.155).
  'readAhead', 'forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk'] as const;
export const KEYWORD_IDS: readonly KeywordId[] = [...STAGE1_KEYWORDS, ...STAGE4_KEYWORDS, ...MORE_KEYWORDS];
export type Stage1Keyword = (typeof STAGE1_KEYWORDS)[number];
export type Stage4Keyword = (typeof STAGE4_KEYWORDS)[number];
export type KeywordId = Stage1Keyword | Stage4Keyword | (typeof MORE_KEYWORDS)[number];

// ---------------------------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------------------------

/**
 * One ability of a card face (CR 113.3). conf is the confidence of the whole ability; why says,
 * for a person, what was not understood.
 */
export type AbilityIR = { conf: Confidence; span: Span; why?: string;
  /**
   * An anchor word's ability ("• Dawn — ..." under "As ~ enters, choose Dawn or Dusk."): the
   * permanent has it only while this is the word that was chosen for it (CR 614.12b, 607.2d; chosen.ts).
   */
  onlyIfWord?: string } & (
  /** A keyword ability (CR 702): "Flying", "Ward {2}" (cost), "Equip {3}" (cost), "Crew 2" (n), "Protection from red" (filter), "Partner with X" (arg). */
  | { kind: 'keyword'; kw: KeywordId; n?: number; /** "Firebending X, where X is ...": the number, worked out as the ability resolves. */ x?: Quantity; cost?: CostIR; filter?: ObjectFilter; arg?: string; /** Protection: "this effect doesn't remove" the object that gives it (CR 702.16n). */ sparesSource?: true }
  /** The body of an instant or sorcery (CR 113.3a). */
  /** way: what the spell does when cast for that alternative cost, with its text changed (overload, cleave; CR 702.96, 702.148). */
  | { kind: 'spell'; effect: EffectIR; way?: 'overload' | 'cleave' }
  /**
   * "Cost: Effect" (CR 113.3b, 602). mana: a mana ability (CR 605.1a), resolved without the
   * stack. loyalty: the loyalty cost of a planeswalker ability (CR 606), which is also sorcery
   * timing and once per turn. zone: where it can be activated from; the battlefield when absent.
   */
  | { kind: 'activated'; cost: CostIR; effect: EffectIR; mana: boolean; loyalty?: number;
      /** A loyalty cost of X counters, "-X:" or "+X:" (CR 606.4, 107.3); loyalty is then 0 and X is announced. */
      loyaltyX?: '+' | '-';
      /** "This ability costs {N} less to activate for each ..." or "... if ..." (CR 602.2b, 601.2f): n generic less, per each, while cond holds. */
      less?: { n: number; per?: Quantity; cond?: ConditionIR };
      timing: 'instant' | 'sorcery'; limit?: 'oncePerTurn'; zone?: ZoneName;
      /** "X can't be 0". */
      xMin?: number;
      /** "Exhaust — ...": activated only once for as long as it is that object (CR 702.177a). */
      exhaust?: true;
      /** "Activate only if ..." (CR 602.5): the ability cannot be activated while this does not hold. */
      cond?: ConditionIR;
      /** "Activate only during combat", "only during the declare blockers step" (CR 602.5b): the steps it can be activated in. */
      during?: Step[];
      /** "Activate only twice each turn" (CR 602.5b): how many times each turn; once is limit. */
      perTurn?: number;
      /** "Any player may activate this ability", "any opponent may ..." (CR 602.2, 113.8): who besides, or instead of, the source's controller. The player who activates it controls it on the stack. */
      who?: 'anyOpponent' | 'anyPlayer';
      /**
       * Not an activated ability by the rules but a special action written like one (CR 116.2f): once
       * its cost is paid it is carried out at once, without the stack. suspend: exile the card from
       * its owner's hand with n time counters, any time they could cast it (CR 702.62a; suspend.ts).
       */
      special?: { k: 'suspend'; n: number }
      /** Turning a cloaked creature card face up for its mana cost, any time its controller has priority (CR 701.58b, 116.2b; cloak.ts). */
        | { k: 'turnUp' }
        /** Unlocking a Room's locked door for its mana cost, as a sorcery (CR 709.5e). */
        | { k: 'unlock'; door: 0 | 1 } }
  /**
   * "When / Whenever / At" (CR 113.3c, 603). ifCond is an intervening "if" (CR 603.4). limit:
   * "This ability triggers only once each turn" (CR 603.2h).
   */
  | { kind: 'triggered'; when: TriggerIR; ifCond?: ConditionIR; optional: boolean; effect: EffectIR;
      /**
       * 'oncePerTurn', or a number of times each turn ("triggers only twice each turn"); perOpponent:
       * that many times for each opponent the event is about ("For each opponent, this ability
       * triggers only once each turn"), CR 603.2h. Counted in the turn's log (TurnLog.counts).
       */
      limit?: 'oncePerTurn' | TriggerLimitIR;
      /** Where it triggers from, like an activated ability's zone (CR 113.6): the battlefield when absent; 'graveyard' for "return ~ from your graveyard" on an event that is not about the card itself; 'command' for a commander's ability that works from the command zone (CR 903). */
      zone?: ZoneName;
      /** The zones it works in besides zone: "if ~ is in the command zone or on the battlefield" is zone 'command' with alsoIn ['battlefield'] (worksIn); being an intervening "if", it is looked at again as the ability resolves (stack.ts, CR 603.4). */
      alsoIn?: ZoneName[];
      /** With limit: the event uses the turn's one time up even when the intervening "if" fails ("your second main phase"). */
      spentByEvent?: true }
  /**
   * A static ability (CR 113.3d, 604). zone: where it works; the battlefield when absent. alsoIn: the
   * zones it works in besides ("As long as ~ is in the command zone or on the battlefield": zone
   * 'command', alsoIn ['battlefield']; CR 113.6).
   */
  | { kind: 'static'; mods: StaticIR[]; cond?: ConditionIR; zone?: ZoneName; alsoIn?: ZoneName[] }
  /** A static ability that makes a replacement effect: enters tapped, with counters, "instead" (CR 614). */
  | { kind: 'replacement'; rep: ReplacementIR }
  /** A deck-building rule the card carries (CR 903.3, 702.124, 100.2a). */
  // (chooseBackground: CR 702.124k, about which cards may be commanders together; nothing during play.)
  | { kind: 'deckRule'; rule: 'partner' | 'partnerWith' | 'anyNumber' | 'canBeCommander' | 'chooseBackground'; arg?: string }
  /** Text the engine could not read; conf is always 'none'. */
  | { kind: 'unread'; text: string }
);
export type AbilityKind = AbilityIR['kind'];

/** Whether an ability that says where it works (zone, alsoIn) works in this zone (CR 113.6); the battlefield when it says nothing. */
export function worksIn(a: { zone?: ZoneName; alsoIn?: ZoneName[] }, zone: ZoneName): boolean {
  return (a.zone ?? 'battlefield') === zone || (a.alsoIn !== undefined && a.alsoIn.includes(zone));
}
export type AbilityOf<K extends AbilityKind> = Extract<AbilityIR, { kind: K }>;

// ---------------------------------------------------------------------------------------------
// Costs (CR 118)
// ---------------------------------------------------------------------------------------------

/**
 * A cost. mana uses the shared CostSymbol list ({X} included, CR 107.3); tap and untap are the
 * {T} and {Q} symbols (CR 107.5, 107.6); parts are everything else, paid in any order (CR 601.2h).
 */
export interface CostIR {
  mana?: CostSymbol[]; tap?: true; untap?: true; parts: CostPart[];
  /**
   * The part of mana that is a waterbend cost (CR 701.67): for each generic mana of it, an untapped
   * artifact or creature may be tapped instead. Once some have been tapped, what is left of it.
   */
  waterbend?: CostSymbol[];
}
export type CostPart =
  | { k: 'sacrifice' | 'discard' | 'exile' | 'returnToHand' | 'tapOther' | 'untapOther'; what: Selection; n: Quantity;
      /** "Exile this card from your graveyard": the zone the object paying is in, when not the usual one. */
      from?: 'graveyard';
      /** On the discard of the card itself: it is cycling (CR 702.29a). */
      cycling?: true;
      /**
       * On tapOther only, crew (CR 702.122a): any number of the untapped permanents that fit, with
       * total power this much or more; n is then not used (crew.ts).
       */
      totalPower?: number }
  | { k: 'life'; n: Quantity }
  | { k: 'removeCounters'; kind: string; n: Quantity }
  /** "Remove three counters from among ... you control": of any kinds, from any of the payer's permanents that fit (CR 118.3, 122.1). */
  | { k: 'countersFrom'; filter: ObjectFilter; n: Quantity }
  /** "Mill a card" (CR 701.13): from the top of the payer's own library. */
  | { k: 'mill'; n: Quantity }
  /** A cost the compiler could not read: the ability is at best 'partial' and is paid by hand. */
  | { k: 'unread'; text: string };
/** What a cost part is paid with: this very object, or the payer's choice among matching objects. */
export type Selection = { t: 'self' } | { t: 'choose'; filter: ObjectFilter };

/** The cost with nothing in it (CR 118.5 is a cost of {0}, which is mana: []; this is "no cost"). */
export const NO_COST: CostIR = { parts: [] };

// ---------------------------------------------------------------------------------------------
// Effects (CR 608.2, 610, 701)
// ---------------------------------------------------------------------------------------------

/** The instructions of a spell or ability, carried out in order (CR 608.2c). */
export interface EffectIR { steps: StepIR[] }

export type StepIR =
  | { op: 'damage'; n: Quantity; to: Ref; from?: Ref;                                   // CR 120
      /** "This damage can't be prevented" (CR 615.12): prevention effects and protection do not stop it. */
      unpreventable?: true;
      /**
       * "n damage divided as you choose among ...": n is the whole amount and to is one target
       * requirement; how it is split is announced with the targets (CR 601.2d, StackData.division),
       * each target getting at least 1.
       */
      divide?: true;
      /**
       * On the first of the two instructions one sentence becomes when its source is "it" ("it deals 1
       * damage to each creature and each opponent"): what it damages does not become "it", so the
       * second has the same source (CR 120.1). Means nothing with any other source.
       */
      keepIt?: true;
      /**
       * "to another creature chosen at random": of what to describes, the generator picks one for
       * each source, never the source itself; the damage is dealt all at once (CR 120.1).
       */
      random?: true }
  | { op: 'destroy' | 'exile' | 'tap' | 'untap' | 'sacrifice' | 'returnToHand' | 'regenerate'; /** sacrifice: by whoever controls it (CR 701.21a). */ byController?: true; what: Ref;
      /** On destroy only: "it can't be regenerated" (CR 701.19c). */
      noRegenerate?: true;
      /** On destroy only: the "other" of "destroy all other creatures" is what an earlier instruction did not make. */
      spareThem?: true;
      /** On destroy only: "and all other permanents with the same name as that permanent" (CR 201.2). */
      andSameName?: true;
      /** On exile only: "that player exiles that card, then draws a card": the draw of the player, only if a card went (CR 608.2c). */
      thenDraw?: PlayerRef;
      /** On tap only, "tap or untap target permanent": the controller chooses which as the effect resolves (CR 608.2d, 701.26). */
      orUntap?: true;
      /**
       * On exile only (linked.ts, effects/linked.ts). until: "until ~ leaves the battlefield", "for as
       * long as ~ remains on the battlefield" (CR 610.3): the cards come back at once when the source
       * leaves, and nothing is exiled when it has already left. linked: another ability of the same
       * card speaks of what this one exiled ("the exiled card", "exiled with ~", CR 607.2a), so the
       * source remembers it. faceDown: "exile ... face down" (CR 406.3).
       */
      until?: 'sourceLeaves'; linked?: true; faceDown?: true;
      /** On exile only, airbend: while a card stays exiled its owner may cast it for this cost rather than its mana cost (CR 118.9, 701.65a). */
      castFor?: CostSymbol[];   // CR 701
      /** With until: the permanent waited for when it is not the source ("until target enchantment you control leaves the battlefield"). */
      holder?: Ref }
  /** The source remembers what what names as "the chosen creature" for its other abilities (CR 607.2d); nothing else happens. */
  | { op: 'link'; what: Ref; as: 'chosen' }
  /** CR 701.6. unless: "unless its controller pays ..." (CR 118.12): that player may pay to stop it. */
  /** to: "if that spell is countered this way, exile it instead" or put it on top of its owner's library (CR 701.6a). */
  /** ifTopMatches: only if the card then revealed from the top of your library has its mana value. */
  | { op: 'counter'; what: Ref; unless?: CostIR; to?: 'exile' | 'library'; ifTopMatches?: true }
  /**
   * whoRef, on every instruction with a who: the player as a reference when a word of PlayerRef
   * is not enough ("target opponent" is a target with its requirement; who then says 'targetPlayer'
   * or 'targetOpponent' for the reader).
   */
  | { op: 'draw' | 'discard' | 'mill' | 'scry' | 'surveil'; who: PlayerRef; whoRef?: Ref; n: Quantity;
      /** On draw only: "draws up to two cards": the drawer says how many (CR 608.2d). */
      upTo?: true;
      /** On mill only: "exile the top card of your library". Exiled, not milled (CR 701.13 is for the graveyard). */
      to?: 'exile';
      /** For discard: "unless they control a Plains": a player who controls such a permanent discards nothing (CR 608.2c). */
      unlessControls?: ObjectFilter;
      /** On discard only, "discard a black card": only cards that fit may be discarded (CR 701.9). */
      filter?: ObjectFilter;
      /** On discard only, "discards a card at random" (CR 701.9b): the game's generator picks, nobody chooses. */
      random?: true;
      /** On discard only, "that player discards that card": these cards, chosen before (n is not used). */
      what?: Ref }
  | { op: 'gainLife' | 'loseLife'; who: PlayerRef; whoRef?: Ref; n: Quantity;
      /** "equal to the number of creatures attacking them": n for each creature attacking that player. */
      perAttacker?: true }            // CR 119
  /** "Each opponent sacrifices a creature": the player chooses what (CR 701.21). */
  | { op: 'playerSacrifices'; who: PlayerRef; whoRef?: Ref; filter: ObjectFilter; n: Quantity;
      /** "sacrifices all creatures they control": every one that fits, whatever n says; nothing is chosen. */
      all?: true;
      /** Only those with the greatest power among the ones that fit ("with the greatest power among creatures they control"). */
      greatest?: 'power' | 'manaValue';
      /** "Each player who can't discards a card": this many, by those with nothing that fits. */
      elseDiscard?: number }
  /** "Double the number of +1/+1 counters on it"; no kind: of every kind (CR 701.10e). */
  | { op: 'doubleCounters'; on: Ref; kind?: string }
  /**
   * A payment inside an effect (CR 118.12). The player may pay cost: if they do, then is carried
   * out, otherwise otherwise is ("you may pay {2}. If you do, ..."; "... unless that player pays {1}").
   */
  | { op: 'pay'; /** "for each age counter on it": the cost so many times over (CR 702.24a). */ per?: Quantity; who: PlayerRef; whoRef?: Ref; cost: CostIR; then?: EffectIR; otherwise?: EffectIR;
      /** What the {X} of cost stands for, worked out as the payment is offered ("pay {X}, where X is ...", CR 107.3c). */
      x?: Quantity;
      /** "unless all players pay a combined cost of {5}": the players of who pay it between them, each what they offer in turn order (CR 101.4). */
      together?: true;
      /**
       * "Each opponent may pay {2}. For each opponent who doesn't, ...": every player of who decides, in
       * turn order and before anything happens (CR 101.4); then is carried out once for each who paid
       * and otherwise once for each who did not, "that player" being that one. A cost of nothing is a
       * plain choice ("each opponent may have you draw a card").
       */
      each?: true }
  /**
   * Look at (reveal: show everyone) the top n cards of a library; put up to take of them (matching
   * filter, when given) into to, and the rest on the bottom, on top or into the graveyard (CR 701.20).
   */
  | { op: 'dig'; who: PlayerRef; n: Quantity; take: Quantity; filter?: ObjectFilter; to: 'hand' | 'battlefield'; rest: 'bottom' | 'top' | 'graveyard'; reveal?: true;
      /** With rest 'bottom', "in a random order": nobody knows the order of the cards put there. */
      random?: true;
      /** Only the cards taken are revealed ("Look at ... You may reveal a creature card from among them"); reveal shows them all. */
      revealTaken?: true;
      /** Put onto the battlefield tapped. */
      tapped?: true;
      /** "If you put fewer than N ... this way, proliferate a number of times equal to the difference": once for each short of take. */
      shortProliferates?: true }
  /**
   * Exile the top n cards of a library; who may play them for the duration ("impulse draw").
   * untilEndOfYourNextTurn: through the cleanup step of that player's next turn (CR 611.2b, 514.2).
   */
  | { op: 'impulse'; who: PlayerRef; n: Quantity; dur: 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn' | 'untilYourNextEndStep' | 'permanent';
      /** Whose library: "that player's", "target opponent's". Absent: that of who may play them. */
      of?: Ref;
      /** "And you may spend mana as though it were mana of any color to cast it". castOnly: "cast", so no lands. */
      anyMana?: true; castOnly?: true;
      /** "During any turn you attacked with a commander, you may play those cards". */
      commanderTurns?: true;
      /** Exiled face down; whoever may play them may look at them (CR 406.3). */
      faceDown?: true;
      /** "Each opponent who has three or more poison counters": only their libraries. */
      poisoned?: number;
      /** No permission for a while: the cards are played as this effect resolves (a castNow follows, CR 608.2g). */
      now?: true;
      /** "You may play that card without paying its mana cost" (CR 118.9). */
      free?: true;
      /** "Spells you cast this way cost {2} less to cast" (CR 601.2f). */
      less?: CostSymbol[] }
  /**
   * A permission to cast (play: or play, lands too) the cards what names, for a while (CR 601.2a,
   * 601.3, 305.1): "you may cast that card this turn", "for as long as it remains exiled"
   * ('permanent': the permission is the object's, and a card that changes zones is a new object,
   * CR 400.7). free: without paying its mana cost (CR 118.9). The controller's own cards, or any
   * player's card that lies face up in exile.
   */
  | { op: 'mayCast'; what: Ref; dur: 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn' | 'permanent'; play?: true; free?: true;
      /** "and mana of any type can be spent to cast it" (CR 609.4b). */
      anyMana?: true }
  /**
   * "You may cast that card without paying its mana cost": the controller casts one of the cards
   * what names while this effect resolves (CR 608.2g: timing by card type does not matter), or does
   * not when optional. The spell is "it" afterwards; "if you do" after it is the condition couldNot.
   */
  /** transformed: cast with its back face up (CR 310.12b, 712.8a), whatever its layout allows from hand. */
  | { op: 'castNow'; what: Ref; free?: true; optional?: true; transformed?: true;
      /** "Do this only once each turn": once a card has been cast this way (CR 603.2h). */
      once?: true;
      /** A copy of the card is cast and the card stays where it is (CR 707.12). */
      copy?: true;
      /** Any number of them, one after another; another player's cards that lie face up in exile too. */
      any?: true;
      /** "You may play ...": a land among them may be played instead, where a land could be (CR 305.2, 305.3). */
      play?: true }
  /**
   * What hideaway does as its permanent enters (CR 702.75a): look at the top n cards of your
   * library, exile one face down, the rest on the bottom in a random order. The card is linked to
   * the source ("the exiled card"), and whoever controls the source may look at it.
   */
  | { op: 'hideaway'; n: Quantity }
  /** Look at the top five; pay 1 life to bottom them and look again, as often as wanted; then shuffle and put the last five on top (CR 119.4, 701.24). */
  | { op: 'vault' }
  /** The card the source Aura enchants in a graveyard is returned under your control with the Aura on it, which enchants that permanent from then on. */
  | { op: 'animate' }
  /** Charge counters equal to the power of the creature tapped to station (CR 702.184a). */
  | { op: 'stationCharge' }
  /** Soulbond: pair the source with an unpaired creature, "it" or one chosen (CR 702.95b-c). */
  | { op: 'pair'; withIt?: true }
  /** Warp's delayed ability: exile it, and its owner may cast it on a later turn (CR 702.185a). */
  | { op: 'warpExile'; what: Ref }
  /**
   * "When that token leaves the battlefield, return all cards exiled with ~ except ~": the other
   * permanents exiled to pay for it, tapped under their owners' control (CR 603.7c, 607.2a).
   * now: the delayed trigger doing the returning.
   */
  | { op: 'returnPaidWith'; now?: true }
  /** "If you've done all four this turn, transform ~": the four bendings (CR 701.27). */
  | { op: 'transformIfAllBent' }
  /** For each blight counter on the source, each opponent sacrifices a nonland permanent, discards a card or loses 4 life (CR 608.2e). */
  | { op: 'blightToll'; at?: number }
  /** Had two or more +1/+1 counters as it died: a copy at the next end step with half as many (CR 603.4, 608.2h). */
  | { op: 'splitCopy' }
  /** The spell gains rebound (CR 702.88a). */
  | { op: 'grantRebound'; what: Ref }
  /** A color is chosen; what gains toxic 1 and hexproof from it, and creatures of it can't block it this turn. */
  | { op: 'colorShield'; what: Ref }
  /**
   * "Copy target instant or sorcery spell", "copy that spell", "copy it for each ..." (CR 707.10):
   * n copies (one when absent) of the spell what names are put onto the stack. A copy is not cast.
   * It has the spell's copiable values and the decisions made for it (modes, X, targets, kicker,
   * how an amount is divided). newTargets: "you may choose new targets for the copy" (CR 707.10c).
   * by: the player who makes and controls the copies when it is not the controller of this effect
   * ("that player may copy this spell"). optional: "may copy": that player is asked first.
   * A copy of a permanent spell becomes a token as it resolves (CR 707.10f, 608.3f).
   */
  | { op: 'copySpell'; what: Ref; n?: Quantity; newTargets?: true; by?: PlayerRef; optional?: true }
  /**
   * Cascade as it resolves (CR 702.85a): the controller exiles cards from the top of their library
   * until a nonland card with lesser mana value than the spell's, may cast it without paying its
   * mana cost, and puts the other cards exiled this way on the bottom in a random order. of: the
   * spell whose mana value counts when it is not the source of the ability ("spells you cast have
   * cascade", read as a trigger of the permanent that says so).
   */
  | { op: 'cascade'; of?: Ref }
  /** A rule change made by a resolving effect for a while (CR 611.2): "can't block this turn". */
  | { op: 'rule'; what: Ref; rule: 'cantBlock' | 'cantAttack' | 'cantBeBlocked' | 'mustAttack' | 'doesntUntap'
      /** Its activated abilities can't be activated, mana abilities included (detain, CR 701.35a, 605.1a). */
      | 'cantActivate'; dur: Duration | 'nextUntap' }
  /** The permanent gets a designation that stays until it leaves the battlefield: "it becomes renowned" (CR 702.112b). */
  | { op: 'designate'; what: Ref; as: Designation }
  /** "You become the monarch", "target player becomes the monarch" (CR 726.1, 726.3): the one player of who; the monarch before stops being it. */
  | { op: 'becomeMonarch'; who: PlayerRef; whoRef?: Ref }
  /**
   * "You get an emblem with "..."" (CR 114.1, 114.2): an object with these abilities and nothing
   * else is put into the command zone, owned and controlled by the controller of the effect. Its
   * static and triggered abilities work from there (CR 114.4); nothing removes it.
   */
  | { op: 'emblem'; abilities: AbilityIR[] }
  /** CR 701.27. */
  | { op: 'transform'; what: Ref }
  /** "Cloak the top card of target player's library" (CR 701.58; cloak.ts): who is whose library it is; the controller of the effect puts it onto the battlefield. */
  | { op: 'cloak'; who: PlayerRef; whoRef?: Ref }
  /** "Exile them, then meld them into ~" (CR 701.42, 712.4; meld.ts): the permanents of these names and the source, which the ability's "if you both own and control" spoke of. */
  | { op: 'meld'; names: string[] }
  /**
   * A combat rule made by a resolving effect for a while (CR 611.2): "can't be blocked by creatures
   * with power 3 or greater this turn", "blocks this turn if able", "can't attack or block this turn
   * unless their controller pays {2} for each of those creatures". thisCombat: it ends with the
   * combat phase ("this combat"), not with the turn.
   */
  | { op: 'combatRule'; what: Ref; rule: CombatRuleIR; dur: Duration; thisCombat?: true }
  /** "Target unblocked attacking creature becomes blocked" (CR 509.1h): blocked, with no creature blocking it. */
  | { op: 'becomeBlocked'; what: Ref }
  /** "If <condition>, ... Otherwise, ..." inside an effect (CR 608.2c). */
  | { op: 'if'; cond: ConditionIR; then: EffectIR; otherwise?: EffectIR }
  | { op: 'counters'; kind: string; n: Quantity; on: Ref; remove?: true;
      /** With remove: every counter of the kind, whatever n says; kind '*' is every kind ("remove all counters"). */
      all?: true;
      /** "your choice of a flying, lifelink, or indestructible counter": the controller chooses the kind among these as the instruction runs (CR 608.2d); kind is the first of them. */
      kinds?: string[];
      /** "distribute n counters among ...": as damage.divide (CR 601.2d); on is one target requirement. */
      divide?: true }                                                                     // CR 122
  | { op: 'token'; /** "For each of them, create a copy of it": one for each thing copyOf names. */ every?: true; spec: TokenSpec; n: Quantity; under?: PlayerRef; tapped?: true; attacking?: true;
      /** "attacking defending player": with attacking, the player the source attacks, never a planeswalker or battle it attacks (CR 508.4, 506.2). */
      attackingPlayer?: true;
      /** "create a ... token attached to target creature": the token enters attached to it (CR 303.4f, 301.5). */
      attachTo?: Ref;
      /** The targeted player of under ("target player creates ..."), like whoRef. */
      underRef?: Ref;
      /** "For each opponent, create ... tapped and attacking that player": n for each, each attacking its own; attackingPlayer: never a planeswalker. */
      eachOpponent?: true;
      /** "For each other opponent": with eachOpponent, not the one the source attacks. */
      otherOpponents?: true }                                                                    // CR 111
  | { op: 'pump'; what: Ref; p: Quantity; t: Quantity; dur: Duration;
      /** "for each poison counter its controller has": p and t are so much for each, creature by creature. */
      perPoison?: true }
  | { op: 'grant'; what: Ref; abilities: AbilityIR[]; dur: Duration;
      /** "gains your choice of flying, vigilance, or lifelink": one of abilities, chosen by the controller as the instruction runs (CR 608.2d). */
      oneOf?: true }
  | { op: 'control'; what: Ref; dur: Duration;
      /** "Target opponent gains control of ...", "that player gains control of it": who gains control; you, when absent. whoRef as for draw. */
      who?: PlayerRef; whoRef?: Ref;
      /** "Each player gains control of all creatures they own" (CR 108.3): each goes to its owner; who is not said. */
      toOwner?: true }
  /**
   * "Exchange control of A and B" (CR 701.12): both change controller or neither does. Without b,
   * a names exactly two permanents ("two target creatures").
   */
  | { op: 'exchangeControl'; a: Ref; b?: Ref }
  /**
   * What permanents are is changed for a while (CR 611.2, 613.1d-f, 613.4): "becomes a 3/3 Golem
   * artifact creature until end of turn", "loses all abilities", "has base power and toughness
   * 1/1", "switch its power and toughness". Each part is one Modification in its layer; all of
   * them last for dur and are about the same objects, fixed as the instruction runs (CR 611.2c).
   */
  /** crew: a crew ability's own step, after which its source "becomes crewed" (CR 702.122). */
  | { op: 'become';
      /** The change is an earthbend (CR 701.66): its controller earthbends. */
      earthbend?: true; what: Ref; mods: BecomeMod[]; dur: Duration; crew?: true }
  | { op: 'fight'; a: Ref; b: Ref }                                                       // CR 701.14
  /**
   * A replacement effect a resolving spell or ability makes for a while (CR 614.1, 611.2): "If that
   * creature would die this turn, exile it instead", "Until your next upkeep, if a red source you
   * control would deal damage, it deals that much plus 1 instead". what: the objects the event must
   * be about, fixed as the effect begins (CR 611.2c); from: the same for the source of damage.
   */
  | { op: 'replace'; rep: ReplacementIR; dur: Duration; what?: Ref; from?: Ref }
  /**
   * "Prevent all (combat) damage that would be dealt this turn" (CR 615.1): to what, by what, or
   * to and by what (side 'both'); to and by everything when what is absent.
   */
  | { op: 'prevent'; combat?: true; what?: Ref; side?: 'to' | 'by' | 'both';
      /** "Prevent the next 3 damage": a shield that is used up as it prevents (CR 615.7); every damage when absent. */
      n?: Quantity;
      /** Damage that would be dealt to these players ("to you"); what may name player targets too ("any target"). */
      player?: PlayerRef;
      /** With player: "to you and/or permanents you control", one shield for the player and everything they control. */
      andPermanents?: true;
      /** "by sources you don't control", "by creatures with power 3 or less": only damage from such a source, judged as it is dealt (CR 609.7b). */
      sources?: ObjectFilter;
      /** "this combat": it ends with the combat phase, not with the turn (CR 611.2a). */
      thisCombat?: true;
      /** With player: the planeswalkers that player controls are shielded too, and what is prevented is dealt back to a creature source or a noncreature source's controller (CR 615.5). */
      avenge?: true;
      /** A shield that stops everything and that "when damage is prevented this way" waits on: it says how much it stopped. */
      told?: true }
  /**
   * "Flip a coin. If you win the flip, ... If you lose the flip, ...": the controller flips (CR 705).
   * n: "flip a coin three times", that many flips. The flips won are the 'flipsWon' binding
   * ("for each flip you won") for the rest of the effect.
   */
  | { op: 'flip'; win?: EffectIR; lose?: EffectIR; n?: Quantity }
  /**
   * "Roll a d20" (CR 706.1): the controller rolls one die with that many sides. The result is the
   * 'rolled' binding ("the result") for the rest of the effect; a results table (CR 706.3) is read
   * as "if" instructions about it that follow the roll.
   */
  | { op: 'roll'; sides: number }
  /**
   * A value the controller chooses as the effect resolves (CR 608.2d), the 'chosenValue' binding for
   * the rest of the effect. number: one from min to max, or one of values ("choose 8 or 24"), and
   * the binding is that number. word: one of options ("choose Blood, Food, or Treasure"), and the
   * binding is its place in the list from 0; what the card does with the word is read as "if"
   * instructions about it that follow.
   */
  | { op: 'chooseValue'; of: 'number' | 'word' | 'creatureType'; min?: number; max?: number; values?: number[]; options?: string[];
      /** "When ~ enters, choose Dawn or Dusk.": the word is remembered on the source while it is still the permanent that entered (CR 607.2d, 400.7; chosen.ts). */
      remember?: true }
  /** Any number of permanents and players with counters get one more of each kind they have. */
  /** CR 702.88a: a spell with rebound, cast from hand, is exiled as it resolves and may be cast at its controller's next upkeep. */
  | { op: 'rebound' }
  /** "Each player's life total becomes the number of creatures they control": gained or lost, the difference (CR 119.5). */
  | { op: 'lifeToCreatures' }
  /** Each of those players keeps one of each kind, chosen by them or by you, and sacrifices the rest (CR 701.21). */
  | { op: 'keepOnly'; who: 'eachPlayer' | 'eachOpponent'; chooser: 'them' | 'you'; kinds: 'creature' | 'permanentTypes' }
  | { op: 'proliferate'; again?: true }                                                   // CR 701.34; again: added by an effect, not doubled again
  | { op: 'goad'; what: Ref }
  | { op: 'prepare'; what: Ref }  // "~ becomes prepared"
  /** The top card of each player's library is exiled with this kind of counter on it. */
  | { op: 'collectTops'; counter: string }
  /** "X is the mana value of that card": X in the cost is not chosen but read off the exiled card (CR 107.3i). Does nothing itself. */
  | { op: 'xOfExiled' }
  | { op: 'exiledToGrave' }  // "Otherwise, you may put a face-up exiled card they own into their graveyard"
  | { op: 'unattach'; from: Ref; itself?: true }                                                       // CR 701.3d: all Equipment
  /** "Each opponent loses all counters" (CR 122.1). */
  | { op: 'loseCounters'; who: PlayerRef; whoRef?: Ref }
  /** "Each player discards all the cards in their hand, then draws that many cards minus one": each their own number. */
  | { op: 'wheel'; who: PlayerRef; whoRef?: Ref; less: number;
      /** "... then creates that many ...": tokens in place of the cards. */
      token?: TokenSpec }
  /** "For as long as that card remains exiled, its owner may cast it": each card by its own owner. */
  | { op: 'ownerMayCast'; what: Ref }
  | { op: 'phaseOut'; what: Ref;
      /** "... until ~ leaves the battlefield. Tap that creature as it phases in this way": held by the source, not by the untap step (CR 610.3). */
      until?: 'sourceLeaves' }                                                        // CR 702.26                                                             // CR 701.15
  | { op: 'search'; who: PlayerRef; filter: ObjectFilter; to: ZoneName; n: Quantity; reveal?: true; tapped?: true;   // CR 701.23
      /** "Put that card onto the battlefield attached to ~". */
      attachTo?: Ref;
      /** Each searcher shuffles as part of this step. */
      shuffle?: true;
      /**
       * "Search your hand, graveyard, and/or library": the zones searched, the library alone when
       * absent. With more than one, the player says whether the library is among them, and it is
       * shuffled only if it was (CR 701.23, 701.24).
       */
      zones?: ('library' | 'hand' | 'graveyard')[];
      /** "any number of cards named ...": as many as fit, whatever n says. */
      anyNumber?: true;
      /** "cards not named ~": none with the name the source has, or last had (CR 201.2). */
      notSelfName?: true;
      /** "that each have different names": no two of the cards found may have the same name (CR 201.2a). */
      differentNames?: true;
      /** "that share a land type": one land type all the cards found have (CR 205.3i). */
      shareLandType?: true;
      /** "put one of them into your hand and the other onto the battlefield": n of the cards found go to each of these places, the rest to to. */
      split?: { to: 'hand' | 'battlefield'; n: number; tapped?: true }[]; oneOf?: ObjectFilter[] }
  | { op: 'shuffle'; who: PlayerRef }                                                     // CR 701.24
  /**
   * "~ becomes a copy of that card until end of turn" (CR 707.2, 613.1a): a copy effect of layer 1
   * gives what the copiable values of of, with the exceptions said (CR 707.9): except as for a
   * token copy; keepName: "except its name is ~" (it keeps the name it has by itself). When of
   * names nothing (the search before found no card), nothing happens.
   */
  | { op: 'becomeCopy'; what: Ref; of: Ref; dur: 'untilEOT' | 'permanent'; keepName?: true; except?: { mods: Modification[] };
      /** "Except ... it has this ability": the copy has the ability being resolved as well (CR 707.9a). */
      keepAbility?: true;
      /** Written "If you do, ..." after the search for the card it copies. */
      ifFound?: true }
  /**
   * "The owner of target permanent shuffles it into their library" (CR 701.24, 400.3): it goes to
   * its owner's library, which is then shuffled; also when it never arrives (a token, CR 111.7, 701.24c).
   * That owner is "its owner" for the instructions after it.
   */
  | { op: 'shuffleInto'; what: Ref }
  /** pos as a number: that many cards from the top of a library, 2 for "third from the top" (CR 401.4). */
  | { op: 'move'; what: Ref; to: ZoneName; pos?: 'top' | 'bottom' | 'rolled' | number; tapped?: true; transformed?: true;
      /** thatPlayer: the player the effect speaks of ("under that player's control"), as PlayerRef thatPlayer. */
      under?: 'you' | 'owner' | 'thatPlayer'; counters?: { kind: string; n: number;
        /** "If it enters as a creature, it enters with ... ": only on what is a creature there. */
        ifCreature?: true };
      /** "Return ~ from your graveyard ...": only what is in that zone as the instruction runs is moved (CR 608.2c, 400.7). */
      from?: ZoneName;
      /** "onto the battlefield tapped and attacking": during its controller's combat it enters attacking (CR 508.4). */
      attacking?: true;
      /** What is moved is marked as put there by this ability's source. */
      markSource?: true;
      /** "Only creatures can be enchanted this way." */
      creatureHostsOnly?: true;
      /** An Aura returned "attached to that creature" (CR 303.4f); with that creature gone it stays where it is (CR 303.4g). */
      attachTo?: Ref;
      /** Of what the reference names, only n the controller chooses as the effect resolves ("a creature card discarded this way", "up to three ...": upTo), CR 608.2d. */
      pick?: { n: Quantity; upTo?: true } }   // any other zone change
  | { op: 'addMana';
      /** chosenColor: "one mana of the chosen color", the colour chosen for the source as it entered (CR 614.12); no mana while none was (CR 106.5). */
      /** 'devotionColor': "choose a color; that color, as much as your devotion to it" (CR 700.5). */
      choices: ManaChoice[] | 'anyColor' | 'commanderIdentity' | 'chosenColor' | 'devotionColor' | LandsMana; n: Quantity; restriction?: SpendRestrictionIR;
      /** With chosenColor: "{G} or one mana of the chosen color", what may be added instead. */
      or?: ManaChoice[];
      /**
       * "When that mana is spent to cast a creature spell that shares a creature type with your
       * commander, scry 1" (CR 106.6a, 603.7): each unit of this mana carries a delayed trigger for the
       * spell it is spent on. on: what that spell must be; sharesCommanderType: it must also share a
       * creature type with a commander of its caster, looked at as it is cast. text: the sentence, for the stack.
       */
      whenSpent?: ManaSpentIR;
      /** "n mana in any combination of colors": each of the n is chosen on its own among the choices (CR 106.1). */
      combination?: true;
      /** "A player of your choice adds {C}": who gets it is asked, except while a cost is being paid. */
      toChosen?: true;
      /** "You don't lose this mana as steps and phases end" for the rest of the turn (CR 500.5). */
      keep?: 'untilEOT' | 'untilEndOfCombat';
      /** Added by firebending: the player firebends (CR 702.189). */
      firebend?: true }                                                                    // CR 106
  /**
   * CR 700.2. costs: an additional cost for each mode ("• {1} — Draw a card."), paid as the spell
   * is cast for the modes chosen (CR 601.2b, 601.2f); null is a mode with none. freeIf: the mode
   * costs are not paid while this holds as the spell is cast.
   */
  | { op: 'modal'; min: number; max: number; modes: EffectIR[]; costs?: (CostIR | null)[]; freeIf?: ConditionIR; /** The same mode may be chosen more than once: each is in modes this many times over (CR 700.2d). */ repeat?: number;
      /** Each mode in the words of the card, for the prompt that asks which; absent for modes given as data. */
      texts?: string[];
      /** The name each mode with a cost is written with, '' for none ("Rime Tor — {1} — ..."): its words are the words of power "for each word of power used to cast it" counts. */
      names?: string[];
      /** A split card with fuse (CR 702.102): the modes are its halves and the costs their mana costs, paid even by a free cast; both only from the hand. */
      halves?: true;
      /** "If you control a Plains, you may choose both": while cond holds as the modes are chosen (CR 601.2b, 700.2), up to max of them instead. */
      maxIf?: { cond: ConditionIR; max: number };
      /**
        * "Choose one that hasn't been chosen this turn": of an activated or triggered ability of a permanent, a mode
       * chosen earlier this turn cannot be chosen again (CR 700.2); with every mode chosen the ability
       * cannot be activated. Remembered in the turn's log (TurnLog.counts).
       */
      unchosenThisTurn?: true;
      /** "Choose one at random —": min of the modes are picked by the game's generator when the modes would be chosen (CR 700.2), among those that can be chosen. */
      random?: true }
  /**
   * "Choose an opponent", "choose another player", "choose a player": the controller chooses as
   * the effect resolves (CR 608.2d); it is not a target (CR 115.1). The player chosen is "that
   * player" (the 'player' binding) for the rest of the effect and for what it sets up.
   */
  /** mostLife: "a player with the most life or tied for most life". */
  /** "Untap the chosen permanents you control. Tap the chosen permanents you don't control." */
  | { op: 'tapByControl'; each: Ref[] }
  /** "Change the target of target spell with a single target": you choose a different legal one if there is one (CR 115.7a). */
  | { op: 'changeTarget'; what: Ref }
  | { op: 'choosePlayer'; from: 'opponent' | 'any'; mostLife?: true }
  /**
   * "Target opponent chooses a creature they control": that player picks n of their own permanents
   * as the effect resolves (CR 608.2d); the instructions after it speak of "it" or "them".
   * With filter.zone 'hand' the choice is among the cards in that player's hand, asked in private
   * ("put a land card from your hand onto the battlefield").
   */
  | { op: 'chooses'; who: PlayerRef; whoRef?: Ref; filter: ObjectFilter; n: Quantity;
      /** "up to two", "up to one creature they control": fewer may be chosen, also none; of a group, each player may. */
      upTo?: true;
      /**
       * Among objects whoever controls them ("tap up to two creatures", "choose a creature an opponent
       * controls", "exile a card from a graveyard"): filter.controller then says whose, as it is
       * written, relative to the controller of the ability. In graveyards with no controller said,
       * the cards come from one graveyard, which the chooser names first (CR 608.2d, 404.2).
       */
      any?: true;
      /** "With different names": no two of those chosen may share one (CR 201.2). */
      differentNames?: true;
      /** "a nonland card from it", after a hand was revealed: only among the cards the instruction before showed. */
      among?: true }
  /**
   * Look at, or reveal, cards of a hidden zone (CR 701.20, 401.2, 402.3): the top n cards of who's
   * library, or who's hand (n is then not used). by 'you': the controller of the ability looks
   * ("look at target opponent's hand"); absent: who looks at their own. reveal: everyone is shown
   * them instead. reorder: the player who looks puts the cards back on top of the library in any
   * order (CR 401.4). The cards are "it" or "them" for the instructions that follow. What the look
   * showed stops being shown when the spell or ability has finished resolving (CR 701.20a).
   */
  | { op: 'look'; who: PlayerRef; whoRef?: Ref; zone: 'library' | 'hand'; n: Quantity; by?: 'you'; reveal?: true; reorder?: true }
  /**
   * "Reveal cards from the top of your library until you reveal a creature card. Put that card
   * into your hand and the rest on the bottom of your library in a random order" (CR 701.20): the
   * first card that fits until goes to to, every other card revealed to rest. With no such card the
   * whole library is revealed and all of it goes to rest.
   */
  /** orHand: "You may put that card onto the battlefield. If you don't, put it into your hand." */
  | { op: 'revealUntil'; who: PlayerRef; whoRef?: Ref; until: ObjectFilter; to: 'hand' | 'battlefield'; tapped?: true; orHand?: true; rest: 'bottom' | 'bottomRandom' | 'graveyard' | 'shuffle' }
  /** whenYouDo: a reflexive triggered ability (CR 603.12), put on the stack when the player did it. */
  | { op: 'may'; who: PlayerRef; whoRef?: Ref; /** "Do this only once each turn": once done, not offered again that turn (CR 603.2h). */ once?: true; /** No choice: the body is done, and a "when you do" follows it. */ must?: true; /** "If you do, repeat this process": offered again once ifYouDo is done, while the player's graveyard holds this many cards. */ again?: number; body: EffectIR; ifYouDo?: EffectIR; whenYouDo?: EffectIR; ifYouDont?: EffectIR }
  | { op: 'delayed'; when: TriggerIR; body: EffectIR;
      /** "When ... this turn": it triggers every time until the turn ends, not once (CR 603.7b). */
      /**
       * The trigger watches only the permanents the damage instruction before it dealt damage to ("if that creature dies this way", CR 603.7c),
       * or ('shield') only the prevention shield the instruction before it made ("when damage is prevented this way", CR 615.13).
       */
      watch?: 'damaged' | 'shield' | 'object';
      /** With watch 'object': "when that creature dies this turn", "when it becomes tapped this turn": only that permanent is watched (CR 603.7c). */
      on?: Ref;
      /** How long it waits: this turn, or ('check') only until state-based actions are next checked, which is when damage destroys (CR 704.5g, 120.6). Absent: until it triggers once. */
      dur?: 'untilEOT' | 'check';
      /** "When you next cast ... this turn": once only, and gone when the turn ends (CR 603.7b). */
      once?: true }                                    // CR 603.7
  | { op: 'attach'; what: Ref; to: Ref }                                                  // CR 701.3
  /**
   * "Target player loses the game", "you win the game" (CR 104.3e, 104.2b). Never applied without
   * asking: the controller confirms with the card's words in front of the table, and saying no
   * leaves the game as it is (effects/gameEnd.ts).
   */
  | { op: 'loseGame' | 'winGame'; who: PlayerRef; whoRef?: Ref }
  /**
   * A rule about players made by a resolving effect for a while (CR 611.2): "you may play an
   * additional land this turn", "players can't gain life this turn", "spells cost {1} less to cast
   * this turn". The players are those who names as the effect resolves; the rule's own who is the same word.
   */
  /** theirNextTurn: only during each named player's own next turn ("during that player's next turn"). */
  /** Each player keeps one card of each color from their revealed hand and discards the other nonland cards. */
  | { op: 'keepOnePerColor' }
  /** Up to four differently named lands are found; an opponent puts two in the graveyard, the rest enter tapped. */
  | { op: 'opponentSplits' }
  /** The tempting offer of land searches. */
  | { op: 'temptingLands' }
  /** Each opponent picks money, friends or secrets; you and they each get what it names. */
  | { op: 'threeOffers' }
  /** Three different players in turn: counters for one, a card for the next, two Treasures for the last. */
  | { op: 'threeGifts' }
  | { op: 'spreadCounters'; kind: string; n: number; filter: ObjectFilter }
  | { op: '_setPlayer'; seat: number }
  | { op: 'playerRule'; who: PlayerRef; whoRef?: Ref; rule: PlayerRuleIR; dur: Duration | 'theirNextTurn' }
  /**
   * "Take an extra turn after this one" (CR 500.7): each player of who gets n (1 when absent) extra
   * turns directly after the turn being played; the most recently made is taken first. atEndStep:
   * "At the beginning of that turn's end step, ...", a delayed trigger for that turn only (CR 603.7);
   * it is gone with the turn when the turn is skipped or has no end step.
   */
  | { op: 'extraTurn'; who: PlayerRef; whoRef?: Ref; n?: number; atEndStep?: EffectIR }
  /**
   * "After this phase, there is an additional combat phase [followed by an additional main phase]"
   * (CR 500.8): the phases come directly after the phase being played, in this order. An additional
   * main phase is a postcombat one (CR 505.1a). untap: "untap it after this phase and there is an
   * additional combat phase", what untaps as the first of them begins.
   */
  | { op: 'extraPhase'; phases: ('combat' | 'main')[]; untap?: Ref }
  /**
   * "End the turn" and "end the combat phase" (CR 725.1, 725.2): the stack is exiled, combat is left
   * and the game goes straight to the cleanup step, or to the phase after combat. What the same
   * effect says after it is carried out first; ending is the last thing the effect does.
   */
  | { op: 'endTurn' | 'endCombat' }
  /** What a myriad trigger does (CR 702.116a, effects/myriad.ts); only the keyword's own ability has it. */
  | { op: 'myriad' }
  /**
   * "Target player skips their next turn", "skip your next draw step" (CR 500.11, 614.10): the next
   * n (1 when absent) such turns, steps or phases of each player of who do not happen. thisTurn:
   * "skips their next combat phase this turn", gone when this turn is over.
   */
  | { op: 'skip'; who: PlayerRef; whoRef?: Ref; unit: SkipWhat; n?: number; thisTurn?: true }
  /** "Remove target creature from combat" (CR 506.4): it stops attacking, blocking, being blocked. */
  | { op: 'removeFromCombat'; what: Ref }
  /**
   * "Exile target creature with three time counters on it. If it doesn't have suspend, it gains
   * suspend" (CR 702.62): the cards are exiled face up with n time counters each; gain: one that
   * has no suspend has it for as long as it stays exiled (effects/suspend.ts).
   */
  | { op: 'suspend'; what: Ref; n: Quantity; gain?: true }
  /**
   * What suspend's last ability does (CR 702.62a): the card's owner casts it from exile without
   * paying its mana cost, if able; a creature spell cast this way has haste (suspend.ts).
   */
  | { op: 'castSuspended' }
  /** One step the compiler could not read inside an otherwise read ability: makes it 'partial'. */
  | { op: 'manual'; text: string };
export type StepOp = StepIR['op'];

/** One part of a 'become' instruction: a characteristic change and the layer it belongs to (CR 613.1). */
export interface BecomeMod { layer: Layer; modify: Modification }

/** Which object or player an instruction acts on. */
export type Ref =
  | { t: 'self' }                              // the source of the ability ("~")
  | { t: 'target'; i: number; req: TargetReq } // the i-th target requirement of the ability
  /** What the previous instruction or the trigger event was about. noun: only while the text is read ("that creature": text/settleThat.ts decides what is meant and takes it off); never in a finished ability. */
  /** itself: "deals damage to itself": the one dealing the damage, whatever else was spoken of before (CR 608.2h; effects/damage.ts). */
  | { t: 'it'; noun?: 'creature' | 'artifact' | 'enchantment' | 'land' | 'planeswalker' | 'permanent' | 'card' | 'spell' | 'token'; itself?: true;
      /** A note of the reader beside noun, taken off with it (text/settleThat.ts): "each of them", said of things that are still there. */ each?: true }
  | { t: 'bound'; name: string }               // a StackData binding by name
  /** The player or planeswalker the source is attacking (CR 508.1b). */
  | { t: 'attackedBySelf' }
  /** of: only what that player owns ("target player's graveyard"). */
  | { t: 'each'; filter: ObjectFilter; of?: Ref; by?: Ref;   // every object that matches when the instruction runs
      /** A note of the reader, taken off again (text/settleThat.ts): the card called them "it" ("for each land you control, ... a copy of it"). */ saidIt?: true }
  /** What the source is attached to. noun: the card's word for it when that is not "creature" ("enchanted land"), for the explanation; the engine takes whatever it is attached to. */
  | { t: 'enchanted' | 'equipped'; noun?: 'permanent' | 'land' | 'artifact' | 'planeswalker' }
  /** "one of them", "one of those cards": the controller picks one of what of names as the instruction runs (CR 608.2d); not a target. */
  | { t: 'oneOf'; of: Ref }
  /** noun: of "that creature's controller", only while the text is read (text/settleThat.ts). */
  | { t: 'player'; p: PlayerRef; noun?: 'creature' | 'permanent' }
  /** What an earlier instruction of this effect did something to, where it is now: "the creatures sacrificed this way" (CR 608.2c). yours: only cards you own. */
  | { t: 'result'; of: ResultOf; only?: ObjectFilter; yours?: true }
  /**
   * What a linked ability of the same object exiled or chose (CR 607.2a, 607.2d): "the exiled card",
   * "a creature card exiled with ~" (only), "the chosen creature". Cards still in exile, or permanents
   * still on the battlefield, as the objects they were then (CR 400.7). mvX: with mana value compared
   * with the announced X ("with mana value X or less").
   */
  | { t: 'linked'; key: 'exiled' | 'chosen'; only?: ObjectFilter; mvX?: Comparison };

/**
 * What an instruction of the resolving effect really did to objects, for "this way" (CR 608.2c,
 * 609.3): never what it attempted. died: destroyed or sacrificed and put into a graveyard (CR 700.4).
 */
export type ResultOf = 'destroyed' | 'sacrificed' | 'discarded' | 'countered' | 'exiled' | 'milled' | 'returned' | 'tapped' | 'untapped' | 'died';
/** Amounts an instruction of the resolving effect really caused (CR 119, 120.10, 122). */
export type ResultAmount = 'lifeGained' | 'lifeLost' | 'countersRemoved' | 'damage' | 'excess' | 'damaged';

/** A marker on a permanent with no rules meaning of its own (CR 702.112b). */
export type Designation = 'renowned' | 'level2' | 'level3' | 'paidExtra';

export type PlayerRef = 'you' | 'eachOpponent' | 'eachPlayer' | 'targetPlayer' | 'defendingPlayer' | 'controllerOfIt' | 'ownerOfIt'
  /** The player the trigger event or the previous instruction was about (the 'player' binding). */
  | 'thatPlayer'
  /** The controller of each object the last instruction acted on, once for each of them. */
  | 'controllerOfEach'
  /** A player target restricted to opponents; the step's whoRef carries the requirement. */
  | 'targetOpponent'
  /** "the chosen player": the player chosen for the source as it entered (CR 614.12, 607.2d); nobody when none was. */
  | 'chosenPlayer'
  /** "enchanted player": the player the source, an Aura, is attached to (CR 303.4b, 303.4m); nobody when it is attached to none. */
  | 'enchantedPlayer'
  /** "the monarch" (CR 726.1); nobody while there is none. */
  | 'monarch'
  /** "each opponent who can't": those with no card to discard just now. */
  | 'opponentsWhoCouldNot'
  /** "that source's controller": of the source the trigger event was about. */
  | 'controllerOfSource'
  /** "each other opponent": every opponent but the player the event was about ('thatPlayer'). */
  | 'eachOtherOpponent'
  /** "~'s controller": who controls the source as the instruction runs; not "you" in an ability another player may activate (CR 602.2). */
  | 'sourceController'
  /** The opponent promised a gift as the spell was cast (CR 702.174). */
  | 'giftee';

export type Comparison = '<' | '<=' | '=' | '>=' | '>' | '!=';

/**
 * A description of objects ("nontoken creature an opponent controls"). Every field given must
 * hold. Lists inside one field are alternatives (types: ['artifact', 'creature'] is "artifact or
 * creature"); not excludes whatever its filter matches. controller is relative to the
 * controller of the ability. zone defaults to the battlefield.
 */
export interface ObjectFilter {
  types?: CardType[];
  subtypes?: string[];
  /** Every one of these card types and subtypes at once ("artifact creature", "Human Soldier"). */
  allTypes?: CardType[];
  allSubtypes?: string[];
  supertypes?: Supertype[];
  colors?: Color[];
  colorless?: true;
  not?: ObjectFilter;
  /**
   * defendingPlayer and thatPlayer: the player the resolving spell or ability speaks of ("target
   * creature defending player controls", "... that player controls"). They can only be told on
   * the stack; anywhere else such a filter matches nothing.
   */
  controller?: 'you' | 'opponent' | 'any' | 'defendingPlayer' | 'thatPlayer'
    /** "that player" after an instruction about a permanent an opponent controls: its controller (compile.ts settleThatPlayer). */
    | 'controllerOfIt';
  tapped?: boolean;
  /** "another": not the source itself. */
  other?: true;
  token?: boolean;
  attacking?: boolean;
  blocking?: boolean;
  /** An attacking creature that is blocked (true) or unblocked (false), CR 509.1h; nothing else fits either. */
  blocked?: boolean;
  commander?: boolean;
  /** "Your commander" (CR 903.3d): one you own, whoever controls it. */
  owner?: 'you';
  keyword?: KeywordId;
  power?: [Comparison, number];
  toughness?: [Comparison, number];
  manaValue?: [Comparison, number];
  /** "with mana value less than or equal to that Aura's": no more than that of what the event was about. */
  mvWithinIt?: true;
  /** "it wasn't put onto the battlefield with this ability". */
  notPutByMe?: true;
  /** The source and what it is paired with, while it is paired (CR 702.95). */
  pairedWithSource?: true;
  /** "that crewed ~ this turn" (CR 702.122c). */
  crewedSource?: true;
  /** Not paired with another creature (CR 702.95b). */
  unpaired?: true;
  /** "with a different name than each Aura you control". */
  unlikeYourAuras?: true;
  /** "Share a card type with the exiled card": with a card the source exiled (CR 607.2a). */
  typeOfExiled?: true;
  /** "with mana value X or less, where X is ~'s power": no more than the source's power. */
  mvWithinSourcePower?: true;
  /** "with mana value X": compared with the X of the spell or ability that says it (CR 107.3); judged only as an effect resolves. */
  manaValueX?: Comparison;
  /** "whose controller was dealt combat damage by ~ this turn" (CR 510.2): by the source, to the player who controls it now. */
  controllerDamagedBy?: 'self';
  zone?: ZoneName;
  /** Only the source itself. */
  nameIsSelf?: true;
  /** "A spell that wasn't cast from its owner's hand" (CR 601.2a): a copy, which was not cast, counts. */
  notFromHand?: true;
  /** A spell that was cast, and no mana was spent to cast it (CR 601.2h). */
  noManaSpent?: true;
  /** "A spell that targets you" (CR 115.1). */
  targetsYou?: true;
  /** A creature attacking you, not your planeswalkers (CR 508.1b). */
  attackingYou?: true;
  /** Attached to a creature (CR 301.5, 303.4). */
  onCreature?: true;
  /** "Each Aura attached to ~": attached to the source (CR 303.4, 301.5). */
  onSource?: true;
  /** An exact card name. In a search, '~' is the name of the source itself ("cards named ~": the other cards of that name). */
  name?: string;
  /** "that are equipped", "that's enchanted": an Equipment, or an Aura, is attached to it (CR 301.5, 303.4). */
  attached?: 'equipped' | 'enchanted';
  /** With attached: "by an Aura you control". */
  attachedBy?: 'you';
  /** "with a bounty counter on it", "with three or more +1/+1 counters on it" (CR 122.1); kind '*' is a counter of any kind; at least one when n is absent. */
  counters?: { kind: string; n?: [Comparison, number] };
  /** "damaged": damage is marked on it (CR 120.3). */
  damaged?: true;
  /** "that was dealt damage this turn": by the turn's log, whether or not the damage is still marked. */
  wasDealtDamage?: true;
  /** "multicolored", "with three or more colors": how many colours it has (CR 105.2). */
  colorCount?: [Comparison, number];
  /** "blocking or blocked by ~": in combat against what the reference names (CR 509.1g). */
  inCombatWith?: Ref;
  /**
   * "with power greater than ~'s power", "with toughness less than its power": its own stat
   * (power when absent) against a stat of what of names (the same stat when ofStat is absent), CR 208.
   */
  powerVs?: { cmp: Comparison; of: Ref; stat?: 'power' | 'toughness'; ofStat?: 'power' | 'toughness' };
  /** "a creature that dealt damage to it this turn": by the turn's log, to the permanent the reference names, as it last was (CR 120.3, 608.2h). */
  dealtDamageTo?: Ref;
  /** "each other creature", "creatures other than target creature": not the object the reference names. */
  notRef?: Ref;
  /** "with a +1/+1 counter on it or haste": besides every other field, at least one of these must hold. */
  anyOf?: ObjectFilter[];
  /** "renowned": a permanent with that designation (CR 702.112b). */
  designation?: Designation;
  /** "that entered this turn": a permanent that came onto the battlefield this turn (CR 400.7: as the object it is now), from the turn's log. */
  enteredThisTurn?: true;
  /** "with base power or toughness N": either of the two, before counters and boosts (CR 613.4). */
  baseEither?: number;
  /** A graveyard card that was put there from the battlefield this turn (CR 400.7). */
  diedThisTurn?: true;
  /** "With mana value less than or equal to the number of counters among permanents you control". */
  manaValueAmong?: true;
  /** "exiled with ~", "the chosen creature": only what a linked ability of the source exiled or chose (CR 607.2a, 607.2d; linked.ts). */
  linkedTo?: 'exiled' | 'chosen';
  /**
   * "of the chosen type", "of the chosen color", "with the chosen name": what was chosen for the
   * source as it entered (CR 614.12, 607.2d; chosen.ts). With no such choice nothing fits.
   */
  chosenType?: true;
  chosenColor?: true;
  chosenName?: true;
  /** "creatures that attacked this turn": a permanent that was declared as an attacker this turn (CR 508.1), from the turn's log. */
  attackedThisTurn?: true;
}

/** A number an instruction uses, fixed when the instruction runs (CR 608.2h) unless it sits in a static ability. */
export type Quantity =
  | number
  | { x: true }                                                  // the announced X (CR 107.3)
  /** "For each mana from an artifact source spent to cast it": asked of the spell as its permanent enters. */
  | { artifactManaSpent: true }
  /** "For each poison counter your opponents have" (CR 122.1, 704.5c). */
  | { poisonOnOpponents: true }
  /** "The number of opponents who have three or more poison counters". */
  | { playersPoisoned: number }
  /** "each Aura you controlled that was attached to it": counted as it left (CR 608.2h). */
  | { aurasItHad: 'you' }
  /** "for each opponent who has N or fewer cards in hand" (only the number of cards is read, CR 402.3). */
  | { playersShortHanded: number }
  /** "The number of colors in your commanders' color identity" (CR 903.4). */
  | { commanderColors: true }
  /** "For each opponent who can't": the opponents who had no card to discard just now. */
  | { opponentsWhoCouldNot: true }
  /** "For each poison counter they have": the player the event or the instruction is about. */
  | { poisonOf: 'thatPlayer' }
  /** "A number of poison counters equal to the difference": how many the targeted player is short of n. */
  | { poisonShortOf: number }
  /** "The number of card types among cards in your graveyard" (CR 205.2a): your own, your opponents', or every graveyard. */
  | { cardTypesIn: 'you' | 'opponents' | 'all' }
  /** "Lands with different names": how many names there are among the permanents that match. */
  | { distinctNames: ObjectFilter }
  /** "with the same name as one another": the most that share one name. */
  | { sameName: ObjectFilter }
  /** "For each time it was kicked": how often a repeatable additional cost of the spell was paid (CR 702.33d). */
  | { timesPaid: true }
  /** of: only those the player of that reference controls ("creatures target player controls"). */
  | { count: ObjectFilter; of?: Ref; /** "The number of differently named tokens": each name once. */ distinct?: true }                             // "for each ..."
  | { stat: 'power' | 'toughness' | 'manaValue'; of: Ref }
  /** "the total power of attacking creatures", "the greatest power among creatures you control" (CR 208.3). */
  | { total: 'power' | 'toughness' | 'manaValue'; of: ObjectFilter; greatest?: true }
  /** "the greatest mana value among your commanders": wherever they are (CR 903.3, 202.3). */
  | { commanderValue: true }
  | { lifeOf: PlayerRef }
  /** "for each of that spell's colors": how many colours what of names has, none for a colourless one (CR 105.2, 202.2). */
  | { colorsOf: Ref }
  /**
   * "for each of those cards that are still exiled": of the cards the instruction before the
   * delayed trigger exiled, those that have stayed in exile since (a card that left and came back
   * is a new object, CR 400.7). Only in the body of a delayed trigger made right after such an exile.
   */
  | { stillExiled: true }
  /** kind '*': the counters of every kind together ("for each counter it had"). */
  | { countersOn: Ref; kind: string }
  /** "The number of +1/+1 counters on lands you control": those of every permanent that fits, together. */
  | { countersAmong: ObjectFilter; kind: string }
  | { bound: string }                                            // a numeric StackData binding ('castNth': which of its caster's spells this turn the spell that triggered was)
  | { times: number; of: Quantity }
  /** How much of it happened this turn: "the number of creatures that died this turn", "the life you gained this turn". */
  | { happened: Happening; who: 'you' | 'anyone' | 'opponents' }                // "2 damage for each ...": a product; opponents: added up
  /**
   * What an earlier instruction of this effect did: "for each creature sacrificed this way", "the
   * life gained this way" (CR 608.2c). paid: what was discarded or sacrificed to pay the ability's cost.
   */
  | { result: ResultOf | ResultAmount; filter?: ObjectFilter; paid?: true }
  /** Cards in a player's zone: "the number of cards in your hand". */
  | { cards: 'hand' | 'graveyard' | 'library'; of: PlayerRef }
  /** "the difference", "the life you gained this turn plus 1" (the second negative): the first less the second (CR 107.1b: never below 0 where it is used as an amount). */
  | { minus: [Quantity, Quantity] }
  /** "for each player being attacked": the players the controller's creatures are attacking now (CR 506.2, 508.1b). */
  | { players: 'attacked' | 'opponents' }
  /** "half X, rounded down" (up: rounded up). */
  | { half: Quantity; up?: true }
  /** "your devotion to black": that colour's symbols among the mana costs of your permanents (CR 700.5). */
  | { devotion: Color }
  /** "each time you've cast your commander from the command zone this game" (CR 903.8). */
  | { commanderCasts: 'you' }   // opponents: the ones you have, still in the game (CR 102.2, 800.4a)
  /** In a cost change on the spell itself: its targets beyond the first ("for each target beyond the first", CR 601.2f). */
  | { targets: 'beyondFirst' }
  /**
   * Mana spent (CR 106.4, 601.2h): of that type, or of any. of 'this': to cast this spell or to
   * activate this ability; 'source': to cast the permanent that is the source ("the amount of
   * mana spent to cast it" in an enters ability), which is nothing when it was not cast.
   */
  | { spent: Color | 'C' | 'any'; of: 'this' | 'source' };

/** A condition: an intervening "if" (CR 603.4) or "as long as" (CR 611.3a). */
/** What the turn's log counts (state.ts TurnLog). */
export type Happening = 'spell' | 'noncreatureSpell' | 'lifeLost' | 'lifeGained' | 'creatureDied' | 'attack'
  /** tokenCreated: tokens the player created (CR 111.1). */
  | 'tokenCreated'
  /** toughnessDied: the total toughness of the creatures that died (CR 700.4, 608.2h). */
  | 'toughnessDied'
  /** toYourYard: the creatures put into that player's graveyard from the battlefield, by owner (CR 400.3, 700.4). */
  | 'toYourYard'
  /** landPlayed: the lands the player has played this turn (CR 305.2), from the player's own count. */
  | 'landPlayed'
  /** playersAttacked: the players the player attacked with creatures. */
  | 'playersAttacked'
  /**
   * cardDrawn: cards the player drew (CR 121.1). sacrificed: permanents the player sacrificed (CR
   * 701.21), of one card type when the condition names one. damageToOpponents: damage dealt to the
   * player's opponents by sources the player controlled (CR 120.3). damageTaken: damage the player
   * was dealt. lifeLossTimes: how many times the player lost life (CR 119.3).
   */
  | 'cardDrawn' | 'sacrificed' | 'damageToOpponents' | 'damageTaken' | 'lifeLossTimes';

/**
 * A fact about this turn that is about particular objects, from the turn's log (turnFacts.ts):
 *  - dealtDamage: what by names (a reference, or any permanent that fits a filter) dealt damage
 *    this turn; combat: combat damage only (CR 510.2); to: only damage to a player, or to an
 *    opponent of the ability's controller. Sources that have left the battlefield are not known
 *    by a filter: the condition is then asked.
 *  - inCombat: the permanent blocked (as 'blocker'), became blocked (as 'blocked'), or either,
 *    this turn (CR 509.1).
 *  - resolved: this is the nth time this turn that this ability of its source resolves ("if this
 *    is the second time this ability has resolved this turn", CR 608.2h). Only inside the effect
 *    of an ability of a permanent.
 */
export type TurnFactIR =
  | { k: 'dealtDamage'; by: Ref | { filter: ObjectFilter }; combat?: true; to?: 'player' | 'opponent' }
  | { k: 'inCombat'; what: Ref; as?: 'blocker' | 'blocked' }
  /** also: "the first or second time": either of the two. */
  | { k: 'resolved'; nth: number; also?: number }
  /**
   * "a creature or planeswalker an opponent controlled was dealt excess damage this turn" (CR 120.10):
   * a permanent of one of these types, controlled so as the damage was dealt, was dealt more than
   * lethal damage, or more than its loyalty. Where it is now, and who controls it now, does not matter.
   */
  | { k: 'excessDamage'; types?: CardType[]; controller?: 'you' | 'opponent' };

export type ConditionIR =
  | { c: 'controls'; filter: ObjectFilter; n?: [Comparison, number] }     // "if you control ..." (at least one when n is absent)
  | { c: 'compare'; a: Quantity; cmp: Comparison; b: Quantity }
  /** "if its controller is poisoned" (CR 122.1f): of the spell or permanent referred to. */
  | { c: 'controllerPoisoned'; what: Ref }
  | { c: 'yourTurn' }
  /** The source came under its controller's control since the beginning of their last upkeep (echo, CR 702.30a). */
  | { c: 'newSinceUpkeep' }
  /** "An opponent has three or more poison counters" (corrupted, an ability word, CR 207.2c). */
  | { c: 'opponentPoisoned'; poison: number }
  /** "A player has one or fewer cards in hand": any player still in the game. */
  | { c: 'somePlayerHand'; atMost: number }
  /** "during your main phase": either main phase of your turn (CR 505.1). */
  | { c: 'mainPhase'; whose?: 'your' }
  | { c: 'not'; cond: ConditionIR }
  | { c: 'all' | 'any'; conds: ConditionIR[] }
  /** What a reference names fits a description: "if it's an Equipment", "if that creature has flying", "as long as ~ is tapped". */
  | { c: 'is'; what: Ref; filter: ObjectFilter }
  /** Something happened earlier this turn: "if you cast a spell this turn", "if a creature died this turn". n defaults to one or more. */
  | { c: 'happened'; what: Happening; who: 'you' | 'opponent' | 'anyone'; n?: [Comparison, number];
      /** For sacrificed: only permanents of this card type ("if you sacrificed two or more artifacts this turn"). */
      of?: CardType }
  /** A fact of this turn about particular objects: "if ~ dealt combat damage to a player this turn" (turnFacts.ts). */
  | { c: 'turnFact'; fact: TurnFactIR }
  /** "if ~ attacked this turn"; of what the source is attached to: "if equipped creature didn't attack this turn". */
  | { c: 'attacked'; what: Ref }
  /**
   * A condition about another player, or about every one of a group (CR 608.2c): "if an opponent
   * has 10 or less life", "as long as you control more lands than each opponent", "if defending
   * player controls more creatures than you". Inside cond "you" is still the controller and the
   * player looked at is 'thatPlayer' (a PlayerRef in a Quantity, a controller in a filter). anOpponent
   * and aPlayer hold when cond holds for one of them, eachOpponent and eachPlayer when for all.
   */
  | { c: 'forPlayer'; who: 'anOpponent' | 'eachOpponent' | 'aPlayer' | 'eachPlayer' | 'defendingPlayer'; cond: ConditionIR }
  /**
   * "If you can't, ...": the instruction just before, in the same effect, changed nothing in the
   * game (CR 608.2c, 609.3). Only inside an effect, straight after a plain instruction.
   */
  | { c: 'couldNot' }
  /**
   * "Counter target spell unless its controller pays {2}. If they don't, ...": the payment the
   * instruction just before offered was not made (CR 118.12). Only straight after such an instruction.
   */
  | { c: 'unpaid' }
  /** "If an artifact was destroyed this way": the instruction before did it to one or more (n) such objects (CR 608.2c). */
  | { c: 'result'; of: ResultOf; filter?: ObjectFilter; n?: [Comparison, number]; paid?: true }
  /** "If an opponent is dealt 6 or more damage this way": one such player was, by the damage instruction before (CR 120.3). */
  | { c: 'dealtThisWay'; who: 'anOpponent' | 'aPlayer' | 'you'; n: [Comparison, number] }
  /** "When ~ enters, if you cast it" (CR 603.4): said of the permanent itself; its controller cast the spell it was (castRecord.ts). */
  | { c: 'youCast';
      /** "If you cast it from your hand". */
      fromHand?: true;
      /** "Whenever an Aura you control enters, if you cast it": said of what the event was about. */
      ofIt?: true }
  /** "unless it escaped" (CR 702.138c): said of the permanent itself; it was cast from a graveyard for its escape cost. */
  | { c: 'escaped' }
  /** "If this spell was cast from a graveyard": where the spell on the stack was cast from (CR 601.2a). */
  | { c: 'castFromZone'; zone: 'graveyard' }
  /** "Exile target X, or ...": whether that optional target was chosen as the spell was cast (CR 601.2c). */
  | { c: 'targeted'; i: number }
  /** "If you spent mana from a Treasure to activate this ability": mana that such a permanent produced paid for it (CR 106.4, 601.2h). of as in Quantity spent. */
  | { c: 'spentFrom'; filter: ObjectFilter; of: 'this' | 'source' }
  /**
   * "If this spell was kicked", "if it was kicked" (CR 702.33d): said of the spell itself, or of the
   * permanent it became. not: "if it wasn't kicked". In a spell's own instructions the answer is
   * known as it is cast, so only the part that applies is there to choose targets for (CR 702.33g).
   */
  | { c: 'kicked' }
  /** "If this spell's additional cost was paid": the optional cost its caster chose (CR 601.2b), settled like 'kicked'. */
  | { c: 'paidExtra' }
  /** "If the gift was promised" (CR 702.174), settled as the spell is cast like 'kicked'. */
  | { c: 'gifted' }
  /** "A player's life total is less than or equal to half their starting life total". */
  | { c: 'halfLife' }
  /** "If you're the monarch" (CR 726.1), "if you have the city's blessing" (CR 702.131c): said of the controller. */
  | { c: 'designated'; as: 'monarch' | 'cityBlessing' }
  /** "You both own and control A, B, and ~" (CR 712.4a; meld.ts): a different card on the battlefield for each name, and the source. */
  | { c: 'ownAll'; names: string[] }
  | { c: 'manual'; text: string };

/**
 * What a triggered ability watches for (CR 603.2). filter describes the object the event is
 * about (nameIsSelf for "when ~ ..."); whose narrows by the player concerned; step and whose
 * together give "at the beginning of your upkeep"; combat restricts damage events to combat damage.
 * For becomesTarget, whose is the controller of the spell or ability that targets (CR 115.1), and
 * oneOrMore means once for each spell or ability however many matching objects it targets ("a
 * spell or ability an opponent controls targets a permanent you control").
 */
export interface TriggerIR {
  /** transforms only: the permanent turned to its back face. */
  toBack?: true;
  ev: 'enters' | 'dies' | 'leaves' | 'attacks' | 'blocks' | 'dealsDamage' | 'dealtDamage' | 'cast' | 'step'
    | 'becomesTarget' | 'draws' | 'proliferates' | 'scries' | 'bends' | 'gainsLife' | 'mills' | 'tapped' | 'becomesBlocked' | 'untapped' | 'unattached' | 'transforms' | 'chapterResolved' | 'crewed' | 'attackTriggers' | 'unlocks'
    /** A chapter of the Saga itself: its lore counters reached one of chapters (CR 714.2b). */
    | 'chapter'
    /* untapped and tapped (below) are said only of 'enters'. */
    /**
     * More events. sacrificed: a player sacrificed a permanent (CR 701.21). discards: a card was
     * discarded (CR 701.9). countersPut and counterRemoved: counters went on or came off a permanent
     * (CR 122.1, 122.6). exiled: an object was put into exile (CR 406). leavesGraveyard and
     * putIntoGraveyard: a card left or reached a graveyard (CR 404). losesLife: CR 119.3.
     * activates: a player activated an ability, mana abilities included (CR 602.2, 605.1a).
     * playsLand: CR 305.1.
     */
    | 'sacrificed' | 'discards' | 'countersPut' | 'counterRemoved' | 'exiled' | 'leavesGraveyard' | 'putIntoGraveyard' | 'losesLife' | 'activates' | 'playsLand'
    /** A prevention shield prevented damage (CR 615.13); only in the delayed trigger an effect makes for its own shield (objs holds the shield's id). */
    | 'prevented'
    /**
     * state: a state trigger (CR 603.8), "When you control no Islands, ...": it triggers when cond
     * holds, and not again while it is waiting or on the stack (stateTriggers.ts).
     * becomesMonarch: a player became the monarch (CR 726.3); whose narrows who.
     */
    | 'state' | 'becomesMonarch';
  /** "Your second main phase": the first postcombat main phase of the turn only (CR 505.1a). */
  firstPostcombat?: true;
  /** For enters: only what was created there (CR 111.1: "whenever you create a token"), not what moved there. */
  made?: true;
  /** For a state trigger: the state it watches for (CR 603.8). */
  cond?: ConditionIR;
  /**
   * The player the event is about is the player the source is attached to ("whenever enchanted
   * player casts a spell", CR 303.4m) or the monarch ("whenever the monarch draws a card", CR 726.1).
   */
  player?: 'enchanted' | 'monarch' | 'attachedController';
  filter?: ObjectFilter;
  /** For cast: the spell has an object among its targets that fits ("a spell that targets this creature", CR 115.1). */
  targeting?: ObjectFilter;
  /** For a cast: only a spell cast from somewhere other than its caster's hand (CR 601.2a). */
  notFromHand?: true;
  /** For a cast or an entering: a card another player owns ("a spell they don't own", "a permanent an opponent owns", CR 108.3). */
  notOwned?: true;
  /** For draws: "except the first one they draw in each of their draw steps": that one card does not count. */
  notFirstOfDrawStep?: true;
  step?: Step;
  whose?: 'your' | 'each' | 'opponent';
  combat?: true;
  /** "When you cycle ~" (CR 702.29c): the discard that paid for the card's own cycling. */
  cycled?: true;
  /** "When you unlock this door": set as a Room is put together, not by the reader. */
  door?: 0 | 1;
  /** "Whenever one or more ...": once for everything that happened at the same time (CR 603.2c). */
  oneOrMore?: true;
  /** "attacks alone", "blocks alone": no other creature was declared as an attacker, or as a blocker, with it (CR 506.5). */
  alone?: true;
  /**
   * For blocks and becomesBlocked: the creature on the other side, "blocks a creature" and
   * "becomes blocked by a creature". The ability then triggers once for each such creature
   * (CR 509.3b, 509.3d) and "that creature" in its effect is that one, not the source.
   */
  opposing?: ObjectFilter;
  /** Damage events: what was dealt the damage ("deals combat damage to a creature"). */
  victim?: ObjectFilter;
  /**
   * With oneOrMore on a damage event: a counter of this kind on each creature the source dealt that
   * damage to, as further instructions of the one ability ("for each creature dealt combat damage this way").
   */
  eachVictim?: { counter: string };
  /** For a chapter: the chapter numbers that have this ability ("II, III"). */
  chapters?: number[];
  /** "Enters untapped": it did not enter tapped. tapped is the other way round. */
  untapped?: true;
  tapped?: true;
  /**
   * Only the nth such event of the turn for that player (CR 603.2h): for a cast, their nth spell
   * ("your second spell each turn"); for draws, their nth card ("you draw your first card each
   * turn"); for losesLife, the nth time they lost life ("loses life for the first time each turn");
   * for gainsLife, 1 only: the first time they gained life; for becomesTarget, the nth time this
   * turn that a spell or ability of such a player (whose) targets that same permanent or player.
   */
  nth?: number;
  /** For the cast of the spell itself: only when this mode was chosen, by its place ("• ... When you cast this spell, copy it", CR 601.2b, 700.2). */
  mode?: number;
  /** For becomesTarget: "you or a creature you control becomes the target" (also), "you become the target" (only), CR 115.1. */
  you?: 'also' | 'only';
  /** For dies: only a creature dealt damage this turn by the source, or by what the source is attached to. */
  damagedBy?: 'self' | 'attached';
  /** With damagedBy: only combat damage counts ("a creature dealt combat damage by ~ this turn dies", CR 510.2). */
  damagedInCombat?: true;
  /** For dies: only when it was not sacrificed ("When ~ dies, if it wasn't sacrificed, ...", CR 603.4, 701.21a). */
  unsacrificed?: true;
  /** The event is about the permanent the source is attached to ("equipped creature", "enchanted creature"). */
  subject?: 'attached';
  /**
   * Other events that trigger the same ability ("dies or is exiled", "you cast a spell or a creature
   * you control attacks"). One event triggers it once, whichever of them it fits (CR 603.2c).
   */
  or?: TriggerIR[];
  /** The zone the object came from: "enters from exile", "cast from exile", "exiled from a graveyard", "put into a graveyard from a library". */
  from?: ZoneName[];
  /**
   * For leaves: only when it went to one of these zones ("is put into exile from the battlefield",
   * "dies or is put into exile from the battlefield"; CR 603.6c, 603.10a).
   */
  to?: ZoneName[];
  /** With from: that zone is the ability's controller's own ("enters from your hand"). */
  fromWhose?: 'your';
  /**
   * How many creatures that player attacks with at once, or blocks with for a blocks event
   * ("attack with three or more Athletes", CR 508.1, 509.1): with oneOrMore the ones that fit
   * filter are counted, and with defender only those attacking that player.
   */
  attackers?: [Comparison, number];
  /** "~ and at least two other creatures attack": how many other creatures attack with the subject (CR 508.1). */
  alongside?: [Comparison, number];
  /**
   * For attacks: who is attacked (CR 506.2, 508.1b). you: the ability's controller; notYou: another
   * player ("a player other than you", "one of your opponents"); player: any player, not a
   * planeswalker; youOrYours: "you or a planeswalker you control"; notYouOrTheirs: "one of your
   * opponents or a planeswalker an opponent controls"; enchanted: the player the source is attached
   * to ("attacks enchanted player", CR 303.4m).
   */
  defender?: 'you' | 'notYou' | 'player' | 'youOrYours' | 'notYouOrTheirs' | 'enchanted';
  /** Damage events: only damage that is not combat damage (CR 120.2). */
  noncombat?: true;
  /** For countersPut and counterRemoved: only counters of this kind. */
  counter?: string;
  /** For counterRemoved, with counter: only when none of that kind is left ("when the last time counter is removed", CR 702.63a). */
  last?: true;
  /** Only an event in the controller's own turn, or in another player's; said per event of a list ("cast a spell during an opponent's turn or attack ..."). */
  /** theirs: only in the turn of the player the event is about ("loses life for the first time during each of their turns"). */
  /** notTheirs: only in a turn that is not that player's ("if it's not their turn"). */
  turn?: 'your' | 'notYours' | 'theirs' | 'notTheirs';
  /** For dies and leaves, in a delayed trigger an effect made: only these permanents, by the ids they had on the battlefield (CR 603.7c). */
  objs?: string[];
  /**
   * For a step, in a delayed trigger: that player's step ("at the beginning of its controller's next
   * end step", CR 603.7). of is the player in the words of the effect; the instruction that makes the
   * trigger works out who that is and keeps the seat in seat, and that player is "that player" in its body.
   */
  of?: PlayerRef;
  seat?: number;
  /** For a cast: only a spell cast by a permission the source of this ability gave ("whenever you cast a spell from exile this way"; StackData.way.via). */
  thisWay?: true;
}

/** What a static ability does: a characteristic change in one layer (CR 613.1), or a rule change (CR 613.11). */
export type StaticIR =
  | { layer: Layer; affected: { filter: ObjectFilter } | Ref; modify: Modification }
  | { rule: RuleModIR };

/**
 * Rule-changing effects (CR 613.11): they change what players and objects may do, not what
 * objects are. affected is relative to the source.
 */
export type RuleModIR =
  /** "Its activated abilities can't be activated" (CR 602.5). exceptMana: "unless they're mana abilities". */
  | { k: 'cantActivate'; affected: { filter: ObjectFilter } | Ref; exceptMana?: true }
  /** "~ crews Vehicles as though its power were N greater" (CR 702.122a): counted when its power is added up. */
  | { k: 'crewBonus'; affected: { filter: ObjectFilter } | Ref; n: number }
  /** untapInOthers: "untap ~ during each other player's untap step" (CR 502.3). */
  | { k: 'cantAttack' | 'cantBlock' | 'cantBeBlocked' | 'mustAttack' | 'mustBlock' | 'doesntUntap' | 'untapInOthers'; affected: { filter: ObjectFilter } | Ref;
      /** cantAttack only: it may attack, but not the controller of the source ("can't attack you"). */
      defender?: 'you';
      /** With defender: "or planeswalkers you control" (CR 508.1c). */
      planeswalkers?: true;
      /** mustAttack only: goaded by the controller of the source (CR 701.15b). */
      goad?: true }
  | { k: 'cantBeBlockedBy'; affected: { filter: ObjectFilter } | Ref; by: ObjectFilter;
      /**
       * Exceptions to by: a creature that fits one of these may block all the same ("except by
       * creatures with flying or reach": by is every creature, unlessBy the two kinds).
       */
      unlessBy?: ObjectFilter[];
      /**
       * Only blockers whose power compares so with the power of the creature they would block:
       * '>' is "by creatures with greater power", '<=' is "except by creatures with greater power".
       */
      byPower?: Comparison }
  /** "All creatures able to block ~ do so" (CR 509.1c): a blocking requirement on every creature that could block it. */
  | { k: 'lure'; affected: { filter: ObjectFilter } | Ref }
  /** "can block an additional creature each combat" (n more), "can block any number of creatures" (n null), CR 509.1a. */
  | { k: 'extraBlocks'; affected: { filter: ObjectFilter } | Ref; n: number | null }
  /** "can't be blocked by more than one creature" (CR 509.1b): at most n creatures block it. */
  | { k: 'maxBlockers'; affected: { filter: ObjectFilter } | Ref; n: number }
  /** "~ can't be put into the command zone from exile": its owner is not offered the move of CR 903.9a from there. Works in exile (CR 113.6b). */
  | { k: 'staysExiled'; affected: Ref }
  /** "The legend rule doesn't apply to permanents you control" (CR 704.5j). */
  | { k: 'noLegendRule'; affected: { filter: ObjectFilter } | Ref }
  /**
   * A cost to attack or to block (CR 508.1g-h, 509.1d-e): the affected creatures can't unless their
   * controller pays cost for each of them. defender 'you': only for attacking the controller of the
   * source ("Creatures can't attack you unless their controller pays {1} for each of those creatures").
   * Only mana is paid by the engine; a cost with other parts is left to the players.
   */
  | { k: 'attackCost' | 'blockCost'; affected: { filter: ObjectFilter } | Ref; cost: CostIR; defender?: 'you';
      /** "pays {X}, where X is the number of counters on that creature": {1} for each counter on the creature; cost is empty. */
      perCounter?: true;
      /** "attack you or planeswalkers you control". */
      walkers?: true }
  /**
   * "can't attack unless ..." (CR 508.1c). A 'controls' condition whose filter says attacking is
   * about the declaration being made: "unless a legendary Soldier is also attacking" holds when
   * another creature declared with it fits.
   */
  | { k: 'cantAttackUnless'; affected: { filter: ObjectFilter } | Ref; cond: ConditionIR }
  /** "assigns combat damage equal to its toughness rather than its power" (CR 510.1a). */
  | { k: 'damageByToughness'; affected: { filter: ObjectFilter } | Ref }
  | { k: 'extraLandDrops'; who: PlayerRef; n: number }                                  // CR 305.2
  | { k: 'costChange'; spells: ObjectFilter; who: PlayerRef; delta: CostSymbol[]; reduce: boolean   // CR 601.2f
      /** The change is made once for each of these ("for each creature you control", "costs X less, where X is ..."). */
      per?: Quantity;
      /** Only that player's nth spell of the turn ("the first spell you cast each turn"). */
      nth?: number;
      /** "Spells your opponents cast that target ~": only spells with the source of the rule among their targets (CR 601.2c). */
      targetsSelf?: true;
      /** "Spells you cast that target a creature": only spells with such a permanent among their targets. */
      targetsA?: ObjectFilter;
      /** "cost an additional 3 life to cast": life paid on top of the rest (CR 118.8, 119.4); delta is then empty. */
      life?: number;
      /** "This effect reduces only the amount of colored mana you pay": a colored symbol taken off never takes generic mana off in its place (CR 118.7c). */
      coloredOnly?: true;
      /** On the spell itself: it changes only what that spell costs, from the stack (CR 113.6d). */
      self?: true;
      /** "Spells you cast that target the chosen player": only spells with the player chosen for the source among their targets (CR 601.2c, 614.12). */
      targetsChosenPlayer?: true }
  /**
   * Something a player can't do (CR 101.2: "can't" beats "can"). filter: for cast, the spells; for
   * activate, the sources of the abilities. limitPerTurn: "can't cast more than one spell each
   * turn", "can't draw more than one card each turn". from: for playLand and cast, only from those
   * zones. counterKind: for getCounters ("can't get poison counters"). by: for beTargeted, hexproof
   * (only opponents' spells and abilities, CR 702.11d) or shroud (anyone's, CR 702.18).
   * owned: for gainControl, only of permanents the source's controller owns.
   */
  | { k: 'playerCant'; who: PlayerRef;
      what: 'gainLife' | 'drawCards' | 'search' | 'getCounters' | 'cast' | 'activate' | 'playLand' | 'loseGame' | 'winGame' | 'beTargeted' | 'gainControl'
        /** "You can't become the monarch" (CR 726.1, 101.2). */
        | 'becomeMonarch'
        /** "You don't lose the game for having 0 or less life" (CR 704.5a, 101.2): poison, an empty library and the rest still lose. */
        | 'loseToLife'
        /** "... with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof" (CR 702.11): a permission, held here with the other rules about a player. */
        | 'ignoreHexproof'
        /** "If you would lose the game, instead shuffle your hand, your graveyard and all permanents you own into your library, draw seven and your life becomes 20." */
        | 'startOver'
        /** "You gain protection from everything": can't be targeted, damaged or enchanted (CR 702.16b-e, 702.16j). */
        | 'protected';
      filter?: ObjectFilter; counterKind?: string; limitPerTurn?: number; from?: ZoneName[];
      /** For a cast: only of a spell with mana value greater than the number of lands the caster controls. */
      overLands?: true; by?: 'opponents' | 'anyone'; owned?: true;
      /** "... during their main phases": only in the main phases of that player's own turns (CR 505.1). */
      during?: 'ownMain';
      /** For activate: "... unless they're mana abilities" (CR 605.1). */
      exceptMana?: true }
  /**
   * Something that can't happen to objects (CR 101.2, 614.17): they can't be sacrificed, can't get
   * counters (of counterKind, any kind when absent), can't be the target of spells (by.spells) or
   * of anything (by absent) opponents control, can't be countered (affected are then spells).
   * enter: can't be put onto the battlefield from the zones of from (CR 614.17a: they stay where
   * they are). becomeUnattached: an Equipment stays on what it is attached to while that is on the
   * battlefield (CR 101.2 before 701.3 and 704.5n).
   */
  | { k: 'objectCant'; affected: { filter: ObjectFilter } | Ref; what: 'beSacrificed' | 'getCounters' | 'beTargeted' | 'beCountered' | 'enter' | 'becomeUnattached';
      from?: ZoneName[]; counterKind?: string; by?: { spells?: ObjectFilter; who: 'opponents' | 'anyone';
        /** "Hexproof from that color" (CR 702.11e): only a spell or ability whose source has one of these. */
        colors?: Color[] } }
  /** "All damage is dealt to you as though its source had infect" (CR 702.90b, 120.3b): damage to these players gives poison counters. */
  | { k: 'damageAsInfect'; who: PlayerRef }
  /**
   * "Your life total can't change" (CR 119.7, 119.8). only: just gains or just losses.
   * exceptCombatDamage: combat damage still takes life ("can't be reduced by sources other than combat damage").
   */
  | { k: 'lifeCantChange'; who: PlayerRef; only?: 'gain' | 'lose'; exceptCombatDamage?: true;
      /** "Damage doesn't cause you to lose life": only the loss damage would cause (CR 120.3a). */
      damageOnly?: true }
  /** "If you would draw a card while your library has no cards in it, you win the game instead" (CR 104.2b). */
  | { k: 'winOnEmptyDraw'; who: PlayerRef }
  /** "You draw a card during each opponent's draw step" (CR 504.1): a draw of its own, not a trigger. */
  | { k: 'drawInOthers' }
  /** "No more than one creature can attack ~ each combat" (CR 508.1c). */
  | { k: 'attackLimit'; affected: Ref; n: number }
  | { k: 'maxHandSize'; who: PlayerRef; n: number | null }                              // CR 402.2; null is no maximum
  /** "Skip your draw step", "players skip their untap steps" (CR 500.11, 614.10): each such step or phase of those players does not happen. */
  | { k: 'skip'; who: PlayerRef; what: Exclude<SkipWhat, 'turn'> }
  /**
   * "You may cast creature spells from the top of your library", "you may play lands from your
   * graveyard" (CR 601.2a, 601.3, 305.1): zone 'library' is its top card only. play: "play", so a
   * land that fits may be played from there too (a filter that names lands says so by itself).
   */
  | { k: 'castFrom'; zone: ZoneName; cards: ObjectFilter; who: PlayerRef; play?: true;
      /** "Once during each of your turns, you may cast ...": only during its controller's own turns, and one spell a turn by this permission (castWays.ts). */
      oncePerTurn?: true; yourTurn?: true;
      /** "By paying life equal to its mana value rather than paying its mana cost" (CR 118.9): said of cards in hand, the only use of zone 'hand'. */
      payLife?: true;
      /** Of zone 'exile': only cards with this kind of counter, whoever owns them (CR 122.2). */
      counter?: string;
      /** With counter: only those this player's own abilities put it on. */
      mine?: true;
      /** "Mana of any type can be spent to cast it" (CR 609.4b); 'color': of any color, so colorless stays. */
      anyMana?: true | 'color' }
  /**
   * "Whenever enchanted land is tapped for mana, its controller adds an additional {G}", "whenever you tap a
   * land for mana, add one mana of any type that land produced": triggered mana abilities (CR 605.1b), added
   * with the land's own mana (mana.ts). on: the enchanted land, or each land of the source's controller.
   */
  | { k: 'tapBonus'; on: 'enchanted' | 'yours'; add: (Color | 'C')[] | 'produced';
      /** "Whenever you tap a Swamp for mana": only lands of this type. */
      of?: string }
  /** "You may cast creature spells as though they had flash" (CR 601.3b). */
  | { k: 'flashFor'; spells: ObjectFilter; who: PlayerRef }
  /** "You may look at the top card of your library any time" (CR 401.5): only those players see it (view.ts). */
  | { k: 'lookAtTop'; who: PlayerRef }
  /** "Play with the top card of your library revealed" (CR 701.20): everyone sees it. */
  | { k: 'revealTop'; who: PlayerRef }
  /**
   * On the card itself: "You may cast ~ for {W}{U} if ..." (CR 118.9): a cost that may be paid
   * rather than the mana cost while cond holds, from the zone from when said.
   */
  | { k: 'altCost'; cost: CostIR; cond?: ConditionIR; from?: ZoneName }
  /** On the spell itself (the static ability's zone is 'stack'): CR 101.2, "can't be countered". */
  | { k: 'cantBeCountered' }
  /** On the spell itself: "As an additional cost to cast this spell, ..." (CR 601.2b, 601.2f). optional: "you may ..." (CR 118.8), asked as the spell is cast. */
  /** or: "discard a card or pay 3 life": the caster pays one of the two (CR 601.2b, 601.2h). */
  | { k: 'additionalCost'; cost: CostIR; optional?: true; or?: CostIR;
      /** "As though it had flash if you pay ... more": owed only when a sorcery could not be cast now (CR 601.3c). */
      forFlash?: true }
  /** "As though it had flash if it targets a commander": cast early, it may target only those (CR 601.3c). */
  | { k: 'flashIfTargets'; filter: ObjectFilter }
  /** "Companion": a condition on the deck that offers the card from outside the game, which this table has not. Nothing on the table changes (CR 702.139). */
  | { k: 'companion'; text: string }
  /** "Mana abilities of this land cost an additional 1 life to activate" (CR 601.2f, 118.8). */
  | { k: 'manaLifeCost'; n: number }
  /** "You may sacrifice any number of nonland permanents. Costs {1} less for each": asked as how many times (CR 601.2b, 601.2f). */
  | { k: 'sacrificeForLess' }
  /** The first tokens its controller would create each turn may be copies of the equipped creature instead (CR 614.1a). */
  | { k: 'copyEquippedTokens' }
  /** A planeswalker that can't be attacked (CR 508.1a, 101.2). */
  | { k: 'cantBeAttacked'; affected: Ref }
  /**
   * On the spell itself: "Cast this spell only if ...", "only during combat" (CR 601.3, 101.2). It
   * can't be cast while cond does not hold, or outside the steps of during (in your own turn with yourTurn).
   */
  | { k: 'castOnlyIf'; cond?: ConditionIR; during?: Step[] }
  | { k: 'manual'; text: string };

/** What a player can be made to skip (CR 500.11): a turn, a step of the beginning phase, or the combat phase. */
export type SkipWhat = 'turn' | 'untap' | 'upkeep' | 'draw' | 'combat';

/** The rule changes that are about players; a resolving effect can make one for a while (StepIR playerRule). */
export type PlayerRuleIR = Extract<RuleModIR, { k: 'playerCant' | 'objectCant' | 'lifeCantChange' | 'damageAsInfect' | 'extraLandDrops' | 'costChange' | 'flashFor' | 'maxHandSize' }>;
/**
 * The combat rules a resolving effect can make for a while (StepIR combatRule), said of the
 * objects the instruction names:
 *  - cantBeBlockedBy: as the static rule of the same name (CR 509.1b);
 *  - mustBlock: it blocks if able (CR 509.1c); whom: that creature in particular ("blocks ~ this combat if able");
 *  - lure: every creature able to block it does so (CR 509.1c);
 *  - extraBlocks: it can block that many more creatures, null any number (CR 509.1a);
 *  - cantAttackYou: it can't attack the player who made the effect; said of a described group it holds
 *    for whatever fits as attackers are declared (CR 508.1c, 611.2c: no characteristic is changed);
 *  - attackCost, blockCost: it can't attack, or block, unless its controller pays cost for it (CR 508.1g, 509.1d).
 */
export type CombatRuleIR =
  | { k: 'cantBeBlockedBy'; by: ObjectFilter; unlessBy?: ObjectFilter[]; byPower?: Comparison }
  | { k: 'mustBlock'; whom?: Ref }
  | { k: 'lure' }
  | { k: 'attackCost' | 'blockCost'; cost: CostIR; /** "can't attack or block unless ...": the same cost to block as well. */ alsoBlock?: true }
  | { k: 'extraBlocks'; n: number | null }
  /** "can't be blocked by more than one creature this turn" (CR 509.1b). */
  | { k: 'maxBlockers'; n: number }
  /** "attack you this turn if able" (CR 508.1d): a requirement to attack the player who made the effect. */
  | { k: 'mustAttackYou' }
  | { k: 'cantAttackYou' };

/**
 * "One mana of any color that a land an opponent controls could produce", "of any type that a land
 * you control could produce" (CR 106.7): whose lands are looked at, and whether colours only or
 * every type (colourless too). Worked out as the mana is made (couldProduce.ts).
 */
export interface LandsMana { lands: 'you' | 'opponent'; of: 'color' | 'type';
  /** "A Gate you control could produce": only lands of this type. */
  subtype?: string }

/** What mana does when it is spent on a spell (StepIR addMana whenSpent). */
export interface ManaSpentIR { on?: ObjectFilter; sharesCommanderType?: true; effect: EffectIR; text: string }

/** What mana may be spent on (CR 106.6); manual is shown to the player and not enforced. */
export type SpendRestrictionIR =
  | { k: 'spells'; filter?: ObjectFilter; /** "spells you don't own". */ notOwned?: true }
  | { k: 'abilities'; filter?: ObjectFilter }
  | { k: 'spellsOrAbilities'; filter: ObjectFilter;
      /** "to cast artifact spells or activate abilities": the abilities may be of any source; only the spells must fit filter. */
      anyAbility?: true }
  | { k: 'manual'; text: string };

// ---------------------------------------------------------------------------------------------
// Replacement effects (CR 614, 615)
// ---------------------------------------------------------------------------------------------

/** The kinds of event a replacement effect can watch. */
export type ReplacedEvent = 'mill' | 'zoneChange' | 'damage' | 'enter' | 'draw' | 'counters' | 'token' | 'life' | 'skip'
  /** "would scry" (CR 701.22), and "a triggered ability ... triggers" (CR 603.2d: not a replacement by the rules, kept here because it is read and applied the same way). */
  | 'scry' | 'triggerFires'
  /** "If you would proliferate, proliferate, then proliferate instead" (CR 701.34, 614.1a). */
  | 'proliferate';

/** Which events of that kind it applies to. Every field given must hold. */
export interface EventFilter {
  /** "Would be put into a graveyard from anywhere" (CR 614.6): a zone change from whatever zone, not only the battlefield's. */
  anyZone?: true;
  /** The object moved, damaged, entering or getting counters; 'self' is the source. */
  what?: ObjectFilter | 'self';
  /** Counters: who would put them ("if you would put", "if an opponent would put"), on a permanent or a player alike. */
  by?: 'you' | 'opponent';
  from?: ZoneName[];
  to?: ZoneName[];
  /** The player drawing, gaining or losing life, or being damaged. */
  player?: PlayerRef;
  combat?: boolean;
  /** Only this physical card: the commander rule (CR 903.9b). */
  card?: string;
  /** Draws: "except the first one you draw in each of your draw steps" (CR 504.1). */
  notFirstOfDrawStep?: true;
  /** Trigger doubling: only abilities a player's drawing a card caused to trigger. */
  drawn?: true;
  /** Trigger doubling and stopping: only abilities an object that fits entering, or dying, caused to trigger (CR 603.2d). */
  cause?: { evs: ('enters' | 'dies')[]; filter: ObjectFilter };
  /** Damage: the source that would deal it ('self': the source of this effect). Trigger doubling: the source of the ability. */
  source?: ObjectFilter | 'self';
  /** Damage: only damage that would be dealt to a player, or only to a permanent. */
  recipient?: 'player' | 'permanent';
  /** Counters: only counters of this kind ("+1/+1"). */
  counter?: string;
  /** Life: only life that would be gained, or lost. */
  life?: 'gain' | 'lose';
  /** The player is the controller of what the source is attached to ("enchanted creature's controller"). */
  attachedController?: true;
}

/** What happens instead. */
export type ReplacementOutcome =
  | { k: 'entersTapped' }
  | { k: 'entersPrepared' }
  | { k: 'entersWithCounters'; kind: string; n: Quantity }
  /** "That player loses that much life instead" of gaining it (CR 614.1a). */
  | { k: 'loseInstead' }
  /** "Gates you control enter untapped": whatever would have it enter tapped (its controller applies this last, CR 616.1). */
  | { k: 'entersUntapped' }
  /** "As ~ enters, remove all counters from all permanents. ~ enters with a counter of this kind for each removed" (CR 614.1c, 122). */
  | { k: 'takesCounters'; kind: string }
  | { k: 'moveInstead'; to: ZoneName;                  // "exile it instead", commander to the command zone
      /** Another ability of the same card speaks of the cards "exiled with ~" (CR 607.2a): the source remembers what this effect exiled. */
      linked?: true;
      /** "... exile that card and create a 2/2 black Zombie creature token": what the source's controller gets as well. */
      token?: TokenSpec;
      /** "... instead exile it and you gain 2 life". */
      life?: number }
  /** countersOnIt: "put a +1/+1 counter on that creature for each 1 damage prevented this way". */
  | { k: 'prevent'; n: Quantity | 'all'; countersOnIt?: string }   // CR 615
  | { k: 'change'; by: Quantity; times?: number }      // "that much plus 1", "twice that many"
  /** "All damage that would be dealt to you is dealt to enchanted creature instead" (CR 614.9). */
  | { k: 'redirect' }
  | { k: 'skip' }                                      // CR 614.10
  /**
   * "As ~ enters, choose a color" (a creature type, a card name, a player, an opponent, one of the
   * anchor words in options), CR 614.12: its controller chooses as it enters and the choice stays
   * with the permanent (GameObject.chosen, chosen.ts) for its other abilities (CR 607.2d). n: how
   * many creature types ("choose two creature types"), one when absent.
   */
  | { k: 'chooseAsEnters'; of: 'color' | 'creatureType' | 'cardName' | 'player' | 'opponent' | 'word'; n?: number; options?: string[];
      /** "a color other than green": the colour that may not be chosen. */
      except?: Color }
  /** "If it would die, instead return it to the battlefield tapped": it comes back as a new object and never was in a graveyard (CR 614.6, 400.7). */
  | { k: 'returnInstead'; tapped?: true; counters?: { kind: string; n: number } }
  /** "If you would draw a card, you may untap a permanent instead" (CR 121.6, 614.1a): asked for each draw while a tapped permanent fits filter. */
  | { k: 'untapInstead'; filter: ObjectFilter }
  /** "You may instead choose land or nonland and reveal cards until you reveal a card of the chosen kind": asked for each draw. */
  | { k: 'revealKindInstead' }
  /** Tokens: "those tokens plus an additional 1/1 Soldier token" (CR 111.1, 614.1a). */
  | { k: 'also'; token: TokenSpec; n: Quantity }
  /** Tokens: "that many ... tokens are created instead", "instead create one of each": each of these, as many as the group had. */
  | { k: 'otherTokens'; tokens: TokenSpec[] }
  /** "would scry, that player instead loses 2 life": these instructions take the event's place; "that player" is the player of the event. */
  | { k: 'instead'; effect: EffectIR }
  /** "As ~ enters, choose an opponent. ~ enters under their control" (CR 110.2, 614.12): its controller chooses as it enters (control.ts). */
  | { k: 'entersUnder'; who: 'chosenOpponent' }
  /**
   * "You may have ~ enter as a copy of ..." (CR 707.5): of says what may be copied (its zone when not
   * the battlefield), mods the exceptions, keepOwn "except it has ~'s other abilities".
   */
  | { k: 'entersAsCopy'; of: ObjectFilter; mods: Modification[]; tapped?: true; untilEOT?: true; keepOwn?: true }
  | { k: 'manual'; text: string };

/** unless: the replacement does not apply while this holds ("enters tapped unless you control ...", CR 614.1c). */
export interface ReplacementIR { event: ReplacedEvent; match: EventFilter; apply: ReplacementOutcome; optional?: true; unless?: ConditionIR;
  /** "~ escapes with ..." (CR 702.138d): only for a spell cast for its escape cost, as it enters. */
  escaped?: true;
  /**
   * With entersTapped on the permanent itself: "As ~ enters, you may reveal a Dragon card from your
   * hand. ~ enters tapped unless you revealed a Dragon card this way [or ...]" and "... If you don't,
   * ~ enters tapped" (CR 614.1c, 614.12): its controller may reveal a card from hand that fits, and
   * then it does not enter tapped (enterReveal.ts).
   */
  unlessReveal?: ObjectFilter;
  /** With entersTapped: "As ~ enters, you may pay 2 life. If you don't, it enters tapped" (CR 614.1c, 119.4; enterReveal.ts). */
  unlessPayLife?: number;
  /** "Once each turn, if ...": it applies to one event a turn. */
  limit?: 'oncePerTurn' }

// ---------------------------------------------------------------------------------------------
// Targets, tokens, durations
// ---------------------------------------------------------------------------------------------

/**
 * One "target ..." phrase (CR 115.1). what: objects (filtered), players, or either ("any
 * target", CR 115.4, with filter narrowing the objects). min and max count the targets ("up to
 * two" is 0..2). Never guessed: a phrase the compiler cannot read makes the whole ability 'none'.
 */
export interface TargetReq {
  what: 'object' | 'player' | 'any';
  filter?: ObjectFilter;
  players?: 'any' | 'opponent' | 'you';
  min: number;
  max: number;
  /** "Up to X target creatures": the most is this amount as the targets are chosen (CR 601.2c, 603.3d; division.ts announcedReqs), and max only bounds it. */
  upTo?: Quantity;
  /** "that share a creature type" among these targets; with shareWithPrevious, "that shares a card type with it", the one before (CR 601.2c). */
  share?: 'creatureType' | 'cardType';
  shareWithPrevious?: true;
  /** With share, filled in as the targets are asked for: the types each permanent has. */
  kinds?: Record<string, string[]>;
  /** With upTo, "X target creatures": exactly that many, not fewer (CR 601.2c). */
  exactly?: true;
  /** "target spell with a single target" (CR 115.7). */
  singleTargetSpell?: true;
  /**
   * "another target creature", "up to two other target players", said after an earlier "target" of
   * the same spell or ability: none of the targets chosen for the requirements before this one
   * (CR 601.2c, 115.3; targetChoice.ts). Not "another" meaning "other than this permanent": that is
   * filter.other.
   */
  apart?: true;
  /**
   * "For each opponent, ... target ... that player controls": at most one of each such player's
   * (CR 601.2c). min 1 is one of each such player's who has a legal target; min 0 ("up to one
   * target", "for any number of opponents") may leave any of them out.
   */
  onePer?: 'opponent' | 'player';
  /** With onePer, filled in as the targets are asked for: what each such player controls (division.ts). */
  groups?: string[][];
  /** "target creature or spell", "target spell or permanent": also any spell on the stack; filter describes the permanents (CR 115.1). */
  orSpell?: true;
  /**
   * "Its controller chooses target permanent another player controls that shares a card type with
   * it": the controller of what the ability is about chooses, among what others control (CR 115.1, 601.2c).
   */
  ofItsController?: true;
  /** "target spell or ability": abilities on the stack too (CR 115.1, 113.1). */
  orAbility?: true;
  /** The phrase as written, for the prompt. */
  text: string;
}

/** A token as card text describes it (CR 111.4); zones.createToken gets a TokenDef made from it. */
export interface TokenSpec {
  /** Defaults to the subtypes plus "Token" (CR 111.4). */
  name?: string;
  colors: Color[];
  supertypes: Supertype[];
  types: CardType[];
  subtypes: string[];
  power?: Quantity;
  toughness?: Quantity;
  abilities: AbilityIR[];
  /** A predefined token (CR 111.10), by name: "Treasure", "Food", "Clue". */
  predefined?: string;
  /** A related token of the owner's database to take art and values from. */
  def?: DefKey;
  /** "A token that's a copy of ...": the copiable values of that object (CR 707.2, 111.4). */
  /** copyOf each: one token for every object that matches. */
  copyOf?: Ref;
  /**
   * With copyOf, "except it isn't legendary", "except it's a 1/1", "except it's a Spirit in addition
   * to its other types", "except it has haste" (CR 707.9): changes made as part of the copying,
   * so they are copiable values of the token (CR 707.9a-b), applied in order. Only modifications
   * that need nothing worked out: removeTypes, addTypes, setTypes, setPT with numbers, setColors, addAbilities.
   */
  except?: { mods: Modification[]; halve?: true };
}

/** How long a one-shot effect's continuous part lasts (CR 611.2a); state.EffectDuration is the stored form. */
export type Duration = 'untilEOT' | 'untilYourNextTurn' | 'whileSource' | 'permanent'
  /**
   * Until a moment of a later turn of the controller's (CR 611.2a-b): through their next turn (it
   * ends with that turn's "until end of turn" effects, CR 514.2), or until their next end step or
   * upkeep begins (this turn's when it is still to come).
   */
  | 'untilEndOfYourNextTurn' | 'untilYourNextEndStep' | 'untilYourNextUpkeep'
  /**
   * "For as long as you control ~" (CR 611.2b): as whileSource ("until ~ leaves the battlefield"),
   * and it also ends when another player gains control of the source (ContinuousEffect.youControl).
   */
  | 'whileYouControlSource';

// ---------------------------------------------------------------------------------------------
// Small builders for IR supplied as data (Stage 1 cards, intrinsic abilities, tests)
// ---------------------------------------------------------------------------------------------

/** The span of an ability that was not read from text. */
export function dataSpan(text: string): Span {
  return { line: 0, from: 0, to: text.length, text };
}

/** A keyword ability given as data, fully understood. */
export function keywordAbility(kw: KeywordId, extra: { n?: number; x?: Quantity; cost?: CostIR; filter?: ObjectFilter; arg?: string } = {}): AbilityOf<'keyword'> {
  return { kind: 'keyword', kw, conf: 'understood', span: dataSpan(kw), ...extra };
}

/**
 * "{T}: Add ..." as data: each argument is one choice of what a tap makes, so
 * tapForMana('G') adds {G}, tapForMana('W', 'U') adds {W} or {U}, tapForMana('CC') adds {C}{C}.
 * The intrinsic ability of a basic land type is tapForMana of its color (CR 305.6).
 */
export function tapForMana(...choices: string[]): AbilityOf<'activated'> {
  const parsed = choices.map((c) => [...c.toUpperCase()] as ManaChoice);
  const text = '{T}: Add ' + parsed.map((c) => c.map((m) => '{' + m + '}').join('')).join(' or ') + '.';
  return {
    kind: 'activated', conf: 'understood', span: dataSpan(text),
    cost: { tap: true, parts: [] },
    effect: { steps: [{ op: 'addMana', choices: parsed, n: 1 }] },
    mana: true, timing: 'instant',
  };
}

/** The mana a basic land type makes (CR 305.6); undefined for any other subtype. */
export const BASIC_LAND_MANA: Readonly<Record<string, Color>> = {
  Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G',
};

/**
 * The subtypes that are not creature types (CR 205.3g-k: artifact, enchantment, land and battle
 * types), lower case: what stays when only the creature types are replaced. A subtype a homemade
 * set invents for an artifact or a land is taken for a creature type.
 */
export const OTHER_SUBTYPES: ReadonlySet<string> = new Set([
  'attraction', 'blood', 'bobblehead', 'clue', 'contraption', 'equipment', 'food', 'fortification', 'gold', 'incubator', 'junk', 'map',
  'powerstone', 'treasure', 'vehicle',
  'aura', 'background', 'cartouche', 'case', 'class', 'curse', 'role', 'room', 'rune', 'saga', 'shard', 'shrine',
  'cave', 'desert', 'forest', 'gate', 'island', 'lair', 'locus', 'mine', 'mountain', 'plains', 'power-plant', 'sphere', 'swamp', 'tower', 'town', "urza's",
  'siege',
]);
