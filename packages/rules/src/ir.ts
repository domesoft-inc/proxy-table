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
  'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'infect', 'wither', 'toxic', 'cycling', 'flashback', 'cleave', 'awaken', 'buyback', 'devoid', 'exalted',
  // CR 702.73: every creature type, wherever the object is (creatureTypes.ts).
  'changeling',
] as const;
/**
 * Keywords the engine carries out through keywordAbilities.ts (the abilities they stand for),
 * keywordEnters.ts (riot's choice, vanishing's counters) and kicker.ts. rampage, renown and
 * vanishing take n (vanishing may have none, CR 702.63b); kicker takes a cost.
 */
export const MORE_KEYWORDS = [
  'riot', 'melee', 'rampage', 'renown', 'vanishing', 'kicker',
  // Destroyed in place of the permanent it enchants (destruction.ts, CR 702.89); a Rebel for an Equipment (keywordAbilities.ts, CR 702.163).
  'umbraArmor', 'forMirrodin',
  // Alternative costs with a condition (castWays.ts): both take a cost.
  'spectacle', 'escape',
  // An alternative cost that gives haste and returns the permanent at the next end step (dash.ts, CR 702.109): takes a cost.
  'dash',
  // An alternative cost after which the permanent is sacrificed as it enters (castWays.ts, keywordAbilities.ts, CR 702.74): takes a cost.
  'evoke',
  // An alternative cost with which "target" in the spell's text is "each" (castWays.ts, casting.effectSteps, CR 702.96): takes a cost.
  'overload',
  // From the graveyard, by exiling the card (keywordAbilities.ts): encore (CR 702.141), embalm (CR 702.128), eternalize (CR 702.129). Each takes a cost.
  'encore', 'embalm', 'eternalize',
  // Copies of the spell (copyKeywords.ts): gravestorm (CR 702.69), demonstrate (CR 702.144).
  'gravestorm', 'demonstrate',
  // Job select (CR 702.182) and echo (CR 702.30, takes a cost) through keywordAbilities.ts.
  'jobSelect', 'echo',
  // Something besides mana helps to pay (convoke.ts): artifacts tapped (CR 702.126), cards exiled from the graveyard (CR 702.66).
  'improvise', 'delve', 'warp',
  // A cast trigger that copies the spell (copyKeywords.ts, CR 702.40); cascade (CR 702.85) is carried out the same way.
  'storm',
  // The city's blessing (blessing.ts, CR 702.131).
  'ascend', 'storied',
  // Suspend N—cost (suspend.ts): n and a cost; neither on a card that was given suspend in exile (CR 702.62).
  'suspend',
  // An alternative cost that gives haste and a card as it dies, and sacrifices the permanent at the next end step (dash.ts, CR 702.152): takes a cost.
  'blitz',
  // Cast as an Aura for its bestow cost, a creature again when unattached (bestow.ts, CR 702.103): takes a cost.
  'bestow',
  // Cast for its mutate cost it merges with a creature (mutate.ts, CR 702.140): takes a cost.
  'mutate',
  // Cast face down as a 2/2 for {3} and turned up later (faceDown.ts, CR 702.37, 702.168): each takes the cost of turning it up.
  'morph', 'megamorph', 'disguise',
  // Exiled face down from the hand for {2}, and cast on a later turn for its foretell cost (foretell.ts, CR 702.143): takes a cost.
  'foretell', 'plot', 'madness', 'entwine', 'disturb', 'castConverted', 'prowl', 'surge', 'freerunning', 'sneak', 'emerge', 'levelUp', 'jumpStart', 'aftermath', 'casualty', 'conspire', 'splice', 'miracle', 'saddle', 'prototype', 'startEngines', 'daybound', 'nightbound',
  // A counter for attacking the player with the most life (keywordAbilities.ts, CR 702.105).
  'dethrone',
  // Through keywordAbilities.ts: annihilator N (CR 702.86), afflict N (702.130), bushido N (702.45), battle cry (702.91), training (702.149), decayed (702.147).
  'annihilator', 'afflict', 'bushido', 'battleCry', 'training', 'decayed',
  // Through keywordAbilities.ts: ingest (CR 702.115), provoke (702.39).
  'ingest', 'provoke',
  // Counters on a creature as it enters, and its own abilities to another creature (keywordAbilities.ts, CR 702.165): takes a number.
  'backup',
  // The group's own keyword (keywordAbilities.ts).
  'syphon',
  // Token copies attacking each other opponent (effects/myriad.ts, CR 702.116).
  'myriad',
  // Mobilize N (keywordAbilities.ts, CR 702.181) and hideaway N (effects/hideaway.ts, CR 702.75): both take n.
  'mobilize', 'hideaway', 'firebending',
  // Mentor (CR 702.134), evolve (CR 702.100) and fabricate (CR 702.123) through keywordAbilities.ts; landwalk (CR 702.14) in rules.ts.
  'mentor', 'evolve', 'fabricate', 'soulbond',
  // A cost paid any number of times: squad copies the permanent (CR 702.157), replicate the spell (CR 702.56). Both take a cost.
  'squad', 'replicate',
  // Kicker paid any number of times (CR 702.33c); the permanent or spell counts them.
  'multikicker',
  // CR 702.26: a rule of the untap step (phasing.ts).
  'phasing',
  // Exiled as it resolves and cast again at the next upkeep (stack.ts, CR 702.88); cast again from the graveyard for a land card (castWays.ts, CR 702.81).
  'rebound', 'paradigm', 'retrace',
  // While the spell is on the stack nobody casts spells or activates abilities, mana abilities aside (playerRules.ts, CR 702.61).
  'splitSecond',
  // Cast from the graveyard for its cost with a creature's power taken off it (castWays.ts, convoke.ts, CR 702.180): takes a cost.
  'harmonize',
  // Cast from the graveyard for its cost and a creature returned to its owner's hand (castWays.ts, CR 702.196): takes a cost.
  'beamMeUp',
  // An alternative cost after which it is no creature while it has time counters (castWays.ts, keywordEnters.ts, CR 702.176): takes n and a cost.
  'impending',
  // A cost for each mode beyond the first (casting.ts, CR 702.120): takes a cost.
  'escalate',
  // Creatures sacrificed as it enters (keywordEnters.ts, CR 702.82): takes n. Milling instead of drawing (replaceTasks.ts, CR 702.52): takes n.
  'devour', 'dredge',
  // Counters an opponent may put on it as it enters (tribute.ts, CR 702.104): takes n. Exiled haunting a creature (effects/haunt.ts, CR 702.55).
  'tribute', 'haunt',
  // Cards of the same name off the top of the library as it is cast: takes n (copyKeywords.ts, CR 702.60).
  'ripple',
  // Creatures without it that block get -1/-1 (keywordAbilities.ts, CR 702.25).
  'flanking',
  // Cast from the graveyard for its cost on the turn it was discarded (castWays.ts, CR 702.187): takes a cost.
  'mayhem',
  // Returned from the graveyard for a turn (keywordAbilities.ts, CR 702.84): takes a cost. A Germ for an Equipment (CR 702.92).
  'unearth', 'livingWeapon',
  // Exploit (CR 702.110) and ninjutsu (CR 702.49), through keywordAbilities.ts; ninjutsu takes a cost.
  'exploit', 'ninjutsu',
  // Another creature tapped for charge counters equal to its power (keywordAbilities.ts, CR 702.184).
  'station',
  // Counters for the colors of mana spent (keywordEnters.ts, CR 702.44).
  'sunburst', 'compleated',
  // Creatures tapped to help pay (convoke.ts, CR 702.51).
  'convoke',
  // A card promised to an opponent as the spell is cast (kicker.ts, CR 702.174).
  'gift',
  // A Saga entered at a chosen chapter (keywordEnters.ts, CR 702.155).
  'readAhead', 'forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk', 'nonbasicLandwalk', 'artifactLandwalk', 'legendaryLandwalk', 'snowLandwalk', 'landwalkOf'] as const;
export const KEYWORD_IDS: readonly KeywordId[] = [...STAGE1_KEYWORDS, ...STAGE4_KEYWORDS, ...MORE_KEYWORDS];
export type Stage1Keyword = (typeof STAGE1_KEYWORDS)[number];
export type Stage4Keyword = (typeof STAGE4_KEYWORDS)[number];
export type KeywordId = Stage1Keyword | Stage4Keyword | (typeof MORE_KEYWORDS)[number];

// ---------------------------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------------------------

/** A cost that is the object's own mana cost, less so much generic mana, with more to pay on top, or {X} for its mana value (RuleModIR spellsHave, cardsHave). */
export interface OwnCost { less?: number; plus?: CostPart[]; value?: true }
/** Keywords that let a card be cast from its owner's graveyard (castWays.ts yardCost). */
export const YARD_WAYS = ['aftermath', 'beamMeUp', 'flashback', 'escape', 'harmonize', 'jumpStart', 'mayhem', 'retrace'] as const satisfies readonly KeywordId[];
/** Alternative costs a rule may give to spells as they are cast (castWays.ts waysGiven). */
export const GIVEN_WAYS = ['blitz', 'emerge', 'prowl', 'freerunning', 'dash'] as const satisfies readonly KeywordId[];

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
  | { kind: 'keyword'; kw: KeywordId; n?: number; /** Kicker only: "X can't be 0". */ xMin?: number; /** "Firebending X, where X is ...": the number, worked out as the ability resolves. */ x?: Quantity; cost?: CostIR;
      /** "The flashback cost is equal to its mana cost" (CR 702.34a), of a keyword given to a card in a graveyard; cost is then what is paid on top of it. A card without a mana cost cannot be cast so (CR 118.6). */
      ownManaCost?: true; filter?: ObjectFilter; arg?: string;
      /** Equip, and crew its limit: what is said of the ability after its cost, as on any activated ability. */
      less?: AbilityOf<'activated'>['less']; limit?: 'oncePerTurn';
      /** Protection and hexproof that a static ability gives: "from each of its colors"; the filter is then worked out in layer 6 for each permanent (layers.ts, CR 613.1f), and until then nothing fits it. */
      quality?: KeywordQuality;
      /** Protection only: "This effect doesn't remove this Aura" (CR 702.16c): the Aura that gives it stays on; once given, which one. */
      spares?: true | string;
      /** "... doesn't remove Auras", "... Auras and Equipment you control that are already attached to it": all of those; once given, whose (CR 702.16c-d). */
      sparesAll?: 'auras' | 'yours'; sparesOf?: number;
      /** Backup only: the abilities printed below it, which it gives (CR 702.165a). */
      gives?: AbilityIR[]; }
  /** The body of an instant or sorcery (CR 113.3a). */
  /** overload: what it does when its overload cost was paid, the text read with "each" for "target" (CR 702.96a, 612). */
  /** way: what the spell does when cast for that alternative cost, with its text changed (cleave, CR 702.148) or more added to it (awaken, CR 702.113). */
  | { kind: 'spell'; effect: EffectIR; overload?: EffectIR; way?: 'cleave' | 'awaken';
      /** "X can't be 0": the least X it may be cast with (CR 107.3a). */
      xMin?: number }
  /**
   * "Cost: Effect" (CR 113.3b, 602). mana: a mana ability (CR 605.1a), resolved without the
   * stack. loyalty: the loyalty cost of a planeswalker ability (CR 606), which is also sorcery
   * timing and once per turn. zone: where it can be activated from; the battlefield when absent.
   */
  | { kind: 'activated'; cost: CostIR; effect: EffectIR; mana: boolean; loyalty?: number;
      /** A loyalty cost of X counters, "-X:" or "+X:" (CR 606.4, 107.3); loyalty is then 0 and X is announced. */
      loyaltyX?: '+' | '-';
      /** "This ability costs {N} less to activate for each ..." or "... if ..." (CR 602.2b, 601.2f): n generic less, per each, while cond holds. */
      less?: { n: number; per?: Quantity; cond?: ConditionIR;
        /** "... costs {1}{U} less ...": the mana of a color beside the generic n (CR 118.7c-d). */
        colored?: CostSymbol[];
        /** "... costs {1} more to activate for each card in your hand": so much dearer, not cheaper. */
        more?: true;
        /** "... if it targets a colorless creature": only with such a target. */
        targets?: ObjectFilter;
        /** "... for each color of the creature it targets", "where X is the power of the creature it targets"; any other word is a kind of counter on it. */
        of?: 'power' | 'colors' | { counter: string } };
      timing: 'instant' | 'sorcery'; limit?: 'oncePerTurn'; zone?: ZoneName;
      /** "Activate only if ~ is on the battlefield or in your graveyard" (CR 113.6b): from the graveyard too, where its owner may. */
      yardToo?: true;
      /** "X can't be 0". */
      xMin?: number;
      /** "Exhaust — ...": activated only once for as long as it is that object (CR 702.177a). */
      exhaust?: true;
      /** The keyword its card says it with, for what asks for "a boast ability". */
      called?: KeywordAbilityName;
      /** "Power-up — ...": activated only once for as long as it is that object, for its permanent's mana cost less on the turn that entered (CR 702.193a). */
      powerUp?: true;
      /** "This ability can't be copied" (CR 707.10). */
      noCopy?: true;
      /** "Activate only once" (CR 602.5b): the same limit on an ability that is no exhaust ability. */
      onlyOnce?: true;
      /** "Activate only as an instant", of a mana ability: only with priority, never while a cost is being paid (CR 605.3a). */
      asInstant?: true;
      /** "Activate only if ..." (CR 602.5): the ability cannot be activated while this does not hold. */
      cond?: ConditionIR;
      /** "Activate only during combat", "only during the declare blockers step" (CR 602.5b): the steps it can be activated in. */
      during?: Step[];
      /** "Activate only twice each turn" (CR 602.5b): how many times each turn; once is limit. */
      perTurn?: number;
      /** "Any player may activate this ability", "any opponent may ..." (CR 602.2, 113.8): who besides, or instead of, the source's controller. The player who activates it controls it on the stack. */
      who?: 'anyOpponent' | 'anyPlayer';
      /** Activated from the hand by revealing the card, which stays revealed until the ability has left the stack (ninjutsu, CR 702.49a-b; view.ts canSee). */
      shown?: true;
      /**
       * Not an activated ability by the rules but a special action written like one (CR 116.2f): once
       * its cost is paid it is carried out at once, without the stack. suspend: exile the card from
       * its owner's hand with n time counters, any time they could cast it (CR 702.62a; suspend.ts).
       */
      special?: { k: 'suspend'; n: number | 'x' }
        /** Foretelling the card (foretell.ts, CR 702.143a). */
        | { k: 'foretell' }
        /** Plotting the card (plot.ts, CR 702.170a). */
        | { k: 'plot' }
      /** Turning a face-down permanent face up, any time its controller has priority (CR 701.58b, 702.37e, 116.2b; cloak.ts); mega: with a +1/+1 counter (CR 702.37b). */
        | { k: 'turnUp'; mega?: true }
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
  | { kind: 'replacement'; rep: ReplacementIR; /** "As long as ~ is in your graveyard, each Human creature you control enters with ...": it works from there and nowhere else (CR 113.6b). */ inYard?: true }
  /** A deck-building rule the card carries (CR 903.3, 702.124, 100.2a). */
  // (chooseBackground: CR 702.124k, about which cards may be commanders together; nothing during play.)
  | { kind: 'deckRule'; rule: 'partner' | 'partnerWith' | 'anyNumber' | 'canBeCommander' | 'chooseBackground' | 'doctorsCompanion' | /** "A deck with this commander can have any land cards": arg says which cards, whatever their color identity (CR 903.5c). */ 'otherColors'; arg?: string }
  /** Text the engine could not read; conf is always 'none'. */
  | { kind: 'unread'; text: string }
);
export type AbilityKind = AbilityIR['kind'];

/** Whether an ability that says where it works (zone, alsoIn) works in this zone (CR 113.6); the battlefield when it says nothing. */
export function worksIn(a: { zone?: ZoneName; alsoIn?: ZoneName[] }, zone: ZoneName): boolean {
  return (a.zone ?? 'battlefield') === zone || (a.alsoIn !== undefined && a.alsoIn.includes(zone));
}
/**
 * The "as long as" condition of a static ability, with "it" as what the ability changes: "~ has hexproof as long as it
 * entered this turn", "enchanted creature can't attack unless it ...". A static ability has no event for "it" to be of.
 */
export function conditionOf(a: { mods: StaticIR[]; cond?: ConditionIR }): ConditionIR | undefined {
  if (!a.cond) return undefined;
  const said = a.mods.map((m) => ('rule' in m ? ('affected' in m.rule ? m.rule.affected : undefined) : m.affected));
  const ref = said[0];
  if (!ref || !('t' in ref) || !['self', 'enchanted', 'equipped'].includes(ref.t) || !said.every((x) => x && 't' in x && x.t === ref.t)) return a.cond;
  const settle = (c: ConditionIR): ConditionIR => {
    switch (c.c) {
      case 'is': return c.what.t === 'it' ? { ...c, what: ref } : c;
      case 'turnFact': return 'what' in c.fact && c.fact.what.t === 'it' ? { ...c, fact: { ...c.fact, what: ref } } : c;
      case 'not': return { ...c, cond: settle(c.cond) };
      case 'all': case 'any': return { ...c, conds: c.conds.map(settle) };
      default: return c;
    }
  };
  return settle(a.cond);
}
export type AbilityOf<K extends AbilityKind> = Extract<AbilityIR, { kind: K }>;

// ---------------------------------------------------------------------------------------------
// Costs (CR 118)
// ---------------------------------------------------------------------------------------------

/**
 * A cost. mana uses the shared CostSymbol list ({X} included, CR 107.3); tap and untap are the
 * {T} and {Q} symbols (CR 107.5, 107.6); parts are everything else, paid in any order (CR 601.2h).
 */
/** What made the mana a cost takes (state.ts ManaUnit keeps it). */
export type MadeOnly = 'creature' | 'basicLand' | 'treasure';
export interface CostIR {
  mana?: CostSymbol[]; tap?: true; untap?: true; parts: CostPart[];
  /**
   * The part of mana that is a waterbend cost (CR 701.67): for each generic mana of it, an untapped
   * artifact or creature may be tapped instead. Once some have been tapped, what is left of it.
   */
  waterbend?: CostSymbol[];
  /**
   * "Spend only black mana on X" (part x), "Spend only mana of the chosen color to activate this ability" (part all): which
   * mana pays for the X, or for all that is generic (CR 107.3, 601.2f). Of an additionalCost with nothing else in it: of the spell's own cost.
   */
  only?: { part: 'x' | 'all'; colors?: Color[]; chosenColor?: true };
  /** Of an alternative cost, "Spend only mana produced by Treasures to cast it this way" (CR 106.6, 118.9). */
  madeOnly?: MadeOnly;
  /** Paid as an effect resolves, to attack or block, or for a special action: what bars costs of casting and activating (payBan) does not touch it (costs.ts freed). */
  free?: true;
}
/** What cards or permanents given together have in common: a card type (CR 205.2a), a color (CR 105.2), one name, or each a name of its own (CR 201.2b); yard: the one graveyard they lie in, anybody's (CR 404.2). */
export type Alike = 'cardType' | 'creatureType' | 'color' | 'name' | 'names' | 'yard';

export type CostPart =
  /** toGraveyard: "Put a creature card exiled with ~ into its owner's graveyard" (CR 118.1, 607.2a). */
  /** toLibrary: "Put a card from your hand on top of your library" (CR 118.1, 401.4). */
  /** counterOn: "Blight 1" (CR 701.68a), counters put on n creatures the payer controls; counter says which and how many on each. */
  /** reveal: "reveal an Elf card from your hand" (CR 701.20); with orYours "behold an Elf" (CR 701.4a), which a permanent the payer controls also pays. */
  | { k: 'sacrifice' | 'discard' | 'exile' | 'returnToHand' | 'tapOther' | 'toGraveyard' | 'counterOn' | 'untapOther' | 'reveal' | 'toLibrary'; what: Selection; n: Quantity;
      orYours?: true;
      /** On tapOther only, in a cost with {T}: not the source itself, which {T} taps (CR 118.3). */
      besides?: true;
      /** On exile only, "behold an Elf and exile it" as a spell is cast (CR 701.4a, 607.2a): the permanent the spell becomes has exiled it. */
      linked?: true;
      counter?: { kind: string; n: number | /** "Blight X". */ { x: true } };
      /** "Exile ~ from your graveyard": the card itself, where its ability works from (CR 113.6m). */
      from?: 'graveyard' | 'hand';
      /** On exile only, "the top creature card of your graveyard": the topmost one that fits; nothing is chosen (CR 404.2). */
      top?: true;
      /** On sacrifice only: of a cost that is free (CostIR). */
      free?: true;
      /** On toLibrary only: on the bottom, not on top. */
      bottom?: true;
      /** On toGraveyard only: a card in exile that an opponent owns, into that player's graveyard (CR 400.3). */
      opponents?: true;
      /** On exile only, "collect evidence 4" (CR 701.59a): any number of cards from the payer's graveyard with total mana value this much or more; n is then not used. */
      totalMana?: number;
      /** "Exile one or more cards": with an n of X, which is then not 0 (AbilityIR xMin). */
      some?: true;
      /** On exile only, craft (CR 702.167a-b): from among the permanents you control and the cards in your graveyard. */
      orYard?: true;
      /** With orYard, "one or more": n is the least, and any number more may go. */
      orMore?: true;
      /** "Two that share a card type", "three cards with different names": what those given together must have in common (landTypes.ts goTogether). */
      alike?: Alike;
      /** On discard only, "discard your hand": every card there, however many, also none (CR 701.9); n is then not used. */
      all?: true;
      /** On discard only, "discard a card at random" (CR 701.9b): the game's generator picks as the cost is paid. */
      random?: true;
      /** On the discard of the card itself: it is cycling (CR 702.29a). */
      cycling?: true;
      /**
       * On tapOther only, crew (CR 702.122a): any number of the untapped permanents that fit, with
       * total power this much or more; n is then not used (crew.ts).
       */
      totalPower?: number;
      /** With totalPower: it is saddle (CR 702.171a), and the source itself is none of them. */
      saddle?: true;
      /** With totalPower: it is teamwork (CR 702.194a), an additional cost of a spell; nothing is crewed. */
      team?: true;
      /** Paying this is foraging (CR 701.61a). */
      forage?: true }
  | { k: 'life'; n: Quantity }
  /** "Pay {E}{E}", "pay X {E}": energy counters taken from the payer (CR 107.14, 122.1). */
  | { k: 'removeCounters'; kind: string; n: Quantity;
      /** "from among creatures you control": the payer spreads the removal over these; not from the source itself (CR 118.3). */
      among?: ObjectFilter;
      /** With among: all of them from one such permanent ("remove X counters from a creature you control"); once the payer has said which, that permanent. */
      one?: true | string;
      /** "Remove all charge counters from ~": n is X, and X is how many there are; nobody is asked. */
      all?: true;
      /** "Remove one or more ... counters": with an n of X, which is then not 0 (AbilityIR xMin). */
      some?: true }
  /** "Put a -1/-1 counter on ~": paid by putting them on the source (CR 118.1, 122.1). */
  | { k: 'putCounters'; kind: string; n: Quantity }
  /** "Mill a card" as a cost (CR 701.17): not payable with fewer cards in the library (CR 118.3, 701.17b). */
  /** exile: "exile the top card of your library", which is no milling (CR 406.1). */
  | { k: 'mill'; n: Quantity; exile?: true }
  /** "Unattach ~" (CR 701.3d): payable only while the source is attached to something. */
  | { k: 'unattach'; n: Quantity; /** Of the Equipment that gives the ability (Ref giver). */ giver?: true | string }
  /** "Exert ~" (CR 701.43a): it won't untap during the payer's next untap step. */
  | { k: 'exert'; n: Quantity }
  /** "Pay {E}{E}": that many energy counters off the payer (CR 107.14). */
  | { k: 'energy'; n: Quantity }
  /** "Have an opponent gain 3 life", "have each other player gain 5 life" rather than pay a mana cost (CR 118.9, 119.7): offered once for each opponent there is (castWays.ts), who is then that seat. */
  | { k: 'givesLife'; n: Quantity; who: 'anOpponent' | 'others' | { seat: number } }
  /** A cost the compiler could not read: the ability is at best 'partial' and is paid by hand. */
  | { k: 'unread'; text: string };
/** What a cost part is paid with: this very object, or the payer's choice among matching objects. */
export type Selection = { t: 'self' } | /** "Tap enchanted creature": what the source is attached to, whoever controls it (CR 303.4, 701.26). */ { t: 'host' } | { t: 'giver'; id?: string } | { t: 'choose'; filter: ObjectFilter; /** Chosen before as the cost was: only this object (emerge, CR 702.119c). */ only?: string };

/** The parts that name objects to pay with. */
export type ObjectCostPart = Extract<CostPart, { what: Selection }>;
export const namesObjects = (p: CostPart): p is ObjectCostPart => 'what' in p;

/** The cost with nothing in it (CR 118.5 is a cost of {0}, which is mana: []; this is "no cost"). */
export const NO_COST: CostIR = { parts: [] };

// ---------------------------------------------------------------------------------------------
// Effects (CR 608.2, 610, 701)
// ---------------------------------------------------------------------------------------------

/** "Whenever ~ deals (combat) damage", with nothing said of what is damaged: once for all that one source deals at the same time (CR 603.2c). */
export const dealsAny = (w: { ev: string; whose?: unknown; victim?: unknown; oneOrMore?: true }): boolean => w.ev === 'dealsDamage' && w.whose === undefined && w.victim === undefined && !w.oneOrMore;

/** "Whenever you discard one or more cards", "... one or more creature cards are put into your graveyard": the ability knows how many (CR 603.2c), "that many" in what follows. */
export const countsMoved = (w: TriggerIR): boolean => w.oneOrMore === true && w.nth === undefined && (w.more?.time === undefined || (w.more.time[0] === '=' && w.more.time[1] === 1)) && ['discards', 'putIntoGraveyard', 'leavesGraveyard', 'exiled', 'dies', 'leaves', 'enters', 'sacrificed', 'mills', 'untapped'].includes(w.ev);

/** The instructions of a spell or ability, carried out in order (CR 608.2c). */
export interface EffectIR { steps: StepIR[] }

