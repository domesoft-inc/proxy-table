// Abilities given to what is not on the battlefield, which the layers do not work out (layers.ts is about
// permanents only); characteristics.ts adds them before it reads the keywords.
//
// A spell on the stack has what a rule says spells like it have ("instant and sorcery spells you cast
// have storm", CR 611.3a; RuleModIR spellsHave, of a permanent, an emblem or a resolved effect),
// sunburst that an effect gave to this spell (CR 702.44a; what an effect fixed on a permanent spell goes
// on to the permanent, CR 400.7a), and every ability a static ability says of spells ("instant and
// sorcery spells you control have lifelink"): the source of the damage is the spell (CR 702.15b). The
// other abilities a resolved effect gives a spell are of use on the permanent it becomes.
//
// A card in its owner's hand or graveyard has what a rule says of such cards ("each creature card in your
// graveyard has unearth {2}", RuleModIR cardsHave) and what a resolved effect gave that very card (CR
// 611.2c). The ways to cast a card from a graveyard are asked for by castWays.ts, of the half to cast.
import type { CostSymbol } from '@proxytable/shared';
import { clone } from './clone.js';
import type { AbilityIR, CostIR, ObjectFilter, OwnCost, RuleModIR } from './ir.js';
import { YARD_WAYS } from './ir.js';
import { KEYWORDS } from './keywords.js';
import type { CardLibrary } from './library.js';
import { findDef } from './library.js';
import { matchBody, matchesObjectFilter } from './layers.js';
import { ruleBoard } from './rules.js';
import type { CastHow, Derived, GameState, ObjId, Seat } from './state.js';
import { cardOf, findObject, readTurnLog } from './state.js';
import { mayLend, staticEffects, staticInfo } from './statics.js';
import { costText } from './text/explain.js';

type Rule = Extract<RuleModIR, { k: 'spellsHave' | 'cardsHave' }>;
/** A rule in force that gives abilities, and whose it is. */
interface Gift { rule: Rule; seats: readonly Seat[]; source: ObjId | null }
/** The gifts in force, worked out when first asked for: characteristics.ts makes one for each question it answers. */
export type Gifts = () => readonly Gift[];

const gives = (r: RuleModIR): r is Rule => r.k === 'spellsHave' || r.k === 'cardsHave';

/** What such a rule stands on may be a card in a graveyard ("as long as there are ..."): while the rules are read, such a card has only its own abilities. */
let reading = false;
/** Whether that is so now: what is worked out then is not kept for other questions (rules.charsOnBoard). */
export const readingGifts = (): boolean => reading;

export function giftsIn(state: GameState, lib: CardLibrary): Gifts {
  let known: readonly Gift[] | null = null;
  return () => {
    if (known !== null) return known;
    if (reading) return [];
    const out: Gift[] = [];
    for (const e of state.playerRules ?? []) if (gives(e.rule)) out.push({ rule: e.rule, seats: e.seats, source: e.source });
    // Hardly any game has such a permanent, and then no layers are worked out here.
    if (mayLend(state, lib)) {
      reading = true;
      try {
        for (const m of ruleBoard(state, lib).mods) if (gives(m.rule)) out.push({ rule: m.rule, seats: [m.src.controller], source: m.src.id });
      } finally {
        reading = false;
      }
    }
    return (known = out);
  };
}

/** The mana cost of an object as the cost of a keyword (CR 118.6: none for what has no mana cost), changed as the card says. */
function ownCostOf(state: GameState, lib: CardLibrary, d: Derived, own: OwnCost, parts: CostIR['parts']): CostIR | null {
  if (own.value) return { mana: [{ kind: 'generic', n: d.manaValue }], parts };
  const obj = findObject(state, d.id);
  const card = obj ? cardOf(state, obj) : undefined;
  const def = card ? findDef(lib, card.def) : null;
  if (d.manaCost.length === 0 && (def?.faces[obj?.face === 'back' ? 1 : 0]?.noManaCost ?? true)) return null;
  let less = own.less ?? 0;
  const mana = d.manaCost.flatMap((s): CostSymbol[] => {
    if (s.kind !== 'generic' || less === 0) return [s];
    const off = Math.min(less, s.n);
    less -= off;
    return s.n > off ? [{ ...s, n: s.n - off }] : [];
  });
  return { mana: mana.length === 0 ? [{ kind: 'generic', n: 0 }] : mana, parts: [...parts, ...(own.plus ?? [])] };
}

/** The ability as this object has it: with its own mana cost where the card says so; null when it has none. */
function madeFor(state: GameState, lib: CardLibrary, d: Derived, ability: AbilityIR, own: OwnCost | undefined): AbilityIR | null {
  if (own === undefined || (ability.kind !== 'keyword' && ability.kind !== 'activated')) return ability;
  const cost = ownCostOf(state, lib, d, own, ability.cost?.parts ?? []);
  if (cost === null) return null;
  const text = ability.kind === 'keyword' ? KEYWORDS[ability.kw].name + ' ' + costText(cost) : 'Scavenge ' + costText({ mana: cost.mana as CostSymbol[], parts: [] });
  return { ...clone(ability), cost, span: { line: 0, from: 0, to: text.length, text } };
}

const fits = (state: GameState, f: ObjectFilter, d: Derived, you: Seat, g: Gift): boolean => matchBody(state, f, d, you, g.source);

/** How a spell on the stack was cast: from where, and whether mana from a Treasure was spent on it (CR 601.2a, 601.2h). */
export function castHow(state: GameState, id: ObjId): CastHow | null {
  const st = findObject(state, id)?.stack;
  return st?.kind === 'spell' ? { from: st.castFrom, ...(st.paid.mana.some((u) => u.treasure) ? { treasure: true as const } : {}), ...(st.paid.mana.some((u) => u.artifact) ? { artifact: true as const } : {}) } : null;
}

