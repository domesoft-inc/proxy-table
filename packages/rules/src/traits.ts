// The rarer things a description asks of an object (ir.ts Trait), judged for every matcher at once
// (filterMore.ts): kicked, of two colours at once, owned by another player, its own
// numbers against each other, a coloured symbol in its mana cost.
import type { CostSymbol } from '@proxytable/shared';
import type { ObjectFilter, Trait } from './ir.js';
import { LAND_SUBTYPES } from './ir.js';
import { isForetold } from './foretell.js';
import { paidExtra, wasKicked } from './kicker.js';
import type { CardLibrary } from './library.js';
import { faceOf } from './library.js';
import type { Derived, GameObject, GameState, ObjId, Seat } from './state.js';
import { attackedLastTurn, happened, howMany, readTurnLog } from './state.js';
import { allChars, chars } from './characteristics.js';
import { castBy, castFromZone, enteredFrom } from './castRecord.js';
import { chosenFor } from './chosen.js';
import { twoSided } from './cloak.js';
import { attackingPlayer, monarchOf } from './monarch.js';
import { matchesFilter } from './triggers.js';

/** Whether a card of this name has an Adventure (CR 716.1). */
export const hasAdventure = (lib: CardLibrary, name: string): boolean => name !== '' && Object.values(lib.defs).some((def) => def.two === 'adventure' && faceOf(def, 'front').name === name);

/** Under whose control it entered (CR 110.2a). A change of control by an effect leaves GameObject.controller as it was (heldBy); of what has gone again the turn's log tells. */
const enteredUnder = (state: GameState, d: Derived): Seat => {
  const obj = state.objects[d.id];
  return obj?.zone === 'battlefield' ? obj.controller : (readTurnLog(state)?.asEntered?.find((x) => x.id === d.id) ?? d).controller;
};