export type StepIR =
  | { op: 'damage'; n: Quantity; to: Ref; from?: Ref;                                   // CR 120
      /** "This damage can't be prevented" (CR 615.12): prevention effects and protection do not stop it. */
      unpreventable?: true;
      /** "If X is 5 or more, the damage can't be prevented": only then. */
      unpreventableIf?: ConditionIR;
      /** "Excess damage is dealt to that creature's controller instead" (CR 120.4a): always, or only when the source has trample. */
      spill?: 'always' | 'trample';
      /**
       * "n damage divided as you choose among ...": n is the whole amount and to is one target
       * requirement; how it is split is announced with the targets (CR 601.2d, StackData.division),
       * each target getting at least 1.
       */
      divide?: true;
      /** "Divided evenly, rounded down, among ...": n is the whole amount, shared as it is dealt among what to still names then (CR 107.1a). */
      evenly?: true;
      /**
       * On the first of the two instructions one sentence becomes when its source is "it" ("it deals 1
       * damage to each creature and each opponent"): what it damages does not become "it", so the
       * second has the same source (CR 120.1). Means nothing with any other source.
       */
      keepIt?: true;
      /** On the first of the two instructions one sentence becomes, whatever its source: all of it is dealt at the same time (CR 608.2f), one event for "whenever ~ deals damage" (603.2c). */
      withNext?: true;
      /** With from "it": "they each deal damage equal to their power to ...", every one of them its own, as from a group. */ fromAll?: true;
      /**
       * "to another creature chosen at random": of what to describes, the generator picks one for
       * each source, never the source itself; the damage is dealt all at once (CR 120.1).
       */
      random?: true }
  | { op: 'destroy' | 'exile' | 'tap' | 'untap' | 'sacrifice' | 'returnToHand' | 'regenerate'; what: Ref;
      /** On sacrifice only, "its controller sacrifices it": whoever controls it, not only you (CR 701.21a). */
      byController?: true;
      /** On regenerate only: "it can't be regenerated this turn", the opposite (CR 701.19c). */
      cant?: true;
      /** On regenerate only: "when it regenerates this way" follows, said of this shield alone (CR 701.19a, 603.7). */
      told?: true;
      /** On destroy only: "it can't be regenerated" (CR 701.19c); with a filter, "creatures destroyed this way can't be regenerated", said of those alone. */
      noRegenerate?: true | ObjectFilter;
      /** On destroy only: the "other" of "destroy all other creatures" is what an earlier instruction did not make. */
      spareThem?: true;
      /** On destroy only: "and all other permanents with the same name as that permanent" (CR 201.2). */
      andSameName?: true;
      /** On exile only: "and all tokens that player controls with the same name as that permanent": of the one who controlled it. */
      tokensToo?: true;
      /** On exile only, "from your graveyard": what is somewhere else as this runs stays there (CR 400.7, 608.2c). */
      from?: 'graveyard';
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
      /** opponentMonarch: "until an opponent becomes the monarch", whatever becomes of the source (CR 610.3, 726.3). */
      until?: 'sourceLeaves' | 'opponentMonarch'; linked?: true; /** With linked and faceDown: "You may look at cards exiled with ~" is another ability of the source (text/links.ts). */ looked?: true; faceDown?: true; /** With faceDown: "you may look at that card for as long as it remains exiled" (CR 406.3). */ mayLook?: true;
      /** On exile only, airbend: while a card stays exiled its owner may cast it for this cost rather than its mana cost (CR 118.9, 701.65a). */
      castFor?: CostSymbol[];   // CR 701
      /** With until: the permanent waited for when it is not the source ("until target enchantment you control leaves the battlefield"). */
      holder?: Ref }
  /** The source remembers what what names as "the chosen creature" for its other abilities (CR 607.2d); nothing else happens. */
  | { op: 'link'; what: Ref; as: 'chosen' }
  /** "Choose target creature you control.", a sentence of its own: nothing happens to it yet, but it is what the next instructions call "that creature", "it" or "the chosen creature" (CR 115.1, 608.2c). */
  | { op: 'aim'; what: Ref; /** What is written down about it for after it has gone (CR 608.2h): its copiable values, for a becomeCopy (noted), or what is attached to it, for Ref wasAttached (noted). */ note?: 'copy' | 'attached' }
  /** CR 701.6. unless: "unless its controller pays ..." (CR 118.12): that player may pay to stop it. */
  /** to: "if that spell is countered this way, put it on top of its owner's library instead" (CR 701.6a). */
  /** ifTopMatches: only if the card then revealed from the top of your library has its mana value. */
  | { op: 'counter'; what: Ref; unless?: CostIR;
      /** A later instruction speaks of the mana spent to cast that spell: remembered as it is countered (CR 608.2h). */
      tellMana?: true;
      /** "If a permanent's ability is countered this way, destroy that permanent", "activated abilities of that permanent can't be activated this turn" (CR 608.2c): only one that is still there. */
      source?: 'destroy' | 'cantActivate';
      /** With unless: "plus an additional {1} for each Faerie you control": this much mana more for each, counted as it resolves (CR 118.12, 608.2h). */
      unlessMore?: { mana: CostSymbol[]; each: Quantity };
      /** "unless its controller pays {X}, where X is ...": the X of unless, worked out as the payment is asked (CR 107.3c, 608.2h). */
      x?: Quantity;
      /** "If that spell is countered this way, exile it instead of putting it into its owner's graveyard" (CR 614.1a). The card is "it" afterwards. */
      exiles?: true;
      /** "... put it on top of its owner's library instead", "bottom", "on your choice of the top or bottom" (either), "into its owner's hand", "that card onto the battlefield under your control". */
      to?: 'library' | 'bottom' | 'either' | 'hand' | 'battlefield';
      /** With exiles or to: only a spell like this ("if an artifact or creature spell is countered this way"); any other goes to the graveyard. */
      toOnly?: ObjectFilter;
      ifTopMatches?: true }
  /**
   * whoRef, on every instruction with a who: the player as a reference when a word of PlayerRef
   * is not enough ("target opponent" is a target with its requirement; who then says 'targetPlayer'
   * or 'targetOpponent' for the reader).
   */
  | { op: 'draw' | 'discard' | 'mill' | 'scry' | 'surveil'; who: PlayerRef; whoRef?: Ref; n: Quantity;
      /** For discard: "up to two cards", "any number of cards": fewer may be discarded, also none. For draw, "may draw up to two cards": the player says how many as the instruction runs (CR 608.2d). */
      upTo?: true;
      /** For draw: the cards drawn are what the next instructions speak of: "draw three cards, then discard one of them" (CR 608.2c). */
      note?: true;
      /** With upTo, "one or more cards": not none, when there is a card to discard. */
      some?: true;
      /** For discard: "their hand", of several players: every card there; n is then not used. */
      all?: true;
      /** With all: what was spoken of before is still "it" afterwards ("... and returns to their hand each card they exiled this way"). */
      keepIt?: true;
      /** For discard: "unless they control a Plains": a player who controls such a permanent discards nothing (CR 608.2c). */
      unlessControls?: ObjectFilter;
      /** On discard only, "discard a black card": only cards that fit may be discarded (CR 701.9). */
      filter?: ObjectFilter;
      /** On discard only, "discards a card at random" (CR 701.9b): the game's generator picks, nobody chooses. */
      random?: true;
      /** On discard only, "that player discards that card": these cards, chosen before (n is not used). */
      what?: Ref }
  | { op: 'gainLife' | 'loseLife'; who: PlayerRef; whoRef?: Ref; n: Quantity; /** With gainLife of one player, n their life total: that total is doubled, so one below 0 is lost again and not gained (CR 701.10d). */ doubles?: true; /** With loseLife: by the ability of rad counters (CR 729.1a; rads.ts). */ radiation?: true;
      /** "equal to the number of creatures attacking them": n for each creature attacking that player. */
      perAttacker?: true }            // CR 119
  /** "Each opponent sacrifices a creature": the player chooses what (CR 701.21). */
  | { op: 'playerSacrifices'; who: PlayerRef; whoRef?: Ref; filter: ObjectFilter; n: Quantity;
      /** "sacrifices all creatures they control": every one that fits, whatever n says; nothing is chosen. */
      all?: true;
      /** "..., then sacrifices the rest": with all, every one that fits but those the instruction before had them choose ("them", which stays what it was). */
      rest?: true;
      /** Only those with the greatest power among the ones that fit ("with the greatest power among creatures they control"). */
      greatest?: 'power' | 'manaValue';
      /** With greatest: "among permanents they control", not only among what may be given up. */
      greatestOf?: ObjectFilter;
      /** "A tenth of the creatures they control, rounded up": one in so many of those each of them controls (CR 107.1a), whatever n says. */
      share?: { of: number; up: boolean };
      /** Sacrificing by the exploit ability (CR 702.110b): with something to sacrifice, ~ exploits it if it is still on the battlefield. */
      exploits?: true | 'manaValue';
      /** "Each player who can't discards a card": this many, by those with nothing that fits. */
      elseDiscard?: number }
  /** "Double the number of +1/+1 counters on it"; no kind: of every kind (CR 701.10e). */
  | { op: 'doubleCounters'; on: Ref; kind?: string }
  /** "Double the amount of each type of unspent mana you have" (CR 701.10f): as much again of each type, free to be spent on anything. */
  | { op: 'doubleMana' }
  /** "That player loses all unspent mana" (CR 106.4). */
  | { op: 'loseMana'; who: PlayerRef; whoRef?: Ref }
  /** "Choose a counter on ... . Put another counter of that kind on it"; each: "for each kind of counter on ..., another counter of that kind" (CR 122.1, 608.2d). */
  | { op: 'anotherCounter'; on: Ref; each?: true; /** With each: "or remove one from it", chosen for each kind (CR 608.2d); without: "Remove that counter from that permanent or card or put another of those counters on it": one or the other, of a suspended card too. */ orRemove?: true }
  /** "Copy all spells you control, then copy all other activated and triggered abilities you control. You may choose new targets for the copies" (CR 707.10): abilities, all but the one that says so. */
  | { op: 'copyEvery'; of: 'spells' | 'abilities' }
  /** "Exile all creatures except those that share a creature type with a creature that convoked this spell, all artifacts, and all enchantments" (CR 205.3m, 702.51c): also, what goes whatever it shares. */
  | { op: 'exileUnlike'; also: ObjectFilter[] }
  /** "Exile that card instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the beginning of the next end step" (CR 614.1a, 603.7): marks the spell; stack.ts does the rest. */
  | { op: 'backAfterwards'; what: Ref }
  /** "Flip a coin for each creature that isn't a Demon. Destroy each creature whose coin comes up tails" (CR 705.1): nobody wins or loses these; all are destroyed at once. */
  | { op: 'flipEach'; filter: ObjectFilter }
  /** "Choose a kind of counter at random that ~ doesn't have on it from among ... . Put a counter of that kind on ~" (CR 122.1). */
  | { op: 'randomCounter'; kinds: string[] }
  /** "~ deals N damage to that player or a planeswalker that player controls": which one is chosen as this is carried out (CR 608.2d). */
  | { op: 'orWalker'; n: Quantity }
  /** "Create a token that's a copy of one of those permanents": of those the spell of the event targets and the filter takes in. */
  | { op: 'copyOfTargeted'; filter: ObjectFilter }
  /** The card this became in exile is put away with the others set aside ("then put all cards exiled with ~ on the bottom"). */
  | { op: 'asideToo'; what: Ref }
  /** "You may play the card you own exiled this way and each other card exiled this way with lesser mana value than it": "them" are only those from here on. */
  | { op: 'ownAndLesser' }
  /** "For each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1 counters on five Dragons this way, you win the game" (CR 105.1, 608.2d). */
  | { op: 'counterPerColor'; filter: ObjectFilter; kind: string; winAt?: number }
  /** "Create a token that's a copy of one of those creatures, except its power is equal to the total power of those creatures, ... toughness ..." (CR 707.9): of what "it" is; more: its other exceptions. */
  | { op: 'copySummed'; more: Modification[] }
  /** "Unlock a locked door of a Room you control": one door, chosen as this resolves (CR 709.5, 608.2d). of: of that Room only. lock: or a door that is unlocked is locked instead. */
  | { op: 'unlock'; of?: Ref; lock?: true }
  /** "Move a counter from A onto B" (CR 122.5): one of the kind, or of a kind the controller picks; all: every counter of it. */
  /**
   * "Remove up to three counters from target permanent", "remove any number of counters from among permanents on the
   * battlefield" (CR 122.1, 608.2d): counters of any kind, or of one; who resolves it says how many of each. n: at most
   * (upTo) or exactly so many; without n any number. asked: the kinds asked about already (effects/takeCounters.ts).
   */
  | { op: 'takeCounters'; from: Ref; kind?: string; n?: Quantity; upTo?: true; asked?: string[] }
  | { op: 'moveCounters'; from: Ref; to: Ref; kind?: string; all?: true;
      /** "Move any number of counters": how many of each kind (or of kind) is chosen as it is done (CR 608.2d); with from each, of every one of them. */
      any?: true }
  /** "Behold a Dragon" (CR 701.4a): one such permanent of the player's is chosen, or one such card in hand is revealed. */
  | { op: 'behold'; filter: ObjectFilter; /** What was spoken of before is still "it" afterwards ("untap that land"). */ keepIt?: true }
  /** "Reveal any number of green cards in your hand": those chosen just before are shown to everyone (CR 701.20a). */
  | { op: 'revealCards'; what: Ref; /** "Turn the exiled card face up": cards in exile, which stay there (CR 406.3). */ up?: true }
  /** "Move any number of +1/+1 counters from ~ onto other creatures": the controller divides them among from and every other creature (what stays on from is not moved) (CR 122.5, 608.2d). */
  /** "Put up to X +1/+0 counters on ~. This ability can't cause the total number of +1/+0 counters on ~ to be greater than four" (CR 122.1, 608.2d): how many is chosen now. */
  /** "The top creature card of your graveyard": the last of those that fit that was put there; nobody chooses it (CR 404.2). */
  | { op: 'edgeCard'; who: PlayerRef; filter: ObjectFilter; to: 'hand' | 'battlefield' }
  | { op: 'windUp'; kind: string; n: Quantity; total: number }
  | { op: 'spreadCounters'; from: Ref; kind: string; onto: ObjectFilter }
  /**
   * A payment inside an effect (CR 118.12). The player may pay cost: if they do, then is carried
   * out, otherwise otherwise is ("you may pay {2}. If you do, ..."; "... unless that player pays {1}").
   */
  | { op: 'pay'; /** "for each age counter on it": the cost so many times over (CR 702.24a). */ per?: Quantity; who: PlayerRef; whoRef?: Ref; cost: CostIR; then?: EffectIR; otherwise?: EffectIR;
      /** What the {X} of cost stands for, worked out as the payment is offered ("pay {X}, where X is ...", CR 107.3c). */
      x?: Quantity;
      /** "Pay {1}{W} any number of times", "up to three times" (max): the payer chooses how many times, and that many is the X of what follows. */
      times?: { max?: number };
      /** "Do this only once each turn": paying, not being asked (CR 603.2h). */
      once?: true;
      /** "... unless its controller has ~ deal 4 damage to them": in then, "that player" is the one who agreed. */
      named?: true;
      /** "Tap target creature unless its controller pays {1}": with who 'controllerOfIt', of the one target of otherwise, not of anything named before (CR 118.12a). */
      ofAimed?: true;
      /** "unless all players pay a combined cost of {5}": the players of who pay it between them, each what they offer in turn order (CR 101.4). */
      together?: true;
      /** "Starting with you, each player may pay any amount of mana": every player says how much, in turn order from you, and pays it; X of what follows is the total. */
      joined?: true;
      /** "Where X is less than or equal to the amount of life you gained", "X can't be greater than ...": the X chosen is at most this (CR 107.3f). */
      most?: Quantity;
      /** "Pay its mana cost": the mana cost of the source as the payment is offered, over and above cost; without one it cannot be paid (CR 118.6, 202.1b). */
      ownMana?: true;
      /** It is an echo cost (CR 702.30a): "when ~'s echo cost is paid". */
      echo?: true;
      /** "pay one or more {E}": the X of cost is at least this, or nothing is paid. */
      least?: 1;
      /** "pay any amount of {R}": the {X} of cost is that much mana of this color; the amount paid is "that much" in what follows. */
      xIn?: Color;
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
  | { op: 'dig'; who: PlayerRef; /** The card exiled is "exiled with ~" for another ability of the source (CR 607.2a; text/links.ts). */ linked?: true; n: Quantity; take: Quantity; filter?: ObjectFilter; /** library: back on top of it. graveyard: into it, the others where rest says. exile: face up. */ to: 'hand' | 'battlefield' | 'library' | 'graveyard' | 'exile'; rest: 'bottom' | 'top' | 'graveyard' | 'hand' | 'exile'; reveal?: true;
      /** "A creature card and/or a land card from among them": up to one of each of these, filter being any of them; one card stands for one of them only. */
      oneOf?: ObjectFilter[];
      /** Whose library, when who looks at it is another player: "that player's", "target opponent's". The cards go back to it, or to that player's graveyard. */
      of?: Ref;
      /** With to 'exile': face down, and only who looked at it may look at it there (CR 406.3). */
      faceDown?: true;
      /** The cards taken enter tapped. */
      tapped?: true;
      /** ... and attacking (CR 508.4). */
      attacking?: true | /** "Attacking that player": the one the event is about. */ 'thatPlayer';
      /** "Put all land cards from among them ...": every card that fits, nothing to choose. */
      all?: true;
      /** "Put a land card from among them ..." with no "you may": one must be taken when one of the cards revealed fits (CR 608.2d). */
      must?: true;
      /** "You may put two of them": take cards (as many as there are, with fewer) or none (CR 608.2d). */
      whole?: true;
      /** The cards taken enter the battlefield with these counters on them (CR 614.1c). */
      counters?: Record<string, number>;
      /** With rest 'bottom', "in a random order": nobody knows the order of the cards put there. */
      random?: true;
      /** With rest 'bottom', "in any order": the player is asked for it (CR 401.4). */
      order?: true;
      /** Only the cards taken are revealed ("Look at ... You may reveal a creature card from among them"); reveal shows them all. */
      revealTaken?: true;
      /** "If you put fewer than N ... this way, proliferate a number of times equal to the difference": once for each short of take. */
      shortProliferates?: true }
  /**
   * Exile the top n cards of a library; who may play them for the duration ("impulse draw").
   * untilEndOfYourNextTurn: through the cleanup step of that player's next turn (CR 611.2b, 514.2).
   */
  | { op: 'impulse'; who: PlayerRef; n: Quantity; /** n is kept as the 'takenX' binding: "a spell with mana value X or less from among them" (CR 608.2h). */ keepsX?: true; dur: 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn' | 'untilYourNextEndStep' | 'untilYourNextUpkeep' | 'permanent' | 'whileSource' | 'whileYouControlSource';
      /** Whose library: "that player's", "target opponent's". Absent: that of who may play them. */
      of?: Ref;
      /** "The bottom card" (CR 401.1). */ end?: 'bottom';
      /** "Mana of any type can be spent to cast it"; 'color': "as though it were mana of any color", so not for {C} (CR 609.4b). castOnly: "cast", so no lands. */
      anyMana?: true | 'color'; castOnly?: true;
      /** "During any turn you attacked with a commander, you may play those cards". */
      commanderTurns?: true;
      /** "During any turn you attacked with a token (with three or more creatures)": only on turns its player attacked with so many different ones of them, each as it was when it was declared (CR 508.1). */
      attackTurns?: { with: ObjectFilter; n: number };
      /** "During your next turn, you may play that card": on that turn alone, with dur untilEndOfYourNextTurn. */
      nextTurn?: true;
      /** Exiled face down; whoever may play them may look at them (CR 406.3). */
      faceDown?: true;
      /** "Each opponent who has three or more poison counters": only their libraries. */
      poisoned?: number;
      /** No permission for a while: the cards are played as this effect resolves (a castNow follows, CR 608.2g). */
      now?: true;
      /** The source remembers them as "exiled with ~" (CR 607.2a). */
      linked?: true;
      /** "You may play that card without paying its mana cost" (CR 118.9). */
      free?: true;
      /** "If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost" (CR 118.9, 119.4). */
      payLife?: true;
      /** "You may play that card until you exile another card with ~": with dur 'permanent', until this permanent's ability exiles again. */
      untilNext?: true;
      /** "You may cast red spells from among them": only spells of this description. uses: only so many of the cards ("one of those cards", "up to two of those cards"). */
      only?: ObjectFilter; uses?: number;
      /** "Spells you cast this way cost {2} less to cast" (CR 601.2f). */
      less?: CostSymbol[] }
  /**
   * A permission to cast (play: or play, lands too) the cards what names, for a while (CR 601.2a,
   * 601.3, 305.1): "you may cast that card this turn", "for as long as it remains exiled"
   * ('permanent': the permission is the object's, and a card that changes zones is a new object,
   * CR 400.7). free: without paying its mana cost (CR 118.9). The controller's own cards, or any
   * player's card that lies face up in exile.
   */
  | { op: 'mayCast'; /** "Each player may play the card they exiled this way": each card by its owner, for the time the one who says it has. */ owners?: true; /** As for impulse. */ payLife?: true; /** "You may play them if you control a Wizard": only while you control one of these. */ whileYou?: ObjectFilter; what: Ref; dur: 'untilEOT' | 'untilYourNextEndStep' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn' | 'permanent' | 'whileSource' | 'whileYouControlSource'; play?: true; free?: true;
      /** "and mana of any type can be spent to cast it", or ('color') "you may spend mana as though it were mana of any color" (CR 609.4b). */
      anyMana?: true | 'color';
      /** "If that spell would be put into a graveyard, ... instead" (CR 614.1a): exiled, or on the bottom of its owner's library. */
      after?: 'exile' | 'bottom';
      /** "Cast it from your graveyard": of what lies there only. asAdventure: as the Adventure written on it, not as the card (CR 716.3a). */
      yard?: true; asAdventure?: true;
      only?: ObjectFilter; uses?: number;
      /** "For each nonland card type, you may cast a spell of that type": one of each, which type a spell is cast as being its caster's choice. */
      eachType?: true;
      /** With what linked: "spells you cast this way cost {2} less to cast" (CR 601.2f). */
      less?: CostSymbol[] }
  /**
   * "You may cast that card without paying its mana cost": the controller casts one of the cards
   * what names while this effect resolves (CR 608.2g: timing by card type does not matter), or does
   * not when optional. The spell is "it" afterwards; "if you do" after it is the condition couldNot.
   */
  /** transformed: cast with its back face up (CR 310.12b, 712.8a), whatever its layout allows from hand. */
  | { op: 'castNow'; what: Ref; free?: true; optional?: true; transformed?: true;
      /** Of those, only the cards the player spoken of owns: "a card that player milled this way". */ whose?: 'thatPlayer';
      /** "If that spell would be put into a graveyard, exile it instead" (CR 614.1a), as it resolves or is countered. */
      exile?: true;
      /**
       * "Copy it. You may cast the copy without paying its mana cost": a copy of the card, wherever that lies, is cast in
       * its place (CR 707.12); the card stays there, and one that is not cast is never made (CR 707.12a, 704.5e).
       */
      copy?: true;
      /** "That copy costs {2} less to cast" (CR 601.2f). */
      less?: CostSymbol[];
      /** "By paying {3} rather than paying its mana cost" (CR 118.9). as: the keyword whose cost it is. */
      instead?: CostIR; as?: 'madness' | 'suspend';
      /** "Choose one of them at random": the seeded generator picks which of them is meant, before anything is asked. */
      random?: true;
      /** Any number of them, one after another; another player's cards that lie face up in exile too. */
      any?: true;
      /** "Up to two spells": with any, no more than this many. */
      max?: number;
      /** "Up to X": the same, worked out as the instruction begins. */
      maxOf?: Quantity;
      /** "... with total mana value 6 or less": what is left for the spells still to be cast (CR 202.3). */
      total?: number;
      /** The engine's own, with any and copy: the cards a copy of which was already cast. */
      except?: string[];
      /** "You may play ...": a land among them may be played instead, where a land could be (CR 305.2, 305.3). */
      play?: true;
      /** "..., and mana of any type can be spent to cast that spell" (CR 609.4b). */
      anyMana?: true;
      /** "... if that spell's mana value is 8 or less": asked of each card, or part of a card, that could be cast (CR 202.3). */
      mv?: { cmp: Comparison; n: Quantity };
      /** "An instant or sorcery spell from among them": asked of the part that would be cast, too (CR 709.3, 715.3). */
      only?: ObjectFilter;
      /** "They may cast that card": another player decides, casts it and controls the spell (CR 601.2, 112.2). */
      by?: PlayerRef;
      /** With by: the player as a target (CR 115.1), as whoRef is elsewhere. */
      byRef?: Ref }
  /**
   * "Put the rest on the bottom of your library in a random order", "if you don't, put that card into
   * your hand" (hits: only the cards that were looked for): the cards the instructions before set
   * aside (Ref aside) that are still where they were left; each goes to its owner's zone (CR 400.3).
   */
  /** "Return that card to the battlefield", of the card sacrificed to pay for the ability: "it" is that card, where the payment left it (CR 608.2k, 400.7j); nothing when it is no longer there. */
  | { op: 'recall' }
  | { op: 'putRest'; to: 'hand' | 'bottom' | 'bottomRandom' | 'graveyard'; /** "The exiled cards": all this effect exiled, what was found with them, as far as they are still in exile. */ all?: true; hits?: true; /** Said of it: "if it wasn't cast this way". */ notCast?: true; /** "It" is afterwards the card that was looked for, wherever it lies among the rest. */ itHit?: true }
  /**
   * "An opponent separates those cards into two piles. Put one pile into your hand and the other into
   * your graveyard" (CR 701.33): "that player" (a choosePlayer before it) puts each of the cards "them"
   * in one of two piles, either of which may be empty; you choose which goes to one, the other to other.
   */
  | { op: 'piles';
      /** Who chooses a pile, the controller when absent; maker 'you': the controller makes them. */
      who?: PlayerRef; whoRef?: Ref; maker?: 'you';
      /** What is separated, when it is not "them": "all creatures target player controls". */
      of?: Ref;
      /** "An opponent chooses two of those cards. Put the chosen cards ... and the rest ...": no piles are made, the player takes that many (of a kind) and those are the first pile. */
      pick?: { n: number; filter?: ObjectFilter };
      /** With maker 'you': "a face-down pile and a face-up pile". The other player sees the cards of the second and only how many are in the first (CR 701.33). */
      secret?: true;
      /** With pick: the others are the cards set aside afterwards (Ref aside), or are what "it" is. */
      others?: 'aside' | 'it';
      /** What becomes of the pile chosen, and of the other one. */
      one: PileFate; other: PileFate }
  /**
   * What hideaway does as its permanent enters (CR 702.75a): look at the top n cards of your
   * library, exile one face down, the rest on the bottom in a random order. The card is linked to
   * the source ("the exiled card"), and whoever controls the source may look at it.
   */
  | { op: 'hideaway'; n: Quantity }
  /** "Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them": one to each place, in that order (CR 608.2c-d); "it" is then the last one. */
  | { op: 'dealOut'; n: number; to: ('hand' | /** It stays on top. */ 'top' | 'bottom' | 'graveyard' | 'exile')[] }
  /** Look at the top five; pay 1 life to bottom them and look again, as often as wanted; then shuffle and put the last five on top (CR 119.4, 701.24). */
  | { op: 'vault' }
  /** Keeps what "it" is under a name of its own while other instructions are done, for a description that speaks of it after them (effects/mostPlayed.ts). */
  | { op: 'hold'; what: Ref }
  /** "Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled this way. Repeat ..." (CR 608.2c). */
  | { op: 'exileUntilAlike' }
  /** "As many times as you choose, you may exile the top card of your library": one after the other; they are the cards exiled this way (Ref aside) when their total mana value is max or less, and none is when it is more. */
  | { op: 'exileUpToTotal'; max: number }
  /** "For each of those cards, pay 4 life or put the card on top of your library": cards in the controller's hand (CR 119.4). */
  | { op: 'keptForLife'; what: Ref; life: number }
  /** "Double the value of X" of a spell on the stack (CR 107.3, 107.3m): also what the permanent it becomes makes of its X. */
  | { op: 'doubleX'; what: Ref }
  /** The card the source Aura enchants in a graveyard is returned under your control with the Aura on it, which enchants that permanent from then on. */
  | { op: 'animate'; tapped?: true;
      /** "It becomes an Aura with 'enchant creature put onto the battlefield with ~'. Put target creature card from a graveyard onto the battlefield ... and attach ~ to it": this card, and the source is an Aura from then on. */
      what?: Ref }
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
  /** For each blight counter on that permanent, each opponent sacrifices a nonland permanent, discards a card or loses 4 life (CR 608.2e). at, n: how many of these have been asked, and the counters there were at the start. */
  | { op: 'blightToll'; on: Ref; at?: number; n?: number }
  /** Had two or more +1/+1 counters as it died: a copy at the next end step with half as many (CR 603.4, 608.2h). */
  | { op: 'splitCopy' }
  /** The spell gains rebound (CR 702.88a). */
  | { op: 'grantRebound'; what: Ref }
  /** "Target spell can't be countered", "that spell can't be countered": for as long as it is on the stack (CR 101.2, 701.6a). */
  | { op: 'uncounterable'; what: Ref }
  /** A color is chosen; what gains toxic 1 and hexproof from it, and creatures of it can't block it this turn. */
  | { op: 'colorShield'; what: Ref; /** Only hexproof from the colour, without toxic. */ plain?: true; /** It becomes that colour as well. */ becomes?: true; /** And nothing of blocks. */ blocks?: false }
  /**
   * "Copy target instant or sorcery spell", "copy that spell", "copy it for each ..." (CR 707.10):
   * n copies (one when absent) of the spell what names are put onto the stack. A copy is not cast.
   * It has the spell's copiable values and the decisions made for it (modes, X, targets, kicker,
   * how an amount is divided). newTargets: "you may choose new targets for the copy" (CR 707.10c).
   * by: the player who makes and controls the copies when it is not the controller of this effect
   * ("that player may copy this spell"). optional: "may copy": that player is asked first.
   * A copy of a permanent spell becomes a token as it resolves (CR 707.10f, 608.3f).
   */
  | { op: 'copySpell'; what: Ref; n?: Quantity; newTargets?: true; by?: PlayerRef; optional?: true;
      /** "Except the copy isn't legendary" (CR 707.9): part of its copiable values. Never of an ability. */
      except?: Modification[];
      /** "Has starting loyalty X" (casualty X, CR 702.153a): the X chosen as it was cast. */
      loyaltyX?: true;
      /** "Copy target instant or sorcery spell, then return it to its owner's hand": the spell itself, not the copy. */
      thenReturn?: true;
      /**
       * What the copies target instead of what the spell does. each: "for each other creature you control that the
       * spell could target. Each copy targets a different one" (CR 707.10d), in place of n; its controller, said of
       * 'you' or 'thatPlayer', is who makes the copies; players: players too. at: "the copy targets ~" (CR 707.10e).
       */
      aim?: { each: ObjectFilter; players?: true } | { at: Ref } }
  /**
   * Cascade as it resolves (CR 702.85a): the controller exiles cards from the top of their library
   * until a nonland card with lesser mana value than the spell's, may cast it without paying its
   * mana cost, and puts the other cards exiled this way on the bottom in a random order. of: the
   * spell whose mana value counts when it is not the source of the ability ("spells you cast have
   * cascade", read as a trigger of the permanent that says so).
   */
  | { op: 'cascade'; of?: Ref }
  /**
   * "Discover n" (CR 701.57a): as cascade, with a mana value of n or less asked for, and the card
   * found is put into its player's hand when it is not cast.
   */
  | { op: 'discover'; n: Quantity; /** "That player discovers X". */ who?: PlayerRef }
  /** "It explores" (CR 701.44a): the permanent's controller reveals the top card of their library (effects/explore.ts). */
  | { op: 'explore'; what: Ref; /** "It explores X times": one after the other. */ times?: Quantity; /** The effects that have already applied to it (CR 614.5). Never in a text. */ settled?: string[] }
  /** The keyword action before it is done, for "whenever a creature you control connives" (CR 701.50): nothing happens to the permanent. */
  | { op: 'acted'; what: Ref; act: Exclude<KeywordAct, 'enlists'>; /** What it was done to: the creature mentored, the card championed with. */ given?: Ref }
  /** A player did this, for the abilities that watch for it: gave a gift (CR 702.174c). */
  | { op: 'did'; act: PlayerDeed; who?: PlayerRef }
  /** A rule change made by a resolving effect for a while (CR 611.2): "can't block this turn". */
  | { op: 'rule'; what: Ref; rule: 'cantBlock' | 'cantAttack' | 'cantBeBlocked' | 'mustAttack' | 'doesntUntap'
      /** Its activated abilities can't be activated, mana abilities included (detain, CR 701.35a, 605.1a). */
      | 'cantActivate'
      /** "can attack this turn as though it didn't have defender" (CR 702.3b, 609.4). */
      | 'ignoresDefender'
      /** "Assigns no combat damage" (CR 510.1). */
      | 'assignsNone'
      /** "It can't be sacrificed this turn" (CR 701.21, 614.17b: nor as a cost). */
      | 'cantBeSacrificed'; dur: Duration | 'nextUntap'; /** With nextUntap: "during its controller's next two untap steps" (CR 502.3): so many of them. */ steps?: number; /** "This combat": it ends with the combat phase, not with the turn (CR 511.3); dur is then untilEOT. */ thisCombat?: true;
      /** "During its controller's next turn": in that turn alone, which is also when it ends; dur is then untilEOT. */ nextTurn?: true;
      /** With mustAttack: "and attacks a player other than you if able" (CR 508.1d). */ elsewhere?: true }
  /** The permanent gets a designation that stays until it leaves the battlefield: "it becomes renowned" (CR 702.112b). */
  | { op: 'designate'; what: Ref; as: Designation; /** It loses it instead: "becomes unprepared" (CR 723.3b). */ off?: true }
  /** The controller's speed goes up by 1, up to 4 (CR 702.179d). */
  | { op: 'speedUp' }
  /** "Venture into the dungeon" (CR 701.49); undercity: "venture into Undercity". */
  | { op: 'venture'; undercity?: true }
  /** "You take the initiative" (CR 727.3). */
  | { op: 'takeInitiative'; who: PlayerRef; whoRef?: Ref }
  /** Around a draw that is to be revealed: which cards were in the hand before, then the new ones are shown for as long as the effect resolves and are what "them" means (CR 701.20). */
  | { op: '_drawn'; at: 'before' | 'after' }
  /** "Sacrifice an artifact, a creature, and a land" (a dungeon's room): a different permanent for each, chosen one after the other and sacrificed together (CR 701.21a, 609.3). */
  | { op: '_sacrificeKinds'; kinds: CardType[] }
  /** "It becomes night" (CR 732.1). */
  | { op: 'dayNight'; is: 'day' | 'night' }
  /** "You become the monarch", "target player becomes the monarch" (CR 726.1, 726.3): the one player of who; the monarch before stops being it. */
  | { op: 'becomeMonarch'; who: PlayerRef; whoRef?: Ref }
  /**
   * "You get an emblem with "..."" (CR 114.1, 114.2): an object with these abilities and nothing
   * else is put into the command zone, owned and controlled by the controller of the effect. Its
   * static and triggered abilities work from there (CR 114.4); nothing removes it.
   */
  | { op: 'emblem'; abilities: AbilityIR[]; /** "Each opponent gets an emblem with ...": who gets one, and is "you" in it; you, when absent. */ who?: PlayerRef; whoRef?: Ref }
  /** CR 701.27. */
  | { op: 'transform'; what: Ref }
  /** CR 710.4: flips it, once and for all; a permanent that is no flip card has nothing to show for it. */
  | { op: 'flipOver'; what: Ref }
  /** "Turn target face-down creature face up", "turn ~ face down" (CR 708.2a, 708.8; cloak.ts). */
  | { op: 'turnFace'; what: Ref; up: boolean; /** "It's a 2/2 Cyberman artifact creature": what it is face down, besides a 2/2 creature (CR 708.2a). */ as?: import('./state.js').DownAs }
  /** "Look at target face-down creature" (CR 708.5): you see which card it is, and nobody else. */
  | { op: 'peek'; /** "Reveal target face-down permanent" (CR 701.20a): everyone sees it, and it stays face down. */ all?: true; what: Ref }
  /** "Cloak the top card of target player's library" (CR 701.58; cloak.ts): who is whose library it is; the controller of the effect puts it onto the battlefield. */
  | { op: 'cloak'; who: PlayerRef; whoRef?: Ref;
      /** "Its controller manifests the top card of their library" (CR 701.40): without ward, and under the control of the player who does it. */
      manifest?: true;
      /** So many cards, one at a time (CR 701.40e). */
      n?: Quantity;
      /** Cards that player chooses from their hand, not the top of the library. */
      hand?: true;
      /** "Manifest one of those cards": these, not the top of a library. */
      what?: Ref;
      /** "Manifest the top card of that player's library": whose library it is and who gets the creature are two players. */
      mine?: true;
      /** Manifest dread (CR 701.62a): one of the top two cards, which the player looks at; the other goes to the graveyard. */
      dread?: true }
  /** "Exile them, then meld them into ~" (CR 701.42, 712.4; meld.ts): the permanents of these names and the source, which the ability's "if you both own and control" spoke of. */
  | { op: 'meld'; names: string[]; type?: CardType }
  /**
   * A combat rule made by a resolving effect for a while (CR 611.2): "can't be blocked by creatures
   * with power 3 or greater this turn", "blocks this turn if able", "can't attack or block this turn
   * unless their controller pays {2} for each of those creatures". thisCombat: it ends with the
   * combat phase ("this combat"), not with the turn.
   */
  | { op: 'combatRule'; what: Ref; rule: CombatRuleIR; dur: Duration; thisCombat?: true;
      /** "for as long as it has a vow counter on it": of each of them, only while it has such a counter (CR 611.2b). */
      whileCounter?: string }
  /** "Target unblocked attacking creature becomes blocked" (CR 509.1h): blocked, with no creature blocking it. */
  | { op: 'becomeBlocked'; what: Ref }
  /** "If <condition>, ... Otherwise, ..." inside an effect (CR 608.2c). */
  | { op: 'if'; cond: ConditionIR; then: EffectIR; otherwise?: EffectIR; /** The instructions of adapt (CR 701.46a): done also for what "adapts as though it had no +1/+1 counters on it". */ adapt?: true }
  /** "The next time target creature adapts this turn, it adapts as though it had no +1/+1 counters on it" (CR 701.46). */
  | { op: 'adaptsFresh'; what: Ref }
  /** "Note the type of mana spent to pay this activation cost" (CR 106.1b): the source remembers it, and the last one noted stands. */
  | { op: 'noteMana' }
  | { op: 'counters'; kind: string; n: Quantity; on: Ref; remove?: true;
      /** With remove: every counter of the kind, whatever n says; kind '*' is every kind ("remove all counters"). */
      all?: true;
      /** "your choice of a flying, lifelink, or indestructible counter": the controller chooses the kind among these as the instruction runs (CR 608.2d); kind is the first of them. */
      kinds?: string[];
      /** "Put two +1/+1 counters and a flying or lifelink counter on ...": put there by the same instruction as the counters of the one before it (CR 608.2c). */
      withLast?: true;
      /** With kinds: how many of each, when it is not n of every one ("a +1/+1 counter or two charge counters"). */
      amounts?: number[];
      /** "distribute n counters among ...": as damage.divide (CR 601.2d); on is one target requirement. */
      divide?: true;
      /** "Distribute up to n": some of them may be left out. */
      upTo?: true;
      /** "Put its counters on ...": as many of each kind as this one had as it left (CR 122.8); kind and n are then not used. */
      like?: Ref;
      /** "The same number and kind of counters": as many of each kind as the event put on its subject ('put:<kind>' bindings, triggers.ts); kind and n are then not used. */
      samePut?: true;
      /** "on each other creature you control equal to that creature's toughness": for each of them its own power or toughness as the instruction begins; n is then 0. */
      own?: 'power' | 'toughness';
      /** "Target player puts a +1/+1 counter on each creature they control": the player on.of names puts them, for what asks who did (CR 122.6). */
      byThem?: true }                                                                     // CR 122
  | { op: 'token'; /** It is an investigation (CR 701.16a): so many times as n says. */ investigate?: true; /** "You and that player each create a Food token": at the same time as the tokens of the instruction before it (CR 608.2f). */ withLast?: true; /** "Create a Clue token and a Food token": more of them, created at the same time (CR 608.2c, 111.2). */ also?: { spec: TokenSpec; n: Quantity }[]; /** "For each of them, create a copy of it": one for each thing copyOf names. */ every?: true; spec: TokenSpec; n: Quantity; under?: PlayerRef; tapped?: true; attacking?: true;
      /** "attacking defending player": with attacking, the player the source attacks, never a planeswalker or battle it attacks (CR 508.4, 506.2). */
      attackingPlayer?: true;
      /** "that's attacking that opponent": with attacking, who the token attacks (CR 508.4). */
      attackingWho?: PlayerRef;
      /** "a token that's blocking that creature": it enters blocking it, where its controller is who that creature attacks (CR 509.4). */
      blocking?: Ref;
      /** "create a ... token attached to target creature": the token enters attached to it (CR 303.4f, 301.5). */
      attachTo?: Ref;
      /** Incubate: each enters with that many counters (CR 701.53a, 122.6). */
      enters?: { kind: string; n: Quantity };
      /** The targeted player of under ("target player creates ..."), like whoRef. */
      underRef?: Ref;
      /** "For each opponent, create ... tapped and attacking that player": n for each, each attacking its own; attackingPlayer: never a planeswalker. */
      eachOpponent?: true;
      /** "For each other opponent": with eachOpponent, not the one the source attacks. */
      otherOpponents?: true }                                                                    // CR 111
  | { op: 'pump'; what: Ref; p: Quantity; t: Quantity; dur: Duration;
      /** "Double the power of each creature you control": +X/+0 for each of them, X being its own power (CR 701.10b); p and t are 0. */
      double?: 'power' | 'toughness' | 'both';
      /** With double: "triple ...", twice as much more as it has (CR 701.10b says it of doubling). */
      triple?: true;
      /** With double: "double ... X times": each time anew. */
      doubleTimes?: Quantity;
      /** "for each poison counter its controller has": p and t are so much for each, creature by creature. */
      perPoison?: true }
  | { op: 'grant'; what: Ref; abilities: AbilityIR[]; dur: Duration;
      /** "gains your choice of flying, vigilance, or lifelink": one of abilities, chosen by the controller as the instruction runs (CR 608.2d). */
      oneOf?: true;
      /** With oneOf: "of its controller's choice": whoever controls the one object chooses. */
      chooser?: 'itsController' }
  /** "You and target opponent each reveal the top card of your library": each loses life equal to the mana value of the other's card, then each puts their own into their hand (CR 701.20a, 202.3). */
  | { op: 'revealSwap'; who: PlayerRef; whoRef?: Ref; /** "Two target players each reveal ...": the two that whoRef names, and not you and another. */ both?: true }
  /** "Clash with an opponent" (CR 701.30): that one and the controller; whether the controller won is the 'clashWon' binding (1 or 0) for the condition after it. */
  | { op: 'clash'; who: PlayerRef }
  /** An effect that says "repeat this process" (CR 608.2c): body is the process, and 'again' in it carries it out once more. */
  | { op: 'process'; body: EffectIR; /** "Repeat the following process X times": how often in all, with no 'again' in it. */ times?: Quantity }
  | { op: 'again'; /** "If you control eight or more lands, repeat this process once": what comes before the instruction it stands in, and no more. */ once?: true; /** Only as the reader works (grammar/clash.ts processOf): "repeat this process six more times". */ more?: Quantity }
  /** "Each player exiles cards from the top of their library until they exile ...": all set aside for what follows, the ones looked for as its hits (Ref aside). */
  | { op: 'exileEach'; until: ObjectFilter; /** Absent: each player. reveals: they are shown and stay on top. */ who?: PlayerRef; reveals?: true;
      /** "Until that player has exiled cards with total mana value 20 or greater" (CR 202.3): until then, whatever the cards are. */ total?: number }
  /** "An opponent chooses a nonland card exiled this way. ... the other cards": that one is set aside no more. */
  | { op: 'keepOut'; by: PlayerRef }
  /** "Creatures you control gain flying until end of turn if a creature you control has flying. The same is true for ...": each ability of these kinds that one of among has. */
  | { op: 'shareKeywords'; what: Ref; among: ObjectFilter; kinds: SharedKind[]; dur: Duration }
  /** "That creature enters with two additional +1/+1 counters on it", said of a spell on the stack: the permanent it becomes enters with them (CR 614.12, 400.7a). */
  | { op: 'enterWith'; what: Ref; kind: string; n: Quantity }
  | { op: 'control'; what: Ref; dur: Duration;
      /** "Target opponent gains control of ...", "that player gains control of it": who gains control; you, when absent. whoRef as for draw. */
      who?: PlayerRef; whoRef?: Ref;
      /** "Each player gains control of all creatures they own" (CR 108.3): each goes to its owner; who is not said. */
      toOwner?: true }
  /**
   * "Exchange control of A and B" (CR 701.12): both change controller or neither does. Without b,
   * a names exactly two permanents ("two target creatures").
   */
  /** all: "you and that opponent each gain control of all creatures the other controls until end of turn": everything of both, at once (CR 701.12b does not ask it: nothing is exchanged). */
  | { op: 'exchangeControl'; a: Ref; b?: Ref; all?: Extract<Duration, 'untilEOT'>;
      /** "If you do, ...", with b as "it"; "if you don't or can't make an exchange, ...". */ then?: EffectIR; otherwise?: EffectIR;
      /** "This ability still resolves if its target becomes illegal": unlike CR 608.2b. */ still?: true }
  /** "That player simultaneously sacrifices the artifact and returns the artifact card to the battlefield": out goes one target, in comes the other, only if both are still legal (CR 608.2b, 701.12a). */
  | { op: 'tradeWithYard'; out: Ref; in: Ref }
  /** The next time things of that description enter this turn, they enter as copies of the one named (GameState.mirrors, CR 614.12). */
  | { op: 'mirror'; what: Ref; entering: ObjectFilter }
  /** "Choose left or right. Each player gains control of all ... controlled by the next player in the chosen direction": at the same time. */
  | { op: 'passAround'; filter: ObjectFilter }
  /** Each player rolls a die; ~ can't attack the opponents with the highest result, nor their planeswalkers, this combat (CR 508.1c, 706.2). */
  | { op: 'rollOff'; sides: number }
  /** "You may put any number of land cards that player owns from exile onto the battlefield under your control": face up in exile, whoever put them there (CR 406.3). */
  | { op: 'takeFromExile'; whose: PlayerRef; filter: ObjectFilter }
  /** "Exchange life totals with target opponent", "exchange your life total with ~'s toughness" (CR 701.12c, 701.12g). */
  /** "Exchange your hand and graveyard" (CR 701.12f). */
  | { op: 'exchangeZones'; zones: ['hand' | 'graveyard' | 'library', 'hand' | 'graveyard' | 'library'] }
  | { op: 'exchangeLife'; who: PlayerRef; whoRef?: Ref; with: /** "Two target players exchange life totals": the two that whoRef names. */ { both: true } | { who: PlayerRef; whoRef?: Ref } | { stat: 'power' | 'toughness'; of: Ref } }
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
  | { op: 'fight'; a: Ref; b: Ref; /** a names both of them, and "it" is afterwards what did fight. */ pair?: true;
      /** "Each of those tokens fights a different one of those creatures": paired off by the controller, all at the same time (CR 701.14). */
      each?: true }                                                       // CR 701.14
  /**
   * A replacement effect a resolving spell or ability makes for a while (CR 614.1, 611.2): "If that
   * creature would die this turn, exile it instead", "Until your next upkeep, if a red source you
   * control would deal damage, it deals that much plus 1 instead". what: the objects the event must
   * be about, fixed as the effect begins (CR 611.2c); from: the same for the source of damage.
   */
  | { op: 'replace'; rep: ReplacementIR; dur: Duration; what?: Ref; from?: Ref; /** What is called "that creature": nothing for another kind of permanent. */ creature?: true; /** "The next time you would ... this turn": good for one event (replace.ts markUsed). */ once?: true }
  /**
   * "Prevent all (combat) damage that would be dealt this turn" (CR 615.1): to what, by what, or
   * to and by what (side 'both'); to and by everything when what is absent.
   */
  | { op: 'prevent'; combat?: true; what?: Ref; side?: 'to' | 'by' | 'both';
      /** "Prevent the next 3 damage": a shield that is used up as it prevents (CR 615.7); every damage when absent. */
      n?: Quantity;
      /** "The next 1 damage to each creature you control": a shield of n for every one of them, not one for all (CR 615.7). */
      apiece?: true;
      /** "... to any number of targets, divided as you choose": as damage.divide (CR 601.2d); what is one target requirement. */
      divide?: true;
      /** Damage that would be dealt to these players ("to you"); what may name player targets too ("any target"). */
      player?: PlayerRef;
      /** With player: "to you and/or permanents you control", one shield for the player and everything they control. */
      andPermanents?: true | 'planeswalkers' | 'creatures';
      /** "by sources you don't control", "by creatures with power 3 or less": only damage from such a source, judged as it is dealt (CR 609.7b). */
      sources?: ObjectFilter;
      /** "by a red source of your choice": one source, chosen as the instruction runs (CR 609.7a), that must still be this when it would deal the damage (609.7b). */
      chosenSource?: ObjectFilter;
      /** "... that would be dealt to ~ by target creature": only what these deal (CR 609.7). */
      from?: Ref;
      /** With chosenSource, "the next time ... would deal damage": all of its next damage, however much, and then no more (CR 615.8). */
      nextTime?: true;
      /** "this combat": it ends with the combat phase, not with the turn (CR 611.2a). */
      thisCombat?: true;
      /** "Until your next turn, prevent ...": for longer than this turn (CR 611.2a). */
      dur?: 'untilYourNextTurn';
      /** "... and put that many +1/+1 counters on it", "for each 1 damage prevented this way, create a ... token": right after the damage is prevented (CR 615.5). */
      after?: ({ counters: string; /** As in RepIR: said "for each 1 damage prevented this way". */ eachPrevented?: true } | { tokens: TokenSpec } | /** "You gain life equal to the damage prevented this way." */ { life: true }
        /** "If damage is prevented this way, ~ deals that much damage to that source's controller", "... to any target" (chosen with the other targets): only of a shield that is used up. */
        | { strikes: 'sourceController' | Ref }) & { /** "If damage from a red source is prevented this way": only what came from such a source. */ from?: ObjectFilter };
      /** With player: the planeswalkers that player controls are shielded too, and what is prevented is dealt back to a creature source or a noncreature source's controller (CR 615.5). */
      avenge?: true;
      /** A shield that stops everything and that "when damage is prevented this way" waits on: it says how much it stopped. */
      told?: true }
  /**
   * "All damage that would be dealt to you and creatures you control is dealt to that creature instead"
   * this turn (CR 614.9): damage to its controller, and to creatures that player controls as it would be dealt.
   */
  | { op: 'redirect'; to: Ref;
      /**
       * "The next 1 damage that would be dealt to ~ this turn is dealt to target creature instead", "The next time a source
       * of your choice would deal damage to you this turn, that damage is dealt to ~ instead" (CR 614.9): damage to these only,
       * that much (n) or all of the next time, and then no more; without next, everything of its controller's until the turn ends.
       */
      next?: Pick<Extract<StepIR, { op: 'prevent' }>, 'n' | 'what' | 'player' | 'andPermanents' | 'chosenSource' | 'combat'> & {
        /** "All damage that would be dealt to target creature this turn is dealt to you instead": not the next only. */ allTurn?: true;
        /** "... by target sorcery spell": only what that source would deal (CR 609.7). */ by?: Ref } }
  /** "For each player, choose friend or foe" (CR 608.2d): the controller says which of the players are friends; the others are foes. */
  | { op: 'friendOrFoe' }
  /** "Each friend ...", "each foe ...": until the next of these, "each player" is each of the players so chosen; without of, everyone again. */
  | { op: 'side'; of?: 'friend' | 'foe' }
  /** "Its owner puts it on their choice of the top or bottom of their library" (CR 401.4): that player chooses as it is carried out. */
  | { op: 'ownerTucks'; what: Ref; /** "on your choice of the top or bottom of its owner's library": the controller of the ability chooses. */ by?: 'you';
      /** "Puts it into their library second from the top or on the bottom." */
      second?: true }
  /**
   * "Flip a coin. If you win the flip, ... If you lose the flip, ...": the controller flips (CR 705).
   * n: "flip a coin three times", that many flips. The flips won are the 'flipsWon' binding
   * ("for each flip you won") for the rest of the effect.
   */
  | { op: 'flip'; /** Who flips and wins or loses (CR 705.1), the controller unless said. */ who?: PlayerRef; win?: EffectIR; lose?: EffectIR; n?: Quantity; /** "until you lose a flip": how many were won is counted (CR 705). */ untilLost?: true; /** "... or choose to stop flipping". */ stop?: true; /** "If you lose a flip, ~ has no effect": then none counts as won. */ wasted?: true; /** Of several: only heads and tails count (the 'heads' binding), so nobody wins or loses these (CR 705.2). */ faces?: true }
  /**
   * "Roll a d20" (CR 706.1): the controller rolls one die with that many sides. The result is the
   * 'rolled' binding ("the result") for the rest of the effect; a results table (CR 706.3) is read
   * as "if" instructions about it that follow the roll.
   */
  | { op: 'roll'; sides: number;
      /** "Roll X six-sided dice": that many, each a result of its own (CR 706.2): how many were even and odd, and how many showed each number, are the 'rolledEven', 'rolledOdd' and 'rolled:N' bindings. */
      n?: Quantity;
      /** With n: "a die plus an additional die for each ...": this many more. */
      more?: Quantity;
      /** "Roll a d20 and add ...", "and subtract ...": the result is the number shown with this done to it (CR 706.2). */
      add?: Quantity; subtract?: Quantity;
      /** With n: "... the total of those results": what they show together is the result. */
      total?: true;
      /** With two dice: "choose one result" ('rolled' is that one and 'rolledOther' the other), or "ignore the lower roll" (CR 706.6). */
      keep?: 'choose' | 'higher' }
  /**
   * A value the controller chooses as the effect resolves (CR 608.2d), the 'chosenValue' binding for
   * the rest of the effect. number: one from min to max, or one of values ("choose 8 or 24"), and
   * the binding is that number. word: one of options ("choose Blood, Food, or Treasure"), and the
   * binding is its place in the list from 0; what the card does with the word is read as "if"
   * instructions about it that follow.
   */
  /** creatureType: "Choose a creature type. Destroy all creatures that aren't of the chosen type" of a spell (CR 608.2d): the spell itself remembers it (chosen.ts), for ObjectFilter.chosenType. */
  /** cardName: "Choose a nonland card name" (CR 201.4) of a spell, for ObjectFilter.chosenName; kind: what the card named must be (CR 201.4a). */
  | { op: 'chooseValue'; /** Another player than you, for a card name only. */ who?: PlayerRef; of: 'number' | 'word' | 'creatureType' | 'cardName' | 'color'; kind?: ObjectFilter; /** With creatureType: "Choose a land type", "a basic land type" (CR 205.3i), one of options, for what is "of the chosen type". */ land?: 'any' | 'basic'; /** On cardName only, as a permanent enters: the permanent keeps the name (CR 607.2d). */ kept?: true; min?: number; max?: number; values?: number[]; /** "At random": the generator picks. */ random?: true; /** Among the mana values of your commanders on the battlefield or in the command zone. */ commanders?: true; options?: string[];
      /** "When ~ enters, choose Dawn or Dusk.": the word is remembered on the source while it is still the permanent that entered (CR 607.2d, 400.7; chosen.ts). */
      remember?: true }
  /** "Each player's life total becomes the number of creatures they control": gained or lost, the difference (CR 119.5). */
  | { op: 'lifeToCreatures' }
  /** "Target player's life total becomes 10" (CR 119.5): the difference is gained or lost. */
  | { op: 'setLife'; who: PlayerRef; whoRef?: Ref; n: Quantity }
  /** Each of those players keeps one of each kind, chosen by them or by you, and sacrifices the rest (CR 701.21). */
  | { op: 'keepOnly'; who: 'eachPlayer' | 'eachOpponent'; chooser: 'them' | 'you'; kinds: 'creature' | 'permanentTypes' }
  /** Any number of permanents and players with counters get one more of each kind they have. */
  | { op: 'proliferate'; /** "Proliferate X times". */ n?: Quantity; /** What "proliferate twice instead" did to it is settled (CR 614.5). Never in a text. */ settled?: true }   // CR 701.34
  | { op: 'goad'; what: Ref; /** "Goaded for as long as you control ~"; 'permanent': "for the rest of the game"; until your next turn without it. */ dur?: 'whileYouControlSource' | 'whileSource' | 'permanent' }   // CR 701.15
  /** "For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen" (CR 608.2d). */
  | { op: 'handOut'; what: Ref }
  /** The top card of each player's library is exiled with this kind of counter on it. */
  | { op: 'collectTops'; counter: string }
  /** "X is the mana value of that card": X in the cost is not chosen but read off the exiled card (CR 107.3i). Does nothing itself. */
  | { op: 'xOfExiled' }
  | { op: 'exiledToGrave' }  // "Otherwise, you may put a face-up exiled card they own into their graveyard"
  | { op: 'unattach'; from: Ref; itself?: true; /** With itself: what it came off is "that creature" from here on. */ thenHost?: true }                                                       // CR 701.3d: all Equipment
  /**
   * "Each player chooses a creature type", "each player chooses a color" (CR 101.4), and what those choices single out, which
   * the next instruction is about ("it"): the creature cards in graveyards that are of a type chosen, the creatures that are
   * of none, or the permanents that are colored but not only the color their controller chose.
   */
  | { op: 'eachNames'; of: 'creatureType' | 'color'; take: 'cardsOfThem' | 'creaturesOfNone' | 'notOnlyTheirs' }
  /** "Each opponent loses all counters" (CR 122.1). */
  /** "Each player discards all the cards in their hand, then draws that many cards minus one": each their own number. */
  | { op: 'wheel'; who: PlayerRef; whoRef?: Ref; less: number;
      /** Where the hand goes instead of being discarded: shuffled into the library, or under it in an order its owner chooses (CR 401.4, 701.24). */
      away?: 'shuffle' | 'bottom';
      /** "Discards any number of cards, then draws that many": not the whole hand but what each chooses of it. */
      any?: true;
      /** "... then creates that many ...": tokens in place of the cards. */
      token?: TokenSpec }
  /** "For as long as that card remains exiled, its owner may cast it": each card by its own owner. */
  | { op: 'ownerMayCast'; what: Ref; /** Lands too. */ play?: true; free?: true;
      /** "A spell cast [by an opponent] this way costs {2} more to cast" (CR 601.2f): foes, said of the opponents alone. */
      more?: { mana: CostSymbol[]; foes?: true };
      /** "By paying {2} rather than paying its mana cost" (CR 118.9). */
      cost?: CostSymbol[] }
  | { op: 'phaseOut'; what: Ref;
      /** "... until ~ leaves the battlefield. Tap that creature as it phases in this way": held by the source, not by the untap step (CR 610.3). */
      /** endOfYourNextTurn: "until the end of your next turn, they can't phase in": no untap step before that turn is over brings them back. */
      until?: 'sourceLeaves' | 'endOfYourNextTurn'; /** With sourceLeaves: as they were, not tapped. */ untapped?: true }                                  // CR 702.26
  /**
   * "You may reveal a sorcery card you own from outside the game and put it into your hand" (CR 400.11, 400.11b; outside.ts).
   * Never more than an offer: the engine cannot know which cards a player owns, so none may always be chosen.
   */
  | { op: 'outside'; /** Only what text/grammar/outside.ts OUTSIDE_FIELDS lists. */ filter: ObjectFilter; n: number; to: 'hand' | 'libraryTop' | 'libraryShuffled'; reveal?: true;
      /** "... or choose a face-up artifact card you own in exile". */
      orExile?: true }
  | { op: 'search'; who: PlayerRef; /** What is exiled is "exiled with ~" for another ability of the source (CR 607.2a; text/links.ts). */ linked?: true; /** The player targeted, with who targetPlayer. */ whoRef?: Ref; filter: ObjectFilter; to: ZoneName; n: Quantity; reveal?: true; tapped?: true;   // CR 701.23
      /** "Onto the battlefield under target player's control": the player it enters under, and not the one who searches. */
      underRef?: Ref;
      /** "Put that card onto the battlefield attached to ~". */
      attachTo?: Ref;
      /** "... and reveal them. An opponent chooses one": the cards found are shown and stay where they are; the instructions after it say where they go, and shuffle. */
      hold?: true;
      /** With to library, "search your library and graveyard for five cards and exile the rest": everything else in the zones searched goes to exile, and nothing is shuffled. */
      exileRest?: true;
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
      /** "cards not named ~": none with the name printed there (CR 201.2, 201.5); true, for a text read without a card: the name the source has, or last had. */
      notSelfName?: true | string;
      /** "up to two basic land cards that share a land type": all the cards found have one of the land types in common (CR 205.3i). */
      shareLandType?: true;
      /** "that each have different names": no two of the cards found may have the same name (CR 201.2a). */
      differentNames?: true;
      /** "with total mana value 6 or less": what the cards found have between them (CR 701.23a). */
      atMost?: { stat: TotalStat; n: number };
      /** "put one of them into your hand and the other onto the battlefield": n of the cards found go to each of these places, the rest to to. */
      split?: { to: 'hand' | 'battlefield' | 'graveyard'; n: number; tapped?: true }[];
      /** "with the same name as target nontoken creature" (CR 201.2): the name that has, or last had. */
      sameName?: Ref;
      namesOf?: NamesOf;
      /** "with an additional +1/+1 counter on it": of each card put onto the battlefield (CR 122.6). */
      counters?: Record<string, number>;
      oneOf?: ObjectFilter[];
      /** "for up to three cards": said only of cards of no stated quality, where a number alone must be found in full (CR 701.23d; library.ts bareSearch). */
      upTo?: true;
      /** "If ..., you may put that card onto the battlefield tapped. If you don't, put it into your hand": asked once the card is found and shown, where the condition holds; otherwise it goes to to. */
      mayEnter?: { cond?: ConditionIR; tapped?: true; /** "Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand": nobody is asked. */ must?: true };
      /** "Exile it face down": whoever searched may go on looking at it (CR 406.3). */
      faceDown?: true;
      /** With to library: so many cards lie above it ("third from the top": 2). */
      at?: number }
  /**
   * "Search target opponent's library for a creature card and put that card onto the battlefield under
   * your control. Then that player shuffles" (CR 701.23): you look through another player's cards and
   * choose; the shuffle is part of the step. upTo, anyNumber, all: how many; sameName: only cards with
   * the name of that thing (CR 201.2).
   */
  | { op: 'searchTheirs'; who: PlayerRef; whoRef?: Ref; filter: ObjectFilter; n: Quantity; upTo?: true; anyNumber?: true; all?: true;
      zones?: ('library' | 'hand' | 'graveyard')[]; sameName?: Ref; namesOf?: NamesOf; to: 'exile' | 'battlefield' | 'graveyard'; tapped?: true;
      /** With to 'exile': face down, for whoever searched to look at (CR 406.3). */
      faceDown?: true;
      /** "... then draws a card for each card exiled from their hand this way": that player; or "creates a 2/2 black Zombie creature token for each". */
      draws?: true | 'zombies' }
  | { op: 'shuffle'; who: PlayerRef; whoRef?: Ref }                                                     // CR 701.24
  /**
   * "~ becomes a copy of that card until end of turn" (CR 707.2, 613.1a): a copy effect of layer 1
   * gives what the copiable values of of, with the exceptions said (CR 707.9): except as for a
   * token copy; keepName: "except its name is ~" (it keeps the name it has by itself). When of
   * names nothing (the search before found no card), nothing happens.
   */
  | { op: 'becomeCopy'; what: Ref; of: Ref; /** Of what an aim before wrote down (note), as it was then. */ noted?: true; dur: 'untilEOT' | 'untilYourNextTurn' | 'permanent'; keepName?: true; except?: { mods: Modification[] };
      /** "Except ... it has this ability": the copy has the ability being resolved as well (CR 707.9a). */
      keepAbility?: true;
      /** Written "If you do, ..." after the search for the card it copies. */
      ifFound?: true }
  /**
   * "The owner of target permanent shuffles it into their library" (CR 701.24, 400.3): it goes to
   * its owner's library, which is then shuffled; also when it never arrives (a token, CR 111.7, 701.24c).
   * That owner is "its owner" for the instructions after it.
   */
  | { op: 'shuffleInto'; /** "Target player shuffles up to three target cards from their graveyard into their library": the player, whose library is shuffled whatever is chosen (CR 701.24d). */ by?: Ref; what: Ref }
  /** pos as a number: that many cards from the top of a library, 2 for "third from the top" (CR 401.4). */
  | { op: 'move'; what: Ref; to: ZoneName; pos?: 'top' | 'bottom' | 'rolled' | number; /** What it puts into a library is counted as 'tucked' (ResultOf). */ tally?: true; /** With 'bottom': "in a random order". */ random?: true; tapped?: true; transformed?: true; /** It enters flipped (CR 710.2, 110.5b). */ flipped?: true;
      /** thatPlayer: the player the effect speaks of ("under that player's control"), as PlayerRef thatPlayer. */
      under?: 'you' | 'owner' | 'thatPlayer'; counters?: { kind: string; n: number };
      /** "If a Hero enters this way, it enters with an additional +1/+1 counter on it" (CR 614.1c): the counters only when the one card moved fits. */
      countersIf?: ObjectFilter;
      /** "Return it to the battlefield. It's an enchantment": the only card types it has there, from the moment it enters (CR 205.1a, 614.12). */
      onlyTypes?: CardType[];
      /** With onlyTypes: "It's an Aura enchantment with enchant ... and '...' and it loses all other abilities": the abilities it has there, and no others unless it keeps them (CR 303.4f, 613.1f). */
      asAura?: AbilityIR[];
      /** With asAura: besides those it has. */
      keeps?: true;
      /** "It enters with X additional +1/+1 counters on it if it's a creature and ..." (CR 614.12): of the one card moved. */
      entersWith?: { kind: string; n: Quantity; if?: ObjectFilter }[];
      /** "Return ~ from your graveyard ...": only what is in that zone as the instruction runs is moved (CR 608.2c, 400.7). */
      from?: ZoneName;
      /** "To the battlefield face down", a 2/2 creature or what the card says (CR 708.2a, 708.3). */
      faceDown?: true | import('./state.js').DownAs;
      /** "onto the battlefield tapped and attacking": during its controller's combat it enters attacking (CR 508.4). */
      attacking?: true;
      /** "attacking that player": with attacking, who it attacks. */
      attackingWho?: PlayerRef;
      /** With attackingWho: "attacking that player or a planeswalker they control". */
      orTheirs?: true;
      /** With attacking: what the creature returned to pay for the ability was attacking (ninjutsu, CR 702.49c). */
      asReturned?: true;
      /** What is moved is marked as put there by this ability's source. */
      markSource?: true;
      /** "Only creatures can be enchanted this way." */
      creatureHostsOnly?: true;
      /** Of what the reference names, only n the controller chooses as the effect resolves ("a creature card discarded this way", "up to three ...": upTo), CR 608.2d. */
      pick?: { n: Quantity; upTo?: true; /** "At random": the generator chooses, nobody is asked. */ random?: true };
      /** "to the battlefield attached to that creature": what it enters attached to; an Aura that can't enchant that stays where it is (CR 303.4i). */
      attachTo?: Ref }   // any other zone change
  | { op: 'addMana';
      /** chosenColor: "one mana of the chosen color", the colour chosen for the source as it entered (CR 614.12); no mana while none was (CR 106.5). */
      /** 'devotionColor': "choose a color; that color, as much as your devotion to it" (CR 700.5). */
      choices: ManaChoice[] | 'anyColor' | 'commanderIdentity' | 'chosenColor' | 'devotionColor' | LandsMana | AmongMana | EachColorMana; n: Quantity; restriction?: SpendRestrictionIR;
      /** With chosenColor: "{G} or one mana of the chosen color", what may be added instead. */
      or?: ManaChoice[];
      /** With chosenColor: "one mana of ~'s last noted type", the type of mana it noted (StepIR noteMana). */
      noted?: true;
      /**
       * "When that mana is spent to cast a creature spell that shares a creature type with your
       * commander, scry 1" (CR 106.6a, 603.7): each unit of this mana carries a delayed trigger for the
       * spell it is spent on. on: what that spell must be; sharesCommanderType: it must also share a
       * creature type with a commander of its caster, looked at as it is cast. text: the sentence, for the stack.
       */
      whenSpent?: ManaSpentIR;
      /** "n mana in any combination of colors": each of the n is chosen on its own among the choices (CR 106.1). */
      combination?: true;
      /** "That player adds {G}{G}": into the pool of the player the ability is about. */
      who?: 'thatPlayer' | 'targetPlayer'; whoRef?: Ref;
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
  | { op: 'modal'; /** "That player faces a villainous choice": who chooses one of two as it is carried out, each player in turn (CR 701.55); "that player" in the modes is the one who chose. Absent: the controller. */ who?: PlayerRef; whoRef?: Ref; /** The engine's own: how often that player faces it is settled, or it is no villainous choice (CR 701.55c). */ again?: true; min: number; max: number; modes: EffectIR[]; costs?: (CostIR | null)[]; freeIf?: ConditionIR; /** The same mode may be chosen more than once: each is in modes this many times over (CR 700.2d). */ repeat?: number;
      /** "Choose up to five {P} worth of modes": what each of modes is worth; those chosen are worth no more than max together (CR 700.2i). */ worth?: number[];
      /** Each mode in the words of the card, for the prompt that asks which; absent for modes given as data. */
      texts?: string[];
      /** The name each mode with a cost is written with, '' for none ("Rime Tor — {1} — ..."): its words are the words of power "for each word of power used to cast it" counts. */
      names?: string[];
      /** A split card with fuse (CR 702.102): the modes are its halves and the costs their mana costs, paid even by a free cast; both only from the hand. */
      halves?: true;
      /** "If you control a Plains, you may choose both": while cond holds as the modes are chosen (CR 601.2b, 700.2), up to max of them instead; min: "choose both instead", no fewer than that then. */
      maxIf?: { cond: ConditionIR; max: number; min?: number };
      /**
        * "Choose one that hasn't been chosen this turn": of an activated or triggered ability of a permanent, a mode
       * chosen earlier this turn cannot be chosen again (CR 700.2); with every mode chosen the ability
       * cannot be activated. Remembered in the turn's log (TurnLog.counts).
       */
      unchosenThisTurn?: true;
      /** With random, of a triggered ability: while this holds as it goes on the stack its controller chooses ("If you discarded a card this turn, you choose one instead", CR 603.3c). */
      choosesIf?: ConditionIR;
      /** Entwine (CR 702.42a): all the modes instead of the number said, for this additional cost (compile.ts sets it from the keyword's line). */
      entwine?: CostIR;
      /** "Choose one that hasn't been chosen —": the same, never again for as long as the permanent stays (kept on it, GameObject.modesChosen). */
      unchosenEver?: true;
      /** "Choose one at random —": min of the modes are picked by the game's generator when the modes would be chosen (CR 700.2), among those that can be chosen. */
      random?: true;
      /** "You may choose two": min to max of them, or none; then a triggered ability does nothing (CR 603.3c, 700.2). */
      orNone?: true;
      /** "Choose up to that many": no more than the X of the ability, which is how many times a cost was paid. */
      upToX?: true }
  /**
   * "Choose an opponent", "choose another player", "choose a player": the controller chooses as
   * the effect resolves (CR 608.2d); it is not a target (CR 115.1). The player chosen is "that
   * player" (the 'player' binding) for the rest of the effect and for what it sets up.
   */
  /** "Untap the chosen permanents you control. Tap the chosen permanents you don't control." */
  | { op: 'tapByControl'; each: Ref[] }
  /** "Change the target of target spell with a single target": you choose a different legal one if there is one (CR 115.7a). */
  | { op: 'changeTarget'; what: Ref; /** "The new target must be a creature", "... a player", "to another creature". */ must?: ObjectFilter | 'player'; /** "... to ~": that is the new target, where it may be one (CR 115.7b); of several targets the controller says which is changed. */ to?: Ref }
  /** "You may choose new targets for target spell" (CR 115.7d): the controller of the effect may, for a spell or an ability on the stack; each stays that is not changed. */
  | { op: 'newTargets'; what: Ref }
  | { op: 'choosePlayer'; from: 'opponent' | 'any'; /** Only those this can be done for, where it is a cost to do it (CR 119.7). */ able?: 'gainLife'; /** Nobody is asked: the player this ability targets is the chosen player of the permanent from then on (CR 607.2d). */ same?: true; /** "As ~ transforms into ..., choose an opponent": the chosen player of the permanent from then on (CR 607.2d). */ kept?: true; /** "A player with the most life or tied for most life". */ mostLife?: true;
      /** "The player who controls the most creatures", "... with the most cards in hand": the amount is written of 'thatPlayer'. */ most?: Quantity;
      /** "At random": the generator chooses (rng.ts), and nobody is asked. */
      random?: true;
      /** "Another one of your opponents": not the player the source is attached to. */
      another?: true;
      /** Only those ~ did not attack during your last combat (state.ts PlayerState.lastCombat); nobody, when it attacked them all. */
      notAttacked?: true }
  /**
   * "Starting with you, each player votes for past or present", "... for a creature you don't control"
   * (CR 701.38): each player votes once, in turn order from the controller, each seeing the votes
   * before theirs; secret: all at once, and shown together. options: the votes for each are the
   * binding 'votes:<option>', and the most any other option got 'against:<option>'. filter: what is
   * voted for; the objects with the most votes, all that are tied, are "them" afterwards (nothing when
   * nobody voted), and 'votesCast' is how many votes there were. upTo: a player may vote for nothing.
   */
  | { op: 'vote'; options?: string[]; filter?: ObjectFilter; upTo?: true; secret?: true;
      /** "Votes for a player", "for another player": what is voted for is one of them. */ players?: 'any' | 'another' }
  /**
   * "Each player secretly chooses a number, then those numbers are revealed": all of them asked at once, in private,
   * and nothing said before the last answer is in (CR 101.4a, 608.2d). What each chose is Quantity said: the number, or
   * the place of the word in options. whoRef: the one who chooses besides you ("you and target opponent each ...").
   */
  | { op: 'secretly'; who: 'eachPlayer' | 'eachOpponent' | 'you'; whoRef?: Ref; number?: { min: number; max?: number }; options?: string[]; /** Not in secret: one after the other in turn order, each knowing what was chosen before (CR 101.4). */ aloud?: true }
  /** "Each creature that convoked this spell connives": the body is done for each of them, one after the other; in it the bound "it" (and "them") is that one (CR 608.2c). */
  | { op: 'eachOne'; what: Ref; body: EffectIR }
  /**
   * "Each player may discard their hand and draw five cards", "each opponent who lost life this turn
   * sacrifices a creature": the body is done once for each of them in turn order (CR 101.4), who is
   * "that player" in it. cond: only those of whom it holds as the instruction begins. did: only those
   * who did, or did not do, what the eachDoes before this one said ("each opponent who doesn't").
   */
  | { op: 'eachDoes'; /** One player (a targeted one in whoRef): an amount of that player's own, "defending player loses 1 life for each creature they control". */ whoRef?: Ref;
      who: 'targetPlayer' | 'targetOpponent' | 'defendingPlayer' | 'controllerOfIt' | 'ownerOfIt' | 'thatOrController' | 'eachPlayer' | 'eachOpponent' | 'attackingOpponent' | 'eachButControllerOfIt' | 'eachButOwnerOfIt' | 'eachButThatPlayer' | 'opponentsWhoCouldNot' | 'votedWithYou'; cond?: ConditionIR; did?: boolean;
      /** "Starting with you, each player ...", "starting with the next opponent in turn order": who begins, in turn order from there; the active player without it (CR 101.4). */ order?: 'youFirst' | 'youLast';
      /** With did, "each player who discarded a card this way" where more than one thing was offered: which. */
      act?: DoneByEach;
      /** The amounts of the instructions are one X of each player's, worked out for all of them before any of them does anything (CR 608.2h): "draws X cards and loses X life, where X is the number of cards in their hand". */
      /** (A list: of these instructions of the body alone; the others have amounts of their own, told as they are carried out.) */
      fixed?: true | readonly number[]; body: EffectIR }
  /**
   * "Target opponent chooses a creature they control": that player picks n of their own permanents
   * as the effect resolves (CR 608.2d); the instructions after it speak of "it" or "them".
   * With filter.zone 'hand' the choice is among the cards in that player's hand, asked in private
   * ("put a land card from your hand onto the battlefield").
   */
  | { op: 'chooses'; who: PlayerRef; whoRef?: Ref; filter: ObjectFilter; n: Quantity;
      /**
       * "Chooses from among the permanents they control an artifact, a creature, and a land": one of
       * each of these kinds, and one permanent may be chosen as several of them. by you: "for each
       * player, you choose from among the permanents that player controls ...".
       */
      kinds?: CardType[];
      /** Of a group: you choose for each of them ("exile a card from each graveyard", CR 608.2d). */
      by?: 'you';
      /** "up to two", "up to one creature they control": fewer may be chosen, also none; of a group, each player may. */
      upTo?: true;
      /** With upTo: "may put two" is two or none; whoever has fewer that fit may put all they have (CR 608.2d, 609.3). */
      whole?: true;
      /**
       * Among objects whoever controls them ("tap up to two creatures", "choose a creature an opponent
       * controls", "exile a card from a graveyard"): filter.controller then says whose, as it is
       * written, relative to the controller of the ability. In graveyards with no controller said,
       * the cards come from one graveyard, which the chooser names first (CR 608.2d, 404.2).
       */
      any?: true;
      /** "With different names": no two of those chosen may share one (CR 201.2); or a mana value, or a power. */
      differentNames?: true | TotalStat;
      /** "a nonland card from it", after a hand was revealed: only among the cards the instruction before showed. */
      among?: true;
      /** "Put a stun counter on either of them. Then put a stun counter on either of them": only among these, whatever was chosen since. */
      outOf?: Ref;
      /** "from among them", with more to follow about the same cards: only among the cards set aside (Ref aside). */
      aside?: true;
      /** "a creature card and/or a land card": what the choice just before took stays chosen ("them"), and cannot be chosen again. */
      plus?: true;
      /** With a filter in the hand: "from your hand or graveyard", their own graveyard as well. With among: the graveyard of the player whose hand was shown. */
      orYard?: true | /** Any card of it, whatever filter says of the others. */ 'any';
      /** With a filter in the hand: "a card from their hand or a permanent they control", what they control as well; with orYard, out of all three places. */
      orBoard?: true;
      /** "with total mana value 4 or less": what those chosen have between them (CR 608.2d). */
      atMost?: { stat: TotalStat; n: Quantity };
      /** "with the greatest mana value among creatures they control": only among those tied for it (of a group). */
      greatest?: 'power' | 'manaValue'; /** With greatest: "among permanents they control", not only among what may be chosen. */ greatestOf?: ObjectFilter;
      /** Bolster: only among those tied for the least toughness, of one player's (CR 701.39a). */
      least?: 'toughness';
      /** "Choose a creature at random": the seeded generator chooses (CR 706.2 is of dice; this is no decision of a player's). */
      random?: true }
  /**
   * Look at, or reveal, cards of a hidden zone (CR 701.20, 401.2, 402.3): the top n cards of who's
   * library, or who's hand (n is then not used). by 'you': the controller of the ability looks
   * ("look at target opponent's hand"); absent: who looks at their own. reveal: everyone is shown
   * them instead. reorder: the player who looks puts the cards back on top of the library in any
   * order (CR 401.4). The cards are "it" or "them" for the instructions that follow. What the look
   * showed stops being shown when the spell or ability has finished resolving (CR 701.20a).
   */
  /** random: that many cards of a hand, taken at random (CR 701.20a); the others stay hidden. */
  | { op: 'look'; who: PlayerRef; whoRef?: Ref; zone: 'library' | 'hand'; n: Quantity; /** n is kept as the 'takenX' binding: "a spell with mana value X or less from among them" (CR 608.2h). */ keepsX?: true; random?: Quantity; by?: 'you' | /** "That player looks at the top three cards of your library", of the opponent targeted. */ 'targetOpponent' | /** Of the player just chosen. */ 'thatPlayer'; reveal?: true; reorder?: true;
      /** "Reveals their hand and the top card of their library": with the cards of the look just before, all of them "them". */ plus?: true }
  /**
   * "Reveal cards from the top of your library until you reveal a creature card. Put that card
   * into your hand and the rest on the bottom of your library in a random order" (CR 701.20): the
   * first card that fits until goes to to, every other card revealed to rest. With no such card the
   * whole library is revealed and all of it goes to rest.
   */
  | { op: 'revealUntil'; who: PlayerRef; whoRef?: Ref; until: ObjectFilter; /** Until this many of them are revealed, all of which go to to; one without it. */ n?: Quantity;
      /** "Exile cards from the top of your library until you exile ...": they are exiled face up, not revealed. */
      exiles?: true;
      /** aside: the cards stay where they are, set aside for the instructions that follow (Ref aside, StepIR putRest). */
      to: 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'aside'; tapped?: true; /** CR 508.4. */ attacking?: true; rest: 'bottom' | 'bottomRandom' | 'graveyard' | 'exile' | 'shuffle' | 'aside' }
  /** whenYouDo: a reflexive triggered ability (CR 603.12), put on the stack when the player did it. */
  | { op: 'may'; who: PlayerRef; whoRef?: Ref; /** The answer, given before anybody did anything: each of several players decided first (CR 101.4; effects/inTurn.ts). Never in a text. */ said?: boolean; /** "Do this only once each turn": once done, not offered again that turn (CR 603.2h). */ once?: true; /** No choice: the body is done, and a "when you do" follows it. */ must?: true; /** "Do A or B": one of the two, asked as a choice between them (CR 608.2d); body is the first and ifYouDont the second, which may offer a third the same way. */ either?: true; /** "If you do, repeat this process": offered again once ifYouDo is done, while the player's graveyard holds this many cards. */ again?: number; body: EffectIR; ifYouDo?: EffectIR; whenYouDo?: EffectIR; ifYouDont?: EffectIR;
      /** "That many" in whenYouDo is how many of these the body did (CR 603.12, 608.2c); tallyOf: of this description only. */
      tally?: ResultOf; tallyOf?: ObjectFilter }
  /** "You and defending player each discard a card or sacrifice a permanent": one or the other, chosen by each in turn order, done at once (CR 101.4). */
  | { op: 'discardOrSacrifice'; who: PlayerRef; andYou?: true }
  | { op: 'delayed'; when: TriggerIR; body: EffectIR;
      /** "When ... this turn": it triggers every time until the turn ends, not once (CR 603.7b). */
      /**
       * The trigger watches only the permanents the damage instruction before it dealt damage to ("if that creature dies this way", CR 603.7c),
       * or ('shield') only the prevention shield the instruction before it made ("when damage is prevented this way", CR 615.13), or the regeneration shield it made (CR 701.19a).
       */
      watch?: 'damaged' | 'shield' | 'object';
      /** "Exile all creatures you control. At the beginning of the next end step, ... that many": how many of these the effect did, counted as the trigger is made and kept for it (CR 603.7c). */
      tally?: ResultOf;
      /** With watch 'object': "when that creature dies this turn", "when it becomes tapped this turn": only that permanent is watched (CR 603.7c). */
      on?: Ref;
      /** How long it waits: this turn, or ('check') only until state-based actions are next checked, which is when damage destroys (CR 704.5g, 120.6). Absent: until it triggers once. */
      dur?: 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn' | 'endOfCombat' | 'check';
      /** With dur: "when you next cast a spell this turn" triggers once, if it does before the turn ends. */
      once?: true }                                    // CR 603.7
  /** pick: one of what the each there names: "an Equipment you control", "to a creature you control", chosen as it is carried out (CR 608.2d). */
  | { op: 'attach'; what: Ref; to: Ref; /** What was attached is "it" from here on: "you may attach an Equipment you control to that creature. If you do, unattach it ...". */ thenWhat?: true; /** "As though that planeswalker were a creature" (Equip planeswalker). */ asCreature?: true; /** With pick 'to', "to another creature": not what it is attached to now. */ elsewhere?: true; pick?: 'what' | 'to'; /** With pick 'what': "any number of Equipment you control", chosen as this is carried out (CR 608.2d); to may be a target player too, for Auras that enchant players (CR 303.4). */ any?: true }                                                  // CR 701.3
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
  | { op: 'threeGifts'; chosen?: number[] }
  | { op: 'shareCounters'; kind: string; n: Quantity; filter: ObjectFilter }
  | { op: '_setPlayer'; seat: number }
  | { op: 'playerRule'; who: PlayerRef; whoRef?: Ref; rule: PlayerRuleIR; dur: Duration | 'theirNextTurn' | /** "Until that player's next turn": it ends as the named player's next turn begins. */ 'untilTheirNextTurn' }
  /**
   * "Take an extra turn after this one" (CR 500.7): each player of who gets n (1 when absent) extra
   * turns directly after the turn being played; the most recently made is taken first. atEndStep:
   * "At the beginning of that turn's end step, ...", a delayed trigger for that turn only (CR 603.7);
   * it is gone with the turn when the turn is skipped or has no end step.
   */
  | { op: 'extraTurn'; who: PlayerRef; whoRef?: Ref; n?: Quantity; atEndStep?: EffectIR;
      /** "Skip the untap step of that turn": of that turn alone, whatever turns come before it (CR 614.10). */
      skip?: Exclude<SkipWhat, 'turn'> }
  /**
   * "After this phase, there is an additional combat phase [followed by an additional main phase]"
   * (CR 500.8): the phases come directly after the phase being played, in this order. An additional
   * main phase is a postcombat one (CR 505.1a). untap: "untap it after this phase and there is an
   * additional combat phase", what untaps as the first of them begins. 'beginning' is an untap, an upkeep and a draw
   * step, 'upkeep' such a phase with that step alone (CR 500.10), 'end' another end step after this one (CR 500.9).
   */
  | { op: 'extraPhase'; phases: ('combat' | 'main' | 'beginning' | 'upkeep' | 'end')[]; untap?: Ref;
      /** "You get that many additional upkeep steps": so many of each, and none in another player's turn (CR 500.10, 500.10a). */
      n?: Quantity; yours?: true;
      /** "At the beginning of that combat, untap all creatures you control": judged as that phase begins (CR 603.7). */
      untapEach?: ObjectFilter;
      /** Of an upkeep step: "after this step", not after the phase (CR 500.9). */ soon?: true;
      /** "Only land creatures can attack during that combat phase" (CR 508.1c). */
      onlyAttack?: ObjectFilter;
      /** "After the second main phase this turn": not after the phase being played (CR 500.8). */
      after?: 'secondMain';
      /** "Each of those creatures attacks that combat if able. They can't attack you or planeswalkers you control that combat" (CR 508.1c-d). */
      sent?: Ref }
  /**
   * "End the turn" and "end the combat phase" (CR 725.1, 725.2): the stack is exiled, combat is left
   * and the game goes straight to the cleanup step, or to the phase after combat. What the same
   * effect says after it is carried out first; ending is the last thing the effect does.
   */
  | { op: 'endTurn' | 'endCombat' }
  /** What a myriad trigger does (CR 702.116a, effects/myriad.ts); only the keyword's own ability has it. */
  | { op: 'myriad' }
  /** What encore's ability makes (CR 702.141a, effects/encore.ts); only the keyword's own ability has it. */
  | { op: 'encore' }
  /**
   * "Target player skips their next turn", "skip your next draw step" (CR 500.11, 614.10): the next
   * n (1 when absent) such turns, steps or phases of each player of who do not happen. thisTurn:
   * "skips their next combat phase this turn", gone when this turn is over.
   */
  | { op: 'skip'; who: PlayerRef; whoRef?: Ref; unit: SkipWhat; n?: Quantity; thisTurn?: true; /** "All combat phases of their next turn". */ allOfTurn?: true }
  /** Which player, planeswalker or battle each of these attackers attacks is chosen again (CR 508.7; effects/reselect.ts). */
  | { op: 'reselect'; what: Ref }
  /** "The Ring tempts you" (CR 701.54; ring.ts). */
  | { op: 'ringTempts' }
  /** "Remove target creature from combat" (CR 506.4): it stops attacking, blocking, being blocked. */
  | { op: 'removeFromCombat'; what: Ref }
  /**
   * "Exile target creature with three time counters on it. If it doesn't have suspend, it gains
   * suspend" (CR 702.62): the cards are exiled face up with n time counters each; gain: one that
   * has no suspend has it for as long as it stays exiled (effects/suspend.ts).
   */
  | { op: 'suspend'; what: Ref; /** itsManaValue: as many as each card's own mana value. */ n: Quantity | 'itsManaValue'; gain?: true; /** "Put four time counters on the exiled card", of the card exiled to pay for the ability: what stands for nothing then. */ paid?: true }
  /** "If it doesn't have suspend, it gains suspend", of a card exiled just before (CR 702.62; settleCounterMoves.ts sees to that). */
  | { op: 'gainSuspend'; what: Ref }
  /** "Exile it haunting target creature" (CR 702.55; effects/haunt.ts). */
  | { op: 'haunt'; what: Ref; on: Ref }
  /** "You may exile ~ encoded on a creature you control": what cipher does as the spell resolves (CR 702.99a; effects/cipher.ts). */
  | { op: 'cipher' }
  /** Time travel (CR 701.56), n times. */
  | { op: 'timeTravel'; n?: Quantity }
  /**
   * What suspend's last ability does (CR 702.62a): the card's owner casts it from exile without
   * paying its mana cost, if able; a creature spell cast this way has haste (suspend.ts).
   */
  | { op: 'castSuspended' }
  /** One step the compiler could not read inside an otherwise read ability: makes it 'partial'. */
  | { op: 'manual'; text: string };
export type StepOp = StepIR['op'];

/** One part of a 'become' instruction: a characteristic change and the layer it belongs to (CR 613.1). */
export interface BecomeMod { layer: Layer; modify: Modification;
  /** "Becomes the color / creature type / basic land type of your choice", "becomes a Plains or an Island" (from): chosen as the instruction runs (CR 608.2d), and put into modify, which is empty until then. */
  /** other: "a creature type other than Wall". */
  /** some: "the color or colors of your choice", one of them or more. */
  choice?: { k: 'color' | 'creatureType' | 'landType'; from?: string[]; other?: string; some?: true } }

/** The number a reader gives a whoRef that means the players the step before it chose, not new targets (CR 115.1); numberTargets (text/compile.ts) puts theirs in its place. */
export const SAME_PLAYERS = -1;
/** The same for "the chosen creature", "that card" after "choose target ..." (StepIR aim): that target, not a new one. */
export const SAME_AIM = -2;
/** The i of a target said again in other words ("the creature an opponent controls"): the earlier one with the same requirement (compile.ts). */
export const SAID_BEFORE = -3;

/** Which object or player an instruction acts on. */
export type Ref =
  | { t: 'self' }                              // the source of the ability ("~")
  /** The permanent that gives this ability to the one that has it, when the ability calls it by name (CR 201.5a; text/settleGiver.ts). id: which one, filled in as it is given (statics.ts). */
  | { t: 'giver'; id?: string }
  /** alike: "target creature and all other creatures with the same name as that creature": the target, and every permanent of that description that has its name (CR 201.2). */
  | { t: 'target'; i: number; req: TargetReq; /** "The other": of several targets, not the one that was chosen among them before (CR 608.2c). */ unpicked?: true; alike?: ObjectFilter; /** With alike: those that share a color with the target instead ("each other creature that shares a color with it", CR 105.2). */ share?: 'color' | 'manaValue'; /** With alike: only those the target's controller controls ("all other creatures its controller controls"). */ theirs?: true } // the i-th target requirement of the ability
  /** What the previous instruction or the trigger event was about. noun: only while the text is read ("that creature": text/settleThat.ts decides what is meant and takes it off); never in a finished ability. */
  /** itself: "deals damage to itself": the one dealing the damage, whatever else was spoken of before (CR 608.2h; effects/damage.ts). */
  | { t: 'it'; noun?: 'creature' | 'artifact' | 'enchantment' | 'land' | 'planeswalker' | 'permanent' | 'card' | 'spell' | 'token'; itself?: true;
      /** A note of the reader beside noun, taken off with it (text/settleThat.ts): "each of them", said of things that are still there. */ each?: true }
  | { t: 'bound'; name: string }               // a StackData binding by name
  /** The player or planeswalker the source is attacking (CR 508.1b). */
  | { t: 'attackedBySelf' }
  /** A card encoded on the source, while it is in exile (CR 702.99c; effects/cipher.ts). Never in a text. */
  | { t: 'encoded'; id: string }
  /** of: only what that player owns ("target player's graveyard"), or controls on the battlefield ("creatures target player controls"). */
  | { t: 'each'; filter: ObjectFilter; of?: Ref; /** Of the battlefield too, what that player owns ("all artifacts target player owns"). */ owned?: true; /** Only what is attached to one of these: "all Auras attached to it" (CR 301.5, 303.4). */ on?: Ref; by?: Ref;   // every object that matches when the instruction runs
      /** A note of the reader, taken off again (text/settleThat.ts): the card called them "it" ("for each land you control, ... a copy of it"). */ saidIt?: true }
  /** What the source is attached to. noun: the card's word for it when that is not "creature" ("enchanted land"), for the explanation; the engine takes whatever it is attached to. */
  | { t: 'enchanted' | 'equipped'; noun?: 'permanent' | 'land' | 'artifact' | 'planeswalker' }
  /** "each creature with the most votes or tied for most votes": what the vote before chose (CR 701.38). */
  | { t: 'voted'; /** Each thing that got a vote, not only what got the most. */ any?: true; /** Only those of them that are this ("each creature" of a vote for permanents). */ only?: ObjectFilter }
  /** "Each creature that convoked this spell": those still there (CR 702.51c). */
  | { t: 'convoked' }
  /** "An Equipment that was attached to ~", after ~ left the battlefield: what was attached to the source as it left and is still there (CR 603.10a, 608.2h). */
  | { t: 'wasAttached'; filter: ObjectFilter; /** ... to what an aim before wrote it down of (StepIR aim note), whether that has left or not. */ noted?: true }
  /** "one of them", "one of those cards": the controller picks one of what of names as the instruction runs (CR 608.2d); not a target. */
  | { t: 'oneOf'; of: Ref; /** "An artifact or creature card from among those cards": only one that fits; with a zone, only one that is there now. */ only?: ObjectFilter }
  /** "target artifact and target enchantment": each its own target (CR 115.1), all acted on at once (CR 608.2c). One object may be both (CR 115.3). */
  | { t: 'several'; of: Ref[] }
  /** noun: of "that creature's controller", only while the text is read (text/settleThat.ts). */
  /** of: with 'controllerOfIt', the one target meant when something else was spoken of since (CR 608.2c, 608.2h). */
  | { t: 'player'; p: PlayerRef; of?: Extract<Ref, { t: 'target' }>; noun?: 'creature' | 'permanent' | 'artifact' | 'land' | 'enchantment' | 'planeswalker' | 'spell' }
  /** What an earlier instruction of this effect did something to, where it is now: "the creatures sacrificed this way" (CR 608.2c). yours: only cards you own. */
  /** card: "a creature card put into a graveyard this way": judged by what the card is there, not by what the permanent was (CR 608.2c, 109.2). */
  /** yours 'not': "that other players own". */
  | { t: 'result'; of: ResultOf; only?: ObjectFilter; yours?: true | 'not'; card?: true; /** With 'gotCounter': the kind the card says, which is the kind that was put (thisWay.ts). */ counter?: string }
  /** "A creature dealt damage this way": the permanents the one instruction before that deals damage really dealt it to (CR 120.3, 608.2c). */
  | { t: 'dealt'; creature?: true }
  /**
   * What a linked ability of the same object exiled or chose (CR 607.2a, 607.2d): "the exiled card",
   * "a creature card exiled with ~" (only), "the chosen creature". Cards still in exile, or permanents
   * still on the battlefield, as the objects they were then (CR 400.7). mvX: with mana value compared
   * with the announced X ("with mana value X or less").
   */
  | { t: 'linked'; key: 'exiled' | 'chosen' | 'crafted'; only?: ObjectFilter; mvX?: Comparison; /** "Cards exiled with ~": all it has exiled, also after an exile of this very effect (text/links.ts). */ all?: true }
  /** The cards on top of a library: "exile the top two cards of your library" (CR 401.1). */
  | { t: 'top'; n: Quantity; who: PlayerRef;
      /** "The bottom card" (CR 401.1). */ end?: 'bottom';
      /** "The top card of your graveyard" (CR 404.2): the one put there last. */ zone?: 'graveyard' }
  /** The cards an earlier instruction of this effect looked at, revealed or exiled from a library, that are still where it left them. */
  | { t: 'aside' };

/** The binding name of the one card the cost of the ability exiled (the reader's "the exiled card", text/links.ts). */
export const EXILED_FOR_COST = 'exiledForCost';

/**
 * What a protection is from when the game says it: the colors of the permanent that has it; the colors or the mana values
 * among permanents as they are now; the card types of the card its source exiled (CR 607.2a);
 * the player chosen for its source (CR 702.16k).
 */
export type KeywordQuality = { k: 'itsColors' } | { k: 'colorsAmong' | 'manaValuesAmong'; of: ObjectFilter } | { k: 'exiledTypes' } | { k: 'chosenPlayer' };
/** A keyword handed on by its kind: landwalk and protection stand for each of them there is, with its quality (CR 702.14a, 702.16a). */
export type SharedKind = KeywordId | 'landwalk' | 'protection';
const WALKS: readonly KeywordId[] = ['forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk', 'nonbasicLandwalk', 'artifactLandwalk', 'legendaryLandwalk', 'snowLandwalk', 'landwalkOf'];
export const keywordsOfKind = (kind: SharedKind): readonly KeywordId[] => (kind === 'landwalk' ? WALKS : [kind]);

/** What a total is counted in, of a choice under a limit. */
export type TotalStat = 'power' | 'toughness' | 'manaValue';

/**
 * What an instruction of the resolving effect really did to objects, for "this way" (CR 608.2c,
 * 609.3): never what it attempted. died: destroyed or sacrificed and put into a graveyard (CR 700.4).
 */
/** What an eachDoes had players do that a later one names. */
export type DoneByEach = 'discarded' | 'sacrificed';
/** Of a search: only cards that have the name one of these has (CR 201.2); each: "for each of those permanents, a card with the same name as that permanent", so no more of a name than there are of them. */
export interface NamesOf { of: Ref; each?: true }

export type ResultOf = 'destroyed' | 'sacrificed' | 'discarded' | 'countered' | 'exiled' | 'milled' | 'returned' | 'tapped' | 'untapped' | 'goaded' | 'died'
  /** Cast by "you may cast that card" while the effect resolves (StepIR castNow, CR 608.2g). */
  | 'cast'
  /** Chosen or revealed by behold (CR 701.4a). */
  | 'beheld'
  /** Cards of a library or hand shown to everyone (CR 701.20). */
  | 'revealed'
  /** Put into a library by a move that keeps count (StepIR move tally): "then draw that many cards". */
  | 'tucked'
  /** Put into a graveyard by a move (StepIR move): "then ~ deals that much damage". */
  | 'buried'
  /** Put onto the battlefield by a move (StepIR move): "if you put a Cave onto the battlefield this way". */
  | 'entered'
  /** "Each creature that had a +1/+1 counter put on it this way", "each artifact that became a creature this way" (CR 608.2c). */
  | 'gotCounter' | 'becameCreature';
/** Amounts an instruction of the resolving effect really caused (CR 119, 120.10, 122). */
export type ResultAmount = 'lifeGained' | 'lifeLost' | 'countersRemoved' | 'damage' | 'excess' | 'damaged'
  /** Counters put on creatures (CR 122.6); the players who drew a card (CR 121.1). */
  | 'countersPut' | 'drew'
  /** How many cards were drawn (CR 121.1), by whoever drew. */
  | 'drawn';

/** Where a pile goes, or what is done with the permanents in it ('stays': nothing). */
export type PileFate = 'hand' | 'graveyard' | 'library' | 'exile' | 'battlefield' | 'sacrifice' | 'destroy' | 'destroyForGood' | 'stays' | /** On the bottom of the library, in an order you choose; the other pile only. */ 'bottom';

/** A marker on a permanent with no rules meaning of its own (CR 702.112b). */
/** Keyword actions a trigger watches a permanent do (CR 701.44, 701.50). */
/** ... or that it was turned face up (CR 708.8). */
export type KeywordAct = 'explores' | 'connives' | 'exploits' | 'exerted' | 'enlists' | 'turnedFaceUp' | 'mutates' | 'fights' | 'evolves' | 'trains' | 'becomesRenowned' | 'dealtExcess' | 'saddled'
  /** mentors: CR 702.134c. champions: CR 702.72c. echoPaid, upkeepPaid: its echo cost, or its cumulative upkeep, was paid (CR 702.30a, 702.24a). teamsUp: it was tapped to pay a teamwork cost (CR 702.194a). */
  | 'mentors' | 'champions' | 'echoPaid' | 'upkeepPaid' | 'teamsUp';
/** What a player did: foraged (CR 701.61), investigated (CR 701.16), gave a gift (CR 702.174c). */
export type PlayerDeed = 'forages' | 'investigates' | 'givesGift';
/** What "Gift ..." can promise besides a card (CR 702.174d-i): the words after "gift", and how it is said. */
export const GIFTS = { 'a food': 'a Food', 'a treasure': 'a Treasure', 'a tapped fish': 'a tapped Fish', 'an octopus': 'an Octopus', 'an extra turn': 'an extra turn' } as const;

export type Designation = 'ringBearer' | 'renowned' | 'monstrous' | 'prepared' | 'evoked' | 'impended' | 'plotted' | 'level2' | 'level3'
  /** Until end of turn (CR 702.171b; turn.ts takes it off). */
  | 'saddled'
  /** An Infinity card (CR 701.64, 702.186): until it leaves the battlefield. */
  | 'harnessed'
  /** CR 701.60: it has menace and "This creature can't block" (suspect.ts). */
  | 'suspected'
  /** A Case (CR 720.3b). */
  | 'solved'
  /** Tribute was paid as it entered (CR 702.104b). */
  | 'tributePaid';
/** The designations the players see on a permanent (view.ts), and those they can give or take by hand (fix.ts 'mark'). */
export const SEEN_MARKS = ['solved', 'monstrous', 'renowned', 'saddled', 'suspected', 'prepared', 'harnessed'] as const;
export const HAND_MARKS = ['solved', 'monstrous', 'renowned', 'saddled', 'harnessed'] as const;
export type HandMark = (typeof HAND_MARKS)[number];

export type PlayerRef = 'you' | 'eachOpponent' | 'eachPlayer' | 'targetPlayer' | 'defendingPlayer' | 'controllerOfIt' | 'ownerOfIt'
  /** The player the trigger event or the previous instruction was about (the 'player' binding). */
  | 'thatPlayer'
  /** The controller of each object the last instruction acted on, once for each of them. */
  | 'controllerOfEach'
  /** A player target restricted to opponents; the step's whoRef carries the requirement. */
  | 'targetOpponent'
  /** "the chosen player": the player chosen for the source as it entered (CR 614.12, 607.2d); nobody when none was. */
  | 'chosenPlayer'
  /** "The other chosen player": of the two chosen as the source entered, the one the event is not about. */
  | 'otherChosen'
  /** "enchanted player": the player the source, an Aura, is attached to (CR 303.4b, 303.4m); nobody when it is attached to none. */
  | 'enchantedPlayer'
  /** "Enchanted creature's controller", "enchanted permanent's owner": of what the source, an Aura, is attached to, or last was (CR 303.4, 608.2h). */
  | 'hostController' | 'hostOwner'
  /** "The player to your right/left": the one before or after you in turn order among those still playing (CR 103.1). */
  | 'playerToRight' | 'playerToLeft'
  /** "the monarch" (CR 726.1); nobody while there is none. */
  | 'monarch'
  /** "each opponent who can't": those with no card to discard just now. */
  | 'opponentsWhoCouldNot'
  /** "that source's controller": of the source the trigger event was about. */
  | 'controllerOfSource'
  /** "each other opponent": every opponent but the player the event was about ('thatPlayer'). */
  | 'eachOtherOpponent'
  /** "Each player other than its controller": everyone but who controls, or last controlled, what the instruction before acted on (CR 608.2h). */
  | 'eachButControllerOfIt'
  /** "... its owner draws a card and each other player loses 2 life": everyone but the player just spoken of (text/settleOthers.ts). */
  | 'eachButOwnerOfIt'
  | 'eachButThatPlayer'
  /** "That player or that permanent's controller": of the one target dealt damage before (CR 115.4, 608.2c; text/settleCopies.ts keeps it to that). */
  | 'thatOrController'
  /** "~'s controller": who controls the source as the instruction runs; not "you" in an ability another player may activate (CR 602.2). */
  | 'sourceController'
  /** "~'s owner" (CR 108.3): whoever controls the source now. */
  | 'sourceOwner'
  /** "The exiled card's owner": each player who owns a card that a linked ability exiled and that is still in exile (CR 607.2a, 607.3). */
  | 'ownersOfExiled'
  /** The opponent promised a gift as the spell was cast (CR 702.174). */
  | 'giftee'
  /** "Each opponent attacking that player": the active player, when that is an opponent; only they can be attacking (CR 506.2). */
  | 'attackingOpponent'
  /** "Each player ~ attacked this turn": in person, not a planeswalker of theirs (CR 508.1b), by the source. */
  | 'attackedBySource'
  /** "Each opponent who voted for a choice you voted for", "... you didn't vote for", of players who finished voting (CR 701.38). */
  | 'votedWithYou' | 'votedApart'
  /** "Each of those opponents": every player an event of several was about (TriggerMore.players), in turn order. */
  | 'thosePlayers';

export type Comparison = '<' | '<=' | '=' | '>=' | '>' | '!=';

/**
 * A description of objects ("nontoken creature an opponent controls"). Every field given must
 * hold. Lists inside one field are alternatives (types: ['artifact', 'creature'] is "artifact or
 * creature"); not excludes whatever its filter matches. controller is relative to the
 * controller of the ability. zone defaults to the battlefield.
 */
export interface Trait {
  /** "Cast using teamwork" (CR 702.194b): said of a spell. */
  teamwork?: true;
  /** "With enchant creature": an Aura whose enchant ability names this type and nothing else (CR 702.5a). */
  enchants?: CardType;
  /** "Whose controller has eight or more cards in their graveyard". */
  controllerYard?: number;
  /** "That shares a color with the spell most recently cast this turn": by the turn's log, as it was cast (CR 105.2). */
  colorOfLastSpell?: true;
  /** "The active player has controlled continuously since the beginning of the turn" (CR 102.1, 302.6). */
  activeHeld?: true;
  /** "Whose controller controls an Island": that player controls something of this description. */
  hostHas?: ObjectFilter;
  /** "That's blocking a creature you control" (CR 509.1g). */
  blocksYours?: true;
  /** "That attacked you this turn" (CR 508.1), by the turn's log. */
  attackedYou?: true;
  /** "If it entered under your control" (CR 110.2a): whoever controls it since. */
  enteredYours?: true;
  /** "That was cast this turn": a spell on the stack, or a permanent that came from one this turn, not one put onto the battlefield or a copy (CR 601.2i, castRecord.ts). */
  castThisTurn?: true;
  /** "Wasn't cast, or no mana was spent to cast it" (CR 601.2h). */
  unpaid?: true;
  /** "Entered or was cast from a graveyard" (CR 400.7, 601.2a). */
  fromYard?: true;
  /** "That's attacking alone" (CR 506.5). */
  alone?: true;
  /** "Aura attached to a creature", "... to a land": what it is attached to is one now (CR 303.4). */
  on?: 'creature' | 'land' | 'permanent';
  /** "A kicked spell" (CR 702.33d): said of a spell on the stack. */
  kicked?: true;
  /** "A foretold card" (CR 702.143a): said of a card in exile. */
  foretold?: true;
  /** "That's both red and white": every one of these colours (CR 105.2). */
  colorsAll?: Color[];
  /** "You don't own" (CR 108.3): another player's, whoever controls it. */
  notYours?: true;
  /** "With toughness greater than its power": two of the object's own numbers (CR 208). */
  own?: { stat: 'power' | 'toughness'; cmp: Comparison; than: 'power' | 'toughness' | 'basePower' };
  /** "Controlled by a player who was dealt combat damage by three or more Pirates this turn" (CR 510.2): by n different ones of those the event describes, as they then were. */
  controllerHitBy?: { turnEvents: TriggerIR; n: number };
  /** "Three or more colored mana symbols in its mana cost" (CR 107.4). */
  symbolsIn?: number;
  /** "If it's a creature card", of a face-down permanent: what the card itself is (CR 708.2). */
  cardIs?: CardType;
  /** "With one or more blue mana symbols in its mana cost" (CR 107.4). */
  symbol?: Color | 'phyrexian';
  /** "That has an Adventure" (CR 716.1): an adventurer card, or a copy of one, wherever it is; it need not have been on one. */
  adventure?: true;
  /** "That share a color with it": with what the ability speaks of (CR 105.2), as it is or last was. */
  colorOfIt?: true;
  /** "With the least power", "with the greatest mana value among creatures your opponents control": one of among, and none of among has less (or more). */
  extreme?: { stat: 'power' | 'toughness' | 'manaValue'; least?: true; among: ObjectFilter };
  /** "The top creature card of your graveyard": of this kind, with none of the kind above it there (CR 404.3). */
  topmost?: ObjectFilter;
  /** "Created with ~": a token an ability of the source made (GameObject.madeBy). */
  madeBySource?: true;
  /** "That has an activated ability with {T} in its cost" (CR 602.1a). */
  taps?: true;
  /** "With mana cost {0} or {1}" (CR 202.1): exactly one of these; what has no mana cost has none of them (CR 202.1b). */
  manaCosts?: CostSymbol[][];
  /** "That you've put one or more +1/+1 counters on this turn" (CR 122.6): by the turn's log. */
  plusByYou?: true;
  /** "Attacking enchanted player" (CR 303.4m, 508.1b): the player the source is attached to, never a planeswalker of theirs. */
  attackingHost?: true;
  /** "If its controller controls no other creatures": nothing else that player controls fits. */
  only?: ObjectFilter;
  /** "Attacking a battle" (CR 310.5, 508.1b): what it attacks is one now. */
  attackingA?: 'battle' | 'planeswalker';
  /** "Attacking the player who has the initiative" (CR 508.1b, 727.1). */
  attackingWho?: 'initiative' | 'monarch' | 'mostLife';
  /** A battle "an opponent protects" (CR 310.9). */
  foeProtects?: true;
  /** "That doesn't share a land type with a land you control" (CR 205.3i): with no permanent that fits. */
  noLandTypeOf?: ObjectFilter;
  /** "That wasn't cast" (CR 707.10): a copy put on the stack. */
  uncast?: true;
  /** A double-faced card, token or permanent (CR 712.1): a flip card, a split card or an adventurer is none. */
  twoFaces?: true;
  /** "Target loyalty ability" (CR 606.1): said of an ability on the stack. */
  loyalty?: true;
  /** Said of a creature: its controller did this at least once this turn ("each opponent who cast a spell this turn can't attack with creatures"). */
  controllerDid?: 'spell' | 'attack';
  /** "With a mana ability" (CR 605.1). */
  makesMana?: true;
  /** "With doctor's companion" (CR 702.124m): a rule of its deck, printed on it. */
  companion?: true;
  /** "With an activated ability", or with one "that isn't a mana ability" (CR 602.1, 605.1a). */
  activates?: 'any' | 'notMana';
  /** "That shares a color with a legendary creature you control": with any permanent that fits (CR 105.2). */
  sharesColor?: ObjectFilter;
  /** "With the same name as another creature you control", "... as a card in your graveyard" (CR 201.2a): what has no name shares none. */
  sharesName?: ObjectFilter;
  /** "With base power and toughness 1/1" (CR 208.4b). */
  base?: [number, number];
  /** "That blocked this turn", "that blocked or was blocked (by a Zombie) this turn" (CR 509.1): by the turn's log; by: what it fought, as that is or last was. */
  fought?: { as: 'blocker' | 'either'; by?: ObjectFilter };
  /** "With the greatest power among creatures on the battlefield": of all those there, no other has more, or less (CR 208). */
  most?: { stat: 'power' | 'toughness' | 'manaValue'; least?: true };
  /** "Transformed permanents": its other face is up (CR 712.1). */
  transformed?: true;
  /** "Cast from a graveyard" (CR 601.2a): said of a spell. */
  castFrom?: 'graveyard' | 'exile';
  /** "That targets a player" (CR 115.1): said of a spell. */
  targetsPlayer?: true;
  /** "... that targets only ~": a spell with one thing among its targets, however often it is (CR 115.1). */
  oneTarget?: true;
  /** "The second spell cast this turn", by anyone (CR 601.2i): said of a spell. */
  nthCast?: number;
  /** "It shares a color with a creature you control" (CR 105.2): with one of those there. */
  colorWith?: ObjectFilter;
  /** "If it has the same name as a permanent", "nonland cards with the same name as another card in their hand" (CR 201.2a): as another object of this description, in whatever zone that names. */
  nameWith?: ObjectFilter;
  /** "Creatures the monarch controls" (CR 726.1). */
  monarchs?: true;
  /** The very permanent the source is attached to: "enchanted planeswalker" as what is dealt damage, and with not "other than enchanted creature" (CR 303.4, 301.5). */
  isHost?: true;
  /** "That don't have a name" (CR 201.2). */
  nameless?: true;
  /** "That attacked during its controller's last turn" (CR 508.1): the last of their turns that is over, or the one before the one being played. */
  attackedLastTurn?: true;
  /** "Attacking the last chosen player": the one the source keeps as chosen (CR 607.2d); the player, never a planeswalker of theirs. */
  attackingChosen?: true;
  /** "That share a color with equipped creature": with what the source is attached to (CR 105.2, 301.5). */
  colorOfHost?: true;
}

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
  owner?: 'you' | 'thatPlayer';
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
  /** "That doesn't have the same name as another permanent you control": no other permanent of its controller has its name (CR 201.2a); one with no name shares none. */
  loneName?: true;
  /** "with a different name than each Aura you control". */
  unlikeYourAuras?: true;
  /** "Share a card type with the exiled card": with a card the source exiled (CR 607.2a). */
  typeOfExiled?: true;
  /** "With the same name as the exiled card", "... as a card exiled with ~": as a card the source exiled (CR 607.2a, 201.2a). */
  nameOfExiled?: true;
  /** "with mana value X or less, where X is ~'s power": no more than the source's power. */
  mvWithinSourcePower?: true;
  /** "with mana value X": compared with the X of the spell or ability that says it (CR 107.3); judged only as an effect resolves. */
  manaValueX?: Comparison;
  /** With manaValueX: "mana value X plus 1". */
  manaValuePlus?: number;
  /** "with mana value less than or equal to ~'s power": against an amount worked out as the targets are chosen, and again as the effect resolves (CR 601.2c, 608.2b). Only in what an effect names. */
  manaValueVs?: { cmp: Comparison; n: Quantity };
  /** "with power greater than or equal to the chosen number": an amount the effect knows as it is carried out (CR 208). */
  powerIs?: { cmp: Comparison; n: Quantity; /** "with toughness X or less", "with total power and toughness 5 or less". */ of?: 'toughness' | 'total' };
  /** "with power of the chosen quality", after "choose odd or even" (effects/chance.ts chooseValue: 0 odd, 1 even). Zero is even. */
  parity?: { stat: 'power' | 'toughness' | 'manaValue' };
  /** "with an odd mana value". Zero is even. */
  manaValueIs?: 'odd' | 'even';
  /** "dealt damage by ~ this turn" (CR 120.3): by the source, as the turn's log and what happened since have it. */
  damagedBySource?: true | /** By what the source is attached to ("enchanted creature"). */ 'host';
  /** "whose controller was dealt combat damage by ~ this turn" (CR 510.2): by the source, to the player who controls it now. */
  controllerDamagedBy?: 'self';
  zone?: ZoneName;
  /** "With the same name as ~" (CR 201.2a): the name the source has now, for the rules read off the battlefield (rules.ts affects). */
  sameNameAsSource?: true;
  /** Controlled, or away from the battlefield owned, by this very player (CR 702.16k): worked out by the engine, never read from a card. */
  ofSeat?: number;
  /** Only the source itself. */
  nameIsSelf?: true;
  /** "Each creature you control named ~": anything with the name the source has (CR 201.2), unlike nameIsSelf, which is the source alone. Only of a text read without a card: a card's own name is put there as it is compiled (CR 201.5). */
  namedAsSelf?: true;
  /** "A spell that wasn't cast from its owner's hand" (CR 601.2a): a copy, which was not cast, counts. */
  notFromHand?: true;
  /** A spell that was cast, and no mana was spent to cast it (CR 601.2h). */
  noManaSpent?: true;
  /** "A spell that targets you" (CR 115.1). */
  targetsYou?: true;
  /** "A spell that targets a creature": one of its targets is a permanent that fits (CR 115.1). */
  targets?: ObjectFilter;
  /** "Each Aura attached to ~": attached to the source (CR 303.4, 301.5). */
  onSource?: true;
  /** An exact card name. In a search of a text read without a card, '~' is the name of the source itself ("cards named ~": the other cards of that name). */
  name?: string;
  /** With zone 'stack', which kinds of things on it: "target activated or triggered ability" (CR 113.3b, 113.3c, 113.7). Without it a spell only (CR 112.1). */
  onStack?: ('spell' | 'activated' | 'triggered')[];
  /** With onStack: "from an artifact source", what the source of the ability is, or last was (CR 113.7, 113.7a); only the few fields filterMore.ts asks. */
  fromSource?: Pick<ObjectFilter, 'types' | 'supertypes' | 'colorless' | 'other' | 'commander'> & { /** "From a noncreature source". */ not?: { types: CardType[] } };
  /** "that are equipped", "that's enchanted": an Equipment, or an Aura, is attached to it (CR 301.5, 303.4). */
  attached?: 'equipped' | 'enchanted';
  /** With attached: "by an Aura you control", or by one its own controller controls ("modified", CR 700.9). */
  attachedBy?: 'you' | 'itsController';
  /** "with a Communicator attached to it": with attached, a permanent of this subtype and no other. */
  attachedKind?: string;
  /** With attached: by one other than the source ("Enchant creature with another Aura attached to it"). */
  attachedOther?: true;
  /** Of an Aura or Equipment: "attached to ~", "attached to a creature" (CR 301.5, 303.4). 'it' is settled by the reader (settleMore.ts) and matches nothing; 'that': to what the
   * instruction before was about; 'host': to what the source is attached to itself. */
  attachedTo?: 'self' | 'creature' | 'land' | 'permanent' | /** A creature, or any permanent, "you" control. */ 'yourCreature' | 'yourPermanent' | 'it' | 'that' | 'host' | 'you';
  /** "goaded": some player has goaded it (CR 701.15). In a static ability only of what can't attack, block or be blocked, never of what is goaded. */
  goaded?: true;
  /** "Face-down creature", "face-up creature" (CR 708.2): how it lies, which everyone sees. */
  faceDown?: boolean;
  /** "with {X} in its mana cost" (CR 107.3). */
  xCost?: true;
  /** "with a bounty counter on it", "with three or more +1/+1 counters on it" (CR 122.1); kind '*' is a counter of any kind; at least one when n is absent. */
  counters?: { kind: string; n?: [Comparison, number] };
  /** "damaged": damage is marked on it (CR 120.3). */
  damaged?: true;
  /** "that was dealt damage this turn": by the turn's log, whether or not the damage is still marked. */
  wasDealtDamage?: true;
  /** "that dealt damage this turn", "... to you", "... combat damage": by the turn's log, as this object (CR 120.3, 510.2). */
  hasDealtDamage?: { to?: 'you'; combat?: true };
  /** "With no abilities": neither printed nor given, whether or not the engine can read them (CR 113.3). "With abilities" is not: {plain}. */
  plain?: true;
  /** "multicolored", "with three or more colors": how many colours it has (CR 105.2). */
  colorCount?: [Comparison, number];
  /** "blocking or blocked by ~": in combat against what the reference names (CR 509.1g). */
  inCombatWith?: Ref;
  /** With inCombatWith: at any time this turn, by the turn's log ("that blocked or was blocked by it this turn"); blocked: only what it blocked ("that was blocked by that creature"). */
  foughtIt?: 'either' | 'blocked' | 'blocker';
  /**
   * "with power greater than ~'s power", "with toughness less than its power": its own stat
   * (power when absent) against a stat of what of names (the same stat when ofStat is absent), CR 208.
   */
  powerVs?: { cmp: Comparison; of: Ref; stat?: 'power' | 'toughness'; ofStat?: 'power' | 'toughness' };
  /** "a creature that dealt damage to it this turn": by the turn's log, to the permanent the reference names, as it last was (CR 120.3, 608.2h). */
  dealtDamageTo?: Ref; // Never a player: "that dealt damage to you this turn" is hasDealtDamage.
  /** "that shares a creature type with it" (CR 205.3m, 702.73a). */
  sharesTypeWith?: Ref;
  /** "that shares a creature type with a creature you control (or a creature card in your graveyard)": with any object that fits one of these, on the battlefield or in a graveyard (CR 205.3m). */
  kinOf?: ObjectFilter[];
  /** "with the same name as that spell" (CR 201.2a): what has no name shares none (708.2). */
  sharesNameWith?: Ref;
  /** With sharesTypeWith: "shares a card type with it" (CR 205.2a), not a creature type. */
  cardTypes?: true | 'permanent';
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
  /** "with base power 0" (CR 208.4b). */
  basePower?: number;
  /** A graveyard card that was put there this turn: from the battlefield, from anywhere, from a library, from anywhere other than the battlefield (CR 400.7); 'milled': by being milled (CR 701.17). */
  diedThisTurn?: true | /** A card in a hand that was drawn this turn (CR 121.1). */ 'drawn' | 'anywhere' | 'library' | 'elsewhere' | 'milled' | /** Its owner cycled or discarded it (CR 701.9a, 702.29a). */ 'discarded';
  /** "With mana value less than or equal to the number of counters among permanents you control". */
  manaValueAmong?: true;
  /** "With mana value less than or equal to the number of cards in its controller's graveyard": of the player who controls the object asked about. */
  manaValueYard?: true;
  /** "exiled with ~", "the chosen creature": only what a linked ability of the source exiled or chose (CR 607.2a, 607.2d; linked.ts). */
  /** crafted: used to craft the source (CR 702.167c). */
  linkedTo?: 'exiled' | 'chosen' | 'crafted';
  /**
   * "of the chosen type", "of the chosen color", "with the chosen name": what was chosen for the
   * source as it entered (CR 614.12, 607.2d; chosen.ts). With no such choice nothing fits.
   */
  chosenType?: true;
  chosenColor?: true;
  chosenName?: true;
  /** "creatures that attacked this turn": a permanent that was declared as an attacker this turn (CR 508.1), from the turn's log. */
  attackedThisTurn?: true;
  /** "creatures attacking you": the player, not a planeswalker they control (CR 506.2, 508.1b); orWalker: "attacking you or a planeswalker you control". */
  attackingYou?: true | 'orWalker';
  /** "Attacking one of your opponents": a player who is not you, no planeswalker (CR 506.2). */
  attackingFoe?: true;
  /** What few descriptions ask of an object, all of it to hold (traits.ts). */
  trait?: Trait;
  /** "Attacking that player": the player the trigger event says was attacked (settleMore.ts keeps it to such events). */
  attackingThat?: true;
  /** "Creatures enchanted player controls" (CR 303.4m): controlled by the player the source, an Aura, is attached to. */
  ofEnchanted?: true;
}

/** A number an instruction uses, fixed when the instruction runs (CR 608.2h) unless it sits in a static ability. */
export type Quantity =
  | number
  | { x: true }                                                  // the announced X (CR 107.3)
  /** "For each mana from an artifact source spent to cast it": asked of the spell as its permanent enters. */
  | { artifactManaSpent: true }
  /** "For each creature that convoked it" (CR 702.51c): of the spell, as its permanent enters. */
  | { convokers: true }
  /** "For each counter among players and permanents" (CR 122.1): every counter there is on either. */
  | { allCounters: true }
  /** "For each land your opponents control that could produce {C}" (CR 106.7): worked out by couldProduce.ts. */
  | { landsMaking: 'C'; whose: 'opponents' }
  /** What the source devoured as it entered (CR 702.82b-c), of a kind: "for each creature it devoured". */
  | { devoured: ObjectFilter }
  /** "For each poison counter your opponents have" (CR 122.1, 704.5c). */
  | { poisonOnOpponents: true }
  /** "The difference between those players' life totals": of the two players an instruction before targeted (CR 608.2h). */
  | { lifeGap: true }
  /** "The number of opponents who have three or more poison counters". */
  | { playersPoisoned: number }
  /** "The number of colors in your commanders' color identity" (CR 903.4). */
  | { commanderColors: true }
  /** "For each opponent who can't": the opponents who had no card to discard just now. */
  | { opponentsWhoCouldNot: true }
  /** "A number of poison counters equal to the difference": how many the targeted player is short of n. */
  | { poisonShortOf: number }
  /** "The number of card types among cards in your graveyard" (CR 205.2a): your own, your opponents', or every graveyard. */
  | { cardTypesIn: 'you' | 'opponents' | 'all'; /** "Permanent types" (CR 110.4): none but those. */ permanent?: true }
  /** "Lands with different names": how many names there are among the permanents that match. */
  | { distinctNames: ObjectFilter }
  /** "The greatest number of creatures you control that have a creature type in common" (CR 205.3m): how many there are of the commonest type. */
  | { mostOfOneType: ObjectFilter }
  /** of: only those the player of that reference controls ("creatures target player controls"). */
  | { count: ObjectFilter; of?: Ref; /** "The number of counters among creatures target player controls": the counters on them, not the things (CR 122.1). */ counters?: true; /** "The number of differently named tokens": each name once. */ distinct?: true; /** "Three or more lands with the same name": how many the name most of them share has (CR 201.2). */ sameName?: true }                             // "for each ..."
  | { stat: 'power' | 'toughness' | 'manaValue'; of: Ref; /** One number for several instructions ("... and you lose X life, where X is that card's mana value"): as the earlier one had it, whatever that did to "it". */ again?: true }
  /** "| 1-9 | X is one. | 10-20 | X is two." (CR 706.3): the number a results table gives X: [least result, X] for each row, lowest first. */
  | { rolledRow: [number, number][] }
  /** "Its base power": what its power is set to, before counters and what only adds to it (CR 208.4b). */
  | { basePowerOf: Ref }
  /** "For each Aura you controlled that was attached to it": what was attached to the permanent that left, as it left (CR 603.10a, 608.2h). */
  | { wore: string; by?: 'you' }
  /** "the total power of attacking creatures", "the greatest power among creatures you control" (CR 208.3). */
  | { total: 'power' | 'toughness' | 'manaValue'
      /** Every counter on them: "the number of counters among artifacts you control" (CR 122.1). */
      | 'counters'; of: ObjectFilter; greatest?: true;
      /** "Among noncreature permanents you control and noncreature cards in your graveyard": both groups together. */
      also?: ObjectFilter }
  /** "The greatest number of artifacts an opponent controls": the most any one opponent has (CR 107.1). */
  | { mostOfOpponent: ObjectFilter; /** "... a player controls": of every player, you among them. */ all?: true; /** With all: "the number of lands controlled by the player who controls the fewest"; of zone 'hand', cards in hand. */ fewest?: true }
  /** "The greatest number of cards an opponent has drawn this turn": of the one opponent with the most. */
  | { mostHappened: Happening }
  | { lifeOf: PlayerRef }
  /** "That player's life total as the turn began", "the number of untapped lands they controlled at the beginning of this turn" (TurnState.began). */
  | { began: 'life' | 'untappedLands'; of: 'you' | 'thatPlayer' }
  /** "An opponent has three or more poison counters" (CR 122.1f). */
  | { poison: PlayerRef }
  /**
   * After StepIR secretly: what that player chose, or the highest or lowest of it. After a vote for players or things: how many
   * votes that one got; with option, how many votes for that word the player cast.
   */
  | { said: 'thatPlayer' | 'you' | 'it' | 'most' | 'least'; option?: string; /** Votes received, for the words of it. */ votes?: true }
  /** "For each unspent mana you have" (CR 106.4). */
  | { unspentMana: 'you' }
  /** "for each of that spell's colors": how many colours what of names has, none for a colourless one (CR 105.2, 202.2). */
  | { colorsOf: Ref }
  /** "Green mana symbols in those cards' mana costs": the symbols that are that colour, hybrid ones too, each once (CR 107.4, 202.1). */
  | { symbols: Color; of: Ref }
  /** "The number of colors among permanents you control": each colour once (CR 105.2). */
  /** "The damage dealt to target opponent this turn": all of it, whatever dealt it (CR 120.3). */
  | { damageTaken: Ref }
  /** "The amount of damage dealt to it this turn", of the ability's own permanent, also when it has left (CR 120.3, 608.2h). */
  | { damageOn: Ref }
  | { colorsAmong: ObjectFilter; /** "... and spells you've cast this turn": theirs as well, as they were cast. */ cast?: true }
  /**
   * "for each of those cards that are still exiled": of the cards the instruction before the
   * delayed trigger exiled, those that have stayed in exile since (a card that left and came back
   * is a new object, CR 400.7). Only in the body of a delayed trigger made right after such an exile.
   */
  | { stillExiled: true }
  /** kind '*': the counters of every kind together ("for each counter it had"); '**': how many kinds ("for each kind of counter on it"). */
  | { countersOn: Ref; kind: string }
  /** "The number of +1/+1 counters on lands you control": those of every permanent that fits, together. */
  | { countersAmong: ObjectFilter; kind: string }
  | { bound: string }                                            // a numeric StackData binding ('castNth': which of its caster's spells this turn the spell that triggered was)
  | { times: number; of: Quantity }
  /** "Draws 2ˣ cards": two to the power of the X announced (CR 107.3a). */
  | { twoToX: true }
  /** "X damage ... If X is 6 or more, twice X damage instead": one amount from that X on, another below it (CR 107.3a). */
  | { xFrom: number; then: Quantity; otherwise: Quantity }
  /** How much of it happened this turn: "the number of creatures that died this turn", "the life you gained this turn". */
  /** "the number of opponents who control more creatures than you": the players of a group a condition about "that player" holds for (see 'forPlayer'). */
  | { playersWho: ConditionIR; among: 'opponents' | 'all' }
  /** "... than each other player": the most of it that any other player has than the one looked at; the amount is written of 'thatPlayer' (only inside a 'forPlayer' condition). */
  | { othersMost: Quantity }
  /**
   * "the number of nontoken creatures that died this turn", "... you had enter the battlefield under
   * your control this turn": the objects of a kind that did so this turn, as they were then
   * (turnFacts.ts keeps them); who: whose they were then.
   */
  /** left: left the battlefield for any zone; exiled, bounced: for exile, for a hand. */
  /** attacked: declared as attackers, each as it was then (CR 508.1). */
  | { turned: 'died' | 'entered' | 'cast' | 'left' | 'exiled' | 'bounced' | 'attacked'; filter: ObjectFilter; who: 'you' | 'opponent' | 'anyone' | /** Only inside a condition about each of several players. */ 'thatPlayer';
      /** Instead of how many: the greatest mana value among them ("the greatest mana value among spells you've cast this turn"); 0 when there are none. */ greatest?: 'manaValue';
      /** Instead of how many: their mana values together ("the total mana value of other spells you've cast this turn"). */ sum?: 'manaValue';
      /** With 'cast', "each other instant and sorcery spell you've cast this turn": all but the spell the ability is about; 'before': only those cast before it; 'self': all but the spell that asks, or was the permanent that asks as it enters. */ butIt?: true | 'before' | 'self' }
  /** How often it has attacked this turn (CR 508.1), said of each permanent a static ability affects; now: what statics.ts fills in for layers.ts, by object. */
  | { timesAttacked: 'each'; now?: Record<string, number> }
  /**
   * Of each permanent a static ability changes: the counters of a kind on it ("creatures you don't control get
   * -1/-1 for each slime counter on them"), its colors ("for each of its colors", CR 105.2), or the others of a
   * description with its name (CR 201.2). now: what statics.ts fills in for layers.ts, by object.
   */
  | { ofEach: 'counters'; kind: string; now?: Record<string, number> }
  | { ofEach: 'colors' }
  /** "For each point of bushido it has" (CR 702.45b): the numbers of its bushido abilities together. */
  | { ofEach: 'bushido' }
  /** "For each white mana symbol in its mana cost": hybrid symbols that are white count too (CR 107.4e). */
  | { ofEach: 'symbols'; color: Color }
  | { ofEach: 'named'; filter: ObjectFilter; now?: Record<string, number> }
  /** "+1/+1 for each other creature that shares a creature type with it", "+2/+0 for each Equipment attached to it": counted by layers.ts, as the permanents are in that layer. */
  | { ofEach: 'kin' | 'attached'; filter: ObjectFilter }
  /** "Each legendary creature you control gets +1/+1 for each other legendary creature you control": other than the one that gets it, of a source that is none of them. counters: how many of these they have. */
  | { ofEach: 'others'; filter: ObjectFilter; counters?: string }
  /** "Where X is its mana value"; "for each of its creature types, to a maximum of 10". */
  | { ofEach: 'manaValue' } | { ofEach: 'creatureTypes'; max: number }
  /**
   * Only in a cost change, of the spell whose cost it is (playerRules.ts ofSpell): the cards with its name in its
   * caster's graveyard, the card types it shares with the cards exiled with the source (CR 205.2a), or the
   * permanents of a description its caster controls.
   */
  | { ofSpell: 'named' } | { ofSpell: 'exiledTypes' } | { ofSpell: 'casters'; filter: ObjectFilter } | /** "For each creature it targets" (CR 601.2c, 601.2f). */ { ofSpell: 'targets'; filter: ObjectFilter }
  /** "The highest life total among your opponents"; all: "among all players", you included (CR 119.1). */
  | { opponentsLife: 'highest' | 'lowest'; all?: true; /** "The number of cards in the hand of the opponent with the most cards in hand": of their hands instead. */ hand?: true }
  /** thatPlayer: only inside an effect that knows who that is. */
  /** How many events of this turn fit: "for each Zubera that died this turn", "if you cycled two or more cards this turn" (Fact; CR 608.2h). */
  | { turnEvents: TriggerIR }
  | { happened: Happening; who: 'you' | 'anyone' | 'thatPlayer' | 'opponents' | /** The same as thatPlayer. */ 'enchantedPlayer' }                // "2 damage for each ...": a product; opponents: added up
  /**
   * What an earlier instruction of this effect did: "for each creature sacrificed this way", "the
   * life gained this way" (CR 608.2c). paid: what was discarded or sacrificed to pay the ability's cost.
   */
  | { result: ResultOf | ResultAmount; filter?: ObjectFilter; paid?: true;
      /** With 'excess': only what was dealt to creatures you don't control ("the creature the opponent controls"). */
      theirs?: true;
      /** "The total mana value of cards milled this way", "the greatest ..." (greatest): of those objects, as they were (CR 608.2h). */
      by?: 'power' | 'toughness' | 'manaValue'; greatest?: true;
      /** With 'milled': "creature cards put into a graveyard this way", so none that went elsewhere instead (CR 614.6, 701.17c). */
      /** 'yours': into your own graveyard, where the cards of several players were moved (CR 404.2). 'theirs' only while the text is read (thisWay.ts). */
      inYard?: true | 'yours' | 'theirs';
      /** "For each card type among cards discarded this way": how many different ones (CR 205.2a). */
      types?: true;
      /** "The greatest number of cards a player discarded this way": of the one player with the most. */
      mostOfOne?: true }
  /**
   * What the state keeps of your own turns and attacks (state.yourNumber): the turns you have taken this
   * game, the total power of the creatures you declared as attackers this combat (CR 508.1), and how
   * many players attacked you during their last turn.
   */
  | { yours: 'turnsTaken' | /** How often the Ring has tempted them (CR 701.54c). */ 'ringTimes' | 'attackedPower' | 'attackedYouLast' | 'speed' | /** Differently named dungeons completed (CR 309.7). */ 'dungeons' }
  /** Cards in a player's zone: "the number of cards in your hand". */
  | { cards: 'hand' | 'graveyard' | 'library'; of: PlayerRef }
  /** "the difference", "the life you gained this turn plus 1" (the second negative): the first less the second (CR 107.1b: never below 0 where it is used as an amount). */
  | { minus: [Quantity, Quantity]; /** "The difference between A and B": never negative, whichever is greater. */ abs?: true; /** "A or B, whichever is greater": the one that is, and no difference. */ greater?: true }
  /** Your starting life total and so much more (CR 103.4). */
  /** "... among creatures you control as you cast ~": worked out once, as the spell is cast, and kept with it (foretell.ts, CR 608.2h). */
  | { asCast: Quantity }
  | { startingLife: number }
  /** "the number of experience counters you have" (CR 122.1). */
  | { playerCounters: string; of: 'you' | /** "Rad counters among players": everyone's. */ 'all' | /** Only inside a condition about each of several players. */ 'thatPlayer' }
  /** "For each poison counter they have": the player the event or the instruction is about (CR 122.1f). */
  | { poisonOf: 'thatPlayer' }
  /** "the greatest mana value among your commanders", wherever they are (CR 903.3, 202.3). */
  | { commandersValue: 'greatest'; /** "... a commander that player owns": of the player spoken of, in a resolving effect. */ of?: 'thatPlayer'; /** "... of a commander you own on the battlefield or in the command zone": only those there. */ here?: true;
      /** "The mana value of a commander ...", not the greatest: the one chosen as the effect resolves (CR 608.2d), after a chooseValue step with commanders. */ pick?: true }
  /** "the total mana value of those cards": of what the instruction before acted on (CR 202.3, 608.2c). */
  | { totalOf: Ref; sum: 'power' | 'toughness' | 'manaValue' | /** How many of them there are. */ 'number' }
  /** "for each player being attacked": the players the controller's creatures are attacking now (CR 506.2, 508.1b). */
  /** "Card types among spells you've cast this turn" (CR 205.2a, 601.2i), by the turn's log: each once. */
  | { castTypes: 'you' }
  | { players: 'attacked' | /** "The number of players you attacked this combat": as the attackers were declared, also once they are gone (CR 508.1). */ 'attackedThisCombat' | 'opponents' | /** "The number of opponents who voted for a choice you didn't vote for" (CR 701.38). */ 'votedApart' }
  /** "half X, rounded down" (up: rounded up). */
  /** parts: 3 for "a third of" (CR 107.1a). */
  | { half: Quantity; up?: true; parts?: number }
  /** "your devotion to black": that colour's symbols among the mana costs of your permanents (CR 700.5). */
  /** also: "your devotion to red and green": symbols that are either colour or both, each once (CR 700.5a). */
  | { devotion: Color; also?: Color }
  /** "Five or more mana values among cards in your graveyard", "for each basic land type among lands you control": how many different ones there are (kinds.ts). */
  | { kindsAmong: ObjectFilter; kind: import('./kinds.js').KindCounted }
  /** "The number of creatures in your party" (CR 700.8). */
  | { party: 'you' }
  /** "each time you've cast your commander from the command zone this game" (CR 903.8). */
  /** 'it': of the commander the effect speaks of alone ("the number of times it's been cast from the command zone this game"). */
  | { commanderCasts: 'you' | 'it' | 'targetPlayer' }   // opponents: the ones you have, still in the game (CR 102.2, 800.4a)
  /** "The number of colors in your commanders' color identity" (CR 903.4). */
  | { commanderColors: 'you' }
  /** In a cost change on the spell itself: its targets beyond the first ("for each target beyond the first", CR 601.2f). */
  /** 'all': "for each target". */
  | { targets: 'beyondFirst' | 'all' }
  /**
   * Mana spent (CR 106.4, 601.2h): of that type, or of any; 'colors': how many colors were among it. of 'this': to cast this spell or to
   * activate this ability; 'source': to cast the permanent that is the source ("the amount of
   * mana spent to cast it" in an enters ability), which is nothing when it was not cast.
   */
  | { spent: Color | 'C' | 'any' | 'colors' | 'snow'; /** spell: the spell "it" is, on the stack or resolved since. */ of: 'this' | 'source' | 'spell'; /** Of 'this': only mana that a permanent like this made ("mana from Treasures"). */ from?: ObjectFilter };

/** A condition: an intervening "if" (CR 603.4) or "as long as" (CR 611.3a). */
/** What the turn's log counts (state.ts TurnLog). */
export type Happening = 'spell' | 'noncreatureSpell' | 'instantSorcerySpell' | 'lifeLost' | 'lifeGained' | 'creatureDied' | 'attack'
  /** tokenCreated: tokens the player created (CR 111.1). */
  | 'tokenCreated'
  /** artifactOrCreatureSacrificed: artifacts and creatures the player sacrificed, one that is both once (CR 701.21). */
  | 'artifactOrCreatureSacrificed'
  /** creatureAttacked: the creatures that attacked, each of them once however often it did (CR 508.1), whoever controlled them. */
  | 'creatureAttacked'
  /** creatureCardBuried: creature cards put into graveyards from anywhere, tokens not among them (CR 404.1, 111.7). */
  | 'creatureCardBuried'
  /** cardBuried: cards put into that player's graveyard from anywhere, tokens not among them. hurtByCreatures: the creatures that dealt damage to the player, each once (CR 120.3). */
  | 'cardBuried' | 'hurtByCreatures'
  /** Dice that player rolled this turn, and those that came up 6 (CR 706). */
  | 'dieRolled' | 'sixRolled'
  /** cardExiled: cards put into exile from anywhere, by owner, tokens not among them (CR 406.1, 111.7). */
  | 'cardExiled'
  /** spellFromHand, spellFromExile, spellFromElsewhere: spells cast from there, elsewhere being anywhere but a hand (CR 601.2a). */
  | 'spellFromHand' | 'spellFromExile' | 'spellFromElsewhere'
  /** crime: crimes the player committed (CR 700.13). */
  | 'crime'
  /** loyaltyActivated: loyalty abilities of planeswalkers the player activated (CR 606.1). */
  | 'loyaltyActivated'
  /** How often the player scried or surveilled, or surveilled alone (CR 701.22, 701.25). */
  | 'scriedOrSurveilled' | 'surveilled'
  /** toughnessDied: the total toughness of the creatures that died (CR 700.4, 608.2h). */
  | 'toughnessDied'
  /** toYourYard: the creatures put into that player's graveyard from the battlefield, by owner (CR 400.3, 700.4). */
  | 'toYourYard'
  /** descended: the permanent cards put into that player's graveyard from anywhere (CR 700.11). leftBattlefield: the permanents that left it under that player's control. */
  | 'descended' | 'leftBattlefield'
  /** landPlayed: the lands the player has played this turn (CR 305.2), from the player's own count. */
  | 'landPlayed'
  /** landFromExile, landFromElsewhere: the lands the player played from there, elsewhere being anywhere but a hand (CR 305.1). */
  | 'landFromExile' | 'landFromElsewhere'
  /** plusYouPut: +1/+1 counters the player put on creatures they controlled; plusOnYours: those put on permanents they controlled, by anyone (CR 122.6). */
  | 'plusYouPut' | 'plusOnYours'
  /** +1/+1 counters the player put on creatures, whoever controlled those. */
  | 'plusOnCreatures'
  /** energySpent: energy counters the player paid or lost (CR 107.14, 122.1). */
  | 'energySpent'
  /** playersAttacked: the players the player attacked with creatures. */
  | 'playersAttacked'
  /**
   * cardDrawn: cards the player drew (CR 121.1). sacrificed: permanents the player sacrificed (CR
   * 701.21), of one card type when the condition names one. damageToOpponents: damage dealt to the
   * player's opponents by sources the player controlled (CR 120.3). damageTaken: damage the player
   * was dealt. lifeLossTimes: how many times the player lost life (CR 119.3).
   */
  /** permanentDied: permanents put into a graveyard from the battlefield, tokens included, by who controlled them. */
  | 'permanentDied'
  /** void: nonland permanents that left the battlefield and spells that were warped, whoever's (the void ability word, CR 207.2c; 702.185). */
  | 'void'
  /** cardLeftGraveyard: cards that left the player's graveyard (CR 400.7). counterOnCreature: times the player put counters on a creature (CR 122.6). */
  | 'cardLeftGraveyard' | 'counterOnCreature'
  /** buriedUnplayed: cards put into the player's graveyard from their hand or library (CR 404.1). */
  | 'buriedUnplayed'
  /** cardDiscarded: cards the player discarded (CR 701.9). */
  | 'cardDiscarded'
  | 'cardDrawn' | 'sacrificed' | /** Damage that was no combat damage, dealt to the player by any source. */ 'noncombatTaken' | 'damageToOpponents' | 'damageTaken' | 'lifeLossTimes';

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
  /** Of each of several players (Quantity playersWho): "who were dealt combat damage by ~ or a Dragon this turn"; what dealt it is judged as it was then. */
  | { k: 'wasDealtBy'; by: ObjectFilter[]; combat?: true }
  /** "~ has dealt damage" (combat: combat damage), ever since it became this object (CR 400.7): kept with it (GameObject.dealt). */
  | { k: 'dealtEver'; by: Ref; combat?: true }
  /** "a counter was put on ~ this turn", of any kind and by anyone (CR 122.6). */
  | { k: 'gotCounter'; what: Ref; /** "You've put one or more +1/+1 counters on ~ this turn" (CR 122.6). */ plusByYou?: true }
  | { k: 'inCombat'; what: Ref; as?: 'blocker' | 'blocked' }
  /** "~ attacked or blocked this combat" (CR 508.1, 509.1), whatever became of it since. */
  | { k: 'fought'; what: Ref; /** "~ attacked this combat": blocking is not asked. */ as?: 'attacker' }
  /** "~ dealt damage to it this turn", said of what an event was about, as it last was (CR 608.2h). */
  | { k: 'damagedIt'; by: Ref; what: Ref }
  /** "~ dealt damage to another creature this turn" (CR 120.3): the thing dealt damage was a creature then. */
  | { k: 'hitCreature'; by: Ref; /** Combat damage to a creature, whichever (CR 510.2). */ combat?: true }
  /** As this turn began, before anything untapped (CR 500.1, 502): you had no cards in hand, you were the monarch, what was untapped. */
  | { k: 'began'; was: 'emptyHand' | 'monarch' } | { k: 'began'; was: 'untapped'; what: Ref }
  /** "~ blocked or was blocked since your last upkeep", "attacked or blocked" (as). */
  | { k: 'foughtSince'; what: Ref; as: 'block' | 'any' }
  /** You have been dealt combat damage since your last turn (CR 510.2). */
  | { k: 'hurtSince' }
  /** "a source you controlled dealt 5 or more damage this turn": one source, all it dealt in the turn added up (CR 120.7, 608.2i). */
  | { k: 'sourceDealt'; n: number }
  /** "red sources you controlled dealt 4 or more noncombat damage this turn": all such sources together, each of that color as it dealt it (CR 105.2, 120.3, 608.2i). */
  | { k: 'colorDealt'; color: Color; n: number }
  /** "You've added mana with this ability this turn": said of the triggered ability whose condition it is. */
  | { k: 'addedMana'; by: Ref }
  /** "~ attacked or blocked this turn" (CR 508.1, 509.1), whatever became of it since. */
  | { k: 'attackedOrBlocked'; what: Ref }
  /** "It attacked during your last turn" (CR 508.1): the last turn its controller finished. */
  | { k: 'attackedLastTurn'; what: Ref }
  /** "~ was dealt damage this turn" (CR 120.3). */
  | { k: 'wasHurt'; what: Ref }
  /** "~ has been exerted this turn" (CR 701.43). */
  | { k: 'exerted'; what: Ref }
  /** "It enlisted a creature this combat" (CR 702.154). */
  | { k: 'enlisted'; what: Ref }
  /** also: "the first or second time": either of the two. */
  | { k: 'resolved'; nth: number; also?: number }
  /** "If this ability has been activated four or more times this turn": so many times of this object, whoever did it (CR 602.2). */
  | { k: 'activated'; n: number }
  /**
   * "a creature or planeswalker an opponent controlled was dealt excess damage this turn" (CR 120.10):
   * a permanent of one of these types, controlled so as the damage was dealt, was dealt more than
   * lethal damage, or more than its loyalty. Where it is now, and who controls it now, does not matter.
   */
  | { k: 'excessDamage'; types?: CardType[]; controller?: 'you' | 'opponent'; /** This very permanent ("if that creature was dealt excess damage this turn"). */ of?: Ref };

export type ConditionIR =
  | { c: 'controls'; filter: ObjectFilter; n?: [Comparison, number];
      /** "three or more creatures with different powers": how many different powers there are among them. */ powers?: true }     // "if you control ..." (at least one when n is absent)
  | { c: 'compare'; a: Quantity; cmp: Comparison; b: Quantity }
  /** "you control a prime number of lands": the amount is a prime number. */
  | { c: 'prime'; of: Quantity }
  /** "if its controller is poisoned" (CR 122.1f): of the spell or permanent referred to. */
  | { c: 'controllerPoisoned'; what: Ref; /** "Has three or more poison counters" (corrupted, CR 207.2c): at least this many. */ n?: number }
  | { c: 'yourTurn' }
  /** "If you were the starting player" (CR 103.1). */
  | { c: 'startingPlayer' }
  /** "As long as the top card of your library is a Goblin card" (CR 401.6, 404.2): only a static ability asks, and the cards that print it show that card. */
  | { c: 'topCard'; zone: 'library' | 'graveyard'; filter: ObjectFilter }
  /** "As long as red is the most common color among all permanents or is tied for most common" (CR 105.2): no color of any of them is had by more. */
  | { c: 'commonColor'; color: Color; among: ObjectFilter }
  /** "During extra turns": the turn being played is one an effect added (CR 500.7), whoever's it is. */
  | { c: 'extraTurn' }
  /** Of a trigger on an attack: "none of those creatures attacked you" (CR 508.1b). */
  | { c: 'sparedYou' }
  /** Of a player (within forPlayer): they attacked you this turn, in person (CR 508.1b). */
  | { c: 'attackedYou' }
  /** "You've been attacked this step" (CR 508.6): a creature was declared as an attacker of this player this combat. Said only of the declare attackers step. */
  | { c: 'beenAttacked' }
  /** "An opponent has three or more poison counters" (corrupted, an ability word, CR 207.2c). */
  | { c: 'opponentPoisoned'; poison: number }
  /** "A player has one or fewer cards in hand": any player still in the game. */
  | { c: 'somePlayerHand'; atMost: number }
  /** "during your main phase": either main phase of your turn (CR 505.1). */
  | { c: 'mainPhase'; whose?: 'your' }
  /** "if it's the first end step of the turn" (CR 500.9). */
  | { c: 'firstEndStep' }
  /** "During your end step" (CR 513). */
  | { c: 'endStep'; whose: 'your' | 'opponent' }
  /** "if it's a combat phase"; first: "the first combat phase of the turn" (CR 506.1, 500.8). */
  | { c: 'combatPhase'; first?: true; whose?: 'your' }
  | { c: 'not'; cond: ConditionIR }
  | { c: 'all' | 'any'; conds: ConditionIR[] }
  /** What a reference names fits a description: "if it's an Equipment", "if that creature has flying", "as long as ~ is tapped". */
  | { c: 'is'; what: Ref; filter: ObjectFilter }
  /** Something happened earlier this turn: "if you cast a spell this turn", "if a creature died this turn". n defaults to one or more. */
  | { c: 'happened'; what: Happening; who: 'you' | 'opponent' | 'anyone' | 'thatPlayer'; n?: [Comparison, number];
      /** For sacrificed: only permanents of this card type or subtype ("if you sacrificed two or more artifacts this turn", "a Food"). */
      of?: string }
  /** Something happened during the turn before this one, whoever's it was: "if a player cast two or more spells last turn" (one player did). n defaults to one or more; "no spells were cast" is the not of it. */
  | { c: 'lastTurn'; what: 'spell' | 'lifeLost' | 'cardDrawn' | /** Dealt damage that was no combat damage (CR 120.2b). */ 'noncombatDamage' | /** Of creatures other than the source, "another creature entered under your control last turn". */ 'creatureEntered'; who: 'you' | 'opponent' | 'aPlayer'; n?: number }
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
   * thatPlayer: the one player the triggering event was about ("if that player controls more lands than you").
   */
  | { c: 'forPlayer'; who: 'anOpponent' | 'eachOpponent' | 'aPlayer' | 'eachPlayer' | 'defendingPlayer' | 'thatPlayer' | /** "Attacking player", as creatures block (CR 506.2). */ 'activePlayer' | /** The controller of what the source is attached to (CR 301.5, 303.4). */ 'attachedController'; cond: ConditionIR }
  /** "if it isn't that player's turn" (with not), inside a 'forPlayer' condition: the player looked at is the active one. */
  | { c: 'theirTurn' }
  /** "If the player is your opponent", inside a 'forPlayer' condition: the player looked at is not the controller (CR 102.2). */
  | { c: 'opponentOfYou' }
  /** "If it targets a permanent or player": of a spell on the stack, as it is then (CR 115.1). player: a player counts as well. */
  | { c: 'spellTargets'; what: Ref; filter: ObjectFilter; player?: true }
  /**
   * "If you can't, ...": the instruction just before, in the same effect, changed nothing in the
   * game (CR 608.2c, 609.3). Only inside an effect, straight after a plain instruction.
   */
  /** Somebody accepted what the instruction before offered to each of several players (StepIR pay each); not this: "if no one does". */
  | { c: 'someoneDid' }
  | { c: 'couldNot'; /** Said of another player, whom the instruction before told to do it. */ they?: true }
  /** "If you cast a creature spell this way", right after an instruction that let the player cast one (CR 608.2g). */
  | { c: 'castThisWay'; filter?: ObjectFilter }
  /** "If that card is still on top of your library": the cards set aside (Ref aside) are where they were left. */
  | { c: 'stillThere' }
  /** "If this ability has been activated four or more times this turn", this time among them (CR 602.2). */
  | { c: 'activatedTimes'; n: number }
  /** "If you can't choose an opponent this way": the last choice of a player found nobody to choose (CR 609.3). */
  | { c: 'nobodyChosen' }
  /** The object a trigger event was about has the name of another object of one of these descriptions (CR 201.2a); as the "if" of a trigger only (CR 603.4). */
  | { c: 'sameNamed'; among: ObjectFilter[] }
  /**
   * "Counter target spell unless its controller pays {2}. If they don't, ...": the payment the
   * instruction just before offered was not made (CR 118.12). Only straight after such an instruction.
   */
  | { c: 'unpaid' }
  /** "If an artifact was destroyed this way": the instruction before did it to one or more (n) such objects (CR 608.2c). */
  | { c: 'result'; of: ResultOf; filter?: ObjectFilter; n?: [Comparison, number]; paid?: true;
      /** With n: that many of them have this in common ("two cards that share a color", "with the same name"). */ share?: 'color' | 'cardType' | 'allCardTypes' | 'name';
      /** "Discard your hand. If you do": that was done, whatever the hand held (CR 118.5). */ hand?: true;
      /** "If it was an artifact": only what it was is asked, wherever it went instead (CR 608.2h, 903.9b). */ was?: true }
  /** "If an opponent is dealt 6 or more damage this way": one such player was, by the damage instruction before (CR 120.3). */
  | { c: 'dealtThisWay'; who: 'anOpponent' | 'aPlayer' | 'you' | 'thatPlayer' | 'object'; n: [Comparison, number];
      /** With who 'object', "if a Dinosaur is dealt damage this way": a permanent like this was, by that instruction. */
      filter?: ObjectFilter }
  /** "When ~ enters, if you cast it" (CR 603.4): said of the permanent itself; its controller cast the spell it was (castRecord.ts). */
  | { c: 'youCast';
      /** "If you cast it from your hand". */
      fromHand?: true;
      /** "If it was cast": whoever cast it. */
      anyone?: true;
      /** "You cast it from your graveyard" (yours), "from a graveyard". */
      from?: 'graveyard'; yours?: true;
      /** "Whenever an Aura you control enters, if you cast it": said of what the event was about. */
      ofIt?: true }
  /** "If it entered from your graveyard" (yours), "from a graveyard" (CR 400.7): straight from there, not by way of the stack. */
  | { c: 'cameFrom'; zone: 'graveyard'; yours?: true; ofIt?: true }
  /** "unless it escaped" (CR 702.138c): said of the permanent itself; it was cast from a graveyard for its escape cost. */
  | { c: 'escaped' }
  /** "If this spell was cast from a graveyard": where the spell on the stack was cast from (CR 601.2a). */
  | { c: 'castFromZone'; zone: 'graveyard' }
  /** "Exile target X, or ...": whether that optional target was chosen as the spell was cast (CR 601.2c). */
  | { c: 'targeted'; i: number }
  /** "If you spent mana from a Treasure to activate this ability": mana that such a permanent produced paid for it (CR 106.4, 601.2h). of as in Quantity spent. */
  | { c: 'spentFrom'; filter: ObjectFilter; of: 'this' | 'source' | 'spell' }
  /**
   * "If this spell was kicked", "if it was kicked" (CR 702.33d): said of the spell itself, or of the
   * permanent it became. not: "if it wasn't kicked". In a spell's own instructions the answer is
   * known as it is cast, so only the part that applies is there to choose targets for (CR 702.33g).
   */
  | { c: 'kicked'; /** "with its {1}{G} kicker" (CR 702.33f): that cost, as costText says it. */ by?: string }
  /** The source came under its controller's control since the beginning of their last upkeep (echo, CR 702.30a). */
  | { c: 'sinceLastUpkeep' }
  /**
   * Of the source itself. battlefield: "if ~ is on the battlefield". cameUnder: "it came under your control this turn".
   * above: "with a creature card directly above it" in its graveyard (directly), or with this many of them anywhere above it (CR 404.2).
   */
  | { c: 'where'; is: 'battlefield' | 'cameUnder' | 'above'; n?: number; directly?: true }
  /** "If the gift was promised" (CR 702.174), settled as the spell is cast like 'kicked'. */
  | { c: 'gifted' }
  /** "This spell's additional cost was paid": the one its caster could have left unpaid (CR 601.2b, 118.8). */
  | { c: 'extraPaid' }
  /** A player was chosen by an earlier instruction of this effect; its negation is "if you can't choose an opponent this way". */
  | { c: 'playerChosen' }
  /** "~ was cast from exile" (from), "~ was foretold" (CR 702.143c): how the spell the source is, or was, had been cast (foretell.ts). */
  | { c: 'castHow'; from: ZoneName } | { c: 'castHow'; foretold: true }
  /** "If you cast this spell during your main phase": noted as it was cast (StackData.castInMain). */
  /** "You've cast another spell named ~ this game": another than this one, whatever became of it. */
  | { c: 'castHow'; namesake: true }
  /** "This spell is the first spell you've cast this game", also asked before it is cast (PlayerState.firstSpell). */
  | { c: 'castHow'; firstSpell: true }
  | { c: 'castHow'; yourMain: true }
  /** "~'s surge cost was paid": the way it was cast (StackData.way.tag). */
  | { c: 'castHow'; paid: string }
  /** "You controlled a Dragon as you cast ~" (CR 601.2i, 608.2h): noted as it became cast, whatever is controlled later. */
  | { c: 'castHow'; controlled: ObjectFilter }
  /** Inside forPlayer, of that player; else of "you": has the most life or is tied for it, or is the monarch. */
  | { c: 'playerIs'; as: 'mostLife' | 'monarch' | 'initiative' | /** "That player attacked you during their last turn": the last one they finished. */ 'attackedYouLast' }
  /** "It's attacking the player with the most life or tied for most life": the source attacks that player, not something they control (CR 506.2, 508.5). */
  | { c: 'attackingPlayer'; as: 'mostLife' | 'monarch' | 'initiative' }
  /** "A player's life total is less than or equal to half their starting life total". */
  | { c: 'halfLife' }
  /** "If it's night" (CR 732.1). */
  | { c: 'dayNight'; is: 'day' | 'night' | 'neither' }
  /** "If you're the monarch" (CR 726.1), "if you have the city's blessing" (CR 702.131c): said of the controller. */
  | { c: 'designated'; as: 'monarch' | 'cityBlessing' | 'noMonarch' | 'initiative' | 'enduringStory' }
  /** "You've completed a dungeon", or the one of that name (CR 309.7). */
  | { c: 'completedDungeon'; name?: string }
  /** "Two or more players have lost the game" (CR 104.3): also those who conceded. */
  | { c: 'haveLost'; n: number }
  /** "You both own and control A, B, and ~" (CR 712.4a; meld.ts): a different card on the battlefield for each name, and the source. type: "~ and a creature named A". */
  | { c: 'ownAll'; names: string[]; type?: CardType }
  | { c: 'manual'; text: string };

/** What a trigger event asks beyond the plain fields (triggerMore.ts). */
export interface TriggerMore {
  /** Damage: this much ("deals 5 or more damage", CR 120). */
  amount?: [Comparison, number];
  /** For cast: "that targets only ~", "only a single creature you control" (CR 115.1). */
  targetsOnly?: ObjectFilter;
  /** For cast with targets or targetsOnly: "that creature" of the effect is what the spell targets (every one that fits), not the spell. */
  aboutTarget?: true;
  /** For becomesTarget: of a spell like this ("an Aura spell"); byAbility: of any ability. */
  by?: ObjectFilter;
  byAbility?: true;
  /** For cast: "using mana produced by ~" (CR 106.3, 601.2h). */
  manaFromSource?: true;
  /** For tapped: "if it isn't being declared as an attacker" (CR 508.1f). */
  notDeclared?: true;
  /** For cast: "with a single target" (CR 115.1). */
  singleTarget?: true;
  /** For becomesBlocked: "by two or more creatures" (CR 509.3). */
  blockers?: [Comparison, number];
  /** For draws: "your first card during each of your draw steps" (CR 504.1). */
  drawStepFirst?: true;
  /** For attacks: this many other attackers that fit ("~ and at least two Zombies attack"). */
  withOthers?: [Comparison, number, ObjectFilter];
  /** For crewed: "if it was crewed by exactly two creatures": how many were tapped for that crew ability (CR 702.122). */
  crewers?: [Comparison, number];
  /** For attacks: "attacks a battle" (CR 310.5). */
  atBattle?: true;
  /** For rolls: "a die's highest natural result". For clashes: "you clash and win". */
  highest?: true;
  /** For rolls: "a natural 20", by what the die shows, before anything is added or taken away (CR 706.2). */
  natural?: true;
  won?: true;
  /** For attacks: nothing else attacks the player it attacks ("attacks a player alone", CR 508.1). */
  onlyThere?: true;
  /** "An opponent who controls an artifact named ~": the player the event is about controls such a permanent as it happens. */
  who?: ObjectFilter;
  /** With oneOrMore: every one of those the event was about fits ("if none of them were cast"). */
  allAre?: ObjectFilter;
  /** For enters: "without being played" (CR 305.1): a land put onto the battlefield by an effect. */
  notPlayed?: true;
  /** For ringTempts: only when a creature was chosen as the Ring-bearer (CR 701.54a). */
  chosen?: true;
  /** For cast: "the fourth spell of a turn", whoever cast the others (CR 603.2h). */
  spellOfTurn?: number;
  /**
   * "Deal damage to one or more of your opponents", "attacks one or more of your opponents": one event however many
   * of them there are (CR 603.2c). How many is the binding 'players'; who they are, 'player' and 'alsoPlayer1' on.
   */
  players?: true;
  /**
   * With oneOrMore: "one or more players discard one or more cards", "one or more cards are milled": one event however many
   * players did it. Without it ("a player discards one or more cards") it is one for each player who did (CR 603.2c).
   */
  asOne?: true;
  /** For tapped: "you tap an untapped creature an opponent controls": by an effect of the ability's controller (CR 701.26a). */
  byYou?: true;
  /** For explores: what card was revealed ("explores a land card", CR 701.44a); none was of an empty library. */
  explored?: 'land' | 'nonland';
  /** For attacks: "with creatures with total power 6 or greater": of all the creatures that player declared (CR 508.1). */
  totalPower?: [Comparison, number];
  /** For blocks: "blocks two or more creatures" (CR 509.1b, 509.3). */
  blocking?: [Comparison, number];
  /** For dies: "is sacrificed or destroyed", not put into the graveyard in any other way (CR 701.8b, 701.21a). */
  givenUpOrDestroyed?: true;
  /** For countersPut: "on one or more creatures": once for all of them. */
  together?: true;
  /** For dealsDamage: "deals combat damage to its owner" (CR 108.3). */
  toOwner?: true;
  /** For cast and activates: among its targets is an opponent, any player, or a permanent that fits ("a spell that targets an opponent or a creature an opponent controls", CR 115.1). */
  aims?: { opponent?: true; player?: true; filter?: ObjectFilter };
  /** For activates: "without {T} in its activation cost" (CR 602.1a). */
  noTap?: true;
  /** For exploits, mentors and champions: what was sacrificed for it, given the counter, or exiled (CR 702.110b). */
  exploited?: ObjectFilter;
  /** For becomesTarget: of any player as well ("a player or permanent becomes the target"). */
  anyPlayer?: true;
  /** With time: only the events about the same player count, or about the same object ("the first time counters have been put on that creature this turn"). */
  timeOf?: 'player' | 'object';
  /** Which time this turn it is: "for the first time each turn", "your third die each turn", "other than your first spell each turn" (CR 603.2h). */
  time?: [Comparison, number];
}

/** The names of the amounts an ability that triggers on an exploit asks of the creature given up, as it was (CR 608.2h). */
export const EXPLOITED_STAT = { power: 'exploitedPower', toughness: 'exploitedToughness' } as const;

/** What other cards call an activated ability by: boast (CR 702.142), outlast (CR 702.107), embalm or eternalize (CR 702.128, 702.129). */
export type KeywordAbilityName = 'boast' | 'outlast' | 'embalm';

/**
 * What a triggered ability watches for (CR 603.2). filter describes the object the event is
 * about (nameIsSelf for "when ~ ..."); whose narrows by the player concerned; step and whose
 * together give "at the beginning of your upkeep"; combat restricts damage events to combat damage.
 * For becomesTarget, whose is the controller of the spell or ability that targets (CR 115.1), and
 * oneOrMore means once for each spell or ability however many matching objects it targets ("a
 * spell or ability an opponent controls targets a permanent you control").
 */
export interface TriggerIR {
  /** What few events ask besides (triggerMore.ts). */
  more?: TriggerMore;
  /** transforms only: the permanent turned to its back face. */
  toBack?: true;
  ev: 'enters' | 'dies' | 'leaves' | 'attacks' | 'blocks' | 'dealsDamage' | 'dealtDamage' | 'cast' | 'step'
    | 'becomesTarget' | 'draws' | /** "Whenever you reveal a land card this way": with its own 'revealsFirstDraw'. */ 'revealsDrawn' | 'proliferates' | 'collectsEvidence' | 'scries' | 'bends' | 'foretells' | 'gainsLife' | 'mills' | 'tapped' | 'becomesBlocked' | 'untapped' | 'unattached' | 'transforms' | 'becomesMonstrous' | 'becomesPlotted' | 'dayNight' | 'madness' | 'miracle' | /** An instant or sorcery with haunt was put into its owner's graveyard as it resolved (CR 702.55a). */ 'spellBuried' | 'explores' | 'connives' | 'exploits' | 'turnedFaceUp' | /** A spell merged with it by mutate (CR 702.140d). */ 'mutates'
    /** "Whenever you exert a creature", and the "When you do" linked to "You may exert ~ as it attacks" (CR 701.43d, 607.2h). */
    | 'exerted' | 'chapterResolved' | 'crewed' | 'attackTriggers' | 'entryTriggers' | 'unlocks'
    /** "Whenever ~ enlists a creature" (CR 702.154); the creature tapped for it is the binding 'enlisted'. */
    | 'enlists'
    /** "Attacks and isn't blocked" (CR 509.3g): no creature was declared as a blocker for it. defender as for attacks. */
    | 'unblocked'
    /** A chapter of the Saga itself: its lore counters reached one of chapters (CR 715.2b). */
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
    /** tapsForMana: a player tapped a permanent for mana, by a mana ability with {T} in its cost (CR 106.12). */
    | 'tapsForMana'
    /** manaResolves: an activated mana ability resolved (CR 605.3b); 'amount' is how much mana it made. */
    | 'manaResolves'
    /** A prevention shield prevented damage (CR 615.13); only in the delayed trigger an effect makes for its own shield (objs holds the shield's id). */
    | 'prevented'
    /** A regeneration shield was used up (CR 701.19a); only in the delayed trigger made for that shield (objs holds its id). */
    | 'regenerates'
    /** "When you lose control of ~": another player gains control of it (CR 108.4a); leaving the battlefield is the event 'leaves'. */
    | 'losesControl'
    /**
     * state: a state trigger (CR 603.8), "When you control no Islands, ...": it triggers when cond
     * holds, and not again while it is waiting or on the stack (stateTriggers.ts).
     * becomesMonarch: a player became the monarch (CR 726.3); whose narrows who.
     */
    | 'state' | /** A player completed a dungeon (CR 309.7). */ 'completesDungeon' | 'becomesMonarch' | 'ringTempts'
    /** "Whenever you get one or more {E}": a player gets counters (CR 122.1), once for all they get at one time. */ | 'getsCounters'
    /** winsFlip: a player won a coin flip (CR 705.2). */
    | 'winsFlip'
    /** rolls: a player rolled a die, once for each die (CR 706.2); result: only one that shows this. */
    | 'rolls'
    /**
     * copies: a player put a copy of a spell onto the stack (CR 707.10), for "cast or copy".
     * createsToken: a player created a token (CR 111.2); a copy of a permanent spell that became one was
     * not created (CR 707.10f). crime: a player cast a spell, activated an ability or put a triggered
     * ability on the stack that targets an opponent, something one controls or a card in one's graveyard (CR 700.13).
     */
    | 'copies' | 'createsToken' | 'crime'
    /** spendsMana: "whenever you expend eight" (CR 700.14): the mana spent on this spell brings what that player spent on spells this turn to nth or past it. */
    | 'spendsMana'
    /** becomesLevel: "when this Class becomes level 2" (CR 717.2b); level says which. */
    | 'becomesLevel'
    /** attachedTo: an Aura or Equipment became attached to a permanent (CR 701.3a), the one opposing describes. crews: a creature crewed a Vehicle (CR 702.122d), opposing. */
    | 'attachedTo' | 'crews'
    /** phasesIn, phasesOut: CR 702.26. losesGame: a player lost the game (CR 104.3). clashes: CR 701.30. */
    /** finalChapter: the last chapter ability of a Saga triggered (CR 714.2d). */
    | 'finalChapter'
    | 'phasesIn' | 'phasesOut' | 'losesGame' | 'clashes'
    /** searches, shuffles: a player searched, or shuffled, their library (CR 701.23f, 701.24). facesDilemma: a player chose modes for a spell or ability (CR 700.17). paysLife: CR 119.4. */
    | 'searches' | 'shuffles' | 'facesDilemma' | 'paysLife'
    /** fights: CR 701.14, each of the two. evolves: CR 702.100b. trains: CR 702.149c. becomesRenowned: CR 702.112b. */
    | 'fights' | 'evolves' | 'trains' | 'becomesRenowned'
    /** discovers, manifestsDread: CR 701.57, 701.62. dealtExcess: a permanent was dealt excess damage (CR 120.10), once however many sources dealt it. putIntoLibrary: a card reached a library from another zone. */
    /** finishVoting: all votes of one vote are in (CR 701.38). */
    | 'finishVoting'
    /** spellCountered: whose is the player who controlled the spell, more.byYou whose spell or ability countered it (CR 701.6a). solvesCase: CR 720.3a. saddled: CR 702.171b. */
    | 'spellCountered' | 'solvesCase' | 'saddled'
    | 'discovers' | 'manifestsDread' | 'dealtExcess' | 'putIntoLibrary'
    | PlayerDeed | 'mentors' | 'champions' | 'echoPaid' | 'upkeepPaid' | 'teamsUp';
  level?: number;
  /** For scries: only a scry, or only a surveil ("whenever you scry", CR 701.22, 701.25). */
  looked?: 'scry' | 'surveil';
  /** For dealtDamage: the damage is dealt to a player, the one whose names ("whenever you're dealt damage", CR 120.3); all the combat damage of one step is one such event (CR 510.2). */
  toPlayer?: true;
  /** For activates: only of this kind: any that is no mana ability (CR 605.1a), a loyalty ability (CR 606.1), an exhaust ability (CR 702.177a). */
  activated?: 'notMana' | 'loyalty' | 'exhaust' | 'powerUp' | KeywordAbilityName | /** "With {X} in its activation cost" (CR 107.3a). */ 'withX';
  /** For draws: "except the first one they draw in each of their draw steps". */
  pastDrawStep?: true;
  /** For leaves: "without dying": it went anywhere but a graveyard (CR 700.4). */
  undying?: true;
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
  player?: 'enchanted' | 'monarch' | 'attachedController' /** "The chosen player's upkeep": chosen for the source (CR 607.2d). */ | 'chosen' /** Either of two chosen. */ | 'eitherChosen';
  /** dayNight only: "night becomes day" is to day alone (CR 732.1a); absent: either change. */
  becomes?: 'day' | 'night';
  filter?: ObjectFilter;
  /** For cast: the spell has an object among its targets that fits ("a spell that targets this creature", CR 115.1). */
  targeting?: ObjectFilter;
  /** For a cast: only a spell cast from somewhere other than its caster's hand (CR 601.2a). */
  notFromHand?: true;
  /** For a cast or an entering: a card another player owns ("a spell they don't own", "a permanent an opponent owns", CR 108.3). */
  notOwned?: true;
  step?: Step;
  whose?: 'your' | 'each' | 'opponent';
  combat?: true;
  /** "When you cycle ~" (CR 702.29c): the discard that paid for the card's own cycling. */
  cycled?: true;
  /** For discards: only one a spell or ability of an opponent caused ("causes you to discard ..."); "that player" is that opponent. */
  causedBy?: 'opponent';
  /** For discards: of this very card ("... to discard ~"), seen from where it was put (CR 603.10a). */
  itself?: true;
  /** For discards: only one that paid for a cycling ability (CR 702.29d): "whenever you cycle a card". (cycled is the card's own.) */
  cycling?: true;
  result?: [Comparison, number];
  /** "When you unlock this door": set as a Room is put together, not by the reader. */
  door?: 0 | 1;
  /** unlocks only, "whenever you fully unlock a Room": the other door was open already (CR 709.5i). */
  full?: true;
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
  /** For "whenever ~ deals damage", which names nothing that is damaged: the effect says "that creature", every one ~ damaged; without this "it" is what dealt the damage. */
  damagedIt?: true;
  /**
   * With oneOrMore on a damage event: a counter of this kind on each creature the source dealt that
   * damage to, as further instructions of the one ability ("for each creature dealt combat damage this way").
   */
  eachVictim?: { counter: string };
  /** For a chapter: the chapter numbers that have this ability ("II, III"). */
  chapters?: number[];
  /** For countersPut: "when the tenth counter is put on ~": only the event that brings that kind to this many or past it. */
  reaches?: number;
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
  /** For cast: "a spell with one or more targets" (CR 115.1); the amount the event carries is how many it has. */
  aimed?: true;
  /** For cast: "an Aura spell that targets a creature you control": only a spell with such a permanent among its targets (CR 115.1, 603.2). */
  targets?: ObjectFilter;
  /** "... attacks while you don't control another Dinosaur": part of the event, asked only as it happens and never again as the ability resolves (CR 603.2, unlike 603.4). */
  while?: ConditionIR;
  /** For becomesTarget: only of a spell, not of an ability ("becomes the target of a spell"). */
  bySpell?: true;
  /** For becomesTarget: only of an activated ability (CR 113.3b, 602). */
  byActivated?: true;
  /** For becomesTarget: "you or a creature you control becomes the target" (also), "you become the target" (only), CR 115.1. */
  you?: 'also' | 'only';
  /** For dies: only a creature dealt damage this turn by the source, or by what the source is attached to. */
  damagedBy?: 'self' | 'attached';
  /** With damagedBy: only combat damage counts ("a creature dealt combat damage by ~ this turn dies", CR 510.2). */
  damagedInCombat?: true;
  /** For dies: only when it was not sacrificed ("When ~ dies, if it wasn't sacrificed, ...", CR 603.4, 701.21a). */
  unsacrificed?: true;
  /** The event is about the permanent the source is attached to ("equipped creature", "enchanted creature"). */
  subject?: 'attached'
    /** "The creature it haunts": what the source, a card in exile, haunts (CR 702.55b). */
    | 'haunted';
  /**
   * Other events that trigger the same ability ("dies or is exiled", "you cast a spell or a creature
   * you control attacks"). One event triggers it once, whichever of them it fits (CR 603.2c).
   */
  or?: TriggerIR[];
  /** Of a delayed trigger: "it" stays what the instruction before spoke of, whatever object the event is about (CR 603.7c). */
  keepsIt?: true;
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
  /** With attackers, said after an "if": still so many of them attacking as the ability resolves (CR 603.4, 506.4). */
  recheck?: true;
  /** "~ and at least two other creatures attack": how many other creatures attack with the subject (CR 508.1). */
  alongside?: [Comparison, number];
  /** At least one other creature with greater power than the subject attacks with it (training, CR 702.149a): looked at as they are declared, never again. */
  withBigger?: true;
  /**
   * For attacks: who is attacked (CR 506.2, 508.1b). you: the ability's controller; notYou: another
   * player ("a player other than you", "one of your opponents"); player: any player, not a
   * planeswalker; youOrYours: "you or a planeswalker you control"; notYouOrTheirs: "one of your
   * opponents or a planeswalker an opponent controls"; enchanted: the player the source is attached
   * to ("attacks enchanted player", CR 303.4m).
   */
  defender?: 'you' | 'notYou' | 'player' | 'youOrYours' | 'notYouOrTheirs' | 'enchanted' | /** "Enchanted player or a planeswalker they control". */ 'enchantedOrTheirs' | /** "A planeswalker you control": once for each of them attacked. */ 'yours';
  /** With defender: that player has the most life or is tied for it, is the monarch, or has more life than the ability's controller, as the attack is declared (CR 702.105a). */
  /** "Attacks a player who controls eight or more lands": asked as the attack is declared, and not again. */
  defenderHas?: { filter: ObjectFilter; n: [Comparison, number] };
  defenderIs?: 'mostLife' | 'monarch' | 'initiative' | 'moreLife';
  /** For dealsDamage to a player: one "who controls more lands than you", asked as it happens only. */
  hurtHas?: 'moreLands';
  /** Damage events: only damage that is not combat damage (CR 120.2). */
  noncombat?: true;
  /** With from, for enters: or it was cast from there ("entered from a graveyard or was cast from a graveyard", CR 400.7; castRecord.ts). */
  orCast?: true;
  /** "Enters during the declare attackers step": only an event in one of these steps. */
  during?: Step[];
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
  /** fits: "as long as it's legendary", "... it's not attacking": only while the permanent it changes fits this itself (CR 611.3a). */
  | { layer: Layer; affected: { filter: ObjectFilter } | Ref; modify: Modification; fits?: ObjectFilter }
  | { rule: RuleModIR };

/** The sorts of activated ability, and of special action written as one, that a cost change can name. */
export type AbilitySort = 'boast' | 'cycling' | 'equip' | 'exhaust' | 'loyalty' | 'ninjutsu' | 'powerUp' | 'unlock' | 'plot' | 'foretell' | 'morph';
/** The keywords with a cost paid as a spell is cast that a cost change can name (RuleModIR keywordLess). */
export type PricedKeyword = 'flashback' | 'buyback' | 'dash' | 'blitz';

/**
 * Rule-changing effects (CR 613.11): they change what players and objects may do, not what
 * objects are. affected is relative to the source.
 */
export type RuleModIR =
  /** "Its activated abilities can't be activated" (CR 602.5). exceptMana: "unless they're mana abilities". */
  | { k: 'cantActivate'; affected: { filter: ObjectFilter } | Ref; exceptMana?: true;
      /** "With {T} in their costs" (CR 602.5): only those. */ tapping?: true }
  /** "~ crews Vehicles as though its power were N greater" (CR 702.122a): counted when its power is added up. */
  | { k: 'crewBonus'; affected: { filter: ObjectFilter } | Ref; n: number; /** "Using its toughness rather than its power", and n says nothing. */ toughness?: true; /** It says so of saddling Mounts too (CR 702.171a). */ saddles?: true }
  | { k: 'cantAttack' | 'cantBlock' | 'cantBeBlocked' | 'mustAttack' | 'mustBlock' | 'doesntUntap'
      /** mustBeBlocked: "~ must be blocked if able", by any one creature (CR 509.1c). cantBlockAlone: another of its controller's creatures blocks too (CR 509.1b, 506.5). */
      | 'mustBeBlocked' | 'cantBlockAlone'
      /** "You may have ~ assign its combat damage as though it weren't blocked" (CR 510.1c): asked each time it assigns damage. */
      | 'asUnblocked'
      /** "Tapped creatures you control can block as though they were untapped" (CR 509.1a, 609.4). */
      | 'blocksTapped'
      /** "can attack as though it didn't have defender" (CR 702.3b, 609.4). */
      | 'ignoresDefender'; affected: { filter: ObjectFilter } | Ref;
      /** doesntUntap only: "unless that player is the monarch" (CR 726.1), of the permanent's controller. */
      unlessMonarch?: true;
      /** cantAttack only: it may attack, but not the controller of the source ("can't attack you"). */
      defender?: 'you'
      /** cantAttack only: it may attack, but not its own owner ("can't attack its owner", CR 108.3, 508.1c). */
        | 'owner'
      /** cantAttack only: it may attack, but no player it attacked before in this turn (CR 508.1c). */
        | 'attackedThisTurn'
      /** ignoresDefender only: it may attack, but only players who attacked you during their last turn. */
        | 'attackedYou';
      /** With defender: "or planeswalkers you control" (CR 508.1c). */
      planeswalkers?: true;
      /** mustAttack only: goaded by the controller of the source (CR 701.15b). */
      goad?: true }
  /** "Creatures with islandwalk can be blocked as though they didn't have islandwalk" (CR 609.4, 509.1b): these keywords stop no blocker. */
  | { k: 'attacksAsHasty'; affected: { filter: ObjectFilter } | Ref; /** Only your opponents, and planeswalkers they control. */ foes?: true }
  | { k: 'blockedAsWithout'; affected: { filter: ObjectFilter } | Ref; kws: KeywordId[] }
  /** "~ can block Dragons as though it had reach" (CR 609.4, 509.1b): it blocks those attackers as if it had the keyword. */
  | { k: 'blocksAs'; affected: { filter: ObjectFilter } | Ref; kw: KeywordId; attackers: ObjectFilter }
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
      byPower?: Comparison;
      /** With byPower: compared with the power of the source of the rule, not of the creature they would block ("power less than ~'s power"). */
      ofSource?: true }
  /** "Enchanted creature can block only creatures with flying", "can't block creatures you control" (CR 509.1b): what the affected creatures can't block. */
  /** "Must be blocked by an Eldrazi if able", "by two or more creatures": a requirement beside 'mustBeBlocked' (CR 509.1c). */
  | { k: 'mustBeBlockedBy'; affected: { filter: ObjectFilter } | Ref; by?: ObjectFilter; n?: number }
  | { k: 'cantBlockThose'; affected: { filter: ObjectFilter } | Ref; attackers: ObjectFilter }
  /** "All creatures able to block ~ do so" (CR 509.1c): a blocking requirement on every creature that could block it. */
  | { k: 'lure'; affected: { filter: ObjectFilter } | Ref; /** "All Walls able to block ~ do so": only on these. */ by?: ObjectFilter }
  /** "can block an additional creature each combat" (n more), "can block any number of creatures" (n null), CR 509.1a. */
  | { k: 'extraBlocks'; affected: { filter: ObjectFilter } | Ref; n: number | null; /** So many more for each of these. */ per?: Quantity }
  /** "can't be blocked by more than one creature" (CR 509.1b): at most n creatures block it. */
  | { k: 'maxBlockers'; affected: { filter: ObjectFilter } | Ref; n: number }
  /** "can't be blocked except by three or more creatures" (CR 509.1b): menace with another number. */
  | { k: 'minBlockers'; affected: { filter: ObjectFilter } | Ref; n: number; /** As many as the defending player controls: all of them or none, and n says nothing. */ all?: true }
  /** "~ can't be put into the command zone from exile": its owner is not offered the move of CR 903.9a from there. Works in exile (CR 113.6b). */
  | { k: 'staysExiled'; affected: Ref }
  /** "Untap all artifacts you control during each other player's untap step" (CR 502.3): with that player's own permanents, all at once. */
  | { k: 'untapsWithOthers'; affected: { filter: ObjectFilter } }
  /** "You may exert ~ as it attacks" (CR 701.43d, 508.1g): asked as attackers are declared (combat.ts, exert.ts). */
  | { k: 'mayExert'; affected: Ref }
  /** "You may choose not to untap ~ during your untap step" (CR 502.3): asked as that step begins (untapStep.ts). */
  | { k: 'mayStayTapped'; affected: Ref }
  /** Enlist's cost, asked the same way (CR 702.154a; enlist.ts). */
  | { k: 'mayEnlist'; affected: Ref }
  /** "Lethal damage dealt to creatures you control is determined by their power rather than their toughness" (CR 120.6, 704.5g). */
  | { k: 'lethalByPower'; affected: { filter: ObjectFilter } | Ref }
  /** "The 'legend rule' doesn't apply to creatures you control" (CR 704.5j). */
  | { k: 'noLegendRule'; affected: { filter: ObjectFilter } | Ref }
  /** "Planeswalkers you control aren't put into their owners' graveyards for having 0 loyalty" (CR 704.5i, 101.2). */
  | { k: 'noLoyaltyRule'; affected: { filter: ObjectFilter } | Ref }
  /**
   * A cost to attack or to block (CR 508.1g-h, 509.1d-e): the affected creatures can't unless their
   * controller pays cost for each of them. defender 'you': only for attacking the controller of the
   * source ("Creatures can't attack you unless their controller pays {1} for each of those creatures").
   * The engine pays mana, life, and permanents sacrificed, returned or tapped (rules.ts payableByEngine);
   * a cost with other parts is left to the players.
   */
  | { k: 'attackCost' | 'blockCost'; affected: { filter: ObjectFilter } | Ref; cost: CostIR;
      /** 'yours': for attacking that player or a planeswalker they control; 'walkers': only for a planeswalker of theirs. */
      defender?: 'you' | 'yours' | 'walkers';
      /** On blockCost only, "can't block creatures with power 3 or greater unless ...": paid when it blocks one of these. */
      whom?: { filter: ObjectFilter } | Ref;
      /** "pays {X}, where X is the number of counters on that creature": the {X} of cost is that many for each creature. */
      perCounters?: true | string;
      /** "pays {X} for each of those creatures, where X is the number of enchantments you control": what each {X} of cost is now (rules.ts works it out). */
      x?: Quantity }
  /**
   * "can't attack unless ..." (CR 508.1c). A 'controls' condition whose filter says attacking is
   * about the declaration being made: "unless a legendary Soldier is also attacking" holds when
   * another creature declared with it fits.
   */
  /** "Can only attack alone" (CR 506.5, 508.1c): with no other creature declared beside it. */
  | { k: 'attacksAlone'; affected: { filter: ObjectFilter } | Ref }
  | { k: 'cantAttackUnless' | 'cantBlockUnless'; affected: { filter: ObjectFilter } | Ref; cond: ConditionIR }
  /** "assigns combat damage equal to its toughness rather than its power" (CR 510.1a). */
  | { k: 'damageByToughness'; affected: { filter: ObjectFilter } | Ref }
  /** "Damage isn't removed from ~ during cleanup steps" (CR 514.2). */
  | { k: 'keepsDamage'; affected: { filter: ObjectFilter } | Ref }
  /** "Spells and abilities your opponents control can't cause you to sacrifice permanents" (CR 101.2, 701.21): what: of which permanents. Paying a cost is the player's own doing. */
  | { k: 'cantCauseSacrifice'; what: ObjectFilter;
      /** "Triggered abilities you control can't cause you to sacrifice or exile ...": those alone, and exiling them too. */
      yourTriggers?: true }
  /** "... can't cause you to discard cards" (CR 101.2, 701.9). */
  | { k: 'cantCauseDiscard' }
  /** "Players can't pay life or sacrifice creatures to cast spells or activate abilities" (CR 118.3, 601.2h, 602.2b): mana abilities too; effects, special actions and costs to attack or block are not touched. */
  | { k: 'payBan'; /** Absent where only life is meant. */ sacrifice?: ObjectFilter; /** "... or to activate abilities that aren't mana abilities" (CR 605.1). */ notMana?: true }
  /** "If an opponent would search a library, that player searches the top four cards of that library instead" (CR 701.23, 614.1a): a player who searches sees and finds only those; what is shuffled after stays the whole library. */
  | { k: 'searchTop'; n: number }
  /** "Spells and abilities your opponents control can't cause their controller to search their library" (CR 701.23, 101.2). */
  | { k: 'cantCauseSearch' }
  /** "~ attacks an opponent with the most life among your opponents each combat if able" (CR 508.1d): any one of those tied will do. */
  | { k: 'mustAttackMost'; affected: { filter: ObjectFilter } | Ref; /** "All creatures attack enchanted creature's controller each combat if able": that player, and not those with the most life. */ who?: 'hostController' }
  /** "While voting, you may vote an additional time", "... you get an additional vote" (CR 701.38d; effects/vote.ts). may: the player may leave it. */
  | { k: 'extraVote'; may?: true }
  /** "If you would copy a spell one or more times, instead copy it that many times plus an additional time. You may choose new targets for the additional copy" (CR 614.1a, 707.10c). */
  | { k: 'extraSpellCopy' }
  /** "If ~ would be destroyed, regenerate it" (CR 614.8, 701.19b): said of the permanent itself; asked where it would be destroyed (destruction.ts). */
  | { k: 'regeneratesItself' }
  /** "If enchanted land would be destroyed, instead sacrifice ~ and that land gains indestructible until end of turn" (CR 614.1a; destruction.ts). */
  | { k: 'sacrificedForHost' }
  /** "If a permanent with a wind counter on it would untap during its controller's untap step, remove all wind counters from it instead" (who 'any'), "if ~ would untap during your untap step, remove a +1/+1 counter from it instead. If you do, untap it" (who 'self'): CR 614.1a, 502.3; untapStep.ts. */
  | { k: 'untapsForCounter'; who: 'any' | 'self'; counter: string }
  | { k: 'extraLandDrops'; who: PlayerRef; n: number; /** "X additional lands": worked out as the effect is made (effects/gameEnd.ts). */ of?: Quantity }                                  // CR 305.2
  | { k: 'costChange'; spells: ObjectFilter; who: PlayerRef; delta: CostSymbol[]; reduce: boolean   // CR 601.2f
      /** The change is made once for each of these ("for each creature you control", "costs X less, where X is ..."). */
      per?: Quantity;
      /** Only that player's nth spell of the turn ("the first spell you cast each turn"). */
      nth?: number;
      /** In an instruction: "the next artifact spell you cast this turn": it becomes nth, counted from the spells cast before it (effects/gameEnd.ts). */
      next?: true;
      /** "Spells your opponents cast that target ~": only spells with the source of the rule among their targets (CR 601.2c). */
      targetsSelf?: true;
      /** "... that target enchanted creature", "enchanted player": what the source of the rule is attached to. */
      targetsAttached?: true;
      /** "Spells your opponents cast that target you or a permanent you control": you being who controls the rule. */
      targetsYours?: true;
      /** "Spells you cast that target a creature": only spells with such a permanent among their targets. */
      targetsA?: ObjectFilter;
      /** "cost an additional 3 life to cast": life paid on top of the rest (CR 118.8, 119.4); delta is then empty. */
      life?: number;
      /** "This effect reduces only the amount of colored mana you pay": a colored symbol taken off never takes generic mana off in its place (CR 118.7c). */
      coloredOnly?: true;
      /** "As an additional cost to cast green permanent spells, you may pay 2 life. Those spells cost {G} less if you paid life this way": only when its caster said so, with that life on top (CR 118.8, 601.2b; lifeForLess.ts). */
      forLife?: number;
      /** On the spell itself: it changes only what that spell costs, from the stack (CR 113.6d). */
      self?: true;
      /** "Spells you cast that target the chosen player": only spells with the player chosen for the source among their targets (CR 601.2c, 614.12). */
      targetsChosenPlayer?: true;
      /** "Spells you cast that target a creature", "~ costs {3} less if it targets a tapped creature": only a spell with such an object among its targets (CR 601.2c, 601.2f). */
      targets?: ObjectFilter;
      /** "Spells you cast from your graveyard": only a spell cast from one of these zones. */
      from?: ZoneName[];
      /** "~ costs {X} less to cast this way", of flashback: only when it is cast by that keyword. */
      by?: 'flashback';
      /** "Except during its controller's turn": only for who casts it in another player's turn. */
      notOwnTurn?: true;
      /** With per: "this effect can't reduce the amount of mana ~ costs by more than {5}": the change is made no more often than this. */
      most?: number }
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
        /** "... with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof" (CR 702.11): a permission, held here with the other rules about a player: of permanents like filter (any when it says none), and of players too with players. */
        | 'ignoreHexproof'
        /** "If you would lose the game, instead shuffle your hand, your graveyard and all permanents you own into your library, draw seven and your life becomes 20." */
        | 'startOver'
        /** "You gain protection from everything": can't be targeted, damaged or enchanted (CR 702.16b-e, 702.16j). */
        | 'protected'
        /** "Can't block with more than one creature": than limitPerTurn in one combat (CR 509.1b). */
        | 'blockMany';
      filter?: ObjectFilter; counterKind?: string; limitPerTurn?: number;
      /** "Each opponent who attacked with a creature this turn": only a player who did. */
      did?: 'attack' | 'spell' | /** "Attacked you or a planeswalker you control": the controller of the source. */ 'attackedYours';
      /** In an instruction, with limitPerTurn: "you can cast only one more spell this turn": that many beyond those cast before it. */
      more?: true; from?: ZoneName[]; players?: true;
      /** For a cast: only of a spell with mana value greater than the number of lands the caster controls. */
      overLands?: true; by?: 'opponents' | 'anyone'; owned?: true;
      /** "... during their main phases": only in the main phases of that player's own turns (CR 505.1). */
      /** "... during combat" (CR 506.1); "only during their own turns"; "only any time they could cast a sorcery" (CR 307.5): not when they could not. */
      during?: 'ownMain' | 'combat' | 'othersTurns' | 'offSorcery';
      /** For beTargeted: "hexproof from blue" (CR 702.11c): only by what has a source of one of these colours. */
      colors?: Color[];
      /** For activate: "... unless they're mana abilities" (CR 605.1). */
      exceptMana?: true;
      /** With exceptMana: "... or loyalty abilities" (CR 606.1). */
      exceptLoyalty?: true;
      /** For activate: only loyalty abilities ("players can't activate planeswalkers' loyalty abilities", CR 606.1). */
      loyalty?: true;
      /** For activate, "players can't cycle cards" (CR 702.29a): only cycling abilities, typecycling among them. */
      cycling?: true }
  /**
   * Something that can't happen to objects (CR 101.2, 614.17): they can't be sacrificed, can't get
   * counters (of counterKind, any kind when absent), can't be the target of spells (by.spells) or
   * of anything (by absent) opponents control, can't be countered (affected are then spells).
   * enter: can't be put onto the battlefield from the zones of from (CR 614.17a: they stay where
   * they are). becomeUnattached: an Equipment stays on what it is attached to while that is on the
   * battlefield (CR 101.2 before 701.3 and 704.5n).
   */
  | { k: 'objectCant'; affected: { filter: ObjectFilter } | Ref; what: 'beSacrificed' | 'getCounters' | 'beTargeted' | 'beCountered' | 'enter' | 'becomeUnattached'
      /** becomeUntapped: by no step, effect or cost (CR 701.26b, 101.2). beEnchanted: no Aura but the one that says so goes on it or stays on it (CR 303.4, 704.5m). crewVehicles: it is not tapped for a crew cost (CR 702.122a). */ | 'becomeUntapped' | 'beEnchanted' | 'crewVehicles'
      /** transform: CR 701.27. beTurnedUp: by nobody and nothing (CR 708.7). beEquipped: no Equipment goes on it or stays on it (CR 301.5c, 704.5n). */ | 'transform' | 'beTurnedUp' | 'beEquipped'
      /** loseCounters: counters of counterKind are not removed from it (CR 122.1, 101.2); with stun counters it never untaps (CR 122.1d). */ | 'loseCounters'
      /** CR 701.60: nothing makes it so. */ | 'becomeSuspected';
      /** With beCountered: only by spells of these colors ("can't be countered by blue or black spells", CR 101.2). */ bySpells?: ObjectFilter;
      from?: ZoneName[]; counterKind?: string; by?: { spells?: ObjectFilter; who: 'opponents' | 'anyone';
        /** "Hexproof from that color" (CR 702.11e): only a spell or ability whose source has one of these. */
        colors?: Color[];
        /** "Red spells or abilities from red sources": the spell, or what the ability is of (CR 113.7a). only: "abilities from artifact sources", "abilities", and no spell. */
        sources?: ObjectFilter; only?: 'abilities' } }
  /** "You may pay {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast" (CR 118.9): from wherever they are cast. */
  | { k: 'altCostOf'; who: 'you' | 'eachPlayer'; spells: ObjectFilter; cost: CostIR;
      /** "Once each turn, you may pay {0} rather than ..." (CR 118.9): one spell a turn by this ability. */ once?: true;
      /** "Once during each of your turns", "during each of their turns": only in the caster's own turns. */ ownTurn?: true;
      /** "From your hand or the top of your library": the one use a turn is the same as that of the castFrom beside it, which is so marked too. */ shared?: true;
      /** "For a spell you cast from exile": only spells cast from one of these zones (CR 601.2a). */ from?: ZoneName[];
      /** "The first spell each player casts during each of their turns": only while its caster has cast none this turn. */ firstOfTurn?: true;
      /** "You may pay {X} ..., where X is that spell's mana value": that much generic mana in place of cost (CR 107.3i, 202.3). */ value?: true }
  /** "All damage is dealt to you as though its source had infect" (CR 702.90b, 120.3b): damage to these players gives poison counters. */
  | { k: 'damageAsInfect'; who: PlayerRef }
  /** "All damage is dealt as though its source had wither" (CR 702.80a, 120.3d): damage to creatures gives -1/-1 counters. */
  | { k: 'damageAsWither'; who: 'eachPlayer' }
  /** "Damage can't be prevented" (CR 615.12): no prevention effect and no protection stops any. */
  | { k: 'damageUnpreventable'; who: 'eachPlayer'; /** "Combat damage can't be prevented." */ combat?: true; /** "Damage that would be dealt by creatures you control can't be prevented." */ source?: ObjectFilter | 'self' }
  /**
   * "Your life total can't change" (CR 119.7, 119.8). only: just gains or just losses.
   * exceptCombatDamage: combat damage still takes life ("can't be reduced by sources other than combat damage").
   */
  /** "You don't lose unspent red mana as steps and phases end" (CR 106.4, 500.5): mana of this color, or all of it. */
  | { k: 'keepsMana'; who: PlayerRef; color?: Color;
      /** "... that mana becomes black instead". */ into?: Color;
      /** "If you would lose unspent mana, that mana becomes colorless instead": it stays, but as colorless mana. */
      colorless?: true }
  | { k: 'lifeCantChange'; who: PlayerRef; only?: 'gain' | 'lose'; exceptCombatDamage?: true;
      /** "Damage that would reduce your life total to less than 1 reduces it to 1 instead" (CR 614.1a): nothing else is held back. */
      floor?: number;
      /** "Damage doesn't cause you to lose life": only the loss damage would cause (CR 120.3a). */
      damageOnly?: true }
  /** "If you would draw a card while your library has no cards in it, you win the game instead" (CR 104.2b). */
  | { k: 'winOnEmptyDraw'; who: PlayerRef }
  /** "Counters remain on ~ as it moves to any zone other than a player's hand or library" (CR 122.2, 113.6): of the source itself, wherever it is. */
  | { k: 'keepsCounters' }
  /** "If an opponent would face a villainous choice, they face that choice an additional time" (CR 701.55c). */
  | { k: 'facesAgain' }
  /** "Reveal the first card you draw each turn" (firstDraw in miracle.ts): as it is drawn; may: only if they wish. */
  | { k: 'revealsFirstDraw'; yourTurn?: true; may?: true }
  /** "You draw a card during each opponent's draw step" (CR 504.1): a draw of its own, not a trigger. */
  | { k: 'drawInOthers' }
  /** "No more than one creature can attack ~ each combat" (CR 508.1c). */
  | { k: 'attackLimit'; affected: Ref; /** "... can attack you each combat": the controller of the source, not their planeswalkers. */ you?: true; n: number }
  /** "No more than one creature can attack each combat", "... can block each combat" (CR 508.1c, 509.1b): whomever they attack, whoever's they are. */
  | { k: 'combatLimit'; of: 'attack' | 'block'; n: number }
  /** "If a creature an opponent controls attacks, all creatures that opponent controls attack if able" (CR 508.1d): of a declaration that is not empty. */
  | { k: 'attackTogether' }
  /** "Players can't untap more than one land during their untap steps" (CR 502.3): the player whose step it is chooses (untapStep.ts). */
  | { k: 'untapLimit'; filter: ObjectFilter; n: number; /** "You can't untap more than one land during your untap step": the controller of the source alone; "your opponents can't ... during their untap steps": everybody against that player. */ who?: 'you' | 'opponents' }
  /** "You may activate abilities of creatures you control as though those creatures had haste" (CR 302.6). */
  | { k: 'activatesHasty'; affected: { filter: ObjectFilter } }
  | { k: 'maxHandSize'; who: PlayerRef; n: Quantity | null; /** "Is reduced by seven": so many more or fewer, and n says nothing. */ by?: number }                              // CR 402.2; null is no maximum
  /** "Skip your draw step", "players skip their untap steps" (CR 500.11, 614.10): each such step or phase of those players does not happen. */
  /** extraTurn: "if an opponent would begin an extra turn, that player skips that turn instead" (CR 614.10, 500.7). */
  | { k: 'skip'; who: PlayerRef; what: Exclude<SkipWhat, 'turn'> | 'extraTurn' }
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
      /** With oncePerTurn: used up together with the altCostOf of the same permanent that is so marked. */
      shared?: true;
      /** "By sacrificing a land in addition to paying its other costs" (CR 118.8, 601.2f): what every spell cast by this permission costs as well. */
      extra?: CostPart[];
      /** "By paying {2}{W} rather than paying its mana cost" (CR 118.9), said by the card of itself: only for that. */
      instead?: CostIR;
      /** "If you cast a spell this way, that artifact enters tapped", "... it gains haste until end of turn". */
      then?: 'tapped' | 'haste';
      /** "If a spell cast this way would be put into your graveyard, exile it instead" (CR 614.1a). */
      after?: 'exile';
      /** With the graveyard as its zone: "from any graveyard", whoever's it is. */
      anyYard?: true;
      /** "If you cast a spell this way, that artifact enters with a finality counter on it" (CR 614.1c). */
      enterWith?: { kind: string; n: number; /** "... and is a Vampire in addition to its other types". */ also?: string[] };
      /** With then: only of a spell of this description ("If you cast an artifact spell this way"). */
      thenOf?: ObjectFilter;
      /** "If you do, it gains ...": what the spell or the land gains for good. */
      gains?: AbilityIR[];
      /** "During each of your turns, you may play a land and cast a permanent spell of each permanent type": with play; each permanent type once a turn, of a spell with several the one its caster names. */
      eachType?: true;
      /** With play: "a land ... or cast ...": cards says what the spells are, and any land may be played too. */
      orLand?: true;
      /** "Using its blitz ability": only for the cost of that keyword (CR 118.9a). */
      using?: 'blitz' | 'mutate' | 'warp' | 'bestow';
      /** Of zone 'exile': only cards with this kind of counter, whoever owns them (CR 122.2). */
      counter?: string;
      /** With counter: only those this player's own abilities put it on. */
      mine?: true;
      /** With counter: "cards you don't own" (CR 108.3). */
      notOwned?: true;
      /** "Cards you own exiled with ~", "cards you own in exile with croak counters on them": a rule about those otherwise lets anybody's be cast (CR 607.2a). */
      own?: true;
      /** "From among cards in your graveyard that were milled this turn": only cards that came to where they are this turn, in this way ('library': from there, however; 'elsewhere': from anywhere but the battlefield). */
      came?: 'milled' | 'surveilled' | 'library' | 'elsewhere' | 'thisTurn';
      /** "Without paying its mana cost" (CR 118.9). */
      free?: true;
      /** "Mana of any type can be spent to cast it" (CR 609.4b); 'color': of any color, so colorless stays. */
      anyMana?: true | 'color' }
  /**
   * "Whenever enchanted land is tapped for mana, its controller adds an additional {G}", "whenever you tap a
   * land for mana, add one mana of any type that land produced": triggered mana abilities (CR 605.1b), added
   * with the land's own mana (mana.ts). on: the enchanted land, or each land of the source's controller.
   */
  | { k: 'tapBonus'; on: 'enchanted' | 'yours' /** "Whenever a player taps a land for mana, that player adds ...": any land, for whoever taps it. */ | 'each'
      /** "Whenever you tap a permanent for {C}": any permanent of the source's controller whose mana has {C} in it. */
      | 'yoursForC'; add: (Color | 'C')[] | 'produced' | 'anyColor'
      /** "An additional two mana in any combination of colors" (CR 106.1a). */
      | 'anyTwo';
      /** "An additional {G} for each Elf on the battlefield": add that often, counted as the land is tapped (CR 605.3b, 608.2h). */
      each?: ObjectFilter;
      /** "Whenever you tap a Swamp for mana": only lands of this type. */
      of?: string;
      /** "Whenever you tap a creature for mana", "a snow land": any permanent like this, land or not. */
      filter?: ObjectFilter;
      /** "... is tapped for mana of the chosen color, ... one mana of that color" (CR 607.2d); add is then not looked at. */
      chosenColor?: true;
      /** "Whenever a land's ability causes you to add one or more mana of the chosen color": also by an ability that does not tap it. */
      anyWay?: true }
  /**
   * "If you tap a permanent for mana, it produces twice as much of that mana instead", "If a land is tapped for mana, it
   * produces {B} instead of any other type and amount" (CR 106.12b; tapMade.ts). of: which permanents; youTap: tapped by the
   * source's controller; atLeast: "for two or more mana"; times: so many times as much; make: of one of these types
   * instead, its controller's choice among them; one: and one mana of it, whatever the amount was.
   */
  | { k: 'tapMade'; of: ObjectFilter; youTap?: true; atLeast?: number; times?: number; make?: (Color | 'C')[] | 'anyColor'; one?: true }
  /** "Nonartifact spells you cast have improvise" (CR 702.126, 702.51, 702.66): what may help to pay for them (convoke.ts). */
  | { k: 'spellsHelped'; spells: ObjectFilter; by: 'convoke' | 'improvise' | 'delve' }
  /** "You may cast creature spells as though they had flash" (CR 601.3b). */
  | { k: 'flashFor'; spells: ObjectFilter; who: PlayerRef; /** Only spells cast from this zone. */ from?: 'library'; /** Only that player's nth such spell of the turn ("the first creature spell you cast each turn"). */ nth?: number }
  /**
   * "The next spell you cast this turn can't be countered", "... has convoke", "the next sorcery spell you cast this turn can
   * be cast as though it had flash": of the caster's nth such spell of the turn; next: in an instruction, it becomes nth as for costChange.
   */
  | { k: 'nextSpell'; spells: ObjectFilter; who: PlayerRef; gets: 'uncounterable' | 'flash' | 'convoke' | 'improvise' | /** It can be cast without paying its mana cost (CR 118.9). */ 'free'; next?: true; nth?: number }
  /** "Each instant and sorcery card in your graveyard has flashback. The flashback cost is equal to that card's mana cost" (CR 702.34a). */
  | { k: 'yardFlashback'; cards: ObjectFilter; who: PlayerRef }
  /** "Elemental permanent spells you cast from your hand gain evoke {4} as you cast them" (CR 702.74a, 611.3a): castWays.ts offers the cost, stack.ts gives the permanent the keyword. */
  | { k: 'spellsEvoke'; spells: ObjectFilter; cost: CostIR }
  /** "Artifact spells you cast have replicate {2}{U}" (CR 702.56a): a keyword such spells have on the stack (spellKeywords.ts). */
  /** "Equip abilities you activate that target ~ cost {2} less to activate" (CR 601.2f, 602.2b): n generic less; self: only when the source is the target. */
  | { k: 'equipLess'; n: number; self?: true }
  /**
   * "The first activated ability you activate during your turn that targets a creature you control costs {2}
   * less to activate" (CR 601.2f, 602.2b): n generic less for an ability with such an object among its
   * targets; first: only the first such ability of the turn (TurnLog.aimedAbilities); yourTurn: only in your own.
   */
  | { k: 'activateLess'; n: number; targets: ObjectFilter; first?: true; yourTurn?: true }
  /**
   * "Activated abilities of creatures you control cost {2} less to activate" (CR 601.2f, 602.2b): generic mana less
   * for the abilities of such objects, whoever activates them, or, without sources, for those its controller activates.
   * notMana: "that aren't mana abilities". floor: "can't reduce the mana in that cost to less than one mana".
   * more: they cost that much more. sort: only such abilities (cycling, CR 702.29; equip, 702.6; exhaust, 702.177;
   * loyalty, 606; ninjutsu, 702.49; power-up, 702.193). who: only those that player activates; everyone: whoever does. aimed: only those that target such an
   * object. 'self' is ~, 'holder' the permanent ~ is attached to.
   */
  | { k: 'abilitiesLess'; n: Quantity; /** 'self': the abilities of what says it alone. */ sources?: ObjectFilter | 'holder' | 'self'; notMana?: true; floor?: true; more?: true;
    sort?: AbilitySort; who?: 'you' | 'opponents'; aimed?: ObjectFilter | 'self' | 'holder'; everyone?: true;
    /** "The first activated ability of an artifact you activate each turn": sources are artifacts, and none was activated yet (TurnLog.sorts). */ first?: true }
  /**
   * "Flashback costs you pay cost {2} less" (CR 118.7, 601.2f): the cost of that keyword, as such a spell is cast; the rest of what it costs stands.
   * more: that much more. who: only those that player pays; absent, whoever does.
   */
  | { k: 'keywordLess'; kw: PricedKeyword; n: Quantity; more?: true; who?: 'you' | 'opponents' }
  /**
   * "You may pay {0} rather than pay the equip cost of the first equip ability you activate each turn" (CR 118.9): for its controller.
   * first: only the first of the turn, or of each of their own turns. must: it costs {0}, and nothing else can be paid.
   */
  | { k: 'payNothing'; sort: 'equip' | 'cycling' | 'foretell' | 'powerUp'; first?: 'turn' | 'yourTurn'; must?: true }
  /** "You may activate equip abilities any time you could cast an instant" (CR 602.5d), "foretelling cards can be done on any player's turn" (CR 702.143a): for its controller. */
  | { k: 'anyTime'; sort: 'equip' | 'foretell' }
  /**
   * "Instant and sorcery spells you cast have storm" (CR 611.3a; spellKeywords.ts). from: only those cast from there (notHand: from anywhere other than a hand).
   * nth: only its controller's nth such spell of the turn; next, in an instruction: it becomes nth, counted from the
   * spells cast before it (effects/gameEnd.ts).
   */
  | { k: 'spellsHave'; spells: ObjectFilter; ability: AbilityIR; own?: OwnCost; from?: ZoneName | 'notHand'; /** "... that mana from a Treasure was spent to cast" (CR 106.4, 601.2h). */ manaFrom?: 'Treasure' | /** "... if mana from an artifact was spent to cast it". */ 'artifact'; nth?: number; next?: true }
  /** "Each creature card in your graveyard has unearth {2}{B}", "each land card in your hand has cycling {R}": the cards of its controller (CR 611.3a; spellKeywords.ts). */
  | { k: 'cardsHave'; zone: 'hand' | 'graveyard' | /** Madness: as it is cast from there (CR 702.35a). */ 'exile'; cards: ObjectFilter; ability: AbilityIR; own?: OwnCost; /** "Cards in each player's hand". */ everyone?: true }
  /** "You may look at the top card of your library any time" (CR 401.5): only those players see it (view.ts). */
  | { k: 'lookAtTop'; who: PlayerRef }
  /** "You may look at face-down creatures you don't control any time" (CR 708.5): the controller of the rule sees them, nobody else (castWays.ts seenFaceDown). */
  | { k: 'lookAtFaceDown' }
  /** "You may look at cards exiled with ~" (CR 406.3): whoever controls ~, as of a card hidden away (linked.ts noteHidden; text/links.ts marks what it exiles). */
  | { k: 'lookAtExiled' }
  /** "Play with the top card of your library revealed" (CR 701.20): everyone sees it. */
  | { k: 'revealTop'; who: PlayerRef }
  /** "Your opponents play with their hands revealed" (CR 402.3, 701.20): everybody sees the hands of these players. */
  | { k: 'revealHands'; who: PlayerRef }
  /**
   * On the card itself: "You may cast ~ for {W}{U} if ..." (CR 118.9): a cost that may be paid
   * rather than the mana cost while cond holds, from the zone from when said.
   */
  /** quick: "and as though it had flash", of the spell cast this way alone (CR 601.3b). */
  | { k: 'altCost'; cost: CostIR; cond?: ConditionIR; from?: ZoneName; quick?: true }
  /** "Fox offering" (CR 702.48a): cast at instant speed with one of these sacrificed, whose mana cost comes off the total. */
  | { k: 'offering'; what: ObjectFilter }
  /** On the spell itself (the static ability's zone is 'stack'): CR 101.2, "can't be countered". */
  | { k: 'cantBeCountered' }
  /** "This spell can't be copied" (CR 707.10, 101.2): asked as the copy would be made (effects/copies.ts). */
  | { k: 'cantBeCopied' }
  /** "Spend only mana produced by creatures to cast ~" (CR 106.3, 106.6, 601.2h): what made each mana is kept on it (state.ts ManaUnit), and mana.ts maySpend asks it. */
  /** 'nothing': "You can't spend mana to cast ~" (only what stands in for mana pays, such as convoke and delve, CR 601.2h). */
  | { k: 'paidWithManaOf'; made: MadeOnly | 'nothing' }
  /** "~ can't have more than seven dream counters on it" (CR 101.2, 122.1): of itself; replaceTasks.ts puts no more, and it enters with no more. */
  | { k: 'counterCap'; kind: string; n: number }
  /** "You may activate loyalty abilities of ~ on any player's turn any time you could cast an instant" (CR 606.3): of the source alone; still one each turn (casting.ts activateProblem). */
  /** Of ~; yours: of every planeswalker its controller has (CR 606.3). */
  | { k: 'loyaltyAnyTime'; yours?: true }
  /** "You may activate the loyalty abilities of planeswalkers you control twice each turn" (CR 606.3); self: of ~ alone. */
  | { k: 'loyaltyTwice'; self?: true }
  /** "For each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none of them had been": one time more for each of these in force (CR 606.3). */
  | { k: 'loyaltyAgain' }
  /**
   * "Each power-up ability of permanents you control can be activated an additional time" (CR 702.193): once more for each of these in force.
   * fresh: "as long as you haven't activated an exhaust ability this turn, you may activate exhaust abilities as though they haven't been activated" (CR 702.177).
   */
  | { k: 'onceMore'; sort: 'exhaust' | 'powerUp'; fresh?: true }
  /** "~ can be attached only to a creature with power 3 or greater": asked as it is attached and ever after (CR 704.5n; sba.ts attachesOnly). */
  | { k: 'attachOnly'; to: ObjectFilter }
  /** "As ~ is turned face up, put five +1/+1 counters on it" (CR 708.11; cloak.ts turnUp). */
  | { k: 'asTurnedUp'; kind: string; n: number }
  /** On the spell itself: "As an additional cost to cast this spell, ..." (CR 601.2b, 601.2f). optional: "you may ..." (CR 118.8), asked as the spell is cast. */
  /** or: "discard a card or pay 3 life": the caster pays one of the two (CR 601.2b, 601.2h). */
  | { k: 'additionalCost'; cost: CostIR; optional?: true; or?: CostIR;
      /** With or: a third cost to choose among ("sacrifice a creature, discard a card, or pay 4 life"). */
      orToo?: CostIR;
      /** "As though it had flash if you pay ... more": owed only when a sorcery could not be cast now (CR 601.3c). */
      forFlash?: true }
  /** "As though it had flash if it targets a commander": cast early, it may target only those (CR 601.3c). */
  | { k: 'flashIfTargets'; filter: ObjectFilter }
  /** "You may cast this spell as though it had flash if you control a Human" (CR 601.3b): asked as it is cast. */
  /** ifLate: "if you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step". cond absent: always. */
  | { k: 'flashIf'; cond?: ConditionIR; ifLate?: 'sacrifice'; /** "If X is 3 or less": then no more than that may be announced (CR 601.2b, 601.3b). */ xMost?: number }
  /** "Companion": a condition on the deck that offers the card from outside the game, which this table has not. Nothing on the table changes (CR 702.139). */
  | { k: 'companion'; text: string }
  /** "If it's neither day nor night, it becomes day as ~ enters" (CR 732.1; zones.ts). */
  | { k: 'dayAsEnters' }
  /**
   * On a card in hand, before the first turn (opening.ts, CR 103.6): it may begin the game on the battlefield, or, with
   * later, be revealed for a delayed triggered ability. notFirst: "and you're not the starting player".
   */
  | { k: 'openingHand'; notFirst?: true; /** "With a luck counter on it. If you do, exile a card from your hand" (CR 103.6a, 614.1c). */ counter?: string; exiles?: true; later?: { when: TriggerIR; effect: EffectIR } }
  /** "If ~ is your commander, choose a color before the game begins. ~ is the chosen color" (CR 607.2p, 903.4b; opening.ts asks, PhysicalCard.color keeps it, characteristics.ts says it). */
  | { k: 'commanderColor' }
  /** "Mana abilities of this land cost an additional 1 life to activate" (CR 601.2f, 118.8). */
  | { k: 'manaLifeCost'; n: number }
  /** "You may sacrifice any number of nonland permanents. Costs {1} less for each": asked as how many times (CR 601.2b, 601.2f). n: another amount of generic mana. */
  | { k: 'sacrificeForLess'; n?: number;
      /** What else is given for it, one at a time: "exile any number of blue cards from your hand", "tap any number of untapped creatures you control". */
      part?: CostPart }
  /** The first tokens its controller would create each turn may be copies of the equipped creature instead (CR 614.1a). */
  | { k: 'copyEquippedTokens';
      /** "Copies of enchanted permanent"; "choose a creature other than ~ and create ... copies of that creature". */ of?: 'enchanted' | 'chosen';
      /** "During each of your turns". */ yourTurn?: true;
      /** "You may instead create that many ... tokens or that many ... tokens": each time, and these. */ tokens?: TokenSpec[] }
  /** A planeswalker that can't be attacked (CR 508.1a, 101.2). */
  | { k: 'cantBeAttacked'; affected: Ref }
  /**
   * On the spell itself: "Cast this spell only if ...", "only during combat" (CR 601.3, 101.2). It
   * can't be cast while cond does not hold, or outside the steps of during (in your own turn with yourTurn).
   */
  /** "You may spend mana as though it were mana of any color" (color), "you can spend mana of any type to cast creature spells" (CR 609.4b, anyMana.ts); only: what it may be spent on that way. */
  | { k: 'anyMana'; who: 'you' | 'eachPlayer'; color?: true; only?: SpendRestrictionIR; /** "To activate ~'s abilities": only for those of the source itself. */ own?: true }
  /** "If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll" (CR 706.6, 614.1a). */
  | { k: 'extraDie' }
  /** "You gain life rather than lose life from radiation" (CR 729.1a): what the ability of rad counters would take (rads.ts). */
  | { k: 'radHeals' }
  /** "If you would flip a coin, instead flip two coins and ignore one" (CR 614.1a, 705.3): of two that differ the player who flips picks. */
  | { k: 'twoCoins' }
  /** "The first time you flip one or more coins each turn, those coins come up heads and you win those flips" (CR 705.3). */
  | { k: 'firstCoinsWon' }
  /** "Your devotion to each color and each combination of colors is increased by one" (CR 700.5). */
  | { k: 'moreDevotion'; n: number }
  /** "For each {B} in a cost, you may pay 2 life rather than pay that mana" (CR 118.9, anyMana.ts): in every cost its controller pays. */
  | { k: 'lifeForColor'; color: Color }
  /** "You may spend white mana as though it were red mana" (CR 609.4b, anyMana.ts). */
  | { k: 'colorAs'; mana: Color; as: Color }
  /** "Each spell that would cost less than three mana to cast costs three mana to cast": after every other change of its cost (CR 601.2f). */
  | { k: 'leastCost'; n: number }
  /** Assist (CR 702.132a): another player may pay up to so much of the spell's generic mana, or up to X (assist.ts). */
  | { k: 'assist'; n: number | 'x' }
  | { k: 'castOnlyIf'; cond?: ConditionIR; during?: Step[]; /** "But not from anywhere else" (CR 601.3). */ from?: 'graveyard' }
  /** "X can't be greater than the number of players in the game": the most the spell's own X may be (CR 107.3a, 601.2b). */
  | { k: 'mostX'; n: Quantity }
  /** "You can't choose an untapped creature as ~'s target as you cast it" (CR 601.2c): asked as the spell is cast and never again, nor of a copy. */
  | { k: 'neverAimed'; filter: ObjectFilter }
  | { k: 'manual'; text: string };

