// State-based actions (CR 704, 104.3).
//
// Stage 1 item E. performSBAs is one pass of CR 704.3: it finds every state-based action that
// applies to the state as it is, then performs them all at the same time (the moves go to
// zones.moveObjects together). priority.advance calls it until it returns false. The two actions
// that need a player's choice, the legend rule (CR 704.5j) and a commander's return to the
// command zone (CR 704.6d, 903.9a), queue an 'sbaChoice' task that asks when it runs.
//
// Covered: CR 704.5a-d, f-j, m, n, p, q and 704.6c-d. Not covered: 704.5e (spell copies; zones
// makes them cease to exist as they leave the stack), k (world rule), r-aa.
import { isBestowed, unattach } from './bestow.js';
import { ask, makePrompt, pushTask, pushTasks, takeAnswers } from './agenda.js';
import { checkAscend, checkStoried } from './blessing.js';
import { settleDestruction } from './destruction.js';
import type { OrderAsk } from './replace.js';
import { orderPrompt } from './replace.js';
import { chooseProtector, protectorOptions } from './battles.js';
import * as characteristics from './characteristics.js';
import { leaveCombatUnlessCreature } from './combat.js';
import type { AnswerChecker, SbaModule } from './contracts.js';
import { emit, eventsSince } from './events.js';
import { partnerOf } from './filterMore.js';
import { matchBody } from './layers.js';
import { couldBeThere, type CardLibrary } from './library.js';
import type { Leaving } from './multiplayer.js';
import { eliminatePlayers } from './multiplayer.js';
import { cantLose, cantLoseToLife, cantWin, conditionHolds, heldOn, isProtected, objectCant, protectedByStatic } from './playerRules.js';
import type { Answer, AnswerOf, Prompt } from './prompts.js';
import type { RuleBoard } from './rules.js';
import { hasRuleOfOwn, lethalSize, protectedFrom, ruleBoard } from './rules.js';
import type { Derived, GameObject, GameState, MoveCause, MoveRequest, ObjId, Seat, Task, TaskOf, ZoneName } from './state.js';
import {
  apnapOrder, findObject, hasKeyword, hasSubtype, hasSupertype, hasType, isCommander, isPlaying, makeMoveRequest,
  objectsIn, opponentsOf, playerOf, task,
} from './state.js';
import { collect, compare, syncTurnLog } from './triggers.js';
import * as zones from './zones.js';
import { settleDayNight } from './dayNight.js';
import { checkDungeons, dungeonsEnding } from './dungeons.js';
import { checkEngines } from './speed.js';

/** The state-based actions this module performs, by rule number. */
export type SbaRule =
  | '704.5a' | '704.5b' | '704.5c' | '704.5d' | '704.5f' | '704.5g' | '704.5h' | '704.5i' | '704.5j'
  | '704.5m' | '704.5n' | '704.5p' | '704.5q' | '704.6c' | '704.6d' | '704.5s' | '704.5y' | '310.7' | '310.11';

/** Everything one pass found, before any of it is done. */
export interface SbaFindings {
  /** CR 704.5a-c, 704.6c, in seat order. */
  losers: (Leaving & { rule: SbaRule })[];
  /** Objects that leave their zone, at most one entry per object. */
  moves: { obj: ObjId; to: ZoneName; cause: MoveCause; rule: SbaRule }[];
  /** Attachments that end without the permanent moving (CR 704.5n, 704.5p). */
  unattach: { obj: ObjId; rule: SbaRule }[];
  /** CR 704.5q: n +1/+1 and n -1/-1 counters come off. */
  cancel: { obj: ObjId; n: number }[];
  /** CR 704.5j: each group is one player's legendary permanents with one name, oldest first. */
  legend: { controller: Seat; objs: ObjId[] }[];
  /** CR 310.11: battles whose controller has to choose a new protector. */
  protect: ObjId[];
  /** CR 704.6d: commanders whose owner is to be asked, in APNAP order of owners. */
  commanderAsk: ObjId[];
}

