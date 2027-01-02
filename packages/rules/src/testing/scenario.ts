// The test DSL of the rules engine: invented cards and ready-made game states.
//
// Tests never name the group's real cards (CLAUDE.md): they build their own with the helpers
// here, e.g. creature('Bear', '{1}{G}', 2, 2, { keywords: ['trample'] }), and place them
// straight into a GameState with scenario(), without playing a game to get there.
//
//   const sc = scenario({ players: 3, battlefield: [[creature('Bear', '{1}{G}', 2, 2)], [], []] });
//   const bear = sc.find('Bear');
//   expectInvariants(sc.state, sc.lib);
//
// Nothing here uses the engine modules: a scenario is built directly, so a unit test of one
// module does not depend on the others to set its stage.
import type { Color } from '@proxytable/shared';
import { clone } from '../clone.js';
import type { AbilityIR, KeywordId } from '../ir.js';
import { dataSpan, keywordAbility, tapForMana } from '../ir.js';
import type { CardDef, CardLibrary, WireCard } from '../library.js';
import type { DefInput } from '../library.js';
import { defKey, faceValues, getDef, makeDef, makeLibrary, printedName } from '../library.js';
import { newCardKey, newObjId, seedFrom, shuffle } from '../rng.js';
import type {
  CardKey, GameObject, GameState, ManaType, ObjId, PhysicalCard, RulesSettings, Seat, Step, Supertype, TokenDef, ZoneName,
} from '../state.js';
import { defaultSettings, invariants, makeObject, makeState, MAX_SEATS, objectsIn, stamp, task, zoneList } from '../state.js';

// ---------------------------------------------------------------------------------------------
// Invented cards
// ---------------------------------------------------------------------------------------------

/** A card for a test: its wire data, abilities given as data, and whether it is a commander. */
export interface CardSpec {
  card: WireCard;
  extra: AbilityIR[];
  /** The abilities of the second part of a card written in two (halves.ts). */
  extraBack?: AbilityIR[];
  commander: boolean;
  /** The other face of a transforming card (CR 712). */
  back?: CardSpec;
}

export interface CardOpts {
  /** Keyword abilities, as data: { keywords: ['flying', 'haste'] }. */
  keywords?: KeywordId[];
  /** Any other abilities, as IR. */
  abilities?: AbilityIR[];
  subtypes?: string[];
  supertypes?: Supertype[];
  /** Overrides the colors the mana cost gives. */
  colors?: Color[];
  /** Rules text for display; the engine does not read it in Stage 1. Defaults to the keywords. */
  text?: string;
}

const title = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

function spec(name: string, cost: string, types: string, opts: CardOpts, more: Partial<WireCard> = {}): CardSpec {
  const supertypes = (opts.supertypes ?? []).map(title);
  const left = [...supertypes, types].join(' ');
  const typeLine = opts.subtypes && opts.subtypes.length > 0 ? left + ' \u{2014} ' + opts.subtypes.join(' ') : left;
  const keywords = opts.keywords ?? [];
  return {
    card: {
      name,
      text: opts.text ?? keywords.join(', '),
      typeLine,
      mainType: types.split(' ').pop() ?? types,
      manaCost: cost,
      colors: opts.colors ?? [],
      colorIdentity: [],
      layout: 'normal',
      side: 'front',
      isToken: false,
      related: [],
      ...more,
    },
    extra: [...keywords.map((kw) => keywordAbility(kw)), ...(opts.abilities ?? [])],
    commander: false,
  };
}

/** What library.makeDef needs for a test card, both faces. */
export function defInput(owner: Seat | 'builtin', card: CardSpec): DefInput {
  return card.back ? { owner, card: card.card, extra: card.extra, back: card.back.card, extraBack: card.back.extra } : { owner, card: card.card, extra: card.extra, ...(card.extraBack ? { extraBack: card.extraBack } : {}) };
}

/** A creature: creature('Bear', '{1}{G}', 2, 2, { keywords: ['trample'], subtypes: ['Bear'] }). */
export function creature(name: string, cost: string, power: number, toughness: number, opts: CardOpts = {}): CardSpec {
  return spec(name, cost, 'Creature', opts, { pt: power + '/' + toughness });
}

/** A legendary creature marked as its owner's commander (CR 903.3). */
export function commander(name: string, cost: string, power: number, toughness: number, opts: CardOpts = {}): CardSpec {
  const supertypes: Supertype[] = [...new Set<Supertype>(['legendary', ...(opts.supertypes ?? [])])];
  return { ...creature(name, cost, power, toughness, { ...opts, supertypes }), commander: true };
}

/** Marks any card as a commander. */
export function asCommander(card: CardSpec): CardSpec {
  return { ...card, commander: true };
}

