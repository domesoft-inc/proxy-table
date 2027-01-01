// Which cards the viewer can cast right now, from their untapped permanents. Pure: no DOM.
// The app only highlights; it never stops a play.
import {
  colorIdentityOf,
  evaluateCast,
  parseManaCost,
  parseManaSource,
  type CardView,
  type CastVerdict,
  type Color,
  type CostSymbol,
  type PlayerView,
  type SourceProfile,
} from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import type { OverrideProfile, Overrides } from './overrides.js';
import { isLandCard, lookup, viewerOf, type CardLookup } from './viewModel.js';

export interface CastInfo {
  verdict: CastVerdict;
  /** Why, in a few words: "castable", "needs {U}", "check manually: 1 unknown source". */
  reason: string;
}

type OverrideLookup = Pick<Overrides, 'get'>;

/** Split, adventure and double-faced cards write one cost per half: `{1}{R} // {1}{U}`. */
export function splitCosts(raw: string): string[] {
  return raw.split(' // ');
}

/**
 * The viewer's combined commander color identity. Undefined without a commander, or when one is
 * missing from the card database: then commander mana sources stay "check manually".
 */
export function commanderIdentity(view: PlayerView, index: CardLookup): Color[] | undefined {
  const refs = viewerOf(view)?.commanders;
  if (!refs?.length) return undefined;
  const all = new Set<Color>();
  for (const ref of refs) {
    const data = index.findCard(ref);
    if (!data) return undefined;
    for (const c of colorIdentityOf(data)) all.add(c);
  }
  return [...all];
}

/** What one battlefield card produces for the solver, overrides first. Null: not a source at all. */
function profileOf(card: CardView, index: CardLookup, overrides: OverrideLookup, identity: Color[] | undefined): SourceProfile | null {
  if (card.faceDown || card.ref === null) return null;
  const data = lookup(index, card);
  const override = overrides.get(data?.name ?? card.ref.name);
  if (override) return override;
  if (data === undefined) return { kind: 'unknown' };
  return parseManaSource(data, identity);
}

/** many: how many tokens the card stands for (a stack in a rules game). */
type Source = Exclude<SourceProfile, { kind: 'none' }> & { many: number };
interface Sources {
  profiles: Source[];
  /** Sources that may make mana the solver does not count: unknown ones, and partly read ones. */
  unknown: number;
  /** Mana types some known source can make. */
  colors: Set<string>;
  /** The most mana the known sources make if each taps for its biggest choice. */
  supply: number;
}

/** The viewer's untapped battlefield cards that may make mana (profile known or unknown). */
function untappedProfiles(view: PlayerView, index: CardLookup, overrides: OverrideLookup, sick: (iid: string) => boolean = () => false, many: (iid: string) => number = () => 1): Source[] {
  const identity = commanderIdentity(view, index);
  const profiles: Source[] = [];
  for (const card of viewerOf(view)?.zones.battlefield ?? []) {
    if (card.tapped) continue;
    const profile = sick(card.iid) ? untappingMana(card, index, identity) : profileOf(card, index, overrides, identity);
    if (profile !== null && profile.kind !== 'none') profiles.push({ ...profile, many: many(card.iid) });
  }
  return profiles;
}

/** What a creature that may not tap yet can still make: its abilities with no tap in the cost. */
function untappingMana(card: CardView, index: CardLookup, identity: readonly Color[] | undefined): SourceProfile | null {
  const data = card.faceDown || card.ref === null ? undefined : lookup(index, card);
  if (data === undefined) return null;
  const text = data.text.split('\n').filter((line) => !/\{t\}|^\s*(?:t\b|tap\b)/i.test(line)).join('\n');
  // The type line goes too: the mana of a basic land type is made by tapping.
  return parseManaSource({ ...data, typeLine: 'Creature', text }, identity);
}

function untappedSources(view: PlayerView, index: CardLookup, overrides: OverrideLookup, sick?: (iid: string) => boolean, many?: (iid: string) => number): Sources {
  const profiles = untappedProfiles(view, index, overrides, sick, many);
  const colors = new Set<string>();
  let unknown = 0;
  let supply = 0;
  for (const profile of profiles) {
    if (profile.kind === 'unknown') {
      unknown++;
      continue;
    }
    if (profile.partial) unknown++;
    for (const choice of profile.choices) for (const m of choice) colors.add(m);
    supply += profile.many * Math.max(0, ...profile.choices.map((c) => c.length));
  }
  return { profiles, unknown, colors, supply };
}

