// Commander rules (CR 903, 702.124): setting the table, commander tax, color identity, deck checks.
//
// Stage 1 item E. The zone-change replacement (CR 903.9b) is in zones.ts, the graveyard and
// exile return (CR 903.9a, 704.6d) and the 21-damage loss (CR 704.6c) in sba.ts, commander
// damage itself in combat.ts.
import type { Card, Color } from '@proxytable/shared';
import { colorIdentityOf } from '@proxytable/shared';
import type { CommanderModule, DeckSetup, GameSetup } from './contracts.js';
import type { AbilityIR } from './ir.js';
import { BASIC_LAND_MANA } from './ir.js';
import type { CardDef, CardLibrary, DefKey, FaceDef } from './library.js';
import { findDef, getDef } from './library.js';
import { newCardKey, newObjId, nextInt } from './rng.js';
import type { GameState, ObjId, PhysicalCard, Seat, ZoneName } from './state.js';
import { apnapOrder, makeObject, stamp, zoneList } from './state.js';
import * as zones from './zones.js';

const COLOR_ORDER: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

// ---------------------------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------------------------

/**
 * Creates one physical card and its object in a zone. Placing a card that did not exist yet is
 * not a zone change, so it does not go through zones.moveObject (and emits nothing).
 */
export function createCard(state: GameState, lib: CardLibrary, owner: Seat, def: DefKey, zone: ZoneName, commander: boolean): ObjId {
  getDef(lib, def);
  const key = newCardKey(state);
  const id = newObjId(state);
  state.cards[key] = { key, owner, def, commander, castsFromCommand: 0, obj: id };
  const obj = makeObject({ id, kind: 'card', owner, zone, card: key, timestamp: stamp(state) });
  // CR 903.6: face up in the command zone, for everyone to see.
  if (zone === 'command') obj.revealedTo = 'all';
  state.objects[id] = obj;
  zoneList(state, zone, owner).push(id);
  return id;
}

/** CR 103.1-103.4, 903.6, 903.7; see CommanderModule in contracts.ts. */
export const setup: CommanderModule['setup'] = (state: GameState, lib: CardLibrary, game: GameSetup) => {
  if (game.decks.length !== state.seats) throw new Error('commander.setup: ' + game.decks.length + ' decks for ' + state.seats + ' seats');
  const start = game.startingPlayer;
  if (start !== null && (!Number.isInteger(start) || start < 0 || start >= state.seats)) {
    throw new Error('commander.setup: starting player ' + start + ' is not a seat');
  }
  game.decks.forEach((deck, seat) => {
    // CR 903.6, 702.124b: the commanders start in the command zone; the rest is the library.
    for (const def of deck.commanders) createCard(state, lib, seat, def, 'command', true);
    for (const def of deck.cards) createCard(state, lib, seat, def, 'library', false);
  });
  // CR 103.1: the starting player is chosen at random when the table did not choose.
  const first = start ?? nextInt(state, state.seats);
  state.turn.startingPlayer = first;
  state.turn.active = first;
  state.turn.priority = null;
  // CR 103.3, 903.6: every library is shuffled.
  for (let seat = 0; seat < state.seats; seat++) zones.shuffleLibrary(state, lib, seat);
  // CR 103.4, 903.7: life totals (40 in Commander) and the opening hands.
  for (const p of state.players) p.life = state.settings.startingLife;
  // A commander's color is chosen as it is put into the command zone, before any hand is seen (CR 103.2c, 903.4b): then opening.ts asks, and deals them.
  if (!colorsToChoose(state, lib)) dealHands(state, lib);
};

/** The opening hands, from the starting player on (CR 103.5). */
export function dealHands(state: GameState, lib: CardLibrary): void {
  for (const seat of apnapOrder(state, state.turn.startingPlayer)) zones.draw(state, lib, seat, state.settings.startingHandSize);
}

