// Everything the analytics tab says about a deck, worked out from its cards. Pure: no DOM.
// The roles and keywords are read from rules text with simple patterns, so they are estimates.
import { MANA_LETTERS, drawProbability, isLand, parseManaSource, pipsOf, type Color, type DeckEntry, type ManaLetter } from '@proxytable/shared';
import type { IndexCard } from '../../data/cardIndex.js';
import { normalizeCollectorNumber } from '../../data/collectorNumber.js';

/** The types before the dash, of the front face. */
export const frontType = (typeLine: string): string => (typeLine.split(' // ')[0] ?? '').split(/\s[\u{2014}-]\s/u)[0] ?? '';

/** Shuffles in place with the random source given. */
export function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

export interface ReportRow {
  /** Undefined for a card the card database does not have: it is still a card of the deck. */
  card: IndexCard | undefined;
  /** The name the deck gives it; only needed where there is no card. */
  name?: string;
  set: string;
  num: string;
  count: number;
  /** A commander is counted in the deck's make-up but never drawn. */
  commander?: boolean;
}

/**
 * Which zones are counted: the cards that are played (main deck and commanders), or those and the
 * sideboard. The token list is never counted (tokens are not cards of the deck), nor the maybeboard.
 */
export type Counted = 'played' | 'withSideboard';

/**
 * The rows of a deck that the numbers are worked out from. Every view asks here, so that they agree.
 * A card the database does not have (an import's unmatched name, a set not synced yet) keeps its row.
 */
export function reportRows(entries: readonly DeckEntry[], cardOf: (entry: DeckEntry) => IndexCard | undefined, counted: Counted = 'played'): ReportRow[] {
  return entries.flatMap((e) => {
    if (e.zone !== 'main' && e.zone !== 'commander' && !(counted === 'withSideboard' && e.zone === 'side')) return [];
    return [{ card: cardOf(e), name: e.name, set: e.set, num: e.num, count: e.count, commander: e.zone === 'commander' }];
  });
}

/** The color identity of the commanders among the rows; undefined for a deck without one. */
export function identityOf(rows: readonly ReportRow[]): Color[] | undefined {
  const own = [...new Set(rows.filter((r) => r.commander).flatMap((r) => r.card?.colorIdentity ?? []))] as Color[];
  return own.length > 0 ? own : undefined;
}

/** Cards behind a number: each name with its copies. */
export type Group = Map<string, number>;
export const sizeOf = (group: Group | undefined): number => [...(group?.values() ?? [])].reduce((sum, n) => sum + n, 0);

export const COLOR_KEYS = ['W', 'U', 'B', 'R', 'G', 'Multi', 'Colorless'] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export const TYPE_KEYS = ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Land', 'Other'] as const;
export type TypeKey = (typeof TYPE_KEYS)[number];
/** The curve's last column holds this mana value and everything above it. */
export const CURVE_TOP = 7;
export const PT_TOP = 7;

export const ROLES = ['Ramp', 'Card draw', 'Removal', 'Board wipes', 'Counterspells', 'Tutors', 'Recursion', 'Tokens', 'Protection', 'Life gain'] as const;
export type Role = (typeof ROLES)[number];

const ROLE_PATTERNS: Record<Exclude<Role, 'Ramp'>, RegExp> = {
  'Card draw': /\bdraws? (?:a|an|one|two|three|four|five|x|that many|cards equal)\b[^.]*\bcards?\b|\bdraws? (?:a card|cards)\b/,
  Removal: /\b(?:destroy|exile) (?:up to \w+ )?(?:other )?target (?:[\w-]+ )?(?:creature|artifact|enchantment|planeswalker|permanent|nonland)|deals? (?:\w+ )?damage to (?:any target|target creature)|target creature gets -/,
  'Board wipes': /\b(?:destroy|exile) (?:all|each)\b(?![^.]*graveyard)|damage to each (?:creature|other creature)|(?:all|each) creatures? gets? -/,
  Counterspells: /\bcounter target\b/,
  Tutors: /search your library for (?![^.]*\bland\b)/,
  Recursion: /(?:return|put)\b[^.]*\bfrom (?:your|a) graveyard\b/,
  Tokens: /\bcreates?\b[^.]*\btokens?\b/,
  Protection: /\b(?:hexproof|indestructible|shroud|protection from)\b|\bward\b/,
  'Life gain': /\bgains? (?:\w+ )?life\b|\blifelink\b/,
};

