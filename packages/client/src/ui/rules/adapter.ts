// The view adapter: a rules room's SeatView (what the engine lets this seat see) turned into the
// manual table's PlayerView, so the same areas, piles, hand, zoom and viewers draw a rules game.
// Pure. The room's own `state` message brings the names, connections, settings and the log; the
// SeatView brings everything about the game. Rules-only details (P/T, damage, the stack, prompts)
// are read straight from the SeatView by the rules features.
import type { Card, Look, Print } from '@proxytable/shared';
import type { CardRef, CardView, Phase, PlayerSummary, PlayerView } from '@proxytable/shared';
import { parsePT, parseTypeLine } from './basics.js';
import type { ObjectRulesView, ObjectView, SeatView, Step, TokenPrint } from '@proxytable/rules';
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';

/** The manual table's phase for each step (CR 500.1): the turn bar and sounds read phases. */
export const STEP_PHASE: Readonly<Record<Step, Phase>> = {
  untap: 'Untap',
  upkeep: 'Upkeep',
  draw: 'Draw',
  main1: 'Main1',
  beginCombat: 'Combat',
  declareAttackers: 'Combat',
  declareBlockers: 'Combat',
  firstStrikeDamage: 'Combat',
  combatDamage: 'Combat',
  endCombat: 'Combat',
  main2: 'Main2',
  end: 'End',
  cleanup: 'End',
};

/** Which printing to show for a card name: the player's own deck knows set and number, others only the name. */
export type RefBook = (name: string, owner: number) => CardRef;

export const nameOnly: RefBook = (name) => ({ name, set: '', num: '' });

/** A RefBook from the viewer's own deck (its printings) for its own cards, by name for everyone else's. */
export function deckRefs(seat: number | null, refs: readonly CardRef[]): RefBook {
  const mine = new Map(refs.map((r) => [r.name.trim().toLowerCase(), r]));
  return (name, owner) => (owner === seat ? mine.get(name.trim().toLowerCase()) : undefined) ?? nameOnly(name, owner);
}

export interface AdaptOptions {
  /** A watcher's chosen side; default the viewer's own, or the first seat. */
  seat?: number;
  refs?: RefBook;
  /** The name of the viewer's own card-database entry for a token, when it has one (tokenEntries). */
  tokenEntry?: (obj: ObjectView) => string | null;
  /** Commander tax in mana by commander card key, when known (the view does not carry it). */
  tax?: ReadonlyMap<string, number>;
  /** The seat each commander card key belongs to, remembered across views (CR 903.10a damage). */
  commanderSeats?: ReadonlyMap<string, number>;
  /** What cards wear, by object id (the server sends it beside the view). */
  looks?: Record<string, Look> | undefined;
  /** The printing each card's owner plays, by object id (the server sends it beside the view). */
  prints?: Record<string, Print> | undefined;
  /** Whether the viewer's own database has that printing of the card; one it does not have is not used (imageResolver.ts knowsPrinting). */
  knows?: (name: string, print: Print) => boolean;
  /** The ref of a card's other face, for a printing of its front (viewModel.ts flipRef). */
  otherFace?: (front: CardRef, name: string) => CardRef;
}

/** The ref to show an object by: its owner's own printing when the server says which, for the card it is. */
function refOf(obj: ObjectView, name: string, opts: AdaptOptions): CardRef {
  const told = (obj.kind === 'token' ? obj.def !== undefined : obj.def?.name === name) ? opts.prints?.[obj.id] : undefined;
  const print = told && opts.knows?.(name, told) !== false ? told : undefined;
  const own = { name, set: print?.set ?? '', num: print?.num ?? '' };
  if (!print) return (opts.refs ?? nameOnly)(name, obj.owner);
  return obj.def?.face === 'back' ? (opts.otherFace?.(own, name) ?? nameOnly(name, obj.owner)) : own;
}