const BASIC_NAMES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
export type BasicLandType = (typeof BASIC_NAMES)[number];

/**
 * A basic land: basic('Forest'). It carries no ability as data: its mana ability is intrinsic
 * to the land type (CR 305.6) and comes from characteristics.chars().
 */
export function basic(type: BasicLandType, name: string = type): CardSpec {
  return spec(name, '', 'Land', { supertypes: ['basic'], subtypes: [type] });
}

/** A nonbasic land that taps for mana: land('Twin Peaks', ['R', 'G']) adds {R} or {G}; ['CC'] adds {C}{C}. */
export function land(name: string, produces: string[], opts: CardOpts = {}): CardSpec {
  const mana = produces.length > 0 ? [tapForMana(...produces)] : [];
  return spec(name, '', 'Land', { ...opts, abilities: [...mana, ...(opts.abilities ?? [])] });
}

/**
 * An instant. With no abilities it gets one unread "spell text", which is what Stage 1 expects:
 * it resolves by hand.
 */
export function instant(name: string, cost: string, opts: CardOpts = {}): CardSpec {
  return spec(name, cost, 'Instant', withSpellText(name, opts));
}
export function sorcery(name: string, cost: string, opts: CardOpts = {}): CardSpec {
  return spec(name, cost, 'Sorcery', withSpellText(name, opts));
}
export function artifact(name: string, cost: string, opts: CardOpts = {}): CardSpec {
  return spec(name, cost, 'Artifact', opts);
}
export function enchantment(name: string, cost: string, opts: CardOpts = {}): CardSpec {
  return spec(name, cost, 'Enchantment', opts);
}
export function planeswalker(name: string, cost: string, loyalty: number, opts: CardOpts = {}): CardSpec {
  return spec(name, cost, 'Planeswalker', { supertypes: ['legendary'], ...opts }, { loyalty: String(loyalty) });
}

function withSpellText(name: string, opts: CardOpts): CardOpts {
  if (opts.abilities || opts.keywords) return opts;
  const text = opts.text ?? name + ' does something.';
  return { ...opts, text, abilities: [{ kind: 'unread', text, conf: 'none', span: dataSpan(text) }] };
}

/** A token to place on a battlefield or to hand to zones.createToken (through tokenDefOf). */
export function token(name: string, power: number, toughness: number, opts: CardOpts = {}): CardSpec {
  return spec(name, '', 'Creature', { subtypes: [name], ...opts }, { pt: power + '/' + toughness, isToken: true });
}

/** The TokenDef of a token spec, as an effect would define it (CR 111.4). */
export function tokenDefOf(card: CardSpec, owner: Seat | 'builtin' = 'builtin'): TokenDef {
  const def = makeDef(defInput(owner, card));
  return { values: clone(faceValues(def.faces[0] as CardDef['faces'][number])), def: null };
}

// ---------------------------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------------------------

/** A card with battlefield state: placed(bear, { tapped: true, counters: { '+1/+1': 2 } }). */
export interface Placed {
  spec: CardSpec;
  tapped?: boolean;
  counters?: Record<string, number>;
  damage?: number;
  /** Summoning sick: it came under control this turn (CR 302.6). Default: not sick. */
  sick?: boolean;
  /** Controlled by another seat than its owner. */
  controller?: Seat;
  /** Attached to the battlefield object with this name, which must be unique (any seat's). */
  attachedTo?: string;
}
export type Placement = CardSpec | Placed;

export function placed(card: CardSpec, state: Omit<Placed, 'spec'>): Placed {
  return { spec: card, ...state };
}

export interface ScenarioOptions {
  /** 2 to MAX_SEATS; default 2. */
  players?: number;
  /** Seeds the state's generator; default 1. The same options give the same state, ids included. */
  seed?: number;
  /**
   * Whole decks, one list per seat: a start-of-game state. Commanders (commander(...) or
   * asCommander) go to the command zone, the rest to the library, shuffled; each player draws
   * an opening hand; stage is 'mulligan' with the first mulligan task queued and nobody has
   * priority. Use shuffle: false and draw: 0 to keep the listed order (first listed on top).
   */
  decks?: CardSpec[][];
  shuffle?: boolean;
  draw?: number;
  /** Cards put straight into zones, one list per seat (the owner). A mid-game state unless decks is given. */
  battlefield?: Placement[][];
  hands?: CardSpec[][];
  /** First listed is the top card. */
  libraries?: CardSpec[][];
  /** Last listed is the top card. */
  graveyards?: CardSpec[][];
  exile?: CardSpec[][];
  command?: CardSpec[][];
  /** Mana in each pool, as letters: ['GG', '', 'RC']. */
  pools?: string[];
  life?: number[];
  /** Mid-game default: turn 1 + players of seat 0, first main phase, seat 0 has priority. */
  turn?: { number?: number; active?: Seat; step?: Step; priority?: Seat | null };
  settings?: Partial<RulesSettings>;
}