export const KEYWORDS = ['Flying', 'Trample', 'Haste', 'Vigilance', 'Deathtouch', 'Lifelink', 'First strike', 'Double strike', 'Menace', 'Reach', 'Flash', 'Hexproof', 'Indestructible', 'Ward', 'Defender', 'Prowess', 'Scry', 'Surveil', 'Equip', 'Cycling', 'Kicker', 'Flashback', 'Cascade'] as const;

export function rolesOf(card: IndexCard, identity?: readonly Color[]): Role[] {
  const text = card.text.toLowerCase();
  const roles: Role[] = [];
  const makesMana = !isLand(card) && parseManaSource(card, identity).kind === 'known';
  if (makesMana || /search your library for [^.]*\bland\b[^.]*battlefield|\bcreates? [^.]*\btreasure\b|additional lands?\b/.test(text)) roles.push('Ramp');
  for (const role of ROLES) if (role !== 'Ramp' && ROLE_PATTERNS[role].test(text)) roles.push(role);
  return roles;
}

/** Layouts whose every part is a cost of the one card. A card that turns over is cast for its front only. */
const BOTH_COSTS = new Set(['split', 'adventure', 'aftermath']);

/** The costs a card is paid for: each half of a split card, else the front face's alone. */
export function costsOf(card: Pick<IndexCard, 'manaCost' | 'layout'>): string[] {
  const parts = card.manaCost.split(' // ').map((part) => part.trim());
  return (BOTH_COSTS.has(card.layout) ? parts : parts.slice(0, 1)).filter((part) => part !== '');
}

// After the keyword: nothing, a reminder in brackets, a cost, a number or X, a dash before a cost in
// words, or "from" (hexproof from). Equip may also say what it goes on ("Equip Knight {1}"): then the
// cost ends the ability. Anything else is a sentence that only starts with the word.
const KEYWORD_TESTS = KEYWORDS.map((k) => [k, new RegExp('^' + k.toLowerCase() + '(?:\\.?$| ?\\(| \\{| \\d| x\\b| ?[—-]| from ' + (k === 'Equip' ? '| [^.{(]+ (?:\\{[^}]+\\})+(?:\\.?$| ?\\()' : '') + ')')] as const);

/** A keyword counts when the card has it as its own: alone on a line or in a list of keywords, with its cost or number if it takes one. */
export function keywordsOf(card: Pick<IndexCard, 'text'>): string[] {
  // Each line whole ("Equip Shaman, Warlock, or Wizard {1}"), and each part of a list.
  const starts = card.text.toLowerCase().split('\n').flatMap((line) => [line, ...line.split(/[,;] ?/)]).map((part) => part.trim());
  return KEYWORD_TESTS.filter(([, test]) => starts.some((part) => test.test(part))).map(([k]) => k);
}

const hasType = (card: Pick<IndexCard, 'typeLine'>, type: TypeKey): boolean => new RegExp('\\b' + type + '\\b', 'i').test(frontType(card.typeLine));

/** The card types found among these cards. An artifact creature is both. */
export function keywordTypes(rows: readonly ReportRow[]): TypeKey[] {
  return TYPE_KEYS.filter((type) => rows.some((r) => r.count > 0 && r.card !== undefined && hasType(r.card, type)));
}