/** What a player can be made to skip (CR 500.11): a turn, a step of the beginning phase, or the combat phase. */
export type SkipWhat = 'turn' | 'untap' | 'upkeep' | 'draw' | 'combat';

/** The rule changes that are about players; a resolving effect can make one for a while (StepIR playerRule). */
export type PlayerRuleIR = Extract<RuleModIR, { k: 'castFrom' | 'playerCant' | 'objectCant' | 'lifeCantChange' | 'damageAsInfect' | 'damageAsWither' | 'damageUnpreventable' | 'keepsMana' | 'extraLandDrops' | 'costChange' | 'flashFor' | 'nextSpell' | 'spellsHave' | 'tapMade' | 'tapBonus' | 'maxHandSize' | 'loyaltyAgain' | 'loyaltyTwice' | 'altCostOf' | 'lookAtFaceDown' }>;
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
  /** "Assigns combat damage equal to its toughness rather than its power this turn" (CR 510.1a). */
  | { k: 'damageByToughness' }
  | { k: 'cantBeBlockedBy'; by: ObjectFilter; unlessBy?: ObjectFilter[]; byPower?: Comparison }
  | { k: 'mustBlock'; whom?: Ref }
  /** "Target creature can't block ~ this turn": it can still block anything else (CR 509.1b). */
  | { k: 'cantBlockIt'; whom: Ref }
  /** Some creature blocks it if able (CR 509.1c). */
  | { k: 'mustBeBlocked' }
  | { k: 'lure' }
  | { k: 'attackCost' | 'blockCost'; cost: CostIR; /** Only for attacking the player who made the effect ('yours': or a planeswalker of theirs). */ defender?: 'you' | 'yours'; /** "can't attack or block unless ...": the same cost to block as well. */ alsoBlock?: true }
  | { k: 'extraBlocks'; n: number | null }
  /** "can't be blocked by more than one creature this turn" (CR 509.1b). */
  | { k: 'maxBlockers'; n: number }
  | { k: 'minBlockers'; n: number }
  /** "attack you this turn if able" (CR 508.1d): a requirement to attack the player who made the effect. */
  | { k: 'mustAttackYou'; /** "~ attacks that player this combat if able": that player, and not the one who made the effect. */ who?: PlayerRef;
      /** "attack ~ if able": the source itself, a planeswalker, and no player; 'any': "attacks if able", whoever it attacks. */
      what?: 'source' | 'any';
      /** "During target player's next turn": only in the next turn of that player, which is also when it ends. */
      inNextTurnOf?: PlayerRef }
  | { k: 'cantAttackYou'; /** "... or planeswalkers you control". */ walkers?: true;
      /** "Can't attack Jaces you control": these permanents of yours, and not you. */ only?: ObjectFilter;
      /** "During their next turn": only in the next turn of that player, which is also when it ends. */
      inNextTurnOf?: PlayerRef };