export interface Where { zone?: ZoneName; owner?: Seat; controller?: Seat }

export interface Scenario {
  /** The current state. Reassign it after each apply: sc.state = result.state. */
  state: GameState;
  lib: CardLibrary;
  /** The one object with this printed name (optionally narrowed) in sc.state; throws on none or several. */
  find(name: string, where?: Where): GameObject;
  /** Every object with this printed name, in zone order. */
  all(name: string, where?: Where): GameObject[];
  /** find(...).id */
  id(name: string, where?: Where): ObjId;
  /** The physical card with this name owned by a seat; throws on none or several. */
  card(name: string, owner?: Seat): PhysicalCard;
}

/** Every object whose printed name is name, in zone order (libraries, hands, graveyards by seat, then shared zones). */
export function findAll(state: GameState, lib: CardLibrary, name: string, where: Where = {}): GameObject[] {
  const zones: ZoneName[] = where.zone ? [where.zone] : ['library', 'hand', 'graveyard', 'battlefield', 'stack', 'exile', 'command', 'phased'];
  return zones.flatMap((zone) => objectsIn(state, zone)).filter((obj) =>
    printedName(state, lib, obj) === name
    && (where.owner === undefined || obj.owner === where.owner)
    && (where.controller === undefined || obj.controller === where.controller));
}

/** The one object with that printed name; throws when there is none or more than one. */
export function find(state: GameState, lib: CardLibrary, name: string, where: Where = {}): GameObject {
  const found = findAll(state, lib, name, where);
  if (found.length !== 1) throw new Error('expected one object named "' + name + '", found ' + found.length);
  return found[0] as GameObject;
}

/** Throws, listing every problem, unless invariants(state, lib) is empty. Call it after every step of a test. */
export function expectInvariants(state: GameState, lib?: CardLibrary): void {
  const bad = invariants(state, lib);
  if (bad.length > 0) throw new Error('state invariants broken:\n  ' + bad.join('\n  '));
}

/** The library for a set of cards per seat, without building a state. */
export function libraryOf(cardsBySeat: readonly (readonly CardSpec[])[]): CardLibrary {
  return makeLibrary(cardsBySeat.flatMap((cards, seat) => cards.map((c) => makeDef(defInput(seat, c)))));
}

const isPlaced = (p: Placement): p is Placed => 'spec' in p;

/**
 * Builds a valid GameState and its CardLibrary directly from lists of invented cards. See
 * ScenarioOptions. The result always passes invariants().
 */