/** The keywords of the cards of one type (null: of every card), each with the cards that have it. */
export function keywordGroups(rows: readonly ReportRow[], type: TypeKey | null): Map<string, Group> {
  const out = new Map<string, Group>();
  for (const { card, count } of rows) {
    if (!card || count < 1 || (type !== null && !hasType(card, type))) continue;
    for (const keyword of keywordsOf(card)) {
      const group = out.get(keyword) ?? new Map<string, number>();
      out.set(keyword, group.set(card.name, (group.get(card.name) ?? 0) + count));
    }
  }
  return out;
}

export const colorKeyOf = (card: Pick<IndexCard, 'colors'>): ColorKey => (card.colors.length === 0 ? 'Colorless' : card.colors.length > 1 ? 'Multi' : (card.colors[0] as ColorKey));

/** The front face's types, before the dash: "Legendary Creature" of "Legendary Creature — Elf // Land". */
const frontTypesOf = (typeLine: string): string => (typeLine.split(' // ')[0] ?? '').split(/\s[\u{2014}-]\s/u)[0] ?? '';

export function typeKeyOf(card: Pick<IndexCard, 'typeLine'>): TypeKey {
  const front = frontType(card.typeLine);
  // A card of two types counts once, under the one that matters most.
  return (['Land', 'Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment'] as const).find((t) => front.includes(t)) ?? 'Other';
}

/** The front face's subtypes: what stands after its dash. */
export const subtypesOf = (typeLine: string): string[] => {
  const front = typeLine.split(' // ')[0] ?? '';
  const dash = front.search(/\s[\u{2014}-]\s/u);
  return dash < 0 ? [] : front.slice(dash + 3).split(' ').filter(Boolean);
};

export interface CurveColumn {
  total: number;
  byColor: Map<ColorKey, Group>;
  byType: Map<TypeKey, Group>;
}

export interface Report {
  /** Every card counted, those the card database does not have among them. */
  cards: number;
  /** The cards the card database does not have. They are in cards and unique and in nothing else. */
  unknown: Group;
  unique: number;
  lands: number;
  nonlands: number;
  legendary: number;
  avgManaValue: number;
  avgManaValueNonland: number;
  medianManaValue: number;
  totalManaValue: number;
  /** Nonland cards, by mana value 0..CURVE_TOP. */
  curve: CurveColumn[];
  colors: Map<ColorKey, Group>;
  types: Map<TypeKey, Group>;
  creatureTypes: Map<string, Group>;
  rarities: Map<string, Group>;
  sets: Map<string, Group>;
  /** Symbols in costs, and the cards asking. */
  pips: Record<ManaLetter, number>;
  pipCards: Record<ManaLetter, Group>;
  landSources: Record<ManaLetter, Group>;
  otherSources: Record<ManaLetter, Group>;
  unreadLands: Group;
  roles: Map<Role, Group>;
  keywords: Map<string, Group>;
  creatures: { count: number; avgPower: number; avgToughness: number; totalPower: number; grid: Map<string, Group> };
  costliest: { name: string; cmc: number; count: number }[];
}

const emptyColumn = (): CurveColumn => ({ total: 0, byColor: new Map(), byType: new Map() });

function put<K>(map: Map<K, Group>, key: K, name: string, count: number): void {
  const group = map.get(key) ?? new Map<string, number>();
  map.set(key, group);
  group.set(name, (group.get(name) ?? 0) + count);
}

const perLetter = (): Record<ManaLetter, Group> => ({ W: new Map(), U: new Map(), B: new Map(), R: new Map(), G: new Map(), C: new Map() });
const addTo = (group: Group, name: string, count: number): void => void group.set(name, (group.get(name) ?? 0) + count);

/** How many reports have been built and how often sample games were dealt: for the tests that count what an edit costs. */
export const work = { reports: 0, games: 0 };