/**
 * "One mana of any color that a land an opponent controls could produce", "of any type that a land
 * you control could produce" (CR 106.7): whose lands are looked at, and whether colours only or
 * every type (colourless too). Worked out as the mana is made (couldProduce.ts).
 */
export interface LandsMana { lands: 'you' | 'opponent'; of: 'color' | 'type';
  /** "A Gate you control could produce": only lands of this type. */
  subtype?: string;
  /** "A basic land you control could produce". */
  basic?: true }
/** "One mana of any color among legendary permanents you control": a colour one of them is (CR 105.2); none, no mana (CR 106.5). */
export interface AmongMana { colorsOf: ObjectFilter; /** "In any combination of its colors": the colours of what the effect speaks of, as it is there. */ ofIt?: true }
/** "For each color among permanents you control, add one mana of that color": one mana of each of them at once (CR 105.2, 106.1). */
export interface EachColorMana { eachColorAmong: ObjectFilter }

/** What mana does when it is spent on a spell (StepIR addMana whenSpent). */
export interface ManaSpentIR {
  on?: ObjectFilter; sharesCommanderType?: true; effect: EffectIR; text: string;
  /** "To cast a spell or activate an ability": an ability that is no mana ability sets it off as well (CR 602.2b). */
  orAbility?: true;
  /** "Your commander": a commander its caster owns (CR 903.3). */
  yours?: true;
  /** "If you spend this mana to cast ..., it enters with ... counters", "if that mana is spent on ..., it gains haste": no trigger; it applies to the spell as it is cast (CR 106.6). */
  now?: true;
}