/** Whether this is a commander whose color its owner chooses before the game begins and has not chosen yet (CR 903.4b). */
export function choosesColor(lib: CardLibrary, card: PhysicalCard): boolean {
  return card.commander && card.color === undefined && (findDef(lib, card.def)?.faces[0]?.abilities ?? []).some(saysChosenColor);
}
export const colorsToChoose = (state: GameState, lib: CardLibrary): boolean => Object.values(state.cards).some((c) => choosesColor(lib, c));
export const saysChosenColor = (a: AbilityIR): boolean => a.kind === 'static' && a.mods.some((m) => 'rule' in m && m.rule.k === 'commanderColor');

/** The color identity of a player's commanders in this game (CR 903.4): also the color chosen for one before it began (CR 903.4b). */
export function identityInGame(state: GameState, lib: CardLibrary, seat: Seat): Color[] {
  const mine = Object.values(state.cards).filter((c) => c.commander && c.owner === seat);
  const found = new Set<Color>([...identity(lib, mine.map((c) => c.def)), ...mine.flatMap((c) => (c.color === undefined ? [] : [c.color]))]);
  return COLOR_ORDER.filter((c) => found.has(c));
}

// ---------------------------------------------------------------------------------------------
// Tax and identity
// ---------------------------------------------------------------------------------------------

/** CR 903.8, 702.124d: {2} for each earlier cast of this very card from the command zone. */
export const tax: CommanderModule['tax'] = (state, card) => {
  const c = Object.hasOwn(state.cards, card) ? state.cards[card] : undefined;
  return c && c.commander ? 2 * c.castsFromCommand : 0;
};

/**
 * The color identity of one card (CR 903.4): the def's identity (database field, colors and
 * cost symbols of both faces, CR 903.4d) plus mana symbols in the rules text of each face,
 * reminder text left out (CR 903.4c), read by the shared colorIdentityOf.
 */
export function cardIdentity(def: CardDef): Color[] {
  const found = new Set<Color>(def.colorIdentity);
  for (const face of def.faces) {
    // colorIdentityOf reads only these four fields of a Card.
    const reading: Pick<Card, 'colorIdentity' | 'colors' | 'manaCost' | 'text'> = { colorIdentity: [], colors: face.colors, manaCost: '', text: face.text };
    for (const c of colorIdentityOf(reading as Card)) found.add(c);
  }
  return COLOR_ORDER.filter((c) => found.has(c));
}

/** CR 903.4, 702.124c: the commanders' identities together. Unknown defs add nothing. */
export const identity: CommanderModule['identity'] = (lib, commanders) => {
  const found = new Set<Color>();
  for (const key of commanders) {
    const def = findDef(lib, key);
    if (def) for (const c of cardIdentity(def)) found.add(c);
  }
  return COLOR_ORDER.filter((c) => found.has(c));
};

// ---------------------------------------------------------------------------------------------
// Deck checks (warnings only)
// ---------------------------------------------------------------------------------------------

const allAbilities = (def: CardDef): AbilityIR[] => def.faces.flatMap((f) => f.abilities);
const allText = (def: CardDef): string => def.faces.map((f) => f.text).join('\n').replace(/\([^()]*\)/g, ' ');
const front = (def: CardDef): FaceDef => def.faces[0] as FaceDef;