export function buildReport(rows: readonly ReportRow[], identity?: readonly Color[]): Report {
  work.reports += 1;
  const report: Report = {
    cards: 0, unknown: new Map(), unique: 0, lands: 0, nonlands: 0, legendary: 0, avgManaValue: 0, avgManaValueNonland: 0, medianManaValue: 0, totalManaValue: 0,
    curve: Array.from({ length: CURVE_TOP + 1 }, emptyColumn),
    colors: new Map(), types: new Map(), creatureTypes: new Map(), rarities: new Map(), sets: new Map(),
    pips: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, pipCards: perLetter(), landSources: perLetter(), otherSources: perLetter(), unreadLands: new Map(),
    roles: new Map(), keywords: new Map(),
    creatures: { count: 0, avgPower: 0, avgToughness: 0, totalPower: 0, grid: new Map() },
    costliest: [],
  };
  const names = new Set<string>();
  /** Copies at each mana value, for the median. */
  const values = new Map<number, number>();
  let toughness = 0;
  let measured = 0;
  for (const { card, name: listed, set, num, count } of rows) {
    if (count < 1) continue;
    if (!card) {
      const unknown = listed ?? 'Unknown card';
      report.cards += count;
      names.add(unknown);
      addTo(report.unknown, unknown, count);
      continue;
    }
    const { name } = card;
    const land = isLand(card);
    const cmc = Number.isFinite(card.cmc) && card.cmc > 0 ? card.cmc : 0;
    report.cards += count;
    names.add(name);
    if (/\bLegendary\b/.test(card.typeLine)) report.legendary += count;
    put(report.types, typeKeyOf(card), name, count);
    const inSet = card.printings.filter((p) => p.set.trim().toLowerCase() === set.trim().toLowerCase());
    const printing = (num === '' ? inSet[0] : inSet.find((p) => normalizeCollectorNumber(p.num) === normalizeCollectorNumber(num))) ?? card.printings[0];
    put(report.rarities, (printing?.rarity ?? '').toLowerCase() || 'unknown', name, count);
    put(report.sets, printing?.set || 'No set', name, count);
    for (const role of rolesOf(card, identity)) put(report.roles, role, name, count);
    for (const keyword of keywordsOf(card)) put(report.keywords, keyword, name, count);

    if (land) report.lands += count;
    else {
      report.nonlands += count;
      report.totalManaValue += cmc * count;
      values.set(cmc, (values.get(cmc) ?? 0) + count);
      const column = report.curve[Math.min(CURVE_TOP, Math.trunc(cmc))] as CurveColumn;
      column.total += count;
      put(column.byColor, colorKeyOf(card), name, count);
      put(column.byType, typeKeyOf(card), name, count);
      put(report.colors, colorKeyOf(card), name, count);
      const listed = report.costliest.find((c) => c.name === name);
      if (listed) listed.count += count;
      else report.costliest.push({ name, cmc, count });
    }

    const costs = costsOf(card).map(pipsOf);
    const pips = Object.fromEntries(MANA_LETTERS.map((letter) => [letter, costs.reduce((sum, cost) => sum + cost[letter], 0)])) as Record<ManaLetter, number>;
    const source = parseManaSource(card, identity);
    const made = source.kind === 'known' ? new Set<ManaLetter>(source.choices.flat()) : new Set<ManaLetter>();
    for (const letter of MANA_LETTERS) {
      if (pips[letter] > 0) {
        report.pips[letter] += pips[letter] * count;
        addTo(report.pipCards[letter], name, count);
      }
      if (made.has(letter)) addTo((land ? report.landSources : report.otherSources)[letter], name, count);
    }
    if (land && source.kind === 'unknown') addTo(report.unreadLands, name, count);

    // Asked apart from the chart's one-type-each: a land creature is both.
    if (/\bCreature\b/.test(frontType(card.typeLine))) {
      report.creatures.count += count;
      for (const subtype of subtypesOf(card.typeLine)) put(report.creatureTypes, subtype, name, count);
      const [p = '', t = ''] = (card.pt ?? '').split('/');
      // The whole of each, so that 1+* is not read as 1.
      const whole = (v: string): number => (/^\s*-?\d+\s*$/.test(v) ? Number(v) : Number.NaN);
      const power = whole(p);
      const tough = whole(t);
      if (!Number.isNaN(power) && !Number.isNaN(tough)) {
        measured += count;
        report.creatures.totalPower += power * count;
        toughness += tough * count;
        put(report.creatures.grid, Math.max(0, Math.min(PT_TOP, power)) + '/' + Math.max(0, Math.min(PT_TOP, tough)), name, count);
      }
    }
  }
  report.unique = names.size;
  // Over the cards that are known: the mana value of the others is anyone's guess.
  const known = report.lands + report.nonlands;
  report.avgManaValue = known > 0 ? report.totalManaValue / known : 0;
  report.avgManaValueNonland = report.nonlands > 0 ? report.totalManaValue / report.nonlands : 0;
  const steps = [...values].sort((a, b) => a[0] - b[0]);
  const at = (index: number): number => {
    let seen = 0;
    return steps.find(([, n]) => (seen += n) > index)?.[0] ?? 0;
  };
  report.medianManaValue = (at(Math.floor((report.nonlands - 1) / 2)) + at(Math.floor(report.nonlands / 2))) / 2;
  report.creatures.avgPower = measured > 0 ? report.creatures.totalPower / measured : 0;
  report.creatures.avgToughness = measured > 0 ? toughness / measured : 0;
  report.costliest = report.costliest.sort((a, b) => b.cmc - a.cmc || a.name.localeCompare(b.name, 'en')).slice(0, 8);
  return report;
}

