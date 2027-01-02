// Mana "that a land an opponent controls could produce" (CR 106.7): the colours, or the types, of
// mana the lands of some players could make. Only what their mana abilities would add counts: not
// their costs, not whether they are tapped or could be activated now, not how much they make, and
// not what the mana may be spent on. A land whose own mana depends on other lands the same way
// makes what those could, so the answer is worked out for all lands together until nothing changes:
// two such lands with nothing else between them make nothing.
//
// A land whose mana line the reader left to the players still counts (byHand): the mana its line
// names, or, when the line names none the engine can tell, every colour (every type), so that the
// player picks rather than being told "none".
//
// An effect that changes what lands produce ("If a land is tapped for mana, it produces ... instead",
// CR 106.7, 106.12b) is applied to what each of them would make (tapMade.ts).
import { craftedWith } from './linked.js';
import { tally } from './state.js';
import { devotion } from './statics.js';
import { allChars } from './characteristics.js';
import { manaOfChosen } from './chosen.js';
import { identityInGame } from './commander.js';
import { countersOf } from './filterMore.js';
import { typesTapped } from './tapMade.js';
import { matchBody, matchesObjectFilter } from './layers.js';
import type { AbilityIR, AmongMana, LandsMana, Quantity, StepIR } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Derived, GameState, ManaType, ObjId, Seat } from './state.js';
import { COLORS, MANA_TYPES } from './state.js';
import { NUMBER_WORDS } from './text/lexer.js';
import { condition } from './triggers.js';

/** Whether choices of an addMana step is the "that a land ... could produce" form. */
export const isAmongMana = (choices: unknown): choices is AmongMana => typeof choices === 'object' && choices !== null && 'colorsOf' in choices;

/** The colours among the permanents, or the cards of the zone, spoken of (CR 105.2), as they are now. source: the one that says it, which "other" leaves out. */
export function colorsOf(state: GameState, lib: CardLibrary, seat: Seat, spec: AmongMana, source: ObjId | null): ManaType[] {
  const there = allChars(state, lib, spec.colorsOf.zone ?? 'battlefield').filter((d) => matchesObjectFilter(state, spec.colorsOf, d, seat, source)).flatMap((d) => d.colors);
  return COLORS.filter((c) => there.includes(c));
}

export function isLandsMana(choices: unknown): choices is LandsMana {
  return typeof choices === 'object' && choices !== null && !Array.isArray(choices) && 'lands' in choices;
}

/**
 * How much mana an ability of d would add now, where that can be told without a resolving effect:
 * a number, the counters on the land itself, or permanents counted on the battlefield ("for each
 * creature you control"). null: the engine cannot tell here.
 */
export function amountNow(state: GameState, lib: CardLibrary, d: Derived, board: readonly Derived[], q: Quantity): number | null {
  if (typeof q === 'number') return q;
  if ('countersOn' in q) return q.countersOn.t === 'self' ? countersOf(d.counters, q.kind) : null;
  // "where X is ~'s power".
  if ('stat' in q) return q.of.t !== 'self' ? null : q.stat === 'manaValue' ? d.manaValue : (q.stat === 'power' ? d.power : d.toughness) ?? 0;
  if ('count' in q) {
    const f = q.count;
    if ((f.zone ?? 'battlefield') !== 'battlefield' || f.controller === 'defendingPlayer' || f.controller === 'thatPlayer' || f.controller === 'controllerOfIt') return null;
    // A filter that speaks of the land itself ("with power less than ~'s power") is judged with the
    // land in view; one that speaks of anything else has nothing to stand on here.
    if (/"t":"(?!self")/.test(JSON.stringify(f))) return null;
    return tally(board.filter((o) => matchesObjectFilter(state, f, o, d.controller, d.id, { lib, all: board, look: (ref) => (ref.t === 'self' ? d : null) })));
  }
  return null;
}

/**
 * What a mana line the players carry out by hand could add, from its words; null when the line is
 * not such a line. Only a line that is a cost, a colon and then "Add ..." is taken for one (CR
 * 602.1a, 605.1a): the mana symbols that sentence adds, "any color" and "any type" are what it
 * names. A sentence that names none of those ("mana of the chosen color") could be anything: every
 * type, for the player to pick from. Its cost and its conditions do not matter (CR 106.7), but for whether the land is tapped for it.
 * Each output is whole, with as much mana as the words say ("{G}{G}", "two mana of any one color"):
 * an amount they do not say in a number is taken to be one.
 */