/** The objects already waiting in a queued sbaChoice task, so that a second pass does not ask twice. */
function queuedChoices(state: GameState): Set<ObjId> {
  const ids = new Set<ObjId>();
  for (const t of state.agenda) if (t.k === 'sbaChoice') for (const id of t.objs) ids.add(id);
  return ids;
}

interface AttachVerdict { legal: boolean; rule: SbaRule; leaves: boolean }

/** Whether a permanent may stay attached to what it is attached to; null when no attachment rule concerns it. */
function attachmentLegal(state: GameState, lib: CardLibrary, d: Derived, byId: ReadonlyMap<ObjId, Derived>, bestowed = false): AttachVerdict | null {
  const to = d.attachedTo;
  if (hasSubtype(d, 'Aura')) {
    // CR 702.103f: a bestowed Aura on something illegal becomes unattached instead, and with that a creature again (bestow.ts).
    const verdict = (legal: boolean): AttachVerdict => ({ legal, rule: '704.5m', leaves: !bestowed });
    // CR 704.5m, 303.4c-d: an Aura not attached, attached to itself or to something gone, a
    // creature Aura, or one whose enchant ability does not allow what it enchants.
    if (to === null || hasType(d, 'creature')) return verdict(false);
    const found = d.abilities.find((a) => a.ir.kind === 'keyword' && a.ir.kw === 'enchant')?.ir;
    const enchant = found && found.kind === 'keyword' ? found : null;
    const arg = (enchant?.arg ?? '').toLowerCase();
    if ('player' in to) {
      if (!isPlaying(state, to.player) || isProtected(state, to.player, d) || protectedByStatic([...byId.values()], to.player, d, conditionHolds(state, lib))) return verdict(false);
      if (!enchant) return verdict(true);
      if (arg.includes('opponent')) return verdict(to.player !== d.controller);
      return verdict(arg.includes('player'));
    }
    // An Aura on a card in a graveyard (CR 303.4a) stays while that card is there; the graveyard is not on the board.
    const put = state.objects[d.id]?.enchantsPut;
    if (enchant?.filter?.zone === 'graveyard' && put === undefined && state.objects[to.obj]?.zone === 'graveyard') return verdict(true);
    const host = byId.get(to.obj);
    if (!host || host.id === d.id) return verdict(false);
    // An Aura whose enchant ability now speaks of the one creature it put onto the battlefield (CR 303.4c).
    if (put !== undefined) return verdict(put === to.obj && hasType(host, 'creature') && !protectedFrom(state, host, d, true));
    // "Enchant creature card in a graveyard": no permanent is one (CR 303.4c).
    if (enchant?.filter?.zone === 'graveyard') return verdict(false);
    // Without enchant data (Stage 1 does not read text) anything that exists is accepted:
    // the engine does not throw away what it cannot read.
    if (!enchant) return verdict(true);
    // CR 702.16c: a permanent with protection from the Aura's quality can't be enchanted by it.
    if (protectedFrom(state, host, d, true)) return verdict(false);
    return verdict(mayEnchant(state, lib, d, host));
  }
  if (to === null) return null;
  const equipment = hasSubtype(d, 'Equipment');
  const fortification = hasSubtype(d, 'Fortification');
  if (equipment || fortification) {
    const verdict = (legal: boolean): AttachVerdict => ({ legal, rule: '704.5n', leaves: false });
    // CR 704.5n, 301.5c, 301.6: attached to a player, to nothing that exists, to itself, an
    // Equipment that is a creature, or to the wrong kind of permanent.
    if ('player' in to) return verdict(false);
    const host = byId.get(to.obj);
    if (!host || host.id === d.id) return verdict(false);
    // CR 702.16d: nor equipped by an Equipment it has protection from.
    if (equipment) return verdict(!hasType(d, 'creature') && hasType(host, 'creature') && !protectedFrom(state, host, d, true) && attachesOnly(state, lib, d, host));
    return verdict(hasType(host, 'land'));
  }
  // CR 704.5p: anything else attached becomes unattached.
  return { legal: false, rule: '704.5p', leaves: false };
}