/**
 * For each color the deck's costs ask for or its lands make: its share of the symbols in costs
 * beside its share of the sources. The panel and the "looks short" line both read this.
 */
export function manaShares(r: Report): { letter: ManaLetter; asked: number; made: number }[] {
  // An "any color" rock alone does not bring a color into the deck.
  const letters = MANA_LETTERS.filter((c) => r.pips[c] > 0 || sizeOf(r.landSources[c]) > 0);
  const sources = (c: ManaLetter): number => sizeOf(r.landSources[c]) + sizeOf(r.otherSources[c]);
  const pipTotal = letters.reduce((sum, c) => sum + r.pips[c], 0);
  const sourceTotal = letters.reduce((sum, c) => sum + sources(c), 0);
  return letters.map((letter) => ({ letter, asked: pipTotal > 0 ? r.pips[letter] / pipTotal : 0, made: sourceTotal > 0 ? sources(letter) / sourceTotal : 0 }));
}

// ---- the odds -----------------------------------------------------------------------------------

export interface Odds {
  librarySize: number;
  /** The chance of exactly 0..7 lands in an opening hand of seven. */
  openingLands: number[];
  /** The chance of two to four lands in the opening hand. */
  keepable: number;
  /** For turns 1..TURNS on the play: the chance of having made every land drop. */
  landDrops: number[];
  /** For each color the deck asks for: the chance of having a source of it by each turn. */
  colorByTurn: { letter: ManaLetter; chances: number[] }[];
  /** For each role the deck has: the chance of having drawn one by each turn. */
  roleByTurn: { role: Role; copies: number; chances: number[] }[];
}

export const TURNS = 8;

/** The chances are over the cards that can be drawn: the main deck without its commanders. */
export function buildOdds(rows: readonly ReportRow[], identity?: readonly Color[]): Odds {
  const all = buildReport(rows, identity);
  return oddsOf(rows.some((r) => r.commander) ? buildReport(rows.filter((r) => !r.commander), identity) : all, all.pips);
}