function byHand(ir: AbilityIR): { made: ManaType[][]; tap: boolean } | null {
  let text: string;
  if (ir.kind === 'unread') text = ir.text;
  else if (ir.kind === 'activated' && !ir.mana && ir.effect.steps.length > 0 && ir.effect.steps.every((s) => s.op === 'manual')) text = ir.span.text;
  else return null;
  // The colon between its cost and its effect: one inside quotation marks belongs to an ability the
  // line gives to something else ('Creatures you control have "{T}: Add {W}."'), which is not the land's.
  let colon = -1;
  let quoted = false;
  for (let i = 0; i < text.length && colon < 0; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === '“') quoted = true;
    else if (ch === '”') quoted = false;
    else if (ch === ':' && !quoted) colon = i;
  }
  const said = colon < 0 ? null : /^\s*add\b([^.]*)/i.exec(text.slice(colon + 1));
  if (!said) return null;
  // What is added is said first: the symbols right after "Add" ("{R} or {G}", "{B}{B}"), and what
  // the sentence goes on to do is no part of it ("..., then you may pay {G}": that is a payment).
  // With no symbol there, the words up to such a continuation are read instead.
  const whole = said[1] ?? '';
  const first = /^(?:\s|,|\bor\b|\band\b|\{[^}]*\})*/i.exec(whole)?.[0] ?? '';
  const sentence = whole.split(/\b(?:then|pays?|spend|if|unless|when|whenever)\b/i)[0] ?? '';
  const symbols = first.includes('{') ? first : sentence;
  const out: ManaType[][] = [];
  // "{R} or {G}", "{B}{B}, {B}{R}, or {R}{R}": one of them. "{R}, {G}, and {W}": all of it at once.
  const all = /\band\b/i.test(symbols) && !/\bor\b/i.test(symbols);
  for (const part of all ? [symbols] : symbols.split(/,|\bor\b/i)) {
    let ways: ManaType[][] = [[]];
    for (const symbol of part.matchAll(/\{([^}]*)\}/g)) {
      const halves = (symbol[1] ?? '').toUpperCase().split('/').filter((half): half is ManaType => (MANA_TYPES as readonly string[]).includes(half));
      // (Of a long row of hybrid symbols not every mix is worked out.)
      const kinds = [...new Set(halves)].slice(0, ways.length > 32 ? 1 : 2);
      if (kinds.length > 0) ways = ways.flatMap((w) => kinds.map((m) => [...w, m]));
    }
    out.push(...ways.filter((w) => w.length > 0));
  }
  // "{C} and one mana of any color" is one output: the symbols before it come with it.
  const any = /(?:(\band)\s+)?(?:\b([a-z]+|\d+)\s+)?mana\b/i.exec(sentence);
  const count = any?.[2]?.toLowerCase() ?? '';
  const often = Math.min(Math.max(NUMBER_WORDS[count] ?? (Number(count) || 1), 1), MAX_COUNTED);
  const before = any?.[1] !== undefined && out.length > 0 ? out.splice(0) : [[]];
  const each = (types: readonly ManaType[]): void => { for (const w of before) for (const m of types) out.push([...w, ...Array.from({ length: often }, () => m)]); };
  if (/\bany\b[^.]*\bcolou?rs?\b/i.test(sentence)) each(COLORS);
  if (/\bany\b[^.]*\btypes?\b/i.test(sentence) || out.length === 0) each(MANA_TYPES);
  return { made: out, tap: /\{T\}/i.test(text.slice(0, colon)) };
}

/** The instruction a mana ability's "if ... instead" comes to right now; null when the engine cannot tell. */
export function branchNow(state: GameState, lib: CardLibrary, d: Derived, s: Extract<StepIR, { op: 'if' }>): StepIR | null {
  const holds = condition(state, lib, s.cond, { controller: d.controller, source: d.id });
  return holds === null ? null : (holds ? s.then : s.otherwise)?.steps[0] ?? null;
}

/** More mana at once than any effect asks about: what is beyond it is not counted. */
const MAX_COUNTED = 20;