function hasDeckRule(def: CardDef, rule: 'partner' | 'partnerWith' | 'anyNumber' | 'canBeCommander'): boolean {
  return allAbilities(def).some((a) => a.kind === 'deckRule' && a.rule === rule && (rule !== 'anyNumber' || a.arg === undefined));
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** How many copies of a card a deck may hold (CR 903.5b): Infinity for basic lands and "any number". */
function copiesAllowed(def: CardDef): number {
  const f = front(def);
  if (f.supertypes.includes('basic') && f.types.includes('land')) return Infinity;
  if (hasDeckRule(def, 'anyNumber') || /a deck can have any number of cards named/i.test(allText(def))) return Infinity;
  const upTo = /a deck can have up to (\w+) cards named/i.exec(allText(def));
  if (upTo) {
    const word = (upTo[1] ?? '').toLowerCase();
    const n = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS.indexOf(word);
    if (n > 0) return n;
  }
  return 1;
}

/** CR 903.3, 903.3a: legendary creature, Vehicle or Spacecraft with power and toughness, or "can be your commander". */
function canBeCommander(def: CardDef): boolean {
  if (hasDeckRule(def, 'canBeCommander') || /can be your commander/i.test(allText(def))) return true;
  const f = front(def);
  if (!f.supertypes.includes('legendary')) return false;
  if (f.types.includes('creature')) return true;
  const sub = (s: string): boolean => f.subtypes.some((x) => x.toLowerCase() === s);
  return sub('vehicle') || (sub('spacecraft') && f.power !== null && f.toughness !== null);
}

/** The partner abilities a card has (CR 702.124a), as comparable strings. */
function partnerAbilities(def: CardDef): string[] {
  const out = new Set<string>();
  for (const a of allAbilities(def)) {
    if (a.kind === 'keyword' && a.kw === 'partner') out.add('partner');
    if (a.kind === 'keyword' && a.kw === 'partnerWith' && a.arg) out.add('with:' + a.arg.trim().toLowerCase());
    if (a.kind === 'deckRule' && a.rule === 'partner') out.add(a.arg ? 'partner-' + a.arg.trim().toLowerCase() : 'partner');
    if (a.kind === 'deckRule' && a.rule === 'partnerWith' && a.arg) out.add('with:' + a.arg.trim().toLowerCase());
    if (a.kind === 'deckRule' && a.rule === 'chooseBackground') out.add('background');
    if (a.kind === 'deckRule' && a.rule === 'doctorsCompanion') out.add('companion');
  }
  // Stage 1 reads no text, but these keywords are plain enough to see on their own lines.
  for (const line of allText(def).split('\n')) {
    const l = line.trim();
    const withName = /^partner with (.+?)\s*$/i.exec(l);
    const variant = /^partner\s*[—-]\s*(.+?)\s*$/i.exec(l);
    if (withName) out.add('with:' + (withName[1] ?? '').toLowerCase());
    else if (variant) out.add('partner-' + (variant[1] ?? '').toLowerCase());
    else if (/^partner$/i.test(l)) out.add('partner');
    if (/^choose a background$/i.test(l)) out.add('background');
    if (/^doctor['’]s companion$/i.test(l)) out.add('companion');
  }
  return [...out];
}

function isBackground(def: CardDef): boolean {
  const f = front(def);
  return f.supertypes.includes('legendary') && f.types.includes('enchantment') && f.subtypes.some((s) => s.toLowerCase() === 'background');
}

/** CR 702.124m: a legendary Time Lord Doctor creature with no other creature types. */
function isDoctor(def: CardDef): boolean {
  const f = front(def);
  const types = f.subtypes.map((s) => s.toLowerCase());
  return f.supertypes.includes('legendary') && f.types.includes('creature')
    && types.length === 2 && types.includes('time lord') && types.includes('doctor');
}

/** CR 702.124f-m: whether two cards may be commanders together; different partner abilities do not mix. */
function partnersOk(a: CardDef, b: CardDef): boolean {
  const pa = partnerAbilities(a);
  const pb = partnerAbilities(b);
  if (pa.includes('partner') && pb.includes('partner')) return true;
  if (pa.some((p) => p.startsWith('partner-') && pb.includes(p))) return true;
  if (pa.includes('with:' + b.name.toLowerCase()) && pb.includes('with:' + a.name.toLowerCase())) return true;
  if ((pa.includes('background') && isBackground(b)) || (pb.includes('background') && isBackground(a))) return true;
  if ((pa.includes('companion') && isDoctor(b)) || (pb.includes('companion') && isDoctor(a))) return true;
  return false;
}

/** Whether a commander's own rule lets a card be in the deck whatever its color identity (CR 903.5c). */
function letIn(commanders: readonly CardDef[], def: CardDef): boolean {
  const f = front(def);
  const has = (w: string): boolean => [...f.types, ...f.subtypes].some((t) => t.toLowerCase() === w);
  return commanders.some((c) => allAbilities(c).some((a) => {
    if (a.kind !== 'deckRule' || a.rule !== 'otherColors' || a.arg === undefined) return false;
    const said = a.arg.toLowerCase();
    if (said === 'any land cards') return has('land');
    if (f.supertypes.includes('basic') && has('land')) return true;
    const big = /^creature cards with mana value (\d+) or greater/.exec(said);
    if (big) return has('creature') && f.manaValue >= Number(big[1]);
    return (said.split(' cards of any')[0] as string).split(' and ').some((kind) => kind.split(' ').every(has));
  }));
}

/** CR 903.5a-d, 903.3, 702.124; see CommanderModule in contracts.ts. One warning per problem. */
export const checkDeck: CommanderModule['checkDeck'] = (lib, deck: DeckSetup) => {
  const warnings: string[] = [];
  const unknown = [...deck.commanders, ...deck.cards].filter((k) => !findDef(lib, k));
  for (const key of new Set(unknown)) warnings.push('The card ' + key + ' is not in the card library.');

  // CR 903.5a, 702.124b.
  const total = deck.commanders.length + deck.cards.length;
  if (total !== 100) warnings.push('The deck has ' + total + ' cards; a Commander deck has exactly 100, commanders included.');

  // CR 903.3, 702.124.
  const commanders = deck.commanders.flatMap((k) => findDef(lib, k) ?? []);
  if (deck.commanders.length === 0) warnings.push('The deck has no commander.');
  if (deck.commanders.length > 2) warnings.push('The deck has ' + deck.commanders.length + ' commanders; at most two partners are allowed.');
  for (const def of commanders) {
    const backgroundOk = isBackground(def) && commanders.some((o) => o !== def && partnerAbilities(o).includes('background'));
    if (!canBeCommander(def) && !backgroundOk) warnings.push(def.name + ' cannot be a commander: it is not a legendary creature and does not say it can be one.');
  }
  const [a, b] = commanders;
  if (commanders.length === 2 && a && b && !partnersOk(a, b)) {
    warnings.push(a.name + ' and ' + b.name + ' cannot be commanders together: they do not share a partner ability.');
  }

  // CR 903.5b: singleton, except basic lands and cards that allow more.
  const counts = new Map<string, { def: CardDef; n: number }>();
  for (const key of [...deck.commanders, ...deck.cards]) {
    const def = findDef(lib, key);
    if (!def) continue;
    const name = def.name.toLowerCase();
    const entry = counts.get(name) ?? { def, n: 0 };
    entry.n += 1;
    counts.set(name, entry);
  }
  for (const { def, n } of counts.values()) {
    const allowed = copiesAllowed(def);
    if (n > allowed) warnings.push('The deck has ' + n + ' copies of ' + def.name + '; ' + (allowed === 1 ? 'only one is' : 'at most ' + allowed + ' are') + ' allowed.');
  }

  // CR 903.5c-d: every card within the commanders' identity, basic land types included.
  if (commanders.length > 0) {
    const allowed = new Set<Color>(identity(lib, deck.commanders));
    const outside = new Set<string>();
    for (const key of deck.cards) {
      const def = findDef(lib, key);
      if (!def || outside.has(def.name)) continue;
      const landColors = def.faces.flatMap((f) => f.subtypes.flatMap((s) => {
        const c = BASIC_LAND_MANA[s];
        return c ? [c] : [];
      }));
      if ([...cardIdentity(def), ...landColors].some((c) => !allowed.has(c)) && !letIn(commanders, def)) outside.add(def.name);
    }
    for (const name of outside) warnings.push(name + ' is outside the color identity of the commander' + (commanders.length > 1 ? 's.' : '.'));
  }
  return warnings;
};

/** The number of colors in the colour identity of a player's commanders together (CR 903.4). */
export function commanderColors(state: GameState, lib: CardLibrary, you: Seat): number {
  return identityInGame(state, lib, you).length;
}