/**
 * Whether a permanent is, for now, a copy of something else (CR 707.2): the engine says so
 * (`rules.copy`), or, from a server that does not say it yet, its name as the game counts it is not
 * the name of the card it is. Only a face-up permanent the viewer may know.
 */
export function isCopy(obj: ObjectView): boolean {
  const r = obj.rules;
  if (!obj.def || !r || obj.zone !== 'battlefield' || obj.faceDown) return false;
  // (A card written in two parts goes by its whole name in `def`, by one of them or both in the game.)
  return r.copy === true || (r.name !== '' && r.name !== obj.def.name && !obj.def.name.split(' // ').includes(r.name));
}

/** The name the table shows an object under: what it is a copy of while it is one, else its own. null: hidden. */
export function shownName(obj: ObjectView): string | null {
  if (!obj.def) return null;
  return isCopy(obj) && obj.rules!.name !== '' ? obj.rules!.name : obj.def.name;
}

/**
 * For a copy, the name of the card or token it is by itself, when that is another name than the one
 * shown: `def` names it for a permanent that became a copy; for a card that entered as a copy `def`
 * names what it copies already, and the reading under its key is its own card's. null otherwise.
 */
export function ownName(obj: ObjectView, readings?: Readonly<Record<string, { name: string }>>): string | null {
  if (!isCopy(obj) || !obj.def) return null;
  const shown = shownName(obj);
  if (obj.def.name !== shown) return obj.def.name;
  const read = readings?.[obj.def.key]?.name;
  return read !== undefined && read !== shown ? read : null;
}

/**
 * A token that became a copy, as tokenEntries is to look for it: under the name it is shown by, made
 * as what the engine reads on it now. What it was made as, and the entry the room names for that,
 * describe what it was before.
 */
function asCopied(obj: ObjectView): ObjectView {
  const r = obj.rules;
  const name = shownName(obj);
  if (!obj.def || !r || name === null) return obj;
  const made: TokenPrint = {
    supertypes: [...r.supertypes], types: [...r.types], subtypes: [...r.subtypes], colors: [...r.colors],
    pt: r.basePt ? r.basePt[0] + '/' + r.basePt[1] : null,
    text: r.abilities.map((a) => a.text),
  };
  return { ...obj, def: { key: obj.def.key, name, face: obj.def.face, made } };
}