export function scenario(opts: ScenarioOptions = {}): Scenario {
  const seats = opts.players ?? 2;
  if (!Number.isInteger(seats) || seats < 2 || seats > MAX_SEATS) throw new Error('scenario: players must be 2 to ' + MAX_SEATS);
  const settings = { ...defaultSettings(seats), ...opts.settings };
  const state = makeState(seats, seedFrom([opts.seed ?? 1]), settings);
  const starting = opts.decks !== undefined;
  const turnNumber = starting ? 0 : opts.turn?.number ?? seats + 1;

  const perSeat = <T>(lists: T[][] | undefined, what: string): T[][] => {
    if (lists && lists.length > seats) throw new Error('scenario: ' + what + ' has more lists than players');
    return Array.from({ length: seats }, (_, seat) => lists?.[seat] ?? []);
  };

  // The library: one def per seat and name.
  const defs: CardDef[] = [];
  const seen = new Set<string>();
  const defFor = (owner: Seat, card: CardSpec): string => {
    const key = defKey(owner, card.card.name);
    if (!seen.has(key)) {
      seen.add(key);
      defs.push(makeDef(defInput(owner, card)));
    }
    return key;
  };

  const attach: { id: ObjId; to: string }[] = [];
  const put = (owner: Seat, zone: ZoneName, placement: Placement): GameObject => {
    const p: Placed = isPlaced(placement) ? placement : { spec: placement };
    const def = defFor(owner, p.spec);
    const id = newObjId(state);
    let card: CardKey | null = null;
    let tokenDef: TokenDef | null = null;
    if (p.spec.card.isToken) {
      if (zone !== 'battlefield') throw new Error('scenario: the token ' + p.spec.card.name + ' can only be on the battlefield');
      tokenDef = { ...tokenDefOf(p.spec, owner), def };
    } else {
      card = newCardKey(state);
      state.cards[card] = { key: card, owner, def, commander: p.spec.commander, castsFromCommand: 0, obj: id };
    }
    const onBattlefield = zone === 'battlefield';
    const obj = makeObject({
      id, kind: tokenDef ? 'token' : 'card', owner, zone, card, tokenDef, timestamp: stamp(state),
      controller: onBattlefield ? p.controller ?? owner : owner,
      controlSinceTurn: onBattlefield && p.sick ? turnNumber : -1,
    });
    if (onBattlefield) {
      obj.status.tapped = p.tapped ?? false;
      obj.damage = p.damage ?? 0;
      obj.counters = { ...(p.counters ?? {}) };
      if (p.attachedTo !== undefined) attach.push({ id, to: p.attachedTo });
    } else if (p.tapped || p.damage || p.counters || p.attachedTo !== undefined || p.controller !== undefined) {
      throw new Error('scenario: ' + p.spec.card.name + ' has battlefield state but is placed in ' + zone);
    }
    if (zone === 'command' && p.spec.commander) obj.revealedTo = 'all';
    state.objects[id] = obj;
    zoneList(state, zone, owner).push(id);
    return obj;
  };

  for (let seat = 0; seat < seats; seat++) {
    const deck = perSeat(opts.decks, 'decks')[seat] as CardSpec[];
    for (const card of deck.filter((c) => c.commander)) put(seat, 'command', card);
    // First listed on top: the top of a library is its last element.
    for (const card of [...deck.filter((c) => !c.commander)].reverse()) put(seat, 'library', card);
    for (const card of [...(perSeat(opts.libraries, 'libraries')[seat] as CardSpec[])].reverse()) put(seat, 'library', card);
    for (const card of perSeat(opts.hands, 'hands')[seat] as CardSpec[]) put(seat, 'hand', card);
    for (const card of perSeat(opts.graveyards, 'graveyards')[seat] as CardSpec[]) put(seat, 'graveyard', card);
    for (const card of perSeat(opts.exile, 'exile')[seat] as CardSpec[]) put(seat, 'exile', card);
    for (const card of perSeat(opts.command, 'command')[seat] as CardSpec[]) put(seat, 'command', card);
    for (const card of perSeat(opts.battlefield, 'battlefield')[seat] as Placement[]) put(seat, 'battlefield', card);
  }

  const lib = makeLibrary(defs);

  for (const { id, to } of attach) {
    const host = find(state, lib, to, { zone: 'battlefield' });
    (state.objects[id] as GameObject).attachedTo = { obj: host.id };
  }

  if (starting) {
    for (let seat = 0; seat < seats; seat++) {
      const library = zoneList(state, 'library', seat);
      if (opts.shuffle ?? true) shuffle(state, library);
      const n = Math.min(opts.draw ?? settings.startingHandSize, library.length);
      for (let i = 0; i < n; i++) {
        const id = library.pop() as ObjId;
        (state.objects[id] as GameObject).zone = 'hand';
        zoneList(state, 'hand', seat).push(id);
      }
    }
    state.agenda.push(task({ k: 'mulligan', round: 0, phase: 'declare' }));
  } else {
    const active = opts.turn?.active ?? 0;
    state.stage = 'playing';
    state.turn.number = turnNumber;
    state.turn.active = active;
    state.turn.step = opts.turn?.step ?? 'main1';
    state.turn.priority = opts.turn?.priority === undefined ? active : opts.turn.priority;
    state.turn.tbaDone = true;
    for (const p of state.players) {
      p.kept = true;
      // The most recent turn each seat took, counting back from the active player's.
      p.lastTurn = Math.max(0, turnNumber - ((active - p.seat + seats) % seats));
    }
  }

  opts.life?.forEach((life, seat) => {
    const p = state.players[seat];
    if (p) p.life = life;
  });
  opts.pools?.forEach((letters, seat) => {
    const p = state.players[seat];
    if (!p) return;
    for (const ch of letters.toUpperCase()) {
      if (!'WUBRGC'.includes(ch)) throw new Error('scenario: "' + ch + '" is not a type of mana');
      p.pool.push({ type: ch as ManaType, snow: false, source: null, restriction: null });
    }
  });

  const sc: Scenario = {
    state,
    lib,
    find: (name, where) => find(sc.state, sc.lib, name, where),
    all: (name, where) => findAll(sc.state, sc.lib, name, where),
    id: (name, where) => find(sc.state, sc.lib, name, where).id,
    card: (name, owner) => {
      const cards = Object.values(sc.state.cards).filter((c) => getDef(sc.lib, c.def).name === name && (owner === undefined || c.owner === owner));
      if (cards.length !== 1) throw new Error('expected one card named "' + name + '", found ' + cards.length);
      return cards[0] as PhysicalCard;
    },
  };
  expectInvariants(state, lib);
  return sc;
}