/** What mana may be spent on (CR 106.6); manual is shown to the player and not enforced. */
export type SpendRestrictionIR =
  | { k: 'spells'; filter?: ObjectFilter; /** "To cast a spell from your graveyard" (CR 601.2a). */ from?: 'graveyard' | 'exile' | 'hand'; /** "spells you don't own". */ notOwned?: true;
      /** "to cast kicked spells" (CR 702.33d). */ kicked?: true;
      /** "to pay a disturb cost" (CR 702.146a). */ disturb?: true; /** "to cast face-down spells" (CR 708.4). */ faceDown?: true; /** "from anywhere other than your hand". */ elsewhere?: true }
  /** "only to cast kicked spells or to activate an ability": any one of these will do. */
  | { k: 'oneOf'; of: SpendRestrictionIR[] }
  /** "This mana can't be spent to cast spells from your hand": on anything but these. */
  | { k: 'notSpells'; filter?: ObjectFilter; from?: 'hand' }
  /** "Only on costs that contain {X}": of a spell with {X} in its mana cost, or an ability with {X} in its activation cost. */
  | { k: 'xCosts' }
  /** "This mana can't be spent to pay generic mana costs" (CR 107.4b, 106.6): each of it pays for a symbol that asks for its type (payment.ts). */
  | { k: 'notGeneric' }
  | { k: 'abilities'; filter?: ObjectFilter; /** "activate an equip ability" (CR 702.6a), "foretell cards", "unlock doors", "turn permanents face up" (CR 116.2), "gain a Class level" (CR 717.2). */ sort?: AbilitySort | 'turnUp' | 'classLevel' }
  | { k: 'spellsOrAbilities'; filter: ObjectFilter;
      /** "to cast artifact spells or activate abilities": the abilities may be of any source; only the spells must fit filter. */
      anyAbility?: true;
      /** With anyAbility, "can't be spent to cast a nonartifact spell": also any cost that is neither. */
      anyCost?: true }
  | { k: 'manual'; text: string };