/** Whether a spell cast like this is one the rule speaks of: from where, and with what mana. */
const castSo = (rule: Extract<Rule, { k: 'spellsHave' }>, how: CastHow): boolean =>
  (rule.from === undefined || (rule.from === 'notHand' ? how.from !== null && how.from !== 'hand' : rule.from === how.from)) && (rule.manaFrom === undefined || (rule.manaFrom === 'artifact' ? how.artifact === true : how.treasure === true));

/** "The first creature spell you cast each turn", "the next spell you cast this turn": whether this is the nth such spell its caster casts this turn (CR 601.2i), also before it is cast. */
function isNth(state: GameState, d: Derived, seat: Seat, rule: Extract<Rule, { k: 'spellsHave' }>, source: ObjId | null): boolean {
  if (rule.nth === undefined) return true;
  const log = readTurnLog(state);
  // (Only what is out of the ordinary is noted: any other was cast from a hand.)
  const cast = (log?.asCast ?? []).filter((x) => x.controller === seat && castSo(rule, log?.castHow?.[x.id] ?? { from: 'hand' }) && matchBody(state, rule.spells, x, seat, source));
  const at = cast.findIndex((x) => x.id === d.id);
  return (at < 0 ? cast.length : at) === rule.nth - 1;
}

/** What the rules in force give a spell this seat casts or controls, or a card it is about to cast. */
export function giftsToSpell(state: GameState, lib: CardLibrary, d: Derived, seat: Seat, gifts: Gifts): AbilityIR[] {
  const how = castHow(state, d.id) ?? { from: d.zone };
  return gifts().flatMap((g) => (g.rule.k === 'spellsHave' && g.seats.includes(seat) && castSo(g.rule, how)
    && fits(state, g.rule.spells, d, seat, g) && isNth(state, d, seat, g.rule, g.source) ? madeFor(state, lib, d, g.rule.ability, g.rule.own) ?? [] : []));
}

/** What the rules in force give a card in its owner's hand or graveyard, looked at as d. */
export function giftsToCard(state: GameState, lib: CardLibrary, d: Derived, gifts: Gifts): AbilityIR[] {
  const obj = findObject(state, d.id);
  if (obj?.kind !== 'card' || (obj.zone !== 'hand' && obj.zone !== 'graveyard' && obj.zone !== 'exile')) return [];
  return gifts().flatMap((g) => (g.rule.k === 'cardsHave' && g.rule.zone === obj.zone && (g.rule.everyone || g.seats.includes(obj.owner))
    && fits(state, g.rule.cards, d, obj.owner, g) ? madeFor(state, lib, d, g.rule.ability, g.rule.own) ?? [] : []));
}

/** Whether a keyword is one of the ways to cast a card from a graveyard, which castWays.ts asks for itself. */
export const isYardWay = (a: AbilityIR): boolean => a.kind === 'keyword' && (YARD_WAYS as readonly string[]).includes(a.kw);

/** What resolved effects gave this very card in a graveyard ("target creature card in your graveyard gains embalm until end of turn", CR 611.2c). */
export const lentToCard = (state: GameState, id: ObjId): AbilityIR[] =>
  state.effects.flatMap((e) => (e.modify.k === 'addAbilities' && 'locked' in e.affected && e.affected.locked.includes(id) ? e.modify.abilities : []));

/** Adds the abilities d, a spell on the stack or a card in a hand or graveyard, was given. charsOf: characteristics.chars, handed in so that this file does not import it. */
export function givenAbilities(state: GameState, lib: CardLibrary, d: Derived, charsOf: (id: ObjId) => Derived, gifts: Gifts): void {
  const given: AbilityIR[] = [];
  if (d.zone === 'hand' || d.zone === 'graveyard' || d.zone === 'exile') {
    given.push(...giftsToCard(state, lib, d, gifts).filter((a) => !isYardWay(a)));
    if (d.zone === 'graveyard') for (const a of lentToCard(state, d.id)) if (!isYardWay(a)) {
      const made = a.kind === 'keyword' && a.ownManaCost ? madeFor(state, lib, d, a, {}) : a;
      if (made) given.push(made);
    }
  } else {
    if (d.zone !== 'stack' || findObject(state, d.id)?.stack?.kind !== 'spell') return;
    given.push(...lentToCard(state, d.id).filter((a) => a.kind === 'keyword' && a.kw === 'sunburst'), ...giftsToSpell(state, lib, d, d.controller, gifts));
    for (const e of staticEffects(state, lib)) {
      if (e.modify.k !== 'addAbilities' || !('filter' in e.affected)) continue;
      // "Noble creatures you control and Lesson spells you control": what it says of spells is one of its parts.
      const { filter } = e.affected;
      const ofSpells = filter.zone === 'stack' ? [filter] : (filter.anyOf ?? []).filter((f) => f.zone === 'stack');
      if (ofSpells.length === 0) continue;
      // Only while the permanent still has the ability that says it (CR 611.3a).
      const from = staticInfo(e)?.index ?? null;
      if (e.source !== null && from !== null && findObject(state, e.source)?.zone === 'battlefield' && !charsOf(e.source).abilities.some((a) => a.origin.k === 'printed' && a.origin.index === from)) continue;
      if (ofSpells.some((f) => matchesObjectFilter(state, f, d, e.controller, e.source, { lib }))) given.push(...e.modify.abilities);
    }
  }
  for (const ir of given) {
    d.abilities = [...d.abilities, { ir, origin: { k: 'rule', rule: 'given' } }];
    if (ir.kind === 'keyword' && !d.keywords.includes(ir.kw)) d.keywords = [...d.keywords, ir.kw];
  }
}