/** The same from reports already made: of the library (the cards that can be drawn), and the symbols the whole deck asks for. */
export function oddsOf(library: Report, asked: Record<ManaLetter, number>): Odds {
  const size = library.cards;
  const seen = (turn: number): number => 7 + turn - 1;
  const atLeastOne = (copies: number, turn: number): number => drawProbability(size, copies, seen(turn), 1, false);
  const turns = Array.from({ length: TURNS }, (_, i) => i + 1);
  const openingLands = Array.from({ length: 8 }, (_, n) => drawProbability(size, library.lands, 7, n, true));
  return {
    librarySize: size,
    openingLands,
    keepable: (openingLands[2] ?? 0) + (openingLands[3] ?? 0) + (openingLands[4] ?? 0),
    landDrops: turns.map((turn) => drawProbability(size, library.lands, seen(turn), turn, false)),
    colorByTurn: MANA_LETTERS.filter((c) => asked[c] > 0).map((letter) => {
      const copies = sizeOf(library.landSources[letter]) + sizeOf(library.otherSources[letter]);
      return { letter, chances: turns.map((turn) => atLeastOne(copies, turn)) };
    }),
    roleByTurn: ROLES.filter((role) => library.roles.has(role)).map((role) => {
      const copies = sizeOf(library.roles.get(role));
      return { role, copies, chances: turns.map((turn) => atLeastOne(copies, turn)) };
    }),
  };
}

// ---- one reckoning of a deck, for every view ----------------------------------------------------

export interface DeckNumbers {
  rows: ReportRow[];
  /** The commanders' color identity; undefined without a commander. */
  identity: Color[] | undefined;
  report: Report;
  /** The cards that can be drawn: the main deck without its commanders. Made when first asked for. */
  library(): Report;
  /** The odds over that library. Made when first asked for. */
  odds(): Odds;
}

const reckoned = new WeakMap<object, WeakMap<object, Map<Counted, DeckNumbers>>>();

/**
 * A deck's numbers, worked out once however many views ask, and again only when its cards change.
 * They are kept by the list of entries itself: every change to the cards makes a new list (the
 * operations in model.ts never change one in place), while a new name or comment keeps the list.
 * They are kept apart for each cardOf, which belongs to one editor and its card database.
 */
export function deckNumbers(entries: readonly DeckEntry[], cardOf: (entry: DeckEntry) => IndexCard | undefined, counted: Counted = 'played'): DeckNumbers {
  const byEntries = reckoned.get(cardOf) ?? new WeakMap<object, Map<Counted, DeckNumbers>>();
  reckoned.set(cardOf, byEntries);
  const byCounted = byEntries.get(entries) ?? new Map<Counted, DeckNumbers>();
  byEntries.set(entries, byCounted);
  const known = byCounted.get(counted);
  if (known) return known;
  const rows = reportRows(entries, cardOf, counted);
  const identity = identityOf(rows);
  const report = buildReport(rows, identity);
  // The library and the odds are of the cards that are played, with or without the sideboard counted.
  const played = (): DeckNumbers => deckNumbers(entries, cardOf);
  let library: Report | undefined;
  let odds: Odds | undefined;
  const made: DeckNumbers = {
    rows,
    identity,
    report,
    library: () => (counted !== 'played' ? played().library() : (library ??= rows.some((r) => r.commander) ? buildReport(rows.filter((r) => !r.commander), identity) : report)),
    odds: () => (counted !== 'played' ? played().odds() : (odds ??= oddsOf(made.library(), report.pips))),
  };
  byCounted.set(counted, made);
  return made;
}

// ---- the health check ---------------------------------------------------------------------------

export interface Goal {
  label: string;
  value: number;
  low: number;
  high: number;
  state: 'low' | 'good' | 'high';
}

/** Common rules of thumb for a 100-card deck, scaled to the deck's size. They are advice, not rules. */
export function goalsOf(report: Report): Goal[] {
  const scale = report.cards >= 40 ? report.cards / 100 : 1;
  const goal = (label: string, value: number, low: number, high: number): Goal => {
    const [from, to] = [Math.round(low * scale), Math.round(high * scale)];
    return { label, value, low: from, high: to, state: value < from ? 'low' : value > to ? 'high' : 'good' };
  };
  return [
    goal('Lands', report.lands, 35, 39),
    goal('Ramp', sizeOf(report.roles.get('Ramp')), 8, 12),
    goal('Card draw', sizeOf(report.roles.get('Card draw')), 8, 12),
    goal('Removal', sizeOf(report.roles.get('Removal')), 6, 10),
    goal('Board wipes', sizeOf(report.roles.get('Board wipes')), 2, 4),
  ];
}