// ---------------------------------------------------------------------------------------------
// Replacement effects (CR 614, 615)
// ---------------------------------------------------------------------------------------------

/** The kinds of event a replacement effect can watch. */
export type ReplacedEvent = 'mill' | 'zoneChange' | 'damage' | 'enter' | 'draw' | 'drawing' | 'counters' | 'token' | 'life' | 'skip'
  /** "would scry" (CR 701.22), and "a triggered ability ... triggers" (CR 603.2d: not a replacement by the rules, kept here because it is read and applied the same way). */
  | 'scry' | 'triggerFires'
  /** "If you would proliferate, proliferate twice instead" (CR 701.34, 614.1a): change with times. */
  | 'proliferate'
  /** "Look at an additional two cards each time you surveil" (CR 701.25a), "if a creature you control would explore, instead it explores, then it explores again" (CR 701.44a): change with by or times, or instead. */
  | 'surveil' | 'explore'
  /** "If you would lose the game, instead ..." (CR 104.3, 614.1a): by a rule or an effect, never by conceding (CR 104.3a). */
  | 'lose';

/** Which events of that kind it applies to. Every field given must hold. */
/** What made an ability trigger, for "causes a triggered ability to trigger" (CR 603.2d). cast: casting or copying; combatDamage: dealing it to a player; youGainLife: this effect's controller gaining life, whatever the filter says. */
export type CauseEv = 'enters' | 'leaves' | 'attacks' | 'dies' | 'cast' | 'combatDamage' | 'youGainLife' | 'turnedFaceUp';