/** Whether the enchant ability of an Aura allows this permanent, by all it says ("Enchant tapped creature": CR 303.4a, 702.5a); without one that was read everything is allowed. */
export function mayEnchant(state: GameState, lib: CardLibrary, aura: Derived, host: Derived): boolean {
  if (host.zone === 'battlefield' && objectCant(state, lib, host.id, 'beEnchanted', aura.id)) return false;
  const enchant = aura.abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'enchant' ? [a.ir] : []))[0];
  if (!enchant) return true;
  if (enchant.filter) return matchBody(state, enchant.filter, host, aura.controller, aura.id, { lib });
  return !/player|opponent/i.test(enchant.arg ?? '');
}

/** "~ can be attached only to a legendary creature" (CR 301.5c, 701.3a): what such an Equipment may be attached to. */
export function attachesOnly(state: GameState, lib: CardLibrary, d: Derived, host: Derived): boolean {
  if (d.subtypes.includes('Equipment') && objectCant(state, lib, host.id, 'beEquipped')) return false;
  return d.abilities.every((a) => a.ir.kind !== 'static' || a.ir.mods.every((m) => !('rule' in m) || m.rule.k !== 'attachOnly' || matchBody(state, m.rule.to, host, d.controller, d.id, { lib })));
}

/** CR 704.3: everything that applies right now. Pure: state is not changed. */
export function findSBAs(state: GameState, lib: CardLibrary): SbaFindings {
  const found: SbaFindings = { losers: [], moves: [], unattach: [], cancel: [], legend: [], commanderAsk: [], protect: [] };
  const moving = new Set<ObjId>();
  const move = (obj: ObjId, to: ZoneName, cause: MoveCause, rule: SbaRule): void => {
    if (moving.has(obj)) return;
    moving.add(obj);
    found.moves.push({ obj, to, cause, rule });
  };

  // Players (CR 704.5a-c, 704.6c); the first reason found is the one recorded.
  for (const p of state.players) {
    if (p.status !== 'playing') continue;
    // CR 101.2, 104.3: a player a rule says can't lose the game loses to none of these.
    const lose = (why: Leaving['why'], rule: SbaRule): void => { if (!cantLose(state, lib, p.seat)) found.losers.push({ seat: p.seat, why, rule }); };
    if (p.life <= 0 && !cantLoseToLife(state, lib, p.seat)) lose('life', '704.5a');
    else if (p.wonByDraw && !cantWin(state, lib, p.seat)) {
      // They win, so the others lose (CR 104.2b): "can't lose" does not stop a win, "can't win" does.
      for (const o of opponentsOf(state, p.seat)) found.losers.push({ seat: o, why: 'effect', won: true, rule: '704.5b' });
    } else if (p.drewFromEmpty) lose('drewFromEmpty', '704.5b');
    else if (p.poison >= 10) lose('poison', '704.5c');
    else if (Object.values(p.commanderDamage).some((n) => n >= state.settings.commanderDamageLoss)) lose('commanderDamage', '704.6c');
  }

  // CR 704.5d: a token anywhere but the battlefield ceases to exist (zones makes it cease as it moves).
  for (const zone of ['hand', 'library', 'graveyard', 'exile', 'command', 'stack'] as const) {
    for (const obj of objectsIn(state, zone)) {
      if (obj.kind === 'token') move(obj.id, 'exile', 'sba', '704.5d');
    }
  }

  const derived = characteristics.allChars(state, lib, 'battlefield');
  const byId = new Map<ObjId, Derived>(derived.map((d) => [d.id, d]));
  let board: RuleBoard | undefined;
  for (const d of derived) {
    const obj = findObject(state, d.id);
    if (!obj) continue;
    if (hasType(d, 'creature')) {
      const toughness = d.toughness ?? 0;
      const indestructible = hasKeyword(d, 'indestructible');
      if (toughness <= 0) {
        // CR 704.5f: not destruction, so indestructible does not help.
        move(d.id, 'graveyard', 'sba', '704.5f');
      } else if (d.damage > 0 && d.damage >= lethalSize(state, board ??= ruleBoard(state, lib, derived), d)) {
        // CR 704.5g, 702.12b.
        if (!indestructible) move(d.id, 'graveyard', 'destroy', '704.5g');
      } else if (obj.deathtouched) {
        // CR 704.5h, 702.2b.
        if (!indestructible) move(d.id, 'graveyard', 'destroy', '704.5h');
      }
    }
    // CR 704.5i, 306.9: Derived.loyalty is the loyalty counters on the battlefield.
    if (hasType(d, 'planeswalker') && (d.loyalty ?? 0) <= 0 && !hasRuleOfOwn(state, ruleBoard(state, lib), 'noLoyaltyRule', d)) move(d.id, 'graveyard', 'sba', '704.5i');

    const attach = attachmentLegal(state, lib, d, byId, isBestowed(obj));
    if (attach && !attach.legal) {
      if (attach.leaves) move(d.id, 'graveyard', 'sba', attach.rule);
      // "~ can't become unattached unless equipped creature leaves the battlefield" (CR 101.2).
      else if (!heldOn(state, lib, obj)) found.unattach.push({ obj: d.id, rule: attach.rule });
    }

    // CR 704.5s: a Saga whose last chapter has been reached is sacrificed, once none of its chapter
    // abilities is waiting or on the stack.
    if (d.subtypes.includes('Saga')) {
      const last = Math.max(0, ...d.abilities.flatMap((a) => (a.ir.kind === 'triggered' && a.ir.when.ev === 'chapter' ? a.ir.when.chapters ?? [] : [])));
      const isChapter = (a: { kind: string; when?: { ev: string } } | null): boolean => a !== null && a.kind === 'triggered' && a.when?.ev === 'chapter';
      const busy = state.pendingTriggers.some((t) => t.source === d.id && isChapter(t.ability))
        || objectsIn(state, 'stack').some((o) => o.stack?.source === d.id && isChapter(o.stack.ability as { kind: string; when?: { ev: string } } | null));
      if (last > 0 && (d.counters.lore ?? 0) >= last && !busy) move(d.id, 'graveyard', 'sacrifice', '704.5s');
    }

    // CR 310.7: no defense left, unless an ability it triggered (a Siege's defeat) is still to happen.
    // CR 310.11: a battle nobody attacks with no protector it may have gets one, or goes.
    if (hasType(d, 'battle')) {
      const waiting = state.pendingTriggers.some((t) => t.source === d.id)
        || objectsIn(state, 'stack').some((o) => o.stack?.source === d.id && o.stack.kind !== 'spell');
      const options = protectorOptions(state, d.subtypes, d.controller);
      if ((d.counters.defense ?? 0) <= 0) { if (!waiting) move(d.id, 'graveyard', 'sba', '310.7'); }
      else if ((obj.protector === undefined || !options.includes(obj.protector)) && !state.turn.combat?.attackers.some((a) => a.target !== null && 'obj' in a.target && a.target.obj === d.id)) {
        if (options.length === 0) move(d.id, 'graveyard', 'sba', '310.11');
        else found.protect.push(d.id);
      }
    }

    // CR 704.5q.
    const plus = d.counters['+1/+1'] ?? 0;
    const minus = d.counters['-1/-1'] ?? 0;
    if (plus > 0 && minus > 0) found.cancel.push({ obj: d.id, n: Math.min(plus, minus) });
  }

  // CR 704.5y: of one player's Roles on one permanent, only the newest stays.
  const roles = new Map<string, ObjId[]>();
  for (const d of derived) {
    if (!hasSubtype(d, 'Role') || moving.has(d.id) || d.attachedTo === null || !('obj' in d.attachedTo)) continue;
    const key = d.controller + '|' + d.attachedTo.obj;
    roles.set(key, [...(roles.get(key) ?? []), d.id]);
  }
  for (const group of roles.values()) {
    const oldestFirst = group.sort((a, b) => timestampOf(state, a) - timestampOf(state, b));
    for (const id of oldestFirst.slice(0, -1)) move(id, 'graveyard', 'sba', '704.5y');
  }

  // CR 704.5j: by controller and name. Permanents already leaving in this pass are left out;
  // a group that still has two or more members asks its controller.
  const queued = queuedChoices(state);
  let rules: RuleBoard | undefined;
  const groups = new Map<string, Derived[]>();
  for (const d of derived) {
    if (!hasSupertype(d, 'legendary') || moving.has(d.id)) continue;
    const obj = findObject(state, d.id);
    if (!obj) continue;
    const key = d.controller + '|' + d.name;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  for (const seat of apnapOrder(state)) {
    for (const all of groups.values()) {
      // "The 'legend rule' doesn't apply to creatures you control."
      const board = all.length < 2 ? null : (rules ??= ruleBoard(state, lib));
      const group = board ? all.filter((d) => !hasRuleOfOwn(state, board, 'noLegendRule', d)) : all;
      if (group.length < 2 || group[0]?.controller !== seat || group.some((d) => queued.has(d.id))) continue;
      const objs = [...group].sort((a, b) => timestampOf(state, a.id) - timestampOf(state, b.id)).map((d) => d.id);
      found.legend.push({ controller: seat, objs });
    }
  }

  // CR 704.6d, 903.9a: a commander in a graveyard or in exile whose owner has not already said
  // to leave it there. An owner whose StopPrefs answer yes for them gets it moved in this pass.
  for (const seat of apnapOrder(state)) {
    for (const zone of ['graveyard', 'exile'] as const) {
      const objs = zone === 'graveyard' ? objectsIn(state, zone, seat) : objectsIn(state, zone).filter((o) => o.owner === seat);
      for (const obj of objs) {
        if (!isCommander(state, obj) || obj.commanderStays || queued.has(obj.id)) continue;
        // "~ can't be put into the command zone from exile" (CR 101.1: the card says otherwise than CR 903.9a).
        if (zone === 'exile' && characteristics.chars(state, lib, obj.id).abilities.some(({ ir }) => ir.kind === 'static' && ir.mods.some((m) => 'rule' in m && m.rule.k === 'staysExiled'))) continue;
        if (playerOf(state, seat).stops.autoCommanderToCommand) move(obj.id, 'command', 'sba', '704.6d');
        else found.commanderAsk.push(obj.id);
      }
    }
  }
  return found;
}

function timestampOf(state: GameState, id: ObjId): number {
  return findObject(state, id)?.timestamp ?? 0;
}

/** Whether a pass would do or ask anything. */
function anything(f: SbaFindings): boolean {
  return f.losers.length + f.moves.length + f.unattach.length + f.cancel.length + f.legend.length + f.commanderAsk.length + f.protect.length > 0;
}

/** One pass of CR 704.3; see SbaModule in contracts.ts. */
export const performSBAs: SbaModule['performSBAs'] = (state, lib) => {
  if (state.result !== null) return false;
  // Not a state-based action, but checked at the same moments (CR 506.4).
  leaveCombatUnlessCreature(state, lib);
  // Nor is this one (CR 702.131b): the city's blessing, for a player with ascend and ten permanents.
  checkAscend(state, lib);
  checkStoried(state, lib);   // CR 702.195a
  // CR 702.179a.
  checkEngines(state, lib);
  // CR 704.5t: the ability of a dungeon's last room must be seen as waiting first.
  if (dungeonsEnding(state)) { collect(state, lib); checkDungeons(state); }
  // Nor these (CR 702.145c-g): day and night, and the permanents that turn over with them.
  settleDayNight(state, lib);
  // A battle that just lost its last counter triggers before it is looked at (CR 310.7, 603.2).
  // (Asked of all at once: one by one each would be worked out with everything that applies to it.)
  if (couldBeThere(state, lib, 'battle') && characteristics.allChars(state, lib).some((d) => d.types.includes('battle') && (findObject(state, d.id)?.counters.defense ?? 0) <= 0)) collect(state, lib);
  // The same for a Saga: the chapter its new lore counter set off must be seen as waiting (CR 704.5s).
  if (state.zones.battlefield.some((id) => (findObject(state, id)?.counters.lore ?? 0) > 0)) collect(state, lib);
  // What happened this turn is brought up to date first: a creature may live on it ("as long as you created a token").
  if (eventsSince(state, state.triggerCursor).some((e) => e.e.k === 'created' && e.e.zone === 'battlefield')) syncTurnLog(state, lib);
  // CR 702.95e: unpaired once it or its partner changes controller or stops being a creature. Before the check, so that a pair that has ended grants nothing in it.
  const pairs = state.zones.battlefield.flatMap((id) => { const o = findObject(state, id); return o?.paired ? [o] : []; });
  const ended = pairs.filter((o) => { const d = characteristics.chars(state, lib, o.id); return d.controller !== o.paired?.seat || !d.types.includes('creature') || partnerOf(state, o.id) === null; });
  for (const o of ended) { const mate = findObject(state, o.paired?.with ?? ''); if (mate?.paired?.with === o.id) delete mate.paired; delete o.paired; }
  let found = findSBAs(state, lib);
  // Nor does a creature die whose size counts what has just entered ("+X/+X, where X is the number of creatures that entered this turn").
  if (found.moves.some((m) => m.rule === '704.5f' || m.rule === '704.5g') && eventsSince(state, state.triggerCursor).some((e) => e.e.k === 'zone' && e.e.to === 'battlefield')
    && characteristics.allChars(state, lib, 'battlefield').some((d) => d.abilities.some((x) => x.ir.kind === 'static' && JSON.stringify(x.ir.mods).includes('"turned":')))) {
    syncTurnLog(state, lib);
    found = findSBAs(state, lib);
  }
  // What stands in for destruction by damage: a regeneration shield, an Aura with umbra armor (CR 701.19a, 702.89a).
  const destroyed = found.moves.filter((m) => m.rule === '704.5g' || m.rule === '704.5h');
  let saved = false;
  if (destroyed.length > 0) {
    const settled = settleDestruction(state, lib, destroyed.map((m) => m.obj), { byDamage: true }, state.saves ?? {});
    if ('ask' in settled) {
      // Of several its controller says which (CR 616.1) before anything of this check happens; then it is made again.
      if (state.agenda.some((t) => t.k === 'sbaChoice' && t.what === 'destroy')) return false;
      pushTask(state, { ...task({ k: 'sbaChoice', what: 'destroy', objs: [settled.about] }), memo: { options: settled.options, ask: settled.ask as never } });
      return true;
    }
    const { goes } = settled;
    const others = found.moves.filter((m) => !destroyed.includes(m));
    const auras = goes.filter((id) => !destroyed.some((m) => m.obj === id) && !others.some((m) => m.obj === id));
    saved = settled.saved.length > 0;   // One that was used keeps the check going.
    found.moves = [...others, ...destroyed.filter((m) => goes.includes(m.obj)), ...auras.map((obj) => ({ obj, to: 'graveyard' as const, cause: 'destroy' as const, rule: '704.5g' as const }))];
  }
  delete state.saves;

  // The flags are consumed by this check whether or not anything happens (CR 704.5b, 704.5h).
  const clearFlags = (): void => {
    for (const p of state.players) { p.drewFromEmpty = false; delete p.wonByDraw; }
    for (const id of state.zones.battlefield) {
      const obj = findObject(state, id);
      if (obj) obj.deathtouched = false;
    }
  };
  if (!anything(found)) {
    clearFlags();
    return saved;
  }

  // Everything below happens at the same moment (CR 704.3): what changes in place first, then
  // every move together, then the losses.
  // What leaves in this check is remembered as it was before any of it happened, with its counters of both kinds (CR 704.8).
  const leaving = new Set(found.moves.map((m) => m.obj));
  for (const { obj: id, n } of found.cancel) {
    const obj = findObject(state, id);
    if (!obj || leaving.has(id)) continue;
    for (const kind of ['+1/+1', '-1/-1']) {
      const left = (obj.counters[kind] ?? 0) - n;
      if (left > 0) obj.counters[kind] = left;
      else delete obj.counters[kind];
      emit(state, 'public', { k: 'counters', on: { obj: id }, kind, delta: -n });
    }
  }
  for (const { obj: id } of found.unattach) {
    const obj = findObject(state, id);
    if (!obj || obj.attachedTo === null) continue;
    const from = obj.attachedTo && 'obj' in obj.attachedTo ? obj.attachedTo.obj : undefined;
    unattach(obj);
    emit(state, 'public', { k: 'attach', obj: id, to: null, ...(from !== undefined ? { from } : {}) });
  }
  clearFlags();
  // What stands in for losing may be on a permanent that leaves in this very check (CR 704.3, 614.1).
  const before = found.losers.length > 0 && found.moves.length > 0 ? characteristics.allChars(state, lib, 'battlefield') : undefined;
  for (const id of found.protect) chooseProtector(state, lib, id);
  if (found.moves.length > 0) {
    const requests: MoveRequest[] = found.moves.map((m) =>
      makeMoveRequest(m.obj, m.to, m.cause, { commanderChoiceMade: m.to === 'command' }));
    zones.moveObjects(state, lib, requests);
  }
  if (found.losers.length > 0) eliminatePlayers(state, lib, found.losers, before);

  if (state.result === null) {
    const choices: Task[] = found.legend
      .filter((g) => isPlaying(state, g.controller))
      .map((g) => task({ k: 'sbaChoice', what: 'legend', objs: g.objs }));
    const asks = found.commanderAsk.filter((id) => findObject(state, id) !== undefined);
    if (asks.length > 0) choices.push(task({ k: 'sbaChoice', what: 'commander', objs: asks }));
    pushTasks(state, choices);
  }
  return true;
};

// ---------------------------------------------------------------------------------------------
// The choices
// ---------------------------------------------------------------------------------------------

/** The legendary permanents of a legend task that are still there, under one controller. */
function legendStill(state: GameState, lib: CardLibrary, objs: readonly ObjId[]): Derived[] {
  const ds = objs.flatMap((id) => {
    const obj = findObject(state, id);
    return obj && obj.zone === 'battlefield' ? [characteristics.chars(state, lib, id)] : [];
  });
  const first = ds[0];
  return first ? ds.filter((d) => d.controller === first.controller && d.name === first.name && hasSupertype(d, 'legendary')) : [];
}

/** The commanders of a commander task still in a graveyard or exile, with an owner still playing. */
function commandersStill(state: GameState, objs: readonly ObjId[]): GameObject[] {
  return objs.flatMap((id) => {
    const obj = findObject(state, id);
    return obj && (obj.zone === 'graveyard' || obj.zone === 'exile') && isPlaying(state, obj.owner) ? [obj] : [];
  });
}

/** Runs an 'sbaChoice' task: stage 0 asks, stage 1 carries out the answers. */
export const runTask: SbaModule['runTask'] = (state, lib, t) => {
  if (t.what === 'legend') runLegend(state, lib, t);
  else if (t.what === 'destroy') runDestroy(state, t);
  else runCommander(state, lib, t);
};

function runLegend(state: GameState, lib: CardLibrary, t: TaskOf<'sbaChoice'>): void {
  if (t.stage === 0) {
    const still = legendStill(state, lib, t.objs);
    const first = still[0];
    if (!first || still.length < 2 || !isPlaying(state, first.controller)) return;
    const objs = still.map((d) => d.id);
    // The default keeps the newest one, usually the one just played; any of them is legal.
    const keep = objs[objs.length - 1] as ObjId;
    const prompt = makePrompt(state, {
      seat: first.controller,
      title: 'choosing which legendary permanent to keep',
      body: { k: 'legend', objs },
      default: { k: 'legend', keep },
      for: keep,
    });
    ask(state, prompt, { ...t, objs, stage: 1 });
    return;
  }
  const { answers } = takeAnswers(state);
  const answer = answers[0];
  if (!answer || answer.k !== 'legend') throw new Error('sba: expected a legend answer');
  const rest = t.objs.filter((id) => id !== answer.keep && findObject(state, id)?.zone === 'battlefield');
  if (rest.length > 0) zones.moveObjects(state, lib, rest.map((id) => makeMoveRequest(id, 'graveyard', 'sba')));
}

/** Which of several effects stands in for the destruction of a permanent (CR 616.1): kept for the check that is made again after it. */
function runDestroy(state: GameState, t: TaskOf<'sbaChoice'>): void {
  const id = t.objs[0] ?? '';
  const options = Array.isArray(t.memo.options) ? t.memo.options as string[] : [];
  if (t.stage > 0) {
    const answer = takeAnswers(state).answers[0];
    if (answer?.k === 'replacement') state.saves = { ...state.saves, [id]: options[answer.choice] ?? '' };
    return;
  }
  // The game may have been fixed since: then there is nothing left to choose, and the check says what happens.
  const q = t.memo.ask as unknown as OrderAsk | undefined;
  if (q && findObject(state, id)?.zone === 'battlefield') ask(state, orderPrompt(state, q, id), { ...t, stage: 1 });
}

function runCommander(state: GameState, lib: CardLibrary, t: TaskOf<'sbaChoice'>): void {
  if (t.stage === 0) {
    const still = commandersStill(state, t.objs);
    // An owner who turned on the automatic answer since the task was queued is not asked.
    const auto = still.filter((o) => playerOf(state, o.owner).stops.autoCommanderToCommand);
    if (auto.length > 0) zones.moveObjects(state, lib, auto.map((o) => toCommand(o.id)));
    const askFor = still.filter((o) => !auto.includes(o) && findObject(state, o.id) !== undefined);
    if (askFor.length === 0) return;
    const prompts: Prompt[] = askFor.map((o) => makePrompt(state, {
      seat: o.owner,
      title: 'deciding whether to put their commander into the command zone',
      body: { k: 'commanderToCommand', obj: o.id, from: o.zone, to: 'command' },
      default: { k: 'commanderToCommand', move: true },
      for: o.id,
    }));
    ask(state, prompts, { ...t, objs: askFor.map((o) => o.id), stage: 1 });
    return;
  }
  const { prompts, answers } = takeAnswers(state);
  const moves: MoveRequest[] = [];
  prompts.forEach((p, i) => {
    const a = answers[i] as Answer;
    if (p.body.k !== 'commanderToCommand' || a.k !== 'commanderToCommand') return;
    const obj = findObject(state, p.body.obj);
    if (!obj || obj.zone !== p.body.from) return;
    if (a.move) moves.push(toCommand(obj.id));
    else obj.commanderStays = true;
  });
  if (moves.length > 0) zones.moveObjects(state, lib, moves);
}

function toCommand(id: ObjId): MoveRequest {
  return makeMoveRequest(id, 'command', 'sba', { commanderChoiceMade: true });
}

/**
 * The game-rule check of the prompts this module asks. contracts.PROMPT_OWNER does not route
 * 'legend' or 'commanderToCommand' here, so answers.validateAnswer checks them against their
 * bodies alone; this says the same, for callers and tests that want the module's word.
 */
export const checkAnswer: AnswerChecker = (_state, _lib, prompt, answer) => {
  if (prompt.body.k === 'legend') {
    const keep = (answer as AnswerOf<'legend'>).keep;
    return answer.k === 'legend' && prompt.body.objs.includes(keep) ? null : 'Choose one of the legendary permanents offered.';
  }
  if (prompt.body.k === 'commanderToCommand') return answer.k === 'commanderToCommand' ? null : 'Answer yes or no.';
  return null;
};