const RANK: Readonly<Record<CastVerdict['status'], number>> = { castable: 3, check: 2, 'short-colors': 1, 'short-mana': 0 };

function better(a: CastVerdict, b: CastVerdict): boolean {
  if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] > RANK[b.status];
  if (a.status === 'castable' && b.status === 'castable') return a.lifeCost < b.lifeCost;
  return false;
}

function symbolText(s: CostSymbol): string {
  switch (s.kind) {
    case 'color':
      return `{${s.c}}`;
    case 'colorless':
      return '{C}';
    case 'hybrid':
      return `{${s.options.join('/')}}`;
    default:
      return '';
  }
}

function cheapestOption(options: readonly (Color | 'C' | number)[]): number {
  return Math.min(...options.map((o) => (typeof o === 'number' ? o : 1)));
}

/** Mana the cost needs at the least (Phyrexian counted as mana, X as 0). */
function minimumMana(cost: readonly CostSymbol[], extra: number): number {
  let n = extra;
  for (const s of cost) {
    if (s.kind === 'generic') n += s.n;
    else if (s.kind === 'hybrid') n += cheapestOption(s.options);
    else if (s.kind === 'phyrexian' && s.options) n += cheapestOption(s.options);
    else if (s.kind !== 'x') n += 1;
  }
  return n;
}