/** The manual table's card for an engine object. A card the viewer may not know is face down with no ref. */
export function cardOf(obj: ObjectView, opts: AdaptOptions = {}): CardView {
  const counters = { ...obj.counters };
  if (obj.zone === 'command' && obj.card !== null) {
    const tax = opts.tax?.get(obj.card) ?? 0;
    if (tax > 0) counters.tax = tax;
  }
  // A token is shown as the card-database entry it is, when the viewer's database has one: that
  // entry's picture, instead of a face drawn from what the engine reads.
  // One that became a copy of something else is not its own entry any more: it is the entry of
  // what it is now, when there is one.
  const entry = obj.def && obj.kind === 'token' ? (opts.tokenEntry?.(isCopy(obj) ? asCopied(obj) : obj) ?? null) : null;
  // A copy is shown as the card it copies (CR 707.2): that card's picture when the viewer has it,
  // else its name on the face drawn for a card without a picture. Pictures never leave a player's
  // machine, so only the name is used here.
  const name = shownName(obj);
  return {
    iid: obj.id,
    ref: name !== null ? refOf(obj, entry ?? name, opts) : null,
    owner: obj.owner,
    tapped: obj.tapped,
    faceDown: obj.faceDown || obj.def === null,
    counters,
    token: obj.kind === 'token' || obj.rules?.token === true,
    commander: obj.rules?.commander === true,
    ...(opts.looks?.[obj.id] ? { look: opts.looks[obj.id]! } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Which entry of the viewer's own card database a token is
// ---------------------------------------------------------------------------------------------

/** "Beast Token ", "Beast (Token)" and "Beast" are all the token "beast" (the rules engine's tokenBaseName). */
const baseName = (name: string): string => name.trim().replace(/\s+/g, ' ').replace(/ token$/i, '').replace(/ \(token\)$/i, '').toLowerCase();

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const x = [...new Set(a.map((s) => s.toLowerCase()))].sort();
  const y = [...new Set(b.map((s) => s.toLowerCase()))].sort();
  return x.length === y.length && x.every((s, i) => s === y[i]);
};

/**
 * The abilities of a token as a list that compares: lower case, reminder text gone, a line of
 * keywords split up, and "this token" / "this artifact" / "this creature" all the same words.
 */
export function abilityKey(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of lines.flatMap((l) => l.split('\n'))) {
    const line = raw.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
      .replace(/\bthis (token|artifact|creature|permanent|enchantment|land)\b/g, 'this').replace(/[.]+$/, '');
    if (line === '') continue;
    // "Flying, haste": keywords on one line. A line with a cost or a sentence stays whole.
    if (!/[:.]/.test(line) && !/\b(when|whenever|at the|if)\b/.test(line)) out.push(...line.split(/\s*[,;]\s*/).filter((s) => s !== ''));
    else out.push(line);
  }
  return out.sort();
}

function sameStats(printed: string | undefined, made: string | null): boolean {
  const a = parsePT(printed);
  const b = parsePT(made ?? undefined);
  if (a === null || b === null) return a === b;
  const same = (x: { n: number; star: boolean }, y: { n: number; star: boolean }): boolean => (x.star || y.star ? x.star === y.star : x.n === y.n);
  return same(a.power, b.power) && same(a.toughness, b.toughness);
}

/** Whether a card-database entry is this very token: types, colours, power and toughness, abilities. */
export function isSameToken(card: Card, made: TokenPrint): boolean {
  const type = parseTypeLine(card.typeLine, card.mainType);
  if (!sameSet(type.types, made.types) || !sameSet(type.subtypes, made.subtypes) || !sameSet(type.supertypes, made.supertypes)) return false;
  if (!sameSet(card.colors, made.colors) || !sameStats(card.pt, made.pt)) return false;
  const a = abilityKey([card.text ?? '']);
  const b = abilityKey(made.text);
  return a.length === b.length && a.every((s, i) => s === b[i]);
}

/**
 * Finds the viewer's own card-database entry for a token: the entry the room names, when this
 * database has it; otherwise the token entry of this database that is the same token (name, types,
 * colours, power and toughness, abilities). Tokens files tell tokens of one name apart by spaces
 * after it ("Beast Token", "Beast Token "), so every entry of the name is tried. null: no entry,
 * and the token is drawn from what the engine reads. Works with whatever token entries the
 * database has: a tokens file, the custom sets' own tokens, or none.
 */
export function tokenEntries(index: Pick<CardIndex, 'byName'>): (obj: ObjectView) => string | null {
  let byBase: Map<string, IndexCard[]> | null = null;
  const candidates = (name: string): IndexCard[] => {
    if (!byBase) {
      byBase = new Map();
      for (const card of index.byName.values()) {
        if (!card.isToken) continue;
        const key = baseName(card.name);
        const list = byBase.get(key);
        if (list) list.push(card);
        else byBase.set(key, [card]);
      }
    }
    return byBase.get(baseName(name)) ?? [];
  };
  const decided = new Map<string, string | null>();
  return (obj) => {
    const def = obj.def;
    if (!def || obj.kind !== 'token') return null;
    const key = [def.name, def.entry ?? '', JSON.stringify(def.made ?? null)].join('\x02');
    const known = decided.get(key);
    if (known !== undefined) return known;
    let found: string | null = null;
    const named = def.entry === undefined ? undefined : index.byName.get(def.entry);
    if (named && (!def.made || isSameToken(named, def.made))) found = named.name;
    else if (def.made) {
      const made = def.made;
      found = candidates(def.name).find((card) => isSameToken(card, made))?.name ?? null;
    }
    decided.set(key, found);
    return found;
  };
}

/** Puts every permanent attached to another right after its host, so it is drawn beside it. */
export function withAttachmentsAfterHosts(objs: readonly ObjectView[]): ObjectView[] {
  const ids = new Set(objs.map((o) => o.id));
  const hostOf = (o: ObjectView): string | null => {
    const to = o.rules?.attachedTo;
    return to && 'obj' in to && ids.has(to.obj) && to.obj !== o.id ? to.obj : null;
  };
  const byHost = new Map<string, ObjectView[]>();
  const roots: ObjectView[] = [];
  for (const o of objs) {
    const host = hostOf(o);
    if (host === null) roots.push(o);
    else byHost.set(host, [...(byHost.get(host) ?? []), o]);
  }
  const out: ObjectView[] = [];
  const seen = new Set<string>();
  const put = (o: ObjectView): void => {
    if (seen.has(o.id)) return;
    seen.add(o.id);
    out.push(o);
    for (const child of byHost.get(o.id) ?? []) put(child);
  };
  for (const o of roots) put(o);
  // Attachment loops (only a fix could make one) still show every object.
  for (const o of objs) put(o);
  return out;
}

/** The seat whose commander each card key is, from the commanders the view shows. */
export function commanderSeatsOf(view: SeatView, known: ReadonlyMap<string, number> = new Map()): Map<string, number> {
  const out = new Map(known);
  const all = [...view.battlefield, ...(view.phased ?? []), ...view.command, ...view.exile, ...view.graveyards.flat(), ...view.hand, ...view.revealed];
  for (const o of all) if (o.card !== null) out.set(o.card, o.owner);
  return out;
}

/** The seat the table is drawn from: the viewer's, or seat 0 for a spectator. */
export function drawnSeat(view: SeatView): number {
  return view.viewer ?? 0;
}

/**
 * The PlayerView the manual table's renderers draw, from the room's state and the engine's view.
 * Battlefield cards are grouped by controller (CR 108.4), the other public zones by owner.
 */
export function adaptView(room: PlayerView, view: SeatView, opts: AdaptOptions = {}): PlayerView {
  const viewer = view.viewer;
  const seat = opts.seat ?? drawnSeat(view);
  const card = (o: ObjectView): CardView => cardOf(o, opts);
  const cmdrSeats = opts.commanderSeats ?? commanderSeatsOf(view);
  const players: PlayerSummary[] = room.players.map((p) => {
    const rp = view.players[p.seat];
    if (!rp) return { ...p, zones: { battlefield: [], graveyard: [], exile: [], command: [] } };
    const counters: Record<string, number> = {};
    for (const [kind, n] of Object.entries(rp.counters)) if (n !== 0) counters[kind] = n;
    if (rp.poison !== 0) counters.poison = rp.poison;
    for (const [key, n] of Object.entries(rp.commanderDamage)) {
      const from = cmdrSeats.get(key);
      if (from === undefined || n === 0) continue;
      counters['cmdr:' + from] = (counters['cmdr:' + from] ?? 0) + n;
    }
    return {
      ...p,
      life: rp.life,
      counters,
      handCount: rp.handCount,
      libraryCount: rp.libraryCount,
      zones: {
        battlefield: withAttachmentsAfterHosts([...view.battlefield, ...(view.phased ?? [])].filter((o) => o.controller === p.seat)).map(card),
        graveyard: (view.graveyards[p.seat] ?? []).map(card),
        exile: view.exile.filter((o) => o.owner === p.seat).map(card),
        // An emblem is no card (CR 114.5): the seat plate names it (words.ts designationTags).
        command: view.command.filter((o) => o.owner === p.seat && o.kind !== 'emblem').map(card),
      },
      mulligans: rp.mulligans,
      owedBottom: 0,
    };
  });
  // The engine lists a library from the bottom up (its last card is the top one); every screen shows the top first.
  const libraries = view.revealed.filter((o) => o.zone === 'library').reverse();
  const looking = libraries.filter((o) => o.owner === viewer);
  const shown = [...view.revealed.filter((o) => o.zone !== 'library'), ...libraries.filter((o) => o.owner !== viewer)];
  const monarch = view.players.findIndex((p) => p.monarch);
  return {
    seat,
    ...(monarch < 0 ? {} : { monarch }),
    started: true,
    turn: { activeSeat: view.turn.active, phase: STEP_PHASE[view.turn.step] ?? 'Main1', number: Math.max(1, view.turn.number) },
    players,
    hand: view.hand.map(card),
    looking: looking.map(card),
    revealed: shown.map((o) => ({ owner: o.owner, card: card(o) })),
    log: room.log,
    settings: room.settings,
  };
}

/** Every object the view shows, by id (hand, public zones, revealed cards). */
export function objectsById(view: SeatView): Map<string, ObjectView> {
  const map = new Map<string, ObjectView>();
  for (const o of [...view.hand, ...view.battlefield, ...(view.phased ?? []), ...view.exile, ...view.command, ...view.graveyards.flat(), ...view.revealed]) map.set(o.id, o);
  return map;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A card as the engine reads it, for an object the player's own database does not have: a token
 * made from a card's text with no tokens.xml entry, or an opponent's card from sets the player lacks.
 */
export function engineCard(r: ObjectRulesView): IndexCard {
  const main = r.types.includes('creature') ? 'creature' : r.types.includes('land') ? 'land' : (r.types.at(-1) ?? '');
  const typeLine = [...(r.token ? ['Token'] : []), ...r.supertypes.map(capital), ...r.types.map(capital)].join(' ') + (r.subtypes.length > 0 ? ' — ' + r.subtypes.map(capital).join(' ') : '');
  return {
    name: r.name,
    text: r.abilities.map((a) => a.text).join('\n'),
    typeLine,
    mainType: capital(main),
    manaCost: '',
    cmc: 0,
    colors: [...r.colors],
    colorIdentity: [...r.colors],
    ...(r.basePt ? { pt: r.basePt[0] + '/' + r.basePt[1] } : {}),
    ...(r.loyalty !== null ? { loyalty: String(r.loyalty) } : {}),
    layout: 'normal',
    side: 'front',
    isToken: r.token,
    related: [],
    printings: [],
    isCustom: false,
  };
}

/** Whether a token is drawn as it was made, not from this entry of the database: another token of that name, or none. */
export const drawnAsMade = (obj: ObjectView, found: Card | undefined): boolean => {
  const made = obj.def?.made;
  return obj.rules !== null && made !== undefined && !isCopy(obj) && !(found?.isToken && isSameToken(found, made));
};

/**
 * What a card on the table is drawn from: this database's entry, except for a token the database only
 * has another of by that name (a red Soldier where it knows a white one). Such a token is drawn as it was made.
 */
export function faceOf(ui: { index: Pick<CardIndex, 'findCard'>; rules?: { object(id: string): ObjectView | undefined } | undefined }, card: CardView): IndexCard | undefined {
  if (card.ref === null) return undefined;
  const found = ui.index.findCard(card.ref);
  const obj = card.token ? ui.rules?.object(card.iid) : undefined;
  const made = obj?.def?.made;
  if (!obj?.rules || !made || !drawnAsMade(obj, found)) return found;
  return { ...engineCard(obj.rules), colors: [...made.colors], colorIdentity: [...made.colors] };
}

/** The card index, with what the engine knows for any card on the table the index does not have. */
export function withEngineCards(index: CardIndex, view: () => SeatView | null): CardIndex {
  const wrapped = Object.create(index) as CardIndex;
  wrapped.findCard = (ref: CardRef): IndexCard | undefined => {
    const found = index.findCard(ref);
    if (found) return found;
    const v = view();
    if (!v) return undefined;
    for (const o of objectsById(v).values()) if (o.rules && o.rules.name === ref.name) return engineCard(o.rules);
    return undefined;
  };
  return wrapped;
}