export interface EventFilter {
  /** Zone changes, with anywhere 'self': only as a spell or ability of an opponent of its owner makes them discard it (CR 701.9). */
  discardedBy?: 'opponent' /** "If an effect causes you to discard a card": whoever's, but not a cost or the cleanup step. */ | 'effect';
  /** Zone changes: a card of an opponent's of this permanent's controller, from whatever zone it would go ("if a card would be put into an opponent's graveyard from anywhere"). Tokens are no cards (CR 111.1). */
  anywhere?: 'opponent' | /** "a card or token would be put into a graveyard from anywhere", whoever owns it (CR 614.6) */ 'any'
    | /** "If ~ would be put into a graveyard from anywhere": the card itself, wherever it is (CR 113.6). */ 'self' | /** "a card would be put into your graveyard" */ 'yours' | /** "a card or token would be put into your graveyard" */ 'yoursAll' | /** "a card would be put into enchanted player's graveyard" (CR 303.4m) */ 'enchanted';
  /** The object moved, damaged, entering or getting counters; 'self' is the source. */
  what?: ObjectFilter | 'self';
  /** Counters: who would put them ("if you would put", "if an opponent would put"), on a permanent or a player alike. */
  by?: 'you' | 'opponent';
  from?: ZoneName[];
  to?: ZoneName[];
  /** Draws: any but the first of the player's own draw step (CR 504.1). */
  notStepDraw?: true;
  /** The player drawing, gaining or losing life, or being damaged. */
  player?: PlayerRef;
  combat?: boolean;
  /** Only this physical card: the commander rule (CR 903.9b). */
  card?: string;
  /** Trigger doubling: only abilities a player's drawing a card caused to trigger. */
  drawn?: true;
  /** Trigger doubling: only the room abilities of dungeons (CR 309.4c). */
  rooms?: true;
  /** Trigger doubling: only abilities that such a permanent entering, attacking or dying caused to trigger (CR 603.2d). */
  cause?: { /** cast: "you casting or copying an instant or sorcery spell". */ ev: CauseEv; /** Another of them ("entering or dying don't cause abilities to trigger", CR 603.2g; "entering or leaving the battlefield"). */ orEv?: 'enters' | 'dies' | 'leaves'; what: ObjectFilter };
  /** Entering: only what was not cast ("and it wasn't cast"). */
  notCast?: true;
  /** Counters: only those an effect puts, not a cost, a turn-based action or what damage does (CR 609.1, 122.6). */
  effect?: true;
  /** Damage: the source that would deal it ('self': the source of this effect). Trigger doubling: the source of the ability. */
  source?: ObjectFilter | 'self';
  /** Trigger doubling, in place of source: what the source of this effect is attached to ("equipped creature", CR 301.5). */
  sourceHost?: true;
  /** Trigger doubling, besides source: "of a colorless spell you control or ...", "or an emblem you own". */
  sourceSpell?: ObjectFilter;
  sourceEmblem?: true;
  /** Trigger doubling: of ward abilities alone (CR 702.21). */
  ward?: true;
  /** Damage: only when that much or more, or that much or less, would be dealt ("4 or more damage"). */
  least?: number;
  most?: number;
  /** Damage: only damage that would be dealt to a player, or only to a permanent. */
  recipient?: 'player' | 'permanent';
  /** Damage: "to an opponent or a permanent an opponent controls" (CR 120.1). */
  theirSide?: true;
  /** Damage, with what: or to this permanent's controller ("to you or a permanent you control"). */
  orYou?: true;
  /** Damage, with what: or to an opponent of this permanent's controller ("to a creature, battle, or opponent"). */
  orThem?: true;
  /** Damage: "to the chosen player or a permanent they control": the player chosen for this permanent (chosen.ts). */
  chosenSide?: true;
  /** Damage: "to that player or a permanent that player controls", of an effect that lasts: who that is is settled as it begins (effects/replace.ts writes the seat, CR 611.2c). */
  sideOf?: 'thatPlayer' | number;
  /** "The next time they would draw a card": the player spoken of as the effect was made, by seat from then on. */
  drawer?: 'thatPlayer' | number;
  /** Damage: only damage to the permanent the source is attached to ("equipped creature", CR 301.5). */
  toAttached?: true;
  /** Damage: only what the permanent the source is attached to would deal. */
  byAttached?: true;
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
  /** "Lands you control enter untapped": whatever else says they enter tapped (their controller picks the order, CR 616.1). */
  | { k: 'entersUntapped' }
  /** "As ~ enters, you may sacrifice any number of lands. It enters with three times that many +1/+1 counters on it": as devour does with creatures (CR 614.12, 702.82a; keywordEnters.ts). */
  | { k: 'sacrificesForCounters'; filter: ObjectFilter; each: number }
  /** "~ enters prepared" (CR 723.3a; prepared.ts). */
  | { k: 'entersPrepared' }
  /** "Each other creature you control enters as a Mutant in addition to its other types" (CR 614.1c): what it is from then on. */
  | { k: 'entersAlso'; modify: Extract<Modification, { k: 'addTypes' }>; /** "It becomes a 7/7 Dinosaur creature in addition to its other types". */ pt?: [number, number] }
  | { k: 'entersWithCounters'; kind: string; n: Quantity;
      /** "As ~ enters, put N +1/+1 counters on it for each Beast card you reveal in your hand" (CR 614.1c, 702.38a): n for each card shown (enterReveal.ts). */
      revealed?: ObjectFilter;
      /** "Your choice of a deathtouch counter or a lifelink counter": n different kinds of these, one counter each, as its controller chooses (kind is the first; enterReveal.ts asks). */
      choice?: string[] }
  /** "That player loses that much life instead" of gaining it (CR 614.1a). */
  | { k: 'loseInstead'; /** "Draw that many cards instead" of gaining it. */ draws?: true }
  /** "Gates you control enter untapped": whatever would have it enter tapped (its controller applies this last, CR 616.1). */
  | { k: 'entersUntapped' }
  /** "As ~ enters, remove all counters from all permanents. ~ enters with a counter of this kind for each removed" (CR 614.1c, 122). */
  | { k: 'takesCounters'; kind: string }
  | { k: 'moveInstead'; to: ZoneName;                  // "exile it instead", commander to the command zone
      /** "... instead exile it with a void counter on it". */
      counters?: { kind: string; n: number };
      /** Another ability of the same card speaks of the cards "exiled with ~" (CR 607.2a): the source remembers what this effect exiled. */
      linked?: true;
      /** "... exile that card and create a 2/2 black Zombie creature token": what the source's controller gets as well. */
      token?: TokenSpec;
      /** "Reveal ~ and shuffle it into its owner's library instead" (CR 701.24): with to 'library'. */
      shuffle?: true;
      /** "... instead that card is revealed and put on the bottom of that player's library": everyone sees what it is before it moves (CR 701.20a). */
      reveal?: true;
      /** "... instead exile it and you gain 2 life". */
      life?: number;
      /** With to 'library': on top of it or on the bottom (absent: as the move said). */
      pos?: 'top' | 'bottom';
      /** "Return it to the battlefield under its owner's control at the beginning of the next end step": each one it exiled (CR 603.7). */
      back?: true;
      /** "When you do, create a token": a reflexive ability of the effect's controller (CR 603.12). Its instructions never speak of what was moved. */
      then?: EffectIR }
  /** countersOnIt: "put a +1/+1 counter on that creature for each 1 damage prevented this way". */
  | { k: 'prevent'; n: Quantity | 'all'; countersOnIt?: string;   // CR 615
      /** Said "for each 1 damage prevented this way" of what "that many" is otherwise said of: nothing where the damage can't be prevented (CR 615.12a). */
      eachPrevented?: true;
      /** With n 'all': "prevent half that damage, rounded up". */
      half?: true;
      /** With n 'all': "prevent all but 1 of that damage". */
      but?: number;
      /** "... and remove a +1/+1 counter from it" (one however many sources deal it damage at once), "that many": from the permanent itself (CR 615.5). */
      takes?: { kind: string; n: 'one' | 'thatMany'; /** "Then give each player a rad counter for each +1/+1 counter removed this way" (CR 729.1). */ rads?: true };
      /** "You gain life equal to the damage prevented this way." */
      gain?: true;
      /** "Prevent that damage and create that many tokens": carried out once the damage is dealt, bindings.amount what was prevented (CR 615.5; atOnce.ts). */
      then?: EffectIR; /** "... for each 1 damage prevented this way": nothing of damage that can't be prevented (CR 615.12a). */ ofPrevented?: true }
  /** "that much plus 1", "twice that many". then, of damage with times 0: "each opponent mills that many cards instead" of being dealt it (CR 614.6; atOnce.ts). */
  | { k: 'change'; by: Quantity; times?: number; then?: EffectIR }
  /** "All damage that would be dealt to you is dealt to enchanted creature instead" (CR 614.9); to: "... is dealt to ~ instead". */
  | { k: 'redirect'; to?: 'self' | /** With toAttached: "all damage that would be dealt to enchanted creature is dealt to its controller instead". */ 'itsController' }
  | { k: 'skip' }                                      // CR 614.10
  /**
   * "As ~ enters, choose a color" (a creature type, a card name, a player, an opponent, one of the
   * anchor words in options), CR 614.12: its controller chooses as it enters and the choice stays
   * with the permanent (GameObject.chosen, chosen.ts) for its other abilities (CR 607.2d). n: how
   * many creature types ("choose two creature types"), one when absent.
   */
  /**
   * "You may have ~ enter as a copy of any creature on the battlefield, except ..." (CR 614.1c, 614.12,
   * 707.5): of what, whether it may be declined, the exceptions (CR 707.9), counters it enters with
   * besides (each only if the copy is of that type), and dur for one that ends (enterCopy.ts).
   */
  | { k: 'entersAsCopy'; of: ObjectFilter; /** "Creatures you control enter as a copy of ~", "... of enchanted creature": of that one, and nobody is asked; match.what says which permanents. */ fixed?: 'self' | 'host'; may?: true; /** "enter tapped as a copy of": only when it is one. */ tapped?: true; except?: Modification[]; keepName?: true; counters?: { kind: string; n: Quantity; ifType?: CardType; /** "if you control that creature": the one copied. */ ifYours?: true }[]; dur?: 'untilEOT';
      /** "It has ~'s other abilities": those printed on it, but for this one. */ keepAbilities?: true;
      /** "Its power and toughness are equal to ~'s". */ keepSize?: true;
      /** "Except if this creature was embalmed, the token has no mana cost, it's white, ...": of the token embalm makes only (CR 702.128a). */ embalmed?: Modification[];
      /** "When you do, exile that card" (CR 603.12). */ thenExile?: true }
  | { k: 'chooseAsEnters'; /** "At random": the generator picks one of options. */ random?: true; /** cardType: one of options (CR 205.2a). */ of: 'color' | 'creatureType' | 'cardType' | 'cardName' | 'player' | 'opponent' | 'word'; n?: number; options?: string[];
      /** On cardName only: "a nonland card name", what the card named must be (CR 201.4a). */
      kind?: ObjectFilter;
      /** "a color other than green": the colour that may not be chosen. */
      except?: Color }
  /** "If it would die, instead return it to the battlefield tapped": it comes back as a new object and never was in a graveyard (CR 614.6, 400.7). */
  | { k: 'returnInstead'; tapped?: true; counters?: { kind: string; n: number } }
  /** "If ~ would enter, sacrifice two untapped lands instead. If you do, put ~ onto the battlefield. If you don't, put it into its owner's graveyard" (CR 614.12; enterInstead.ts). */
  | { k: 'payToEnter'; act: 'sacrifice' | 'discard'; n: number; filter: ObjectFilter; may?: true }
  /** "If you would draw a card, you may untap a permanent instead" (CR 121.6, 614.1a): asked for each draw while a tapped permanent fits filter. */
  | { k: 'untapInstead'; filter: ObjectFilter }
  /** Draws: "instead that player skips that draw and you draw a card": the controller of the effect draws in their place (CR 614.11). */
  | { k: 'drawInstead' }
  /** Of event drawing (all an instruction has a player draw): "two or more cards, instead you and that player each draw a card" (CR 614.11). */
  | { k: 'eachDrawsOne' }
  /** "You may instead choose land or nonland and reveal cards until you reveal a card of the chosen kind": asked for each draw. */
  | { k: 'revealKindInstead'; /** The others go to the bottom in a random order, not in any order. */ random?: true }
  /** Tokens: "those tokens plus an additional 1/1 Soldier token" (CR 111.1, 614.1a). */
  | { k: 'also'; token: TokenSpec; n: Quantity }
  /** Tokens: "that many ... tokens are created instead", "instead create one of each": each of these, as many as the group had. */
  | { k: 'otherTokens'; tokens: TokenSpec[] }
  /** "would scry, that player instead loses 2 life", "would draw a card, return a card from your graveyard to your hand instead": these instructions take the event's place; "that player" is the player of the event. */
  | { k: 'instead'; effect: EffectIR }
  /** "As ~ enters, discard your hand" (CR 614.1c, 614.12; enterDeed.ts): done as part of its entering. orTurnedUp: or as it is turned face up. */
  | { k: 'asEnters'; effect: EffectIR; orTurnedUp?: true; /** "As ~ transforms into ...", "as ~ is turned face up": then, and not as it enters. */ at?: 'transforms' | 'turnedUp'; /** With orTurnedUp: every "other" in it was added for what is entering, and does not hold as it is turned face up (withItself.ts). */ besides?: true }
  /** "As ~ enters, choose an opponent. ~ enters under their control" (CR 110.2, 614.12): its controller chooses as it enters (control.ts). */
  | { k: 'entersUnder'; who: 'chosenOpponent' }
  | { k: 'manual'; text: string };

/** unless: the replacement does not apply while this holds ("enters tapped unless you control ...", CR 614.1c). */
export interface ReplacementIR { event: ReplacedEvent; match: EventFilter; apply: ReplacementOutcome; optional?: true; unless?: ConditionIR;
  /** "~ escapes with ..." (CR 702.138d): only for a spell cast for its escape cost, as it enters. */
  escaped?: true;
  /** "If ~ was kicked [with its {G} kicker], it enters with ..." (CR 702.33e-f): only then. '' for any kicker. */
  kicked?: string;
  /**
   * With entersTapped on the permanent itself: "As ~ enters, you may reveal a Dragon card from your
   * hand. ~ enters tapped unless you revealed a Dragon card this way [or ...]" and "... If you don't,
   * ~ enters tapped" (CR 614.1c, 614.12): its controller may reveal a card from hand that fits, and
   * then it does not enter tapped (enterReveal.ts).
   */
  unlessReveal?: ObjectFilter;
  /** With entersTapped on the permanent itself: "As ~ enters, you may pay 2 life. If you don't, it enters tapped" (CR 614.1c, 119.4; enterReveal.ts). */
  unlessPayLife?: number;
  // optional, with entersWithCounters on the permanent itself: "you may have ~ enter with a +1/+1 counter on it" (CR 702.98a), asked by enterReveal.ts.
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
  /** With 'any': "target permanent or player", not only the permanents "any target" may be (CR 115.4). */
  permanent?: true;
  filter?: ObjectFilter;
  /** "target spell or creature": what fits this filter will do as well, in the zone this one names (CR 115.1a, 115.2). */
  or?: ObjectFilter;
  /** With or: and what fits this one ("target spell, nonland permanent, or card in a graveyard"). */
  orToo?: ObjectFilter;
  players?: 'any' | 'opponent' | 'you';
  /** With the same owner as the spell itself (mutate, CR 702.140a). */
  sameOwner?: true;
  /** "Target opponent whose turn it is": only the active player (CR 102.1). */
  onTurn?: true;
  /** "Target player who was dealt combat damage by ~ this turn": by the source of the ability (CR 510.2). */
  hitBySelf?: true;
  /** "Another target player" after "whenever a player casts ...": not the player the event is about. */
  notOfEvent?: true;
  /** "Target player who lost life this turn", "target opponent who has more life than you do": only a player of whom this holds, written of 'thatPlayer' (CR 115.1). asAnnounced: "... as you activate this ability", so it is not asked again as it resolves. */
  who?: ConditionIR;
  asAnnounced?: true;
  min: number;
  max: number;
  /** "Up to X target creatures": the most is this amount as the targets are chosen (CR 601.2c, 603.3d; division.ts announcedReqs), and max only bounds it. */
  upTo?: Quantity;
  /** "that share a creature type" among these targets; with shareWithPrevious, "that shares a card type with it", the one before (CR 601.2c). 'owner': cards of the player targeted before ("target cards from their graveyard"). */
  share?: /** With shareWithPrevious: a card in the graveyard of who controls the permanent before it ("target artifact card in that player's graveyard"). */ 'yardOf' | 'creatureType' | 'cardType' | 'owner' | /** "Another target creature with the same controller" (CR 109.4). */ 'controller';
  shareWithPrevious?: true;
  /** With share 'controller' and shareWithPrevious: "target creature that player controls", after a target that is a player or a planeswalker: when it changes hands only this target is illegal (CR 601.2c, 608.2b). */
  theirs?: true;
  /** With share, filled in as the targets are asked for: the types each permanent has. */
  kinds?: Record<string, string[]>;
  /** With upTo, "X target creatures": exactly that many, not fewer (CR 601.2c). */
  exactly?: true;
  /** "target spell with a single target" (CR 115.7). */
  singleTargetSpell?: true;
  /** "target spell or ability with one or more targets". */
  withTargets?: true;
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
  /** "controlled by different players": at most one of each player's, and no more asked for than min and max say. */
  apartPlayers?: true;
  /** "With different names", "that each have a different mana value": no two of one name or value (CR 201.2a, 601.2c). */
  apartBy?: TotalStat | 'name' | /** "That share no creature types" (CR 205.3m). */ 'creatureType';
  /** "with total power 10 or less": what the targets have between them (CR 601.2c); values is filled in as they are asked for (division.ts). */
  atMost?: { stat: TotalStat; n: number; /** "With total mana value X or less": n is this amount as the targets are chosen (CR 107.3a), filled in with the values. */ by?: Quantity; values?: Record<string, number> };
  /** "with equal toughness": the same for every one of them; values as for atMost. 'graveyard': "from a single graveyard", all of one owner's (CR 404.2). */
  equal?: { stat: TotalStat | 'graveyard' | /** "Controlled by the same player". */ 'controller'; values?: Record<string, number> };
  /** "Target card from your graveyard chosen at random": the seeded generator chooses among the legal ones as a triggered ability is put on the stack (CR 603.3d). */
  byChance?: true;
  /** With onePer or apartPlayers, filled in as the targets are asked for: what each such player controls (division.ts). */
  groups?: string[][];
  /**
   * "Its controller chooses target permanent another player controls that shares a card type with
   * it": the controller of what the ability is about chooses, among what others control (CR 115.1, 601.2c).
   */
  ofItsController?: true;
  /**
   * "Target creature of their choice", "... of defending player's choice": that player chooses it as the triggered
   * ability is put on the stack (CR 601.2c, 603.3d). Whether it is legal is still judged for the ability's controller.
   */
  chosenBy?: 'thatPlayer' | 'defendingPlayer' | 'controllerOfIt' | /** "Target creature of an opponent's choice", in any spell or ability (aims.ts). */ 'anOpponent';
  /** With chosenBy 'anOpponent': "... they control", of the opponent who chooses. */
  ofPicker?: true;
  /**
   * "That player chooses target player who controls more creatures than they do and is their opponent": with chosenBy
   * 'thatPlayer', an opponent of the one who chooses, of whom this amount (said of "that player") is more, or less, than it
   * is of the one who chooses. Asked as the target is chosen and again as the ability resolves (CR 601.2c, 608.2b).
   */
  beside?: { of: Quantity; cmp: '>' | '<' };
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
  /** The loyalty a planeswalker token is created with (CR 306.5b): written on it, or the engine asks. */
  loyalty?: number;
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
  /** noManaCost: "except it has no mana cost" (CR 202.1b, 702.129a). embalmed: the token embalm makes (CR 702.128a), which a card may ask about. */
  except?: { mods: Modification[]; halve?: true; noManaCost?: true; embalmed?: true };
}

/** How long a one-shot effect's continuous part lasts (CR 611.2a); state.EffectDuration is the stored form. */
export type Duration = 'untilEOT' | /** "Until end of combat", "this combat": through this turn's end of combat step (CR 511.3). */ 'untilEndOfCombat' | 'untilYourNextTurn' | 'whileSource' | 'permanent'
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
  | 'whileYouControlSource'
  /** "For as long as ~ remains tapped", and with "you control ~ and" (CR 611.2b): it ends for good as the source untaps or leaves. */
  | 'whileSourceTapped' | 'whileYouControlSourceTapped'
  /** "Until this card is cast from exile" (CR 611.2a), of the card its cost exiled: for good if it never is (ContinuousEffect.untilCast). */
  | 'untilSelfCast'
  /** "For as long as it has a flood counter on it" (CR 611.2b): of each thing affected, over for good once it has none (ContinuousEffect.whileCounter). Only of the instructions WHILE_COUNTER names (effects/automatic.ts). */
  | `whileCounter:${string}`;

// ---------------------------------------------------------------------------------------------
// Small builders for IR supplied as data (Stage 1 cards, intrinsic abilities, tests)
// ---------------------------------------------------------------------------------------------

/** "Discard your hand": every card in it, which may be none and is a discard of the hand all the same (CR 118.5, 701.9a). */
export const wholeHand = (s: StepIR): boolean => s.op === 'discard' && !s.filter && !s.random && (s.all === true || (typeof s.n === 'object' && 'cards' in s.n && s.n.cards === 'hand' && s.n.of === s.who));

/** The span of an ability that was not read from text. */
export function dataSpan(text: string): Span {
  return { line: 0, from: 0, to: text.length, text };
}

/** A keyword ability given as data, fully understood. */
export function keywordAbility(kw: KeywordId, extra: { n?: number; x?: Quantity; cost?: CostIR; filter?: ObjectFilter; arg?: string; ownManaCost?: true; less?: AbilityOf<'activated'>['less']; limit?: 'oncePerTurn' } = {}): AbilityOf<'keyword'> {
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

/** The land types (CR 205.3i), in small letters. */
export const LAND_SUBTYPES: ReadonlySet<string> = new Set([
  'cave', 'desert', 'forest', 'gate', 'island', 'lair', 'locus', 'mine', 'mountain', 'plains', 'planet', 'power-plant', 'sphere', 'swamp', 'tower', 'town', "urza's",
]);
/** "Is every nonbasic land type" (CR 205.3i), as a type line writes them. */
export const NONBASIC_LAND_TYPES: readonly string[] = ['Cave', 'Desert', 'Gate', 'Lair', 'Locus', 'Mine', 'Planet', 'Power-Plant', 'Sphere', 'Tower', 'Town', "Urza's"];
/** The artifact types (CR 205.3g), as a type line writes them. */
export const ARTIFACT_SUBTYPES: readonly string[] = [
  'Attraction', 'Blood', 'Bobblehead', 'Book', 'Clue', 'Communicator', 'Contraption', 'Equipment', 'Food', 'Fortification', 'Gold', 'Heartwood', 'Incubator', 'Infinity', 'Junk', 'Lander', 'Map',
  'Mutagen', 'Powerstone', 'Spacecraft', 'Stone', 'Treasure', 'Vehicle', 'Vibranium',
];
const ENCHANTMENT_SUBTYPES: ReadonlySet<string> = new Set(['aura', 'background', 'cartouche', 'case', 'class', 'curse', 'role', 'room', 'rune', 'saga', 'shard', 'shrine']);
/**
 * The subtypes that are not creature types (CR 205.3g-k: artifact, enchantment, land and battle
 * types), lower case: what stays when only the creature types are replaced. A subtype a homemade
 * set invents for an artifact or a land is taken for a creature type.
 */
export const OTHER_SUBTYPES: ReadonlySet<string> = new Set([
  ...ARTIFACT_SUBTYPES.map((s) => s.toLowerCase()),
  ...ENCHANTMENT_SUBTYPES,
  ...LAND_SUBTYPES,
  'siege',
]);

/** Of an object that now has these card types only: a subtype that none of them can have is gone (CR 205.1a). Lower case. */
export const subtypeStays = (s: string, types: readonly string[]): boolean =>
  (LAND_SUBTYPES.has(s) ? types.includes('land') : ENCHANTMENT_SUBTYPES.has(s) ? types.includes('enchantment') : s === 'siege' ? types.includes('battle') : OTHER_SUBTYPES.has(s) ? types.includes('artifact') : types.includes('creature'));

/** The same instructions with every target slot moved up by n. */
export const shiftTargets = (steps: readonly StepIR[], n: number): StepIR[] => JSON.parse(JSON.stringify(steps, (_k, v: unknown) => {
  const r = v as { t?: unknown; c?: unknown; i?: unknown } | null;
  return r && typeof r === 'object' && (r.t === 'target' || r.c === 'targeted') && typeof r.i === 'number' ? { ...r, i: r.i + n } : v;
})) as StepIR[];