function missingColors(cost: readonly CostSymbol[], colors: Set<string>): string[] {
  const missing: string[] = [];
  for (const s of cost) {
    const lacking =
      (s.kind === 'color' && !colors.has(s.c)) ||
      (s.kind === 'colorless' && !colors.has('C')) ||
      (s.kind === 'hybrid' && s.options.every((o) => typeof o !== 'number' && !colors.has(o)));
    const text = symbolText(s);
    if (lacking && !missing.includes(text)) missing.push(text);
  }
  return missing;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function reasonFor(verdict: CastVerdict, cost: CostSymbol[] | null, sources: Sources, tax: number): string {
  const taxNote = tax > 0 ? ` (with commander tax ${tax})` : '';
  switch (verdict.status) {
    case 'castable': {
      let text = 'castable';
      if (verdict.lifeCost > 0) text += ` by paying ${verdict.lifeCost} life`;
      // With an unread source the real limit may be higher: only a lower bound is known.
      if (verdict.maxX !== undefined) text += sources.unknown > 0 ? `, X of at least ${verdict.maxX}` : `, X up to ${verdict.maxX}`;
      return text + taxNote;
    }
    case 'check':
      if (cost === null) return 'check manually: cost not understood';
      if (sources.unknown > 0) return `check manually: ${plural(sources.unknown, 'unknown source')}`;
      return 'check manually';
    case 'short-colors': {
      const missing = cost === null ? [] : missingColors(cost, sources.colors);
      return (missing.length > 0 ? `needs ${missing.join('')}` : 'not enough of the right colors') + taxNote;
    }
    case 'short-mana':
      return `not enough mana: ${sources.supply} of ${cost === null ? '?' : minimumMana(cost, tax)}${taxNote}`;
  }
}

function judge(raw: string, sources: Sources, life: number, tax: number): CastInfo {
  const halves = splitCosts(raw);
  let best: CastInfo | null = null;
  for (const half of halves) {
    // A spell with no cost at all (suspend, an adventure back, a card the sets forgot to fill in) is
    // not free: the app cannot tell what it costs, so it asks the player to look.
    if (half.trim() === '') {
      const info: CastInfo = { verdict: { status: 'check' }, reason: 'check manually: no mana cost listed' };
      if (best === null || better(info.verdict, best.verdict)) best = info;
      continue;
    }
    const cost = parseManaCost(half);
    const verdict = evaluateCast({ cost, sources: sources.profiles, life, extraGeneric: tax });
    let reason = reasonFor(verdict, cost, sources, tax);
    if (halves.length > 1) reason = `${half.trim()}: ${reason}`;
    if (best === null || better(verdict, best.verdict)) best = { verdict, reason };
  }
  return best ?? { verdict: { status: 'check' }, reason: 'check manually' };
}

/**
 * Verdict and reason for each card the viewer could cast: their hand, and the cards in their
 * command zone (with commander tax). Lands get none. A card missing from the index is `check`.
 */
export function analyzeCasts(view: PlayerView, index: CardLookup, overrides: OverrideLookup): Map<string, CastInfo> {
  const result = new Map<string, CastInfo>();
  const me = viewerOf(view);
  if (!me) return result;
  const sources = untappedSources(view, index, overrides);
  const candidates: { card: CardView; tax: number }[] = [
    ...view.hand.map((card) => ({ card, tax: 0 })),
    ...me.zones.command.filter((c) => !c.faceDown).map((card) => ({ card, tax: Math.max(0, card.counters.tax ?? 0) })),
  ];
  for (const { card, tax } of candidates) {
    if (card.ref === null) continue;
    const data = lookup(index, card);
    if (data === undefined) {
      result.set(card.iid, { verdict: { status: 'check' }, reason: 'check manually: missing in your database' });
      continue;
    }
    // Lands are played, not cast. That includes ones typed "Land Creature" or "Artifact Land".
    const frontType = data.typeLine.split('//')[0] ?? '';
    if (isLandCard(data) || (data.manaCost.trim() === '' && /\bland\b/i.test(frontType))) continue;
    result.set(card.iid, judge(data.manaCost, sources, me.life, tax));
  }
  return result;
}

/** The castable verdict per card iid (hand and command zone). */
export function castableMap(view: PlayerView, index: CardIndex | CardLookup, overrides: OverrideLookup): Map<string, CastVerdict> {
  const out = new Map<string, CastVerdict>();
  for (const [iid, info] of analyzeCasts(view, index, overrides)) out.set(iid, info.verdict);
  return out;
}

export interface UnknownSource {
  name: string;
  /** How many of the viewer's battlefield cards carry this name. */
  count: number;
  /** The override in force, if the player set one. */
  override?: OverrideProfile;
  /** What the parser reads, when it does read something and there is no override. */
  reads?: SourceProfile;
  /** The card is not in this player's index at all. */
  missing: boolean;
}

/**
 * The viewer's battlefield cards the parser cannot read (profile `unknown`, or missing from the
 * index), once per name, tapped or not, plus any card with an override so it can be changed, and
 * the card named `editing` (which the player is setting from its menu), whatever it is.
 */
export function unknownSources(view: PlayerView, index: CardLookup, overrides: OverrideLookup, editing?: string): UnknownSource[] {
  const byName = new Map<string, UnknownSource>();
  for (const card of viewerOf(view)?.zones.battlefield ?? []) {
    if (card.ref === null) continue;
    const data = lookup(index, card);
    const name = data?.name ?? card.ref.name;
    const asked = name === editing;
    if (card.faceDown && !asked) continue;
    const override = overrides.get(name);
    const parsed = data === undefined ? undefined : parseManaSource(data, commanderIdentity(view, index));
    const unknown = parsed === undefined || parsed.kind === 'unknown';
    // A source with a second ability that could not be read makes cards yellow too: list it.
    const partlyRead = parsed?.kind === 'known' && parsed.partial === true;
    if (!unknown && !partlyRead && !override && !asked) continue;
    const known = byName.get(name);
    if (known) known.count++;
    else byName.set(name, { name, count: 1, missing: data === undefined, ...(override ? { override } : unknown ? {} : { reads: parsed }) });
  }
  return [...byName.values()];
}

/**
 * What the viewer's untapped permanents can still make, at most. Mana already floating is not in it
 * (manaPool.ts shows that). `colors` is the most of each type, so a two-colour land counts under both.
 * `unknown` sources may make more than is counted.
 */
export function manaBank(
  view: PlayerView,
  index: CardLookup,
  overrides: OverrideLookup,
  sick?: (iid: string) => boolean,
  many?: (iid: string) => number,
): { total: number; colors: Record<string, number>; unknown: number } {
  const { profiles, supply, unknown } = untappedSources(view, index, overrides, sick, many);
  const colors: Record<string, number> = {};
  for (const profile of profiles) {
    if (profile.kind !== 'known') continue;
    for (const type of new Set(profile.choices.flat())) {
      colors[type] = (colors[type] ?? 0) + profile.many * Math.max(...profile.choices.map((c) => c.filter((m) => m === type).length));
    }
  }
  return { total: supply, colors, unknown };
}

/** Untapped mana sources: how many known ones, how many unknown, and how many can make each type. */
export function manaSummary(
  view: PlayerView,
  index: CardLookup,
  overrides: OverrideLookup,
): { sources: number; unknown: number; colors: Record<string, number> } {
  let sources = 0;
  let unknown = 0;
  const colors: Record<string, number> = {};
  for (const profile of untappedProfiles(view, index, overrides)) {
    if (profile.kind === 'unknown') {
      unknown++;
      continue;
    }
    if (profile.partial) unknown++;
    sources++;
    const types = new Set(profile.choices.flat());
    for (const m of types) colors[m] = (colors[m] ?? 0) + 1;
  }
  return { sources, unknown, colors };
}