/** Whether d has every trait asked for; you is whose description it is. */
export function hasTrait(state: GameState, t: Trait, d: Derived, you: Seat | undefined, lib?: CardLibrary, again?: (g: ObjectFilter, other: Derived) => boolean, all?: readonly Derived[], source?: ObjId | null, enchanted: Seat | null = null): boolean {
  if (t.twoFaces && !(lib && state.objects[d.id] && twoSided(state, lib, state.objects[d.id] as GameObject))) return false;
  if (t.transformed && !(d.zone === 'battlefield' && state.objects[d.id]?.face === 'back')) return false;
  if (t.activeHeld && !(d.zone === 'battlefield' && d.controller === state.turn.active && (state.objects[d.id]?.controlSinceTurn ?? state.turn.number) < state.turn.number)) return false;
  if (t.enteredYours && enteredUnder(state, d) !== you) return false;
  if (t.hostHas) {
    const has = t.hostHas;
    if (!again || !(all ?? (lib ? allChars(state, lib, 'battlefield') : [])).some((x) => x.controller === d.controller && again(has, x))) return false;
  }
  if (t.monarchs && monarchOf(state) !== d.controller) return false;
  if (t.blocksYours && !(state.turn.combat?.blockers.find((b) => b.id === d.id)?.blocking ?? []).some((id) => state.objects[id]?.zone === 'battlefield' && you !== undefined && (all?.find((x) => x.id === id)?.controller ?? state.objects[id]?.controller) === you)) return false;
  if (t.attackedYou && !(d.zone === 'battlefield' && you !== undefined && (readTurnLog(state)?.attackedWhom?.[d.id] ?? []).includes(you))) return false;
  if (t.alone && !(state.turn.combat?.attackers.length === 1 && state.turn.combat.attackers[0]?.id === d.id && howMany(state.objects[d.id]) === 1)) return false;
  if (t.on) {
    const at = state.objects[d.id]?.attachedTo;
    const host = at && 'obj' in at ? (all?.find((x) => x.id === at.obj) ?? (lib && state.objects[at.obj]?.zone === 'battlefield' ? chars(state, lib, at.obj) : undefined)) : undefined;
    if (!host || (t.on !== 'permanent' && !host.types.includes(t.on))) return false;
  }
  if (t.attackedLastTurn && !attackedLastTurn(state, d.id)) return false;
  if (t.attackingChosen) {
    const on = source ? chosenFor(state, source).player : undefined;
    const at = state.turn.combat?.attackers.find((a) => a.id === d.id)?.target;
    if (on === undefined || !at || !('player' in at) || at.player !== on) return false;
  }
  if (t.isHost) {
    const on = source ? state.objects[source]?.attachedTo : undefined;
    if (!on || !('obj' in on) || on.obj !== d.id) return false;
  }
  if (t.attackingHost) {
    const at = state.turn.combat?.attackers.find((a) => a.id === d.id)?.target;
    if (enchanted === null || !at || !('player' in at) || at.player !== enchanted) return false;
  }
  if (t.only) {
    const f = t.only;
    if (!lib || allChars(state, lib, 'battlefield').some((o) => o.id !== d.id && o.controller === d.controller && matchesFilter(state, f, o, { controller: d.controller, source: null }))) return false;
  }
  if (t.attackingA) {
    const at = state.turn.combat?.attackers.find((a) => a.id === d.id)?.target;
    if (!at || !('obj' in at) || !(all?.find((x) => x.id === at.obj) ?? (lib && state.objects[at.obj]?.zone === 'battlefield' ? chars(state, lib, at.obj) : undefined))?.types.includes(t.attackingA)) return false;
  }
  if (t.attackingWho && !attackingPlayer(state, d.id, t.attackingWho)) return false;
  if (t.foeProtects) {
    const by = d.zone === 'battlefield' ? state.objects[d.id]?.protector : undefined;
    if (by === undefined || you === undefined || by === you) return false;
  }
  if (t.noLandTypeOf) {
    const kin = t.noLandTypeOf;
    const mine = d.subtypes.filter((s) => LAND_SUBTYPES.has(s.toLowerCase()));
    if (!lib || you === undefined || allChars(state, lib, 'battlefield').some((o) => o.id !== d.id && o.subtypes.some((s) => mine.includes(s)) && matchesFilter(state, kin, o, { controller: you, source: source ?? null }))) return false;
  }
  if (t.colorOfHost) {
    const to = source ? state.objects[source]?.attachedTo : undefined;
    const host = to && 'obj' in to ? all?.find((x) => x.id === to.obj) ?? (lib ? chars(state, lib, to.obj) : undefined) : undefined;
    if (!host || !host.colors.some((c) => d.colors.includes(c))) return false;
  }
  if (t.nameless && d.name !== '') return false;
  if (t.enchants && !d.abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'enchant' && JSON.stringify(a.ir.filter) === JSON.stringify({ types: [t.enchants] }))) return false;
  if (t.controllerYard !== undefined && (state.zones.graveyard[d.controller]?.length ?? 0) < t.controllerYard) return false;
  if (t.colorOfLastSpell) {
    const last = (readTurnLog(state)?.asCast ?? []).at(-1);
    if (!last || !last.colors.some((c) => d.colors.includes(c))) return false;
  }
  if (t.plusByYou && !(readTurnLog(state)?.plusPut ?? []).some((x) => x.at === d.id && x.by === you)) return false;
  // Nothing stays on the stack from one turn to the next (CR 500.2).
  if (t.castThisTurn && !((d.zone === 'stack' || (d.zone === 'battlefield' && (readTurnLog(state)?.entered?.includes(d.id) ?? false))) && typeof castBy(state, d.id) === 'number')) return false;
  if (t.unpaid && (state.objects[d.id]?.castMana ?? []).length > 0) return false;
  if (t.fromYard && enteredFrom(state, d.id) !== 'graveyard' && castFromZone(state, d.id) !== 'graveyard') return false;
  if (t.uncast && (state.objects[d.id]?.kind ?? d.kind) !== 'spellCopy') return false;
  if (t.fought && !hasFought(state, t.fought, d, lib, again)) return false;
  if (t.most) {
    const { stat, least } = t.most;
    const mine = d[stat];
    // Worked out once for everything asked about in one look at the board (layers give it).
    const board = all ?? (lib ? allChars(state, lib, 'battlefield') : null);
    if (board === null || mine === null || d.zone !== 'battlefield') return false;
    if (board.some((x) => { const v = x[stat]; return x.types.includes('creature') && v !== null && (least ? v < mine : v > mine); })) return false;
  }
  if (t.colorWith) {
    // "A creature you control" is no other one: it shares its colors with itself too, unless it has none (CR 105.2).
    const other = t.colorWith;
    const board = all ?? (lib ? allChars(state, lib, 'battlefield') : []);
    if (!again || !board.some((x) => x.colors.some((c) => d.colors.includes(c)) && again(other, x))) return false;
  }
  if (t.nameWith) {
    const like = t.nameWith;
    if (!again || !lib || d.name === '' || !allChars(state, lib, like.zone ?? 'battlefield').some((x) => x.id !== d.id && x.name === d.name && again(like, x))) return false;
  }
  const spell = state.objects[d.id]?.stack;
  if (t.castFrom && !(spell?.kind === 'spell' && spell.castFrom === t.castFrom)) return false;
  if (t.oneTarget && new Set((spell?.targets ?? []).flat().map((x) => ('obj' in x ? x.obj : x.player))).size !== 1) return false;
  if (t.targetsPlayer && !spell?.targets.some((req) => req.some((x) => 'player' in x))) return false;
  if (t.nthCast !== undefined && (readTurnLog(state)?.asCast ?? [])[t.nthCast - 1]?.id !== d.id) return false;
  // CR 702.194b: an additional cost of it was paid, and that is teamwork.
  if (t.teamwork && !(state.objects[d.id]?.stack && paidExtra(state.objects[d.id]) && JSON.stringify(d.abilities).includes('"team":true'))) return false;
  if (t.kicked && !(state.objects[d.id]?.stack && wasKicked(state.objects[d.id]))) return false;
  if (t.colorsAll && !t.colorsAll.every((c) => d.colors.includes(c))) return false;
  if (t.notYours && (you === undefined || d.owner === you)) return false;
  if (t.own) {
    const [a, b] = [d[t.own.stat], d[t.own.than]];
    if (a === null || b === null) return false;
    const holds = t.own.cmp === '>' ? a > b : t.own.cmp === '<' ? a < b : t.own.cmp === '>=' ? a >= b : t.own.cmp === '<=' ? a <= b : t.own.cmp === '=' ? a === b : a !== b;
    if (!holds) return false;
  }
  if (t.base && (d.basePower !== t.base[0] || d.baseToughness !== t.base[1])) return false;
  // Its name is that of an adventurer card's own half: also a copy's (CR 707.2), and never a face-down permanent's (708.2).
  if (t.adventure && !(lib && hasAdventure(lib, d.name))) return false;
  if (t.taps && !d.abilities.some((a) => a.ir.kind === 'activated' && a.ir.cost.tap === true)) return false;
  if (t.manaCosts) {
    const plain = (c: readonly CostSymbol[]): string => JSON.stringify(c.filter((s) => !(s.kind === 'generic' && s.n === 0)));
    // (A token has no mana cost unless it copies one: none has it written as {0}, CR 202.1b.)
    const o = state.objects[d.id];
    const def = o?.card ? lib?.defs[state.cards[o.card]?.def ?? ''] : undefined;
    if ((plain(d.manaCost) === '[]' && (!o || !def || faceOf(def, o.face).noManaCost)) || !t.manaCosts.some((c) => plain(c) === plain(d.manaCost))) return false;
  }
  if (t.foretold && !isForetold(state.objects[d.id])) return false;
  if (t.companion && !d.abilities.some((a) => a.ir.kind === 'deckRule' && a.ir.rule === 'doctorsCompanion')) return false;
  if (t.activates && !d.abilities.some((a) => a.ir.kind === 'activated' && (t.activates === 'any' || a.ir.mana !== true))) return false;
  if (t.makesMana && !d.abilities.some((a) => (a.ir.kind === 'activated' || a.ir.kind === 'triggered') && 'mana' in a.ir && a.ir.mana === true)) return false;
  if (t.loyalty) {
    const said = state.objects[d.id]?.stack?.ability;
    if (said?.kind !== 'activated' || said.loyalty === undefined) return false;
  }
  if (t.controllerDid && happened(state, t.controllerDid, 'you', d.controller) === 0) return false;
  const like = t.sharesColor;
  if (like && !(lib && you !== undefined && d.colors.length > 0 && allChars(state, lib, 'battlefield').some((o) => o.id !== d.id && o.colors.some((c) => d.colors.includes(c)) && matchesFilter(state, like, o, { controller: you, source: null })))) return false;
  const named = t.sharesName;
  if (named && !(lib && you !== undefined && d.name !== '' && allChars(state, lib, named.zone ?? 'battlefield').some((o) => o.id !== d.id && o.name === d.name && matchesFilter(state, named, o, { controller: you, source: source ?? null })))) return false;
  if (t.controllerHitBy) {
    // (The turn's log keeps these facts where a card asks for them: triggers.ts noteTimed.)
    const by = new Set<ObjId>();
    const { filter } = t.controllerHitBy.turnEvents;
    for (const f of (readTurnLog(state)?.timed ?? []) as { ev?: string; combat?: boolean; player?: Seat | null; subject?: Derived | null }[]) {
      if (f.ev === 'dealsDamage' && f.combat && f.player === d.controller && f.subject && (!filter || matchesFilter(state, filter, f.subject, { controller: you ?? d.controller, source: source ?? null }))) by.add(f.subject.id);
    }
    if (by.size < t.controllerHitBy.n) return false;
  }
  if (t.symbolsIn !== undefined && d.manaCost.filter((s) => /"[WUBRG]"/.test(JSON.stringify(s))).length < t.symbolsIn) return false;
  if (t.cardIs) {
    const o = state.objects[d.id];
    const def = o?.card ? lib?.defs[state.cards[o.card]?.def ?? ''] : undefined;
    if (!o || !def || !faceOf(def, o.face).types.includes(t.cardIs)) return false;
  }
  const symbol = t.symbol;
  return symbol === undefined || d.manaCost.some((s) => JSON.stringify(s).includes('"' + symbol + '"'));
}

/** By the turn's log: it was among the blockers, or also blocked itself; and by what, as that is, or as it was when it left (CR 509.1g, 608.2h). */
function hasFought(state: GameState, f: NonNullable<Trait['fought']>, d: Derived, lib: CardLibrary | undefined, again: ((g: ObjectFilter, other: Derived) => boolean) | undefined): boolean {
  if (d.zone !== 'battlefield') return false;
  const log = readTurnLog(state);
  const blocks = log?.blocks ?? {};
  const against = [...Object.entries(blocks).filter(([, by]) => by.includes(d.id)).map(([id]) => id), ...(f.as === 'either' ? blocks[d.id] ?? [] : [])];
  const by = f.by;
  if (by === undefined) return against.length > 0 || (f.as === 'either' && blocks[d.id] !== undefined);
  return against.some((id) => {
    const now = state.objects[id]?.zone === 'battlefield' && lib ? chars(state, lib, id) : log?.asDied?.find((x) => x.id === id) ?? log?.asGone?.find((x) => x.d.id === id)?.d;
    return now !== undefined && again !== undefined && again(by, now);
  });
}