/** What one land's mana abilities would add, given what every land is known to make so far. */
function ofLand(state: GameState, lib: CardLibrary, d: Derived, lands: readonly Derived[], known: Readonly<Record<string, ManaType[]>>, board: readonly Derived[]): ManaType[] {
  /** Each whole output: how much is made at once counts for "tapped for two or more mana" (tapMade.ts). */
  const outputs: ManaType[][] = [];
  /** The same of abilities with no {T} in their cost: the land is not tapped for that mana, so nothing that says so changes it (CR 106.12). */
  const untapped: ManaType[][] = [];
  for (const entry of d.abilities) {
    const ir = entry.ir;
    // A line left to the players: what its words say it adds (byHand).
    const hand = byHand(ir);
    if (hand !== null) { (hand.tap ? outputs : untapped).push(...hand.made); continue; }
    // Activated mana abilities (CR 605.1a).
    if (ir.kind !== 'activated' || !ir.mana) continue;
    let made: ManaType[][] = [[]];
    for (const said of ir.effect.steps) {
      const step = said.op === 'if' ? branchNow(state, lib, d, said) : said;
      if (step === null || step.op !== 'addMana') continue;
      // "Add {G} for each charge counter on ~" with no counter on it, or "for each creature you
      // control" with none, would add nothing now (CR 106.7), as would an amount of none; an amount
      // the engine cannot tell is taken to be some.
      const n = amountNow(state, lib, d, board, step.n);
      if (n !== null && n <= 0) continue;
      const c = step.choices;
      const ways: ManaType[][] = [];
      const out = { add: (m: ManaType): void => { ways.push([m]); } };
      if (c === 'anyColor') for (const m of COLORS) out.add(m);
      else if (c === 'chosenColor') for (const g of [...(step.or ?? []), ...manaOfChosen(d)]) ways.push([...g] as ManaType[]);
      else if (c === 'devotionColor') { for (const m of COLORS) if (devotion(state, lib, d.controller, m) > 0) out.add(m); }
      else if (c === 'commanderIdentity') {
        for (const m of identityInGame(state, lib, d.controller)) out.add(m);
      } else if (isAmongMana(c)) {
        for (const m of colorsOf(state, lib, d.controller, c, d.id)) out.add(m);
      } else if (typeof c === 'object' && 'eachColorAmong' in c) {
        // One of each of them, all at once: a single output (as effects/mana.ts makes it).
        const f = c.eachColorAmong;
        const there = (f.linkedTo !== undefined ? craftedWith(state, lib, d.id, f) : board.filter((o) => matchBody(state, f, o, d.controller, d.id))).flatMap((o) => o.colors);
        const whole = COLORS.filter((m) => there.includes(m));
        if (whole.length > 0) ways.push(whole);
      } else if (isLandsMana(c)) {
        for (const other of lands) {
          if ((c.lands === 'you') !== (other.controller === d.controller)) continue;
          if (c.basic && !other.supertypes.includes('basic')) continue;
          if (c.subtype !== undefined && !other.subtypes.includes(c.subtype)) continue;
          for (const m of known[other.id] ?? []) if (c.of === 'type' || m !== 'C') out.add(m);
        }
      } else for (const g of c) ways.push([...g] as ManaType[]);
      if (ways.length === 0) continue;
      const often = Math.min(n ?? 1, MAX_COUNTED);
      const next = new Map<string, ManaType[]>();
      for (const a of made) for (const g of ways) { const all = [...a, ...Array.from({ length: often }, () => g).flat()]; next.set([...all].sort().join(''), all); }
      made = [...next.values()];
    }
    (ir.cost.tap ? outputs : untapped).push(...made);
  }
  const types = [...typesTapped(state, lib, d, outputs, board), ...untapped.flat()];
  return MANA_TYPES.filter((m) => types.includes(m));
}

/** What each land on the battlefield could produce (CR 106.7). */
function eachLand(state: GameState, lib: CardLibrary): { lands: Derived[]; known: Record<string, ManaType[]> } {
  const board = allChars(state, lib, 'battlefield');
  const lands = board.filter((d) => d.types.includes('land'));
  let known: Record<string, ManaType[]> = {};
  // Until a round changes no land's types. An effect on a whole output ("two or more mana ... {C} instead") may take a type
  // away as well as add one, so lands that hang on each other could go round for ever: a state met before ends it too.
  const met = new Set<string>();
  for (let round = 0; round <= lands.length * MANA_TYPES.length; round++) {
    const next: Record<string, ManaType[]> = {};
    for (const d of lands) next[d.id] = ofLand(state, lib, d, lands, known, board);
    known = next;
    const key = lands.map((d) => (next[d.id] as ManaType[]).join('')).join();
    if (met.has(key)) break;
    met.add(key);
  }
  return { lands, known };
}

/** "Each land your opponents control that could produce {C}": how many there are. */
export function landsMaking(state: GameState, lib: CardLibrary, seat: Seat, type: ManaType): number {
  const { lands, known } = eachLand(state, lib);
  return tally(lands.filter((d) => d.controller !== seat && (known[d.id] ?? []).includes(type)));
}

/**
 * The mana a land that seat controls (lands 'you') or that an opponent of seat controls could
 * produce: colours only for of 'color' (colourless is a type, not a colour: CR 106.1b), every type
 * for of 'type'. In the order W, U, B, R, G, C; empty when there is none (CR 106.5).
 */
export function landsCouldProduce(state: GameState, lib: CardLibrary, seat: Seat, spec: LandsMana): ManaType[] {
  const { lands, known } = eachLand(state, lib);
  const out = new Set<ManaType>();
  for (const d of lands) {
    if ((spec.lands === 'you') !== (d.controller === seat)) continue;
    if (spec.basic && !d.supertypes.includes('basic')) continue;
    if (spec.subtype !== undefined && !d.subtypes.includes(spec.subtype)) continue;
    for (const m of known[d.id] ?? []) if (spec.of === 'type' || m !== 'C') out.add(m);
  }
  return MANA_TYPES.filter((m) => out.has(m));
}
