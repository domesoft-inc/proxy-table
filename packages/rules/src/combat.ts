// Combat (CR 506-511, 802) with the Stage 1 keywords.
//
// Stage 1 item D. Commander games use the attack multiple players option (CR 802): every
// opponent is a defending player, and each attacker chooses a player or a planeswalker one of
// them controls. Keyword behaviour comes from the data in keywords.ts, never from ifs here.
//
// Task flow (each runner is resumable: a prompt pushes the task back with stage + 1):
//   declareAttackers  stage 0 asks the active player, stage 1 declares (CR 508.1).
//   declareBlockers   asks each defending player in APNAP order, one prompt at a time, recording
//                     each player's blocks as they are answered (CR 509.1, 802.4).
//   combatDamage      'assign' walks every creature that deals damage this step, attackers first
//                     and then blockers by controller in APNAP order (CR 510.1, 802.5); it asks
//                     'assignDamage' only where there is a real choice and keeps the assignments
//                     made so far in memo.plan. Then all damage is dealt at once (CR 510.2).
// Destruction is not done here: lethal damage and deathtouch are left for sba.ts (CR 704.5g-h).
import { ask, isWaiting, makePrompt, takeAnswers } from './agenda.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { clone } from './clone.js';
import type { AnswerChecker, CombatModule } from './contracts.js';
import { apart, candidatesFor, freed, payCost, planDeclarationPayment, planTakes, TOO_MANY, writeOut } from './costs.js';
import type { Repeated } from './playerRules.js';
import type { ConditionIR, CostIR, TriggerIR } from './ir.js';
import { namesObjects } from './ir.js';
import { matchBody } from './layers.js';
import { condition, matchesFilter } from './triggers.js';
import { blockersAllowed } from './playerRules.js';
import type { Hit } from './damage.js';
import { dealDamage, shieldPick, shieldQuestion } from './damage.js';
import { emit } from './events.js';
import type { Enlisted } from './enlist.js';
import { enlist, nextEnlist } from './enlist.js';
import { ENLIST_TITLE } from './promptTitles.js';
import { exert } from './exert.js';
import { namedWords } from './ownWords.js';
import { costText, effectText } from './text/explain.js';
import {
  cantAttack, damageSteps, hasDeathtouch, hasTrample, ignoresSummoningSickness, tapsToAttack,
} from './keywords.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import type { RuleBoard } from './rules.js';
import { lethalSize } from './rules.js';
import { blockRoom, combatLimit,
  affects, attackCost, blockCost, blockedByThose, blockLimit, combatRulesOn, damageByToughness, fewestBlockers, goadedBy, hasRule, hasRuleOfOwn, isLure, mayBlock, mostBlockers, mustAttackPlayers, sentElsewhere, mustBeBlocked, mustBlockSomething, protectedDefenders, ruleBoard, staticRulesOn, totalOf,
  timesRuled, toldToAttack,
} from './rules.js';
import type { Answer, AnswerOf, AttackOption, BlockOption, Prompt, PromptBodyOf } from './prompts.js';
import { skipsAttack } from './passing.js';
import type { CombatAttacker, CombatState, Derived, GameState, Json, ObjId, Seat, Target, TaskOf } from './state.js';
import { apnapOrder, attackersLastTurn, countersOn, findObject, getObject, hasType, isCommander, isPlaying, isSummoningSick, makeCombat, opponentsOf, playerOf, sameTarget, howMany, tally } from './state.js';
import { divided, forEach, loosen, MAX_SWARM_TRIGGERS } from './swarm.js';

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

function ensureCombat(state: GameState): CombatState {
  // turn.ts creates the combat at the beginning of combat (state.CombatState); this is for a
  // fix that jumped straight into a later combat step.
  if (!state.turn.combat) state.turn.combat = makeCombat();
  return state.turn.combat;
}

/** The battlefield's characteristics by id, computed once for a decision. */
type Board = Record<ObjId, Derived>;
function board(state: GameState, lib: CardLibrary): Board {
  const out: Board = {};
  for (const d of allChars(state, lib, 'battlefield')) out[d.id] = d;
  return out;
}
const at = (b: Board, id: ObjId): Derived | undefined => (Object.hasOwn(b, id) ? b[id] : undefined);

/** Only a creature can attack or block, and not a battle (CR 506.3, 508.1a, 509.1a). */
const isCombatCreature = (d: Derived): boolean => hasType(d, 'creature') && !hasType(d, 'battle');
const powerOf = (d: Derived): number => Math.max(0, d.power ?? 0);
const nameOf = (b: Board, id: ObjId): string => at(b, id)?.name ?? 'That creature';

/**
 * The defending player of an attacker (CR 506.2, 508.5, 802.2a): the player it attacks, or the
 * controller of the planeswalker it attacked when it was declared. Kept when the planeswalker
 * is removed from combat and the creature attacks nothing (CR 506.4c).
 */
export function defenderOf(_state: GameState, attacker: CombatAttacker): Seat {
  return attacker.defender;
}

/** The defending player for something a creature is to attack: the player, or the planeswalker's controller. */
export function defenderFor(state: GameState, lib: CardLibrary, target: Target): Seat | null {
  if ('player' in target) return target.player;
  const obj = findObject(state, target.obj);
  if (!obj) return null;
  const d = chars(state, lib, target.obj);
  // CR 310.9d, 508.5: for a battle it is the protector, not the controller.
  return d.types.includes('battle') ? obj.protector ?? null : d.controller;
}

/** Defending players being attacked, in APNAP order (CR 802.4). */
export function defendingPlayers(state: GameState): Seat[] {
  const combat = state.turn.combat;
  if (!combat) return [];
  const attacked = new Set<Seat>();
  for (const a of combat.attackers) {
    attacked.add(defenderOf(state, a));
  }
  return apnapOrder(state).filter((s) => attacked.has(s));
}

/** Whether what an attacker attacks can still be dealt its combat damage (CR 506.4c, 510.1b, 800.4a). */
function liveTarget(state: GameState, b: Board, attacker: CombatAttacker): Target | null {
  const t = attacker.target;
  if (t === null) return null;
  if ('player' in t) return isPlaying(state, t.player) ? t : null;
  const pw = at(b, t.obj);
  const me = at(b, attacker.id);
  // CR 506.4c, 310.9b: a battle stays attacked while someone other than the attacker's controller protects it.
  if (pw && hasType(pw, 'battle')) {
    const protector = findObject(state, t.obj)?.protector;
    return protector !== undefined && isPlaying(state, protector) && protector !== me?.controller ? t : null;
  }
  if (!pw || !hasType(pw, 'planeswalker') || (me && pw.controller === me.controller)) return null;
  return t;
}

// ---------------------------------------------------------------------------------------------
// Declare attackers (CR 508.1, 802.3)
// ---------------------------------------------------------------------------------------------

/** What the active player's creatures may attack: CR 802.2, 508.1b: every opponent, and every planeswalker an opponent controls. */
export function attackable(state: GameState, lib: CardLibrary, b = board(state, lib)): Target[] {
  const ids = state.zones.battlefield;
  const targets: Target[] = [];
  const opponents = opponentsOf(state, state.turn.active);
  for (const seat of opponents) {
    targets.push({ player: seat });
    for (const id of ids) {
      const d = at(b, id);
      if (d && d.controller === seat && hasType(d, 'planeswalker')) targets.push({ obj: id });
    }
  }
  // CR 310.5, 310.9b: every battle an opponent protects, the attacking player's own Sieges included.
  for (const id of ids) {
    const d = at(b, id);
    const protector = findObject(state, id)?.protector;
    if (d && hasType(d, 'battle') && protector !== undefined && opponents.includes(protector)) targets.push({ obj: id });
  }
  return targets;
}

export const attackOptions: CombatModule['attackOptions'] = (state, lib) => {
  const active = state.turn.active;
  if (!isPlaying(state, active)) return [];
  const b = board(state, lib);
  const ids = state.zones.battlefield;
  const targets = attackable(state, lib, b);
  if (targets.length === 0) return [];
  const already = new Set(state.turn.combat?.attackers.map((a) => a.id) ?? []);
  const rb = ruleBoard(state, lib, Object.values(b));
  const options: AttackOption[] = [];
  for (const id of ids) {
    const d = at(b, id);
    if (!d || d.controller !== active || !isCombatCreature(d) || d.tapped || already.has(id)) continue;
    if (hasRule(state, rb, 'cantAttack', d)) continue;                 // CR 508.1c
    const some = state.turn.extraPhase?.onlyAttack;
    if (some && !matchesFilter(state, some.filter, d, { controller: some.controller, source: null })) continue;
    // CR 702.3b: with defender it attacks nobody, or only the players a rule lets it attack all the same.
    const held = cantAttack(d.keywords) && !hasRule(state, rb, 'ignoresDefender', d);
    const freed = held ? staticRulesOn(state, rb, 'ignoresDefender', d).flatMap((m) => (m.rule.defender === 'attackedYou' ? attackersLastTurn(state, m.src.controller) : [])) : [];
    if (held && freed.length === 0) continue;
    // CR 302.6, 702.10b; "as though it had haste" may be said of some players only (CR 609.4).
    const sick = isSummoningSick(state, getObject(state, id)) && !ignoresSummoningSickness(d.keywords);
    const hasty = sick ? staticRulesOn(state, rb, 'attacksAsHasty', d) : [];
    if (sick && hasty.length === 0) continue;
    const reached = sick && hasty.every((m) => m.rule.foes) ? targets.filter((t) => hasty.some((m) => ('player' in t ? t.player : at(b, t.obj)?.controller) !== m.src.controller)) : targets;
    // CR 508.1c: "can't attack unless <a state of the game>". What speaks of the declaration itself is checked with it.
    if (staticRulesOn(state, rb, 'cantAttackUnless', d).some((m) => alsoAttacking(m.rule.cond) === null
      && condition(state, lib, m.rule.cond, { controller: m.src.controller, source: m.src.id }) === false)) continue;
    const open = openTargets(state, lib, b, rb, d, held ? reached.filter((t) => 'player' in t && freed.includes(t.player)) : reached);
    if (open.length === 0) continue;
    // CR 508.1g: what attacking each of them would cost.
    const costs = open.map((t) => attackCost(state, rb, d, t));
    options.push({ id, targets: open.map((t) => ({ ...t })), ...(costs.some((c) => c !== null) ? { costs } : {}) });
  }
  return options;
};

const aim = (t: Target): Seat | ObjId => ('player' in t ? t.player : t.obj);

/**
 * What of the targets d may be declared attacking: not those a rule keeps it off (CR 508.1c,
 * "can't attack you"), and, goaded, a player who did not goad it if there is one to attack for
 * nothing (CR 701.15b, 508.1d). With several goaders, the players who are the fewest of them.
 * "Attack you if able" is one more requirement of the same kind: the players who meet the most of
 * them together are left.
 */
function openTargets(state: GameState, lib: CardLibrary, b: Board, rb: RuleBoard, d: Derived, targets: readonly Target[]): Target[] {
  const kept = protectedDefenders(state, rb, d);
  // CR 508.1c, 508.5: "can't attack unless defending player controls an Island", asked of the player each target means.
  const asked = rb.byDefender.filter((m) => m.rule.k === 'cantAttack' && affects(state, m.rule, m.src, d, rb.all));
  const shut = (seat: Seat | null): boolean => seat !== null && asked.some((m) => condition(state, lib, m.cond, { controller: m.src.controller, source: m.src.id, defender: seat }) === true);
  const open = targets.filter((t) => {
    if (asked.length > 0 && shut(defenderFor(state, lib, t))) return false;
    if ('player' in t) return !kept.players.has(t.player);
    if (kept.objs.has(t.obj)) return false;
    const pw = at(b, t.obj);
    if (pw && rb.mods.some((m) => m.rule.k === 'cantBeAttacked' && m.src.id === pw.id)) return false;
    return !(pw && hasType(pw, 'planeswalker') && kept.planeswalkers.has(pw.controller));
  });
  const goaders = new Set([...goadedBy(state, rb, d), ...sentElsewhere(state, rb, d)]);
  const wanted = mustAttackPlayers(state, rb, d);
  if (goaders.size === 0 && wanted.size === 0) return open;
  // (Who did not goad it is asked only of players: attacking a planeswalker obeys nothing there.)
  const others = (t: Target): number => ('player' in t ? goaders.size - (goaders.has(t.player) ? 1 : 0) : 0) + (wanted.get(aim(t)) ?? 0);
  const best = Math.max(0, ...open.map((t) => (attackCost(state, rb, d, t) === null ? others(t) : 0)));
  return best === 0 ? open : open.filter((t) => others(t) >= best);
}

/** "unless a legendary Soldier is also attacking": the filter another declared attacker must fit, or null for any other condition. */
function alsoAttacking(cond: ConditionIR): import('./ir.js').ObjectFilter | null {
  if (cond.c !== 'controls' || (cond.filter.attacking !== true && cond.filter.blocking !== true)) return null;
  const { attacking: _a, blocking: _b, zone: _z, ...rest } = cond.filter;
  return rest;
}

/** The first creature of a declaration that "can't attack unless ... is also attacking" ("can't block unless ... also blocks") and has no such companions (CR 508.1c, 509.1b), or null. */
function loneAttacker(state: GameState, b: Board, rb: RuleBoard, ids: readonly ObjId[], k: 'cantAttackUnless' | 'cantBlockUnless' = 'cantAttackUnless'): ObjId | null {
  for (const id of ids) {
    const d = at(b, id);
    if (!d) continue;
    for (const m of staticRulesOn(state, rb, k, d)) {
      const f = alsoAttacking(m.rule.cond);
      if (f === null) continue;
      const { controller, ...rest } = f;
      const need = m.rule.cond.c === 'controls' ? m.rule.cond.n?.[1] ?? 1 : 1;
      const ok = ids.filter((other) => {
        const o = at(b, other);
        if (!o || other === id) return false;
        if (controller === 'you' && o.controller !== m.src.controller) return false;
        if (controller === 'opponent' && o.controller === m.src.controller) return false;
        return matchBody(state, rest, o, m.src.controller, m.src.id, { all: rb.all });
      }).length >= need;
      if (!ok) return id;
    }
  }
  return null;
}

/** The creatures that must attack if able (CR 508.1d) and can do so for nothing: nobody has to pay a cost to obey (CR 508.1d). */
const mustAttack = (state: GameState, b: Board, rb: RuleBoard, options: readonly AttackOption[]): ObjId[] => mostObeyed(state, b, rb, options).must;

/**
 * The same, with how many requirements they obey between them, and how many each creature that must attack would (weight). One that
 * can only attack alone is asked for when it obeys more by itself than all the others can together (CR 506.5, 508.1d); alone: there is such a one.
 * As something must attack then, "all creatures that opponent controls attack if able" is one requirement more on each, also on those nothing else tells to.
 */
function mostObeyed(state: GameState, b: Board, rb: RuleBoard, options: readonly AttackOption[]): { must: ObjId[]; most: number; weight: (id: ObjId) => number; alone: boolean } {
  const told = eachMustAttack(state, b, rb, options);
  const together = told.some((id) => solo0(state, b, rb, [id]) !== undefined) && attacksTogether(state, rb);
  const all = together ? eachMustAttack(state, b, rb, options, true) : told;
  const solos = all.filter((id) => solo0(state, b, rb, [id]) !== undefined);
  // Beside one that attacks alone, a creature that may only attack beside another counts as well: in a group that has its companion it obeys what it is told to.
  const paired = solos.length === 0 ? [] : eachMustAttack(state, b, rb, options, together, true).filter((id) => !all.includes(id) && solo0(state, b, rb, [id]) === undefined);
  const weights = new Map([...all, ...paired].map((id) => [id, forEach(Math.max(1, Number(together) + requirementsOn(state, b, rb, options.find((o) => o.id === id))), at(b, id))]));
  const weight = (id: ObjId): number => weights.get(id) ?? 0;
  const size = (id: ObjId): number => howMany(at(b, id));
  const obeyed = (ids: readonly ObjId[]): number => mostForced(rb, options, ids, weight, size).reduce((n, a) => n + weight(a.id), 0);
  let must = all.filter((id) => !solos.includes(id));
  let most = obeyed(must);
  if (paired.length > 0) { const group = pairedGroup(state, b, rb, options, paired, weight, size); const n = group.reduce((sum, id) => sum + weight(id), 0); if (n > most) { must = group; most = n; } }
  // (A stack is more than one: it cannot attack alone, swarm.ts.)
  for (const id of solos) { const n = size(id) > 1 ? 0 : obeyed([id]); if (n > most) { must = [id]; most = n; } }
  return { must, most, weight, alone: solos.length > 0 };
}

/**
 * A group that can really attack together for nothing, with the creatures in it that may only attack beside another (CR 508.1c): those that
 * obey a requirement, and of the rest no more than it takes to have those there. Where no more than N may attack, such a creature gets its
 * place together with the companions it needs, one after the other as long as the group obeys more for it. (Not every choice of companions is
 * tried: the group may now and then not be the best there is, but it can always be declared, so nobody is asked for more than can be done.)
 */
function pairedGroup(state: GameState, b: Board, rb: RuleBoard, options: readonly AttackOption[], paired: readonly ObjId[], weight: (id: ObjId) => number, size: (id: ObjId) => number): ObjId[] {
  const met = (ids: readonly ObjId[]): ObjId[] => { const left = [...ids]; for (let id = loneAttacker(state, b, rb, left); id !== null; id = loneAttacker(state, b, rb, left)) left.splice(left.indexOf(id), 1); return left; };
  /** These without those that nobody needs, of them in this order. */
  const without = (ids: readonly ObjId[], spare: readonly ObjId[]): ObjId[] => spare.reduce<ObjId[]>((kept, id) => { const less = kept.filter((x) => x !== id); return loneAttacker(state, b, rb, less) === null ? less : kept; }, [...ids]);
  const free = met(eachMustAttack(state, b, rb, options, true, true).filter((id) => solo0(state, b, rb, [id]) === undefined));
  const group = without(free, free.filter((id) => weight(id) === 0));
  const worth = (ids: readonly ObjId[]): number => ids.reduce((n, id) => n + weight(id), 0);
  const placed = (ids: readonly ObjId[], first: readonly ObjId[]): ObjId[] => met(mostForced(rb, options, ids, (id) => weight(id) + (first.includes(id) ? worth(free) + 1 : 0), size).map((a) => a.id));
  let best = placed(group, []);
  if (best.length === group.length) return best;
  /** Each of them with the companions it needs, those that obey the most themselves. */
  const sets = paired.filter((id) => free.includes(id)).map((id) => without(free, free.filter((x) => x !== id).sort((x, y) => weight(x) - weight(y))));
  for (let first: ObjId[] = [], more = true; more;) {
    more = false;
    for (const set of sets) {
      const ids = [...new Set([...first, ...set])];
      const next = placed([...new Set([...group, ...ids])], ids);
      if (worth(next) > worth(best)) { best = without(next, next.filter((id) => weight(id) === 0)); first = ids; more = true; }
    }
  }
  return best;
}

/** beside: every creature that could attack for nothing, told to or not. paired: also one that may only attack beside another. */
function eachMustAttack(state: GameState, b: Board, rb: RuleBoard, options: readonly AttackOption[], beside = false, paired = false): ObjId[] {
  return options.filter((o) => {
    const d = at(b, o.id);
    if (d === undefined) return false;
    // "Attack you this turn if able" asks nothing of a creature that cannot attack that player for nothing.
    const wanted = mustAttackPlayers(state, rb, d);
    const reachesThem = o.targets.some((t, i) => wanted.has(aim(t)) && (o.costs?.[i] ?? null) === null);
    if (toldToAttack(state, rb, d) === 0 && !reachesThem && !beside) return false;
    if (o.costs && o.costs.every((c) => c !== null)) return false;
    // One that may only attack beside another is left to the players: the log says when it stays home.
    return paired || !staticRulesOn(state, rb, 'cantAttackUnless', d).some((m) => alsoAttacking(m.rule.cond) !== null);
  }).map((o) => o.id);
}

/** How many requirements to attack a creature obeys by attacking for nothing (CR 508.1d): each effect that says so is one. What it would obey only by attacking somebody it has to pay for is not asked of it. */
function requirementsOn(state: GameState, b: Board, rb: RuleBoard, option: AttackOption | undefined): number {
  const d = option && at(b, option.id);
  if (!option || !d) return 0;
  const wanted = mustAttackPlayers(state, rb, d);
  return toldToAttack(state, rb, d) + Math.max(0, ...option.targets.map((t, i) => ((option.costs?.[i] ?? null) === null ? wanted.get(aim(t)) ?? 0 : 0)));
}

/** What a whole attack declaration costs the active player (CR 508.1g): locked in as it is declared. */
function attackTotal(state: GameState, lib: CardLibrary, attacks: AnswerOf<'attackers'>['attacks']): CostIR | null {
  const b = board(state, lib);
  const rb = ruleBoard(state, lib, Object.values(b));
  const costs: CostIR[] = [];
  const runs: Repeated[] = [];
  for (const { id, target } of attacks) {
    const d = at(b, id);
    const c = d ? attackCost(state, rb, d, target) : null;
    // Each of a swarm that attacks pays (swarm.ts).
    for (const s of c?.mana ?? []) {
      if (s.kind === 'generic') costs.push({ mana: [{ ...s, n: forEach(s.n, d) }], parts: [] });
      else runs.push({ s, times: howMany(d) });
    }
    if (c && c.parts.length > 0) costs.push({ mana: [], parts: c.parts.map((p) => (p.k !== 'unread' && typeof p.n === 'number' ? { ...p, n: forEach(p.n, d) } : p)) });
  }
  // Of very many colored symbols the players settle it (costs.ts TOO_MANY), whichever attackers they are for.
  const mana = writeOut(runs);
  costs.push({ mana: mana ?? [], parts: mana ? [] : [TOO_MANY] });
  return totalOf(costs);
}

/** Those of these attackers that tap as they are declared (CR 508.1f) and are not tapped yet. */
function tappedByAttacking(state: GameState, lib: CardLibrary, attacks: AnswerOf<'attackers'>['attacks']): ObjId[] {
  const b = board(state, lib);
  return attacks.flatMap(({ id }) => (tapsToAttack(at(b, id)?.keywords ?? []) && findObject(state, id)?.status.tapped === false ? [id] : []));
}

/** The game as it is while the cost of this attack is worked out and paid: the attackers have tapped (CR 508.1f comes before 508.1h-j). Only to look at; the declaration may still be taken back. */
function withTapped(state: GameState, lib: CardLibrary, attacks: AnswerOf<'attackers'>['attacks']): GameState {
  const objects = { ...state.objects };
  for (const id of tappedByAttacking(state, lib, attacks)) { const o = getObject(state, id); objects[id] = { ...o, status: { ...o.status, tapped: true } }; }
  return { ...state, objects };
}

/** Taps the attackers and pays for the attack (CR 508.1f, 508.1j); false, with nothing done, when that cannot be paid. */
function payToAttack(state: GameState, lib: CardLibrary, seat: Seat, attacks: AnswerOf<'attackers'>['attacks'], cost: CostIR, choices: Parameters<typeof payCost>[5]): boolean {
  const pays = (on: GameState): boolean => payCost(on, lib, seat, freed(cost), null, clone(choices), null).ok;
  const taps = tappedByAttacking(state, lib, attacks);
  const tap = (on: GameState): void => { for (const id of taps) { getObject(on, id).status.tapped = true; emit(on, 'public', { k: 'tap', obj: id }); } };
  if (taps.length > 0) {
    const trial = clone(state);
    tap(trial);
    if (!pays(trial)) return false;
    tap(state);
  }
  return pays(state);
}

/** What one player's block declaration costs them (CR 509.1d). */
function blockTotal(state: GameState, lib: CardLibrary, blocks: AnswerOf<'blockers'>['blocks']): CostIR | null {
  const b = board(state, lib);
  const rb = ruleBoard(state, lib, Object.values(b));
  const costs: CostIR[] = [];
  for (const { id, attackers } of blocks) {
    const d = at(b, id);
    const c = d ? blockCost(state, rb, d, attackers) : null;
    if (c) costs.push(c);
  }
  return totalOf(costs);
}

/** What was named for each part of a declaration's cost, in order; a part that names nothing (life) has an empty list. */
type Given = ObjId[][];
const heldGiven = (memo: Record<string, Json>): Given => (Array.isArray(memo.given) ? memo.given as unknown as Given : []);

/**
 * Asks which permanents pay the next part of a declaration's cost that names any ("unless you sacrifice a
 * land", CR 508.1h, 509.1e); 'none' when there is none left to ask for, 'short' when there are not enough
 * of them. Choosing fewer takes the declaration back, as not paying mana does. One that attacks or blocks,
 * or is tapped for it, is not tapped for the cost as well. seen: the game as it is then (withTapped). ready: the parts before it, with nothing named for life.
 */
function askDeclarationPart(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, given: Given, busy: readonly ObjId[], back: (given: Given) => Parameters<typeof ask>[2], seen: GameState = state): 'asked' | 'none' | 'short' {
  const ready = [...given];
  for (let i = ready.length; i < cost.parts.length; i++) {
    const part = cost.parts[i] as CostIR['parts'][number];
    if (!namesObjects(part) || typeof part.n !== 'number') { ready.push([]); continue; }
    const from = candidatesFor(seen, lib, seat, part, null).filter((id) => !ready.flat().includes(id) && !(part.k === 'tapOther' && busy.includes(id)));
    if (from.length < part.n) return 'short';
    ask(state, makePrompt(state, {
      seat, title: 'paying for the declaration',
      body: { k: 'chooseObjects', from, min: 0, max: part.n, text: 'To pay: ' + costText({ parts: [part] }) + '. Choose fewer to take the declaration back.' },
      default: { k: 'chooseObjects', objs: from.slice(0, part.n) },
    }), back(ready));
    return 'asked';
  }
  return 'none';
}

/** Why a declaration cannot be paid for at all, or null: too few of what it has to give up (CR 508.1h, 509.1e). Mana may still be made, and life is the pay prompt's to check. */
function shortOf(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR | null, busy: readonly ObjId[], deed: 'attack' | 'block'): string | null {
  const wants = (cost?.parts ?? []).flatMap((part) => (!namesObjects(part) || typeof part.n !== 'number' ? []
    : [{ n: part.n, from: candidatesFor(state, lib, seat, part, null).filter((id) => part.k !== 'tapOther' || !busy.includes(id)) }]));
  return wants.length === 0 || apart(wants) !== null ? null : 'You cannot pay what it costs to ' + deed + ' like this: ' + costText(cost as CostIR) + '.';
}

/** Whether the cost has something the pay prompt asks for: mana or life. */
const asksPay = (cost: CostIR): boolean => (cost.mana ?? []).length > 0 || cost.parts.some((p) => !namesObjects(p));
/** Whether as many were named as the last part asked about takes. */
const enoughNamed = (cost: CostIR | null, given: Given, objs: readonly ObjId[]): boolean => { const p = cost?.parts[given.length]; return p !== undefined && namesObjects(p) && p.n === objs.length; };

const sameCost = (a: CostIR | null, b: CostIR | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Asks for the cost of a declaration (CR 508.1h, 509.1e) through the pay prompt. The default pays
 * the proposed plan, as for any payment; with no way to pay it takes the declaration back, so a
 * default is always a legal answer and nobody is left in a payment they cannot make.
 * seen: the game as it is when it is paid (withTapped).
 */
function askDeclarationCost(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, declaring: 'attack' | 'block', exclude: ObjId[], back: Parameters<typeof ask>[2], seen: GameState = state): void {
  const plan = planDeclarationPayment(seen, lib, seat, cost, exclude);
  const prompt = makePrompt(state, {
    seat, title: declaring === 'attack' ? 'paying to attack' : 'paying to block',
    body: { k: 'pay', cost, plan, declaring, ...planTakes(seen, lib, plan) },
    default: plan ? { k: 'pay', plan } : { k: 'pay', plan: null, back: true },
  });
  ask(state, prompt, back);
}

/**
 * As many of the creatures that must attack as can at once under "no more than N creatures can
 * attack ~", with what each attacks (CR 508.1c, 508.1d). One already placed is moved to another
 * of its targets when that makes room, so the count is the greatest there is. Those with the most
 * requirements (weight) are placed first, so that the most requirements are obeyed.
 */
export function mostForced(rb: ReturnType<typeof ruleBoard>, options: readonly AttackOption[], must: readonly ObjId[], weight: (id: ObjId) => number = () => 1, size: (id: ObjId) => number = () => 1): AnswerOf<'attackers'>['attacks'] {
  const limit = (t: Target): number => ('obj' in t ? Math.min(Infinity, ...rb.mods.flatMap((m) => (m.rule.k === 'attackLimit' && !m.rule.you && m.src.id === t.obj ? [m.rule.n] : [])))
    : Math.min(Infinity, ...rb.mods.flatMap((m) => (m.rule.k === 'attackLimit' && m.rule.you && m.src.controller === t.player ? [m.rule.n] : []))));
  const placed = new Map<ObjId, Target>();
  // A target that costs nothing to attack comes first; one that costs is only asked for when nothing is free (CR 508.1d).
  const open = (id: ObjId): Target[] => {
    const o = options.find((x) => x.id === id);
    if (!o) return [];
    const free = o.targets.filter((_t, i) => !o.costs || o.costs[i] === null);
    return free.length > 0 ? free : o.targets;
  };
  const place = (id: ObjId, tried: Set<string>): boolean => {
    for (const t of open(id)) {
      const key = JSON.stringify(t);
      if (tried.has(key)) continue;
      tried.add(key);
      // A swarm attacks as many as it stands for (swarm.ts).
      const there = (): ObjId[] => [...placed].filter(([who, at]) => who !== id && sameTarget(at, t)).map(([who]) => who);
      const room = (): boolean => there().reduce((n, who) => n + size(who), size(id)) <= limit(t);
      if (room() || (size(id) <= limit(t) && there().some((who) => place(who, tried) && room()))) {
        placed.set(id, t);
        return true;
      }
    }
    return false;
  };
  const by = new Map(must.map((id) => [id, weight(id)]));
  const all = combatLimit(rb, 'attack');
  for (const id of [...must].sort((x, y) => (by.get(y) ?? 0) - (by.get(x) ?? 0))) if ([...placed.keys()].reduce((n, who) => n + size(who), size(id)) <= all) place(id, new Set());
  return must.flatMap((id) => { const t = placed.get(id); return t ? [{ id, target: { ...t } }] : []; });
}

/** Why an attack declaration is illegal, or null (CR 508.1a-d). */
function attackersProblem(state: GameState, lib: CardLibrary, body: PromptBodyOf<'attackers'>, answer: AnswerOf<'attackers'>): string | null {
  const b = board(state, lib);
  const now = attackOptions(state, lib);
  const seen = new Set<ObjId>();
  for (const { id, target } of answer.attacks) {
    const name = nameOf(b, id);
    if (seen.has(id)) return name + ' can attack only once.';
    seen.add(id);
    const offered = body.options.find((o) => o.id === id);
    const able = now.find((o) => o.id === id);
    if (!offered || !able) return name + " can't attack now: it must be an untapped creature you have controlled since your turn began (or have haste), without defender.";
    if (!offered.targets.some((t) => sameTarget(t, target)) || !able.targets.some((t) => sameTarget(t, target))) {
      return name + ' can attack only an opponent, a planeswalker an opponent controls, or a battle an opponent protects.';
    }
  }
  const rb = ruleBoard(state, lib, Object.values(b));
  const lone = loneAttacker(state, b, rb, [...seen]);
  if (lone !== null) return nameOf(b, lone) + " can't attack unless the creature its rule speaks of attacks with it.";   // CR 508.1c
  const attacking = tally([...seen].map((id) => at(b, id) ?? {}));
  const solo = attacking < 2 ? undefined : [...seen].find((id) => { const d = at(b, id); return d !== undefined && staticRulesOn(state, rb, 'attacksAlone', d).length > 0; });
  if (solo !== undefined) return nameOf(b, solo) + ' can only attack alone.';   // CR 506.5, 508.1c
  const most0 = combatLimit(rb, 'attack');
  if (attacking > most0) return 'No more than ' + most0 + (most0 === 1 ? ' creature' : ' creatures') + ' can attack each combat.';
  // "No more than N creatures can attack ~" (CR 508.1c).
  for (const m of rb.mods) {
    if (m.rule.k !== 'attackLimit') continue;
    const limit = m.rule.n;
    if (m.rule.you) {
      const seat = m.src.controller;
      if (tally(answer.attacks.filter((a) => 'player' in a.target && a.target.player === seat).map((a) => at(b, a.id) ?? {})) > limit) return 'No more than ' + limit + ' can attack that player each combat (' + m.src.name + ').';
      continue;
    }
    if (tally(answer.attacks.filter((a) => 'obj' in a.target && a.target.obj === m.src.id).map((a) => at(b, a.id) ?? {})) > limit) return 'No more than ' + limit + ' can attack ' + m.src.name + ' each combat.';
  }
  // CR 508.1d: as many requirements as the limits allow (CR 508.1c): a creature is excused only when
  // everything it could attack is already full of others that had to attack.
  const best = mostObeyed(state, b, rb, now);
  if (best.alone && answer.attacks.reduce((n, a) => n + best.weight(a.id), 0) < best.most) return nameOf(b, best.must.find((id) => !seen.has(id)) ?? best.must[0] ?? '') + ' attacks this combat if able.';
  const must = best.alone ? [] : body.must;
  const weights = new Map(must.map((id) => [id, forEach(Math.max(1, requirementsOn(state, b, rb, now.find((o) => o.id === id))), at(b, id))]));
  const weight = (id: ObjId): number => weights.get(id) ?? 0;
  const obeyed = (attacks: readonly { id: ObjId }[]): number => attacks.reduce((n, a) => n + weight(a.id), 0);
  const most = mostForced(rb, now, must, weight, (id) => howMany(at(b, id)));
  if (obeyed(answer.attacks) < obeyed(most)) {
    const missing = most.find((m) => !seen.has(m.id)) ?? must.map((id) => ({ id })).find((m) => !seen.has(m.id));
    return nameOf(b, missing?.id ?? '') + ' attacks this combat if able.';
  }
  // "If a creature an opponent controls attacks, all creatures that opponent controls attack if able": one requirement more on each, once one attacks (CR 508.1d).
  // (Beside one that attacks alone that requirement is counted above already, with those that need a companion.)
  if (!best.alone && seen.size > 0 && solo0(state, b, rb, seen) === undefined && attacksTogether(state, rb)) {
    const all = eachMustAttack(state, b, rb, now, true).filter((id) => solo0(state, b, rb, [id]) === undefined);
    const more = (id: ObjId): number => 1 + requirementsOn(state, b, rb, now.find((o) => o.id === id));
    const sum = (attacks: readonly { id: ObjId }[]): number => attacks.reduce((n, a) => n + (all.includes(a.id) ? more(a.id) : 0), 0);
    const whole = mostForced(rb, now, all, more);
    if (sum(answer.attacks) < sum(whole)) return nameOf(b, whole.find((m) => !seen.has(m.id))?.id ?? '') + ' attacks as well if able: all creatures attack when one of them does.';
  }
  return shortOf(withTapped(state, lib, answer.attacks), lib, state.turn.active, attackTotal(state, lib, answer.attacks), answer.attacks.map((a) => a.id), 'attack');
}
/** One of these that may only attack alone (CR 506.5). */
const solo0 = (state: GameState, b: Board, rb: RuleBoard, ids: Iterable<ObjId>): ObjId | undefined => [...ids].find((id) => { const d = at(b, id); return d !== undefined && staticRulesOn(state, rb, 'attacksAlone', d).length > 0; });
/** Whether the active player's creatures attack all together or not at all. */
const attacksTogether = (state: GameState, rb: RuleBoard): boolean => rb.mods.some((m) => m.rule.k === 'attackTogether' && m.src.controller !== state.turn.active);

/** "No more than N creatures can attack ~" (CR 508.1c): a swarm that is more than N attacks it with some of its own, so that many stand alone (swarm.ts). */
function loosenForLimits(state: GameState, lib: CardLibrary): void {
  const b = board(state, lib);
  const most = Math.max(0, ...ruleBoard(state, lib, Object.values(b)).mods.map((m) => (m.rule.k === 'attackLimit' || (m.rule.k === 'combatLimit' && m.rule.of === 'attack') ? m.rule.n : 0)));
  if (most === 0) return;
  const able = attackOptions(state, lib).map((o) => o.id);
  // (Beside each stack as many of its own as may attack: another creature on its own is no help to who wants one of these.)
  const look = (id: ObjId): string => { const d = at(b, id); return JSON.stringify([d?.name, d?.power, d?.toughness, d?.keywords, state.objects[id]?.counters]); };
  const alone = (id: ObjId): number => able.filter((x) => howMany(at(b, x)) === 1 && look(x) === look(id)).length;
  loosen(state, able.filter((id) => howMany(at(b, id)) > 1 && alone(id) < most), most);
}

function askAttackers(state: GameState, lib: CardLibrary, task: TaskOf<'declareAttackers'>): void {
  const combat = ensureCombat(state);
  if (combat.attackersDeclared) return;
  loosenForLimits(state, lib);
  const options = attackOptions(state, lib);
  if (options.length === 0) {
    combat.attackersDeclared = true;   // no possible attacker: none is declared
    return;
  }
  // CR 508.1d: creatures that attack each combat if able (goad, "attacks each combat if able").
  const b = board(state, lib);
  const rb = ruleBoard(state, lib, Object.values(b));
  const must: ObjId[] = mustAttack(state, b, rb, options);
  const forced = mostForced(rb, options, must, (id) => forEach(requirementsOn(state, b, rb, options.find((o) => o.id === id)), at(b, id)), (id) => howMany(at(b, id)));
  // "Pass to end of turn": no attack, unless one must be made and there is something to choose.
  if (must.length === 0 && skipsAttack(state)) {
    declareThese(state, lib, [], [], {});
    return;
  }
  const prompt = makePrompt(state, {
    seat: state.turn.active,
    title: 'declaring attackers',
    body: { k: 'attackers', options, must, ...(attacksTogether(state, rb) ? { together: true as const } : {}) },
    default: { k: 'attackers', attacks: forced },
  });
  ask(state, prompt, { k: 'declareAttackers', stage: task.stage + 1, memo: {} });
}

/** The attack declaration a task is holding while its cost is asked for (the task memo, plain JSON). */
const heldAttacks = (memo: Record<string, Json>): AnswerOf<'attackers'>['attacks'] | null =>
  (Array.isArray(memo.attacks) ? (memo.attacks as unknown as AnswerOf<'attackers'>['attacks']) : null);

/** Which of these attackers their controller may exert as they attack (CR 508.1g, 701.43d). */
function mayExert(state: GameState, lib: CardLibrary, attacks: AnswerOf<'attackers'>['attacks']): ObjId[] {
  const b = board(state, lib);
  const rb = ruleBoard(state, lib, Object.values(b));
  return attacks.map(({ id }) => id).filter((id) => { const d = at(b, id); return d !== undefined && staticRulesOn(state, rb, 'mayExert', d).length > 0; });
}

/** What exerting gives, for the question (CR 701.43d, 607.2h): the ability linked to it, of each attacker that has one; two of a name with the same words once. */
function exertGains(state: GameState, lib: CardLibrary, ids: readonly ObjId[]): string {
  const said = ids.flatMap((id) => {
    const d = chars(state, lib, id);
    return d.abilities.flatMap(({ ir }) => (ir.kind === 'triggered' && ir.when.ev === 'exerted' && ir.when.filter?.nameIsSelf === true
      ? [' ' + d.name + ': when you do, ' + namedWords(effectText(ir.effect).replace(/^[A-Z]/, (x) => x.toLowerCase()), d.name).replace(/\.*$/, '.')] : []));
  });
  return [...new Set(said)].join('');
}

/** The attackers to exert, held with the declaration; null while that was not asked. */
const heldExerts = (memo: Record<string, Json>): ObjId[] | null => (Array.isArray(memo.exert) ? (memo.exert as ObjId[]) : null);
/** What the attackers enlist, as far as that was asked. */
const heldEnlisted = (memo: Record<string, Json>): Enlisted => (memo.enlist ?? {}) as Enlisted;

/** Whether a held declaration is still one the player could make (the board may have been fixed since). */
function stillLegal(state: GameState, lib: CardLibrary, attacks: AnswerOf<'attackers'>['attacks']): boolean {
  const options = attackOptions(state, lib);
  const b = board(state, lib);
  const must = mustAttack(state, b, ruleBoard(state, lib, Object.values(b)), options);
  return attackersProblem(state, lib, { k: 'attackers', options, must }, { k: 'attackers', attacks }) === null;
}

/**
 * Stages: 0 asks who attacks (back at 1). 1 takes that answer; a declaration with a cost (CR
 * 508.1g) is held in the memo while the pay prompt is up (back at 2), and run at 1 with a held
 * declaration the cost is asked again. 2 takes the payment: paid, the creatures attack (CR
 * 508.1i-k); taken back or no longer payable, the declaration is not made and is asked again.
 * Attackers that may be exerted, then each one with enlist, are asked about before the cost (back at 2 as well), CR 508.1g.
 */
export const declareAttackers: CombatModule['declareAttackers'] = (state, lib, task) => {
  if (task.stage === 0) {
    askAttackers(state, lib, task);
    return;
  }
  const again = (): void => askAttackers(state, lib, { ...task, stage: 0, memo: {} });
  /** Asks for the cost of a held declaration, or declares it when it costs nothing (any more). */
  const costOrDeclare = (attacks: AnswerOf<'attackers'>['attacks'], exerted: ObjId[] | null, enlisted: Enlisted, given: Given = []): void => {
    const able = exerted === null ? mayExert(state, lib, attacks) : [];
    if (able.length > 0) {
      ask(state, makePrompt(state, {
        seat: state.turn.active, title: 'choosing which attackers to exert',
        body: { k: 'chooseObjects', from: able, min: 0, max: able.length, whole: true, text: "Exert which of these attackers? Each one doesn't untap during your next untap step." + (able.some((id) => howMany(findObject(state, id)) > 1) ? ' A stack is exerted whole.' : '') + exertGains(state, lib, able) },
        default: { k: 'chooseObjects', objs: [] },
      }), { k: 'declareAttackers', stage: 2, memo: { attacks: attacks as unknown as Json } });
      return;
    }
    const chosen = exerted ?? [];
    const next = nextEnlist(state, lib, attacks.map(({ id }) => id), enlisted);
    if (next !== null) {
      const name = at(board(state, lib), next.by)?.name ?? 'the attacker';
      ask(state, makePrompt(state, {
        seat: state.turn.active, title: ENLIST_TITLE,
        body: { k: 'chooseObjects', from: next.from, min: 0, max: 1, text: 'Tap a creature to enlist with ' + name + "? Its power is added to the attacker's." },
        default: { k: 'chooseObjects', objs: [] },
      }), { k: 'declareAttackers', stage: 2, memo: { attacks: attacks as unknown as Json, exert: chosen, enlist: enlisted, asking: next.by } });
      return;
    }
    const cost = attackTotal(state, lib, attacks);
    if (cost === null) { declareThese(state, lib, attacks, chosen, enlisted); return; }
    // CR 508.1f comes before the payment: an attacker that taps to attack is no mana source for it.
    const b0 = board(state, lib);
    const exclude = [...attacks.filter(({ id }) => tapsToAttack(at(b0, id)?.keywords ?? [])).map(({ id }) => id), ...Object.values(enlisted).filter((id) => id !== null)];
    const memo = { attacks: attacks as unknown as Json, exert: chosen, enlist: enlisted, exclude };
    const part = askDeclarationPart(state, lib, state.turn.active, cost, given, [...attacks.map(({ id }) => id), ...exclude], (ready) => ({ k: 'declareAttackers', stage: 2, memo: { ...memo, given: ready, giving: true } }), withTapped(state, lib, attacks));
    if (part === 'asked') return;
    // CR 508.1: a declaration whose cost cannot be paid is not made.
    if (part === 'short') { again(); return; }
    if (!asksPay(cost)) {
      if (!payToAttack(state, lib, state.turn.active, attacks, cost, { plan: null, x: null, chosen: given })) { again(); return; }
      declareThese(state, lib, attacks, chosen, enlisted);
      return;
    }
    askDeclarationCost(state, lib, state.turn.active, cost, 'attack', exclude, { k: 'declareAttackers', stage: 2, memo: { ...memo, given } }, withTapped(state, lib, attacks));
  };
  const held = heldAttacks(task.memo);
  if (held !== null) {
    const pending = task.stage >= 2 && state.pending ? takeAnswers(state) : null;
    if (!stillLegal(state, lib, held)) { again(); return; }
    if (pending === null) { costOrDeclare(held, heldExerts(task.memo), heldEnlisted(task.memo), heldGiven(task.memo)); return; }
    const prompt = pending.prompts[0];
    const answer = pending.answers[0];
    if (prompt?.body.k === 'chooseObjects' && answer?.k === 'chooseObjects') {
      if (task.memo.giving === true) {
        const before = heldGiven(task.memo);
        if (!enoughNamed(attackTotal(state, lib, held), before, answer.objs)) { again(); return; }
        costOrDeclare(held, heldExerts(task.memo) ?? [], heldEnlisted(task.memo), [...before, [...answer.objs]]);
        return;
      }
      const by = task.memo.asking;
      if (typeof by === 'string') { costOrDeclare(held, heldExerts(task.memo), { ...heldEnlisted(task.memo), [by]: answer.objs[0] ?? null }); return; }
      const able = mayExert(state, lib, held);
      costOrDeclare(held, answer.objs.filter((id) => able.includes(id)), {});
      return;
    }
    const chosen = heldExerts(task.memo) ?? [];
    if (!prompt || prompt.body.k !== 'pay' || answer?.k !== 'pay') throw new Error('declareAttackers: expected a pay answer');
    // CR 508.1: a declaration whose cost is not paid is not made.
    if (answer.back) { again(); return; }
    const cost = attackTotal(state, lib, held);
    if (cost === null) { declareThese(state, lib, held, chosen, heldEnlisted(task.memo)); return; }
    // The cost changed while it was asked (a fix): asked again. A payment that fails after all goes back to the declaration.
    if (!sameCost(cost, prompt.body.cost)) { costOrDeclare(held, chosen, heldEnlisted(task.memo)); return; }
    if (!payToAttack(state, lib, prompt.seat, held, cost, { plan: answer.plan, x: null, chosen: heldGiven(task.memo) })) { again(); return; }
    declareThese(state, lib, held, chosen, heldEnlisted(task.memo));
    return;
  }
  const { prompts, answers } = takeAnswers(state);
  const prompt = prompts[0];
  const answer = answers[0];
  if (!prompt || prompt.body.k !== 'attackers' || answer?.k !== 'attackers') throw new Error('declareAttackers: expected an attackers answer');
  if (attackersProblem(state, lib, prompt.body, answer) !== null) {
    // Checked when it was answered; the board changed since (a fix). Ask again.
    askAttackers(state, lib, { ...task, stage: 0 });
    return;
  }
  costOrDeclare(answer.attacks, null, {});
};

/** CR 508.1f, 508.1k: the declared creatures tap and become attacking creatures. */
function declareThese(state: GameState, lib: CardLibrary, declared: AnswerOf<'attackers'>['attacks'], exerted: readonly ObjId[], enlisted: Enlisted): void {
  // CR 508.1k: one that left to pay for the attack does not attack.
  const attacks = declared.filter(({ id }) => findObject(state, id)?.zone === 'battlefield');
  const answer = { attacks };
  const combat = ensureCombat(state);
  const b = board(state, lib);
  // CR 508.1d: a creature that had to attack beside another, and stayed home, is named in the log.
  const rb = ruleBoard(state, lib, Object.values(b));
  for (const o of attackOptions(state, lib)) {
    const d = at(b, o.id);
    if (!d || attacks.some((x) => x.id === o.id) || !hasRule(state, rb, 'mustAttack', d)) continue;
    if (staticRulesOn(state, rb, 'cantAttackUnless', d).some((m) => alsoAttacking(m.rule.cond) !== null)) emit(state, 'public', { k: 'requirement', obj: o.id, what: 'attack' });
  }
  // CR 508.1f: tap the chosen creatures, except those with vigilance (702.20b).
  for (const { id } of answer.attacks) {
    const obj = getObject(state, id);
    if (tapsToAttack(at(b, id)?.keywords ?? []) && !obj.status.tapped) {
      obj.status.tapped = true;
      emit(state, 'public', { k: 'tap', obj: id });
    }
  }
  // "You attacked with creatures with total power 6 or greater": as they are declared, whatever becomes of them later.
  playerOf(state, state.turn.active).attackedPower = answer.attacks.reduce((n, { id }) => n + forEach(at(b, id)?.power ?? 0, at(b, id)), 0);
  const attackers = answer.attacks.map((a) => a.id);
  if (attackers.length > 0) { const me = playerOf(state, state.turn.active); me.attackersOf = [...(me.attackersOf ?? []), { turn: state.turn.number, ids: attackers }]; }
  // CR 508.1k: they become attacking creatures.
  for (const { id, target } of answer.attacks) {
    const defender = defenderFor(state, lib, target);
    if (defender === null) continue;
    combat.attackers.push({ id, target: { ...target }, defender, blockedBy: [], blocked: false });
    emit(state, 'public', { k: 'attack', obj: id, target: { ...target }, ...(howMany(findObject(state, id)) > 1 ? { many: howMany(findObject(state, id)) } : {}) });
    if ('player' in target) {
      (combat.declared ??= []).push({ obj: id, seat: target.player });
      const me = playerOf(state, state.turn.active);
      const turn = state.turn.number;
      const known = me.attackedPlayers ?? [];
      if (!known.some((a) => a.seat === target.player && a.turn === turn)) me.attackedPlayers = [...known, { seat: target.player, turn }];
    }
  }
  for (const id of exerted) if (attacks.some((a) => a.id === id)) exert(state, state.turn.active, id);
  enlist(state, enlisted);
  combat.attackersDeclared = true;
}

// ---------------------------------------------------------------------------------------------
// Declare blockers (CR 509.1, 802.4)
// ---------------------------------------------------------------------------------------------


export const blockOptions: CombatModule['blockOptions'] = (state, lib, defender) => {
  const combat = state.turn.combat;
  if (!combat || !isPlaying(state, defender)) return [];
  const b = board(state, lib);
  // CR 802.4a: only creatures attacking this player or their planeswalkers.
  const attackers = combat.attackers.filter((a) => at(b, a.id) !== undefined && defenderOf(state, a) === defender);
  if (attackers.length === 0) return [];
  const blocking = new Set(combat.blockers.map((x) => x.id));
  const rb = ruleBoard(state, lib, Object.values(b));
  // "No more than one creature can block each combat": also those of the players who declared before (CR 509.1b, 802.4b).
  const free = combatLimit(rb, 'block') - blocking.size;
  if (free <= 0) return [];
  const blockers = state.zones.battlefield.filter((id) => {
    const d = at(b, id);
    return d !== undefined && d.controller === defender && isCombatCreature(d) && (!d.tapped || hasRuleOfOwn(state, rb, 'blocksTapped', d)) && !blocking.has(id) && !combat.attackers.some((a) => a.id === id);
  });
  const options: BlockOption[] = blockers.map((id) => ({
    id,
    canBlock: attackers
      .filter((a) => mayBlock(state, rb, at(b, a.id) as Derived, at(b, id) as Derived))   // CR 509.1b, 702.9b, 702.17b and rules.ts
      .map((a) => a.id),
    maxBlocks: 1,
  }));
  // CR 702.111b: an attacker that too few of these creatures could block can't be blocked by them at all.
  for (const a of attackers) {
    // Each of a swarm can block (swarm.ts); as many as it takes are taken out of it before the question (loosenForBlocks).
    const could = tally(options.filter((o) => o.canBlock.includes(a.id)).map((o) => at(b, o.id) ?? {}));
    const need = fewestBlockers(state, rb, at(b, a.id) as Derived);
    // (Menace on a creature that no more than one may block: nothing can block it, CR 509.1b.)
    if (could < need || free < need || mostBlockers(state, rb, at(b, a.id) as Derived) < need) {
      for (const o of options) o.canBlock = o.canBlock.filter((x) => x !== a.id);
    }
  }
  let able = options.filter((o) => o.canBlock.length > 0);
  // Nobody to block beside: one that can't block alone can't block at all (CR 509.1b).
  if (able.length === 1 && hasRuleOfOwn(state, rb, 'cantBlockAlone', at(b, (able[0] as BlockOption).id) as Derived)) able = [];
  for (const o of able) {
    const d = at(b, o.id) as Derived;
    // CR 509.1a: "can block an additional creature", "any number of creatures".
    const limit = blockLimit(state, rb, d);
    o.maxBlocks = Math.max(1, limit === null ? o.canBlock.length : limit);
    // CR 509.1d: what blocking with it costs. CR 509.1c: whether it must block if able.
    const cost = blockCost(state, rb, d, o.canBlock);
    if (cost) o.cost = cost;
  }
  for (const r of blockRequirements(state, b, rb, able)) {
    const o = able.find((x) => x.id === r.blocker);
    if (o && (r.attacker === null || freely(state, b, rb, o).includes(r.attacker))) o.must = true;
  }
  return able;
};

// --- Blocking requirements (CR 509.1c) ---------------------------------------------------------

/** One requirement: this creature blocks (attacker null), or blocks that attacker, if able; or, with blocker null, any creature blocks that attacker. */
type BlockReq = { blocker: ObjId; attacker: ObjId | null } | { blocker: null; attacker: ObjId; /** Only these count, and so many of them ("must be blocked by two or more creatures if able"). */ by?: { key: string; n: number; who: ObjId[] } }
type Blocks = AnswerOf<'blockers'>['blocks'];

/** The attackers this creature can block without paying for it (CR 509.1c, 509.1d: a cost may be only for some of them). */
function freely(state: GameState, b: Board, rb: RuleBoard, o: BlockOption): ObjId[] {
  const d = at(b, o.id);
  return !d ? [] : blockCost(state, rb, d, o.canBlock) === null ? o.canBlock : o.canBlock.filter((a) => blockCost(state, rb, d, [a]) === null);
}

/**
 * The blocking requirements on one player's possible blockers: "blocks each combat if able",
 * "blocks ~ this combat if able", "all creatures able to block ~ do so". A creature that would
 * have to pay to block anything has none (CR 509.1c: nobody must pay a cost to obey a requirement);
 * one that could block some of them for nothing has its requirements, of which bestBlocks asks no
 * more than what it can do for nothing.
 * A swarm (swarm.ts) has none either: those of it that must block stand alone by then (loosenForBlocks); swarms: those that would.
 */
function blockRequirements(state: GameState, b: Board, rb: RuleBoard, options: readonly BlockOption[], swarms = false): BlockReq[] {
  const reqs: BlockReq[] = [];
  for (const o of options) {
    const d = at(b, o.id);
    if (!d || (howMany(d) > 1) !== swarms || freely(state, b, rb, o).length === 0) continue;
    // One that may only block beside others is left to the players.
    if (staticRulesOn(state, rb, 'cantBlockUnless', d).length > 0) continue;
    if (mustBlockSomething(state, rb, d)) reqs.push({ blocker: o.id, attacker: null });
    const named = new Set<ObjId>();
    for (const e of combatRulesOn(state, 'mustBlock', o.id)) if (e.rule.whom !== null && o.canBlock.includes(e.rule.whom)) named.add(e.rule.whom);
    for (const a of o.canBlock) {
      const ad = at(b, a);
      if (ad && isLure(state, rb, ad, d)) named.add(a);
    }
    for (const a of named) reqs.push({ blocker: o.id, attacker: a });
    // "~ must be blocked if able": one requirement, whoever blocks it.
    for (const a of o.canBlock) {
      const ad = at(b, a);
      if (ad && mustBeBlocked(state, rb, ad) && !reqs.some((r) => r.blocker === null && !r.by && r.attacker === a)) reqs.push({ blocker: null, attacker: a });
      // "... by an Eldrazi if able", "... by two or more creatures if able": one requirement each.
      for (const x of ad ? blockedByThose(state, rb, ad, d) : []) {
        if (!x.fits) continue;
        const was = reqs.find((r) => r.blocker === null && r.by?.key === x.key);
        if (was && was.blocker === null) was.by?.who.push(o.id);
        else reqs.push({ blocker: null, attacker: a, by: { key: x.key, n: x.n, who: [o.id] } });
      }
    }
  }
  return reqs;
}

const obeys = (blocks: Blocks, r: BlockReq): boolean => {
  if (r.blocker === null && r.by) return blocks.filter((k) => r.by?.who.includes(k.id) && k.attackers.includes(r.attacker)).length >= r.by.n;
  if (r.blocker === null) return blocks.some((k) => k.attackers.includes(r.attacker));
  const x = blocks.find((k) => k.id === r.blocker);
  return x !== undefined && (r.attacker === null ? x.attackers.length > 0 : x.attackers.includes(r.attacker));
};

/** The most declarations looked at when working out how many requirements can be obeyed at once. */
export const MAX_BLOCK_SEARCH = 20000;

/**
 * A declaration that obeys as many requirements as any legal one can (CR 509.1c), and how many
 * that is. Restrictions always hold in it (CR 509.1b: one attacker per blocker unless more are
 * allowed, enough blockers for menace) and nobody pays to block. null when there are too many
 * declarations to look through: the caller then lets any legal declaration stand and says so.
 */
function bestBlocks(state: GameState, lib: CardLibrary, b: Board, options: readonly BlockOption[], reqs: readonly BlockReq[]): { n: number; blocks: Blocks } | null {
  const need: Record<ObjId, number> = {};
  const most: Record<ObjId, number> = {};
  const rb = ruleBoard(state, lib, Object.values(b));
  for (const o of options) for (const a of o.canBlock) {
    need[a] ??= fewestBlockers(state, rb, at(b, a) as Derived);
    most[a] ??= mostBlockers(state, rb, at(b, a) as Derived);
  }
  const blocker = options[0] && at(b, options[0].id);
  const room = blocker ? blockRoom(state, lib, rb, blocker.controller) : Infinity;
  const menace = Object.values(need).some((n) => n > 1);
  /** "Can't block alone" (CR 509.1b, 506.5). */
  const shy = new Set(options.filter((o) => hasRuleOfOwn(state, rb, 'cantBlockAlone', at(b, o.id) as Derived)).map((o) => o.id));
  // Creatures without a requirement only matter as the second blocker of a creature with menace, or beside one that can't block alone.
  const involved = options.map((o) => ({ ...o, canBlock: freely(state, b, rb, o) })).filter((o) => o.canBlock.length > 0 && staticRulesOn(state, rb, 'cantBlockUnless', at(b, o.id) as Derived).length === 0 && (menace || shy.size > 0 || reqs.some((r) => (r.blocker === null ? o.canBlock.includes(r.attacker) : r.blocker === o.id))));
  const choices: ObjId[][][] = [];
  for (const o of involved) {
    // Blocking something is tried before blocking nothing: what obeys every requirement is then found at once.
    const sets: ObjId[][] = [];
    const grow = (from: number, cur: ObjId[]): void => {
      for (let k = from; k < o.canBlock.length && sets.length <= 64; k++) {
        const next = [...cur, o.canBlock[k] as ObjId];
        sets.push(next);
        if (next.length < o.maxBlocks) grow(k + 1, next);
      }
    };
    grow(0, []);
    if (sets.length > 64) return null;
    sets.push([]);
    choices.push(sets);
  }
  let nodes = 0;
  let best: { n: number; blocks: Blocks } | null = null;
  const cur: Blocks = [];
  const count: Record<ObjId, number> = {};
  const walk = (i: number): boolean => {
    if (++nodes > MAX_BLOCK_SEARCH) return false;
    if (i === involved.length) {
      if (Object.entries(count).some(([a, n]) => n > 0 && (n < (need[a] ?? 1) || n > (most[a] ?? Infinity)))) return true;
      if (cur.length === 1 && shy.has((cur[0] as Blocks[number]).id)) return true;
      if (cur.length > room) return true;
      const n = reqs.filter((r) => obeys(cur, r)).length;
      if (!best || n > best.n) best = { n, blocks: cur.map((x) => ({ id: x.id, attackers: [...x.attackers] })) };
      return true;
    }
    const o = involved[i] as BlockOption;
    for (const set of choices[i] as ObjId[][]) {
      if (set.length > 0) cur.push({ id: o.id, attackers: set });
      for (const a of set) count[a] = (count[a] ?? 0) + 1;
      const ok = walk(i + 1);
      for (const a of set) count[a] = (count[a] ?? 0) - 1;
      if (set.length > 0) cur.pop();
      if (!ok) return false;
      if (best !== null && (best as { n: number }).n === reqs.length) return true;
    }
    return true;
  };
  return walk(0) ? best : null;
}

/** Why one defending player's block declaration is illegal, or null (CR 509.1a-c, 802.4b). */
function blockersProblem(state: GameState, lib: CardLibrary, seat: Seat, body: PromptBodyOf<'blockers'>, answer: AnswerOf<'blockers'>): string | null {
  const b = board(state, lib);
  const now = blockOptions(state, lib, seat);
  const seen = new Set<ObjId>();
  const count: Record<ObjId, number> = {};
  for (const { id, attackers } of answer.blocks) {
    const name = nameOf(b, id);
    if (seen.has(id)) return name + ' is listed twice.';
    seen.add(id);
    const offered = body.options.find((o) => o.id === id);
    const able = now.find((o) => o.id === id);
    if (!offered || !able) return name + " can't block: it must be an untapped creature you control.";
    if (attackers.length === 0) return name + ' must block a creature, or be left out.';
    if (attackers.length > Math.min(offered.maxBlocks, able.maxBlocks)) return name + " can't block more than " + offered.maxBlocks + (offered.maxBlocks === 1 ? ' creature.' : ' creatures.');
    if (new Set(attackers).size !== attackers.length) return name + ' blocks the same creature twice.';
    for (const a of attackers) {
      if (!offered.canBlock.includes(a) || !able.canBlock.includes(a)) {
        const why = at(b, a)?.keywords.includes('flying') ? ' (it has flying: only creatures with flying or reach can block it)' : '';
        return name + " can't block " + nameOf(b, a) + why + '.';
      }
      count[a] = (count[a] ?? 0) + 1;
    }
  }
  const rules = ruleBoard(state, lib, Object.values(b));
  const fewest = combatLimit(rules, 'block');
  if (answer.blocks.length + (state.turn.combat?.blockers.length ?? 0) > fewest) return 'No more than ' + fewest + (fewest === 1 ? ' creature' : ' creatures') + ' can block each combat.';
  const own = blockersAllowed(state, lib, seat);
  if (answer.blocks.length > own) return 'You can\'t block with more than ' + (own === 1 ? 'one creature' : own + ' creatures') + ' this combat.';
  // CR 702.111b, 802.4b: counted among this player's blockers only.
  for (const [a, n] of Object.entries(count)) {
    const need = fewestBlockers(state, rules, at(b, a) as Derived);
    if (n < need) return nameOf(b, a) + (need === 2 && at(b, a)?.keywords.includes('menace') ? ' has menace: it' : '') + " can't be blocked except by " + need + ' or more creatures.';
    // CR 509.1b.
    const most = mostBlockers(state, rules, at(b, a) as Derived);
    if (n > most) return nameOf(b, a) + " can't be blocked by more than " + (most === 1 ? 'one creature.' : most + ' creatures.');
  }
  // CR 509.1b, 506.5; another defending player's blockers are no company (CR 802.4b).
  const [only] = answer.blocks;
  if (only && answer.blocks.length === 1 && hasRuleOfOwn(state, rules, 'cantBlockAlone', at(b, only.id) as Derived)) return nameOf(b, only.id) + " can't block alone.";
  const lone = loneAttacker(state, b, rules, answer.blocks.map((x) => x.id), 'cantBlockUnless');
  if (lone !== null) return nameOf(b, lone) + " can't block without the other blockers it asks for.";
  // CR 509.1c: as many requirements as possible are obeyed. When that cannot be worked out, or
  // none can be obeyed, the declaration stands (finishBlocks says so in the log).
  const reqs = blockRequirements(state, b, rules, now);
  if (reqs.length > 0) {
    const best = bestBlocks(state, lib, b, now, reqs);
    if (best !== null && reqs.filter((r) => obeys(answer.blocks, r)).length < best.n) {
      const miss = reqs.find((r) => !obeys(answer.blocks, r) && obeys(best.blocks, r)) ?? (reqs.find((r) => !obeys(answer.blocks, r)) as BlockReq);
      if (miss.blocker === null) return nameOf(b, miss.attacker) + ' must be blocked if able.';
      return nameOf(b, miss.blocker) + ' blocks ' + (miss.attacker === null ? 'this combat' : nameOf(b, miss.attacker)) + ' if able. (More of the creatures that have to block can do so.)';
    }
  }
  return shortOf(state, lib, seat, blockTotal(state, lib, answer.blocks), answer.blocks.map((x) => x.id), 'block');
}

/** For the prompt: the attackers that take more than one blocker (CR 509.1b). */
function needsOf(state: GameState, lib: CardLibrary, options: readonly BlockOption[]): { needs?: Record<ObjId, number> } {
  const b = board(state, lib);
  const rb = ruleBoard(state, lib, Object.values(b));
  const needs: Record<ObjId, number> = {};
  for (const o of options) for (const a of o.canBlock) {
    const n = fewestBlockers(state, rb, at(b, a) as Derived);
    if (n > 1) needs[a] = n;
  }
  return Object.keys(needs).length > 0 ? { needs } : {};
}

/** The blocks suggested to a player: none, or what obeys the most requirements (always a legal answer). */
function defaultBlocks(state: GameState, lib: CardLibrary, options: readonly BlockOption[]): Blocks {
  const b = board(state, lib);
  const reqs = blockRequirements(state, b, ruleBoard(state, lib, Object.values(b)), options);
  return reqs.length === 0 ? [] : bestBlocks(state, lib, b, options, reqs)?.blocks ?? [];
}

/** Records one player's declaration; first names, in the log, requirements the engine let go without checking (CR 509.1c). */
function finishBlocks(state: GameState, lib: CardLibrary, seat: Seat, declared: Blocks): void {
  // CR 509.1g: one its player controls no longer, given up to pay for the blocks, does not block, and what it was to block is not blocked by it.
  const blocks = declared.filter(({ id }) => { const o = findObject(state, id); return o?.zone === 'battlefield' && controllerOf(state, lib, o) === seat; });
  const b = board(state, lib);
  const options = blockOptions(state, lib, seat);
  const reqs = blockRequirements(state, b, ruleBoard(state, lib, Object.values(b)), options);
  if (reqs.length > 0 && bestBlocks(state, lib, b, options, reqs) === null) {
    for (const id of new Set(reqs.filter((r) => !obeys(blocks, r)).flatMap((r) => r.blocker ?? []))) emit(state, 'public', { k: 'requirement', obj: id, what: 'block' });
  }
  recordBlocks(state, blocks);
}

/** The block declaration a task is holding while its cost is asked for. */
const heldBlocks = (memo: Record<string, Json>): { seat: Seat; blocks: Blocks } | null =>
  (Array.isArray(memo.blocks) && typeof memo.seat === 'number' ? { seat: memo.seat, blocks: memo.blocks as unknown as Blocks } : null);

/** Records one defending player's blocks (CR 509.1g-h). */
function recordBlocks(state: GameState, blocks: AnswerOf<'blockers'>['blocks']): void {
  const combat = ensureCombat(state);
  for (const { id, attackers } of blocks) {
    combat.blockers.push({ id, blocking: [...attackers] });
    for (const a of attackers) {
      const att = combat.attackers.find((x) => x.id === a);
      if (!att) continue;
      att.blockedBy.push(id);
      att.blocked = true;
      emit(state, 'public', { k: 'block', obj: id, attacker: a, ...(howMany(findObject(state, id)) > 1 ? { many: howMany(findObject(state, id)) } : {}) });
    }
  }
}

/**
 * A creature blocks one token of a swarm (swarm.ts), and another creature may want a different one: as many
 * stand on their own as there are creatures on the other side, up to a bound. Those that already do are
 * counted, so that asking again takes out no more. Of a swarm that has to block as many do as anything happens for one.
 */
function loosenForBlocks(state: GameState, lib: CardLibrary, seat: Seat): void {
  const options = blockOptions(state, lib, seat);
  if (options.length === 0) return;
  const b = board(state, lib);
  const groups = [[...new Set(options.flatMap((o) => o.canBlock))], options.map((o) => o.id)];
  const many = groups.map((ids) => tally(ids.map((id) => at(b, id) ?? {})));
  // An attacker with menace takes two blockers, so that many for each.
  const rb = ruleBoard(state, lib, Object.values(b));
  many[0] = (many[0] ?? 0) * Math.max(1, ...(groups[0] ?? []).map((id) => fewestBlockers(state, rb, at(b, id) as Derived)));
  // What each has to do (CR 509.1c): of a stack that has to block, only what has to do the same stands in for one.
  const must = new Map<ObjId, Set<ObjId | null>>();
  for (const r of [true, false].flatMap((swarms) => blockRequirements(state, b, rb, options, swarms))) if (r.blocker !== null) must.set(r.blocker, (must.get(r.blocker) ?? new Set()).add(r.attacker));
  groups.forEach((ids, side) => {
    // What it can block, or be blocked by: one that can do less is no stand-in for one of them.
    const meets = (id: ObjId): ObjId[] => (side === 1 ? options.find((o) => o.id === id)?.canBlock ?? [] : options.flatMap((o) => (o.canBlock.includes(id) ? [o.id] : [])));
    const like = (id: ObjId): string => { const d = at(b, id); return [d?.name, d?.controller, d?.power, d?.toughness].join('|'); };
    for (const id of ids) {
      if (howMany(at(b, id)) < 2) continue;
      const met = meets(id);
      const forced = side === 1 ? must.get(id) : undefined;
      const alone = ids.filter((x) => {
        if (howMany(at(b, x)) > 1 || like(x) !== like(id)) return false;
        const its = new Set(meets(x));
        const has = must.get(x);
        return met.every((y) => its.has(y)) && [...(forced ?? [])].every((y) => has?.has(y));
      }).length;
      loosen(state, [id], Math.min(forced ? MAX_SWARM_TRIGGERS : many[1 - side] ?? 0, MAX_SWARM_TRIGGERS) - alone);
      if (forced && howMany(at(b, id)) > MAX_SWARM_TRIGGERS - alone) emit(state, 'public', { k: 'note', text: nameOf(b, id) + ': ' + MAX_SWARM_TRIGGERS + ' of these have to block. Whether the others of the stack do is up to their controller.' });
    }
  });
}

export const declareBlockers: CombatModule['declareBlockers'] = (state, lib, task) => {
  const combat = ensureCombat(state);
  // A declaration with a cost (CR 509.1d) is held in the memo while the pay prompt is up: asked
  // at an odd stage (the payment comes back there), and asked again from the even stage before it.
  const held = heldBlocks(task.memo);
  const legalNow = (seat: Seat, blocks: Blocks): boolean =>
    blockersProblem(state, lib, seat, { k: 'blockers', options: blockOptions(state, lib, seat) }, { k: 'blockers', blocks }) === null;
  /** Records a declaration that costs nothing ('made'); asks for the cost of one that does. 'not': it cannot be paid, so that player declares again (CR 509.1). */
  const costOrRecord = (seat: Seat, blocks: Blocks, defenders: Seat[], backAt: number, given: Given = []): 'asked' | 'made' | 'not' => {
    const cost = blockTotal(state, lib, blocks);
    if (cost === null) { finishBlocks(state, lib, seat, blocks); return 'made'; }
    const memo = { blocks: blocks as unknown as Json, seat };
    const part = askDeclarationPart(state, lib, seat, cost, given, blocks.map(({ id }) => id), (ready) => ({ k: 'declareBlockers', defenders, stage: backAt, memo: { ...memo, given: ready, giving: true } }));
    if (part === 'short') return 'not';
    if (part === 'asked') return 'asked';
    if (!asksPay(cost)) {
      if (!payCost(state, lib, seat, freed(cost), null, { plan: null, x: null, chosen: given }, null).ok) return 'not';
      finishBlocks(state, lib, seat, blocks);
      return 'made';
    }
    askDeclarationCost(state, lib, seat, cost, 'block', [], { k: 'declareBlockers', defenders, stage: backAt, memo: { ...memo, given } });
    return 'asked';
  };
  // An even stage asks the first defending player left; the odd stage after it takes that
  // player's answer (contracts.ts, "Tasks that ask": back at stage + 1, and run at stage - 1
  // the task asks the same question again).
  let remaining: Seat[];
  let stage = task.stage;
  if (stage === 0) {
    // turn.ts names the defenders, or leaves the list empty for this module to work out.
    remaining = task.defenders.length > 0 ? apnapOrder(state).filter((s) => task.defenders.includes(s)) : defendingPlayers(state);
  } else if (stage % 2 === 1 && held !== null) {
    const { prompts, answers } = takeAnswers(state);
    const prompt = prompts[0];
    const answer = answers[0];
    remaining = [...task.defenders];
    const given = heldGiven(task.memo);
    if (task.memo.giving === true && answer?.k === 'chooseObjects') {
      if (legalNow(held.seat, held.blocks) && enoughNamed(blockTotal(state, lib, held.blocks), given, answer.objs)) {
        const out = costOrRecord(held.seat, held.blocks, remaining, stage + 2, [...given, [...answer.objs]]);
        if (out === 'asked') return;
        if (out === 'made') remaining = remaining.filter((s) => s !== held.seat);
      }
    } else if (!prompt || prompt.body.k !== 'pay' || answer?.k !== 'pay') throw new Error('declareBlockers: expected a pay answer');
    // CR 509.1: a declaration whose cost is not paid is not made; that player declares again.
    else if (!answer.back && legalNow(held.seat, held.blocks)) {
      const cost = blockTotal(state, lib, held.blocks);
      if (cost !== null && !sameCost(cost, prompt.body.cost)) {
        // The cost changed while it was asked (a fix): asked again.
        const out = costOrRecord(held.seat, held.blocks, remaining, stage + 2);
        if (out === 'asked') return;
        if (out === 'made') remaining = remaining.filter((s) => s !== held.seat);
      } else if (cost === null || payCost(state, lib, held.seat, freed(cost), null, { plan: answer.plan, x: null, chosen: given }, null).ok) {
        finishBlocks(state, lib, held.seat, held.blocks);
        remaining = remaining.filter((s) => s !== held.seat);
      }
      // A payment that fails after all: that player declares again.
    }
    stage += 1;
  } else if (stage % 2 === 1) {
    const { prompts, answers } = takeAnswers(state);
    const prompt = prompts[0];
    const answer = answers[0];
    if (!prompt || prompt.body.k !== 'blockers' || answer?.k !== 'blockers') throw new Error('declareBlockers: expected a blockers answer');
    remaining = [...task.defenders];
    // An answer that was legal when given and is not now (the board changed: a fix) is asked again.
    if (blockersProblem(state, lib, prompt.seat, prompt.body, answer) === null) {
      const out = costOrRecord(prompt.seat, answer.blocks, remaining, stage + 2);
      if (out === 'asked') return;
      if (out === 'made') remaining = remaining.filter((s) => s !== prompt.seat);
    }
    stage += 1;
  } else {
    remaining = [...task.defenders];
    if (held !== null && legalNow(held.seat, held.blocks)) {
      const out = costOrRecord(held.seat, held.blocks, remaining, stage + 1, heldGiven(task.memo));
      if (out === 'asked') return;
      if (out === 'made') remaining = remaining.filter((s) => s !== held.seat);
    }
  }
  while (remaining.length > 0) {
    const seat = remaining[0] as Seat;
    loosenForBlocks(state, lib, seat);
    const options = blockOptions(state, lib, seat);
    if (options.length === 0) {
      remaining.shift();
      continue;
    }
    const prompt = makePrompt(state, {
      seat,
      title: 'declaring blockers',
      body: { k: 'blockers', options, ...needsOf(state, lib, options) },
      default: { k: 'blockers', blocks: defaultBlocks(state, lib, options) },
    });
    ask(state, prompt, { k: 'declareBlockers', defenders: remaining, stage: stage + 1, memo: {} });
    return;
  }
  combat.blockersDeclared = true;
  // "Attacks and isn't blocked" (CR 509.3g), said only where an ability listens: it is no news to anybody else. One may listen from elsewhere ("if this card is exiled", CR 113.6).
  const listens = (w: TriggerIR): boolean => w.ev === 'unblocked' || (w.or ?? []).some(listens);
  const heard = (ds: readonly Derived[]): boolean => ds.some((d) => d.abilities.some((a) => a.ir.kind === 'triggered' && listens(a.ir.when)));
  if (heard(Object.values(board(state, lib))) || state.delayed.some((w) => listens(w.when)) || (['graveyard', 'exile', 'command'] as const).some((zone) => heard(allChars(state, lib, zone)))) {
    for (const a of combat.attackers) if (!a.blocked && a.target !== null) emit(state, 'public', { k: 'unblocked', obj: a.id, target: a.target });
  }
};

// ---------------------------------------------------------------------------------------------
// Combat damage (CR 510, 702.2, 702.4, 702.7, 702.15, 702.19, 903.10a)
// ---------------------------------------------------------------------------------------------

/** One creature's combat damage assignment: amounts[i] to to[i]. Kept in the task memo, so plain JSON. */
export interface Assignment { src: ObjId; to: Target[]; amounts: number[] }

export const needsFirstStrikeStep: CombatModule['needsFirstStrikeStep'] = (state, lib) => {
  const combat = state.turn.combat;
  if (!combat) return false;
  const b = board(state, lib);
  const ids = [...combat.attackers.map((a) => a.id), ...combat.blockers.map((x) => x.id)];
  return ids.some((id) => damageSteps(at(b, id)?.keywords ?? []).first);   // CR 510.4
};

/** Whether a creature assigns combat damage in this step (CR 510.4, 702.4b-d, 702.7b-c). */
function dealsThisStep(combat: CombatState, d: Derived, firstStrike: boolean): boolean {
  const steps = damageSteps(d.keywords);
  if (firstStrike) return steps.first;
  if (!combat.firstStrikeStep) return true;
  return !combat.dealtFirstStrike.includes(d.id) || (steps.first && steps.regular);
}

/** The creatures that deal combat damage this step: attackers, then blockers by controller in APNAP order (CR 510.1, 802.5). */
function damageSources(state: GameState, b: Board, combat: CombatState, firstStrike: boolean): ObjId[] {
  const attackers = combat.attackers.map((a) => a.id);
  const order = apnapOrder(state);
  const rank = (seat: Seat): number => (order.includes(seat) ? order.indexOf(seat) : order.length);
  const blockers = combat.blockers
    .map((x, i) => ({ id: x.id, i, seat: at(b, x.id)?.controller ?? -1 }))
    .sort((p, q) => rank(p.seat) - rank(q.seat) || p.i - q.i)
    .map((x) => x.id);
  return [...attackers, ...blockers].filter((id) => {
    const d = at(b, id);
    return d !== undefined && dealsThisStep(combat, d, firstStrike);
  });
}

const targetKey = (t: Target): string => ('obj' in t ? 'o:' + t.obj : 'p:' + t.player);

/** Damage already assigned this step to each recipient by earlier assignments, and whether any of it has deathtouch. */
type Pending = Record<string, { n: number; deathtouch: boolean }>;
function pendingOf(b: Board, plan: readonly Assignment[]): Pending {
  const pending: Pending = {};
  for (const a of plan) {
    const dt = hasDeathtouch(at(b, a.src)?.keywords ?? []);
    a.to.forEach((t, i) => {
      const key = targetKey(t);
      const p = pending[key] ?? (pending[key] = { n: 0, deathtouch: false });
      p.n += a.amounts[i] ?? 0;
      if (dt && (a.amounts[i] ?? 0) > 0) p.deathtouch = true;
    });
  }
  return pending;
}

/**
 * Lethal damage still needed by a creature recipient from this source: its toughness less the
 * damage marked and the damage already assigned this step (CR 702.19b); 1 from a source with
 * deathtouch (CR 702.2c); 0 once deathtouch damage is already assigned to it.
 */
function lethalFor(state: GameState, rb: RuleBoard, b: Board, pending: Pending, source: Derived, recipient: ObjId): number {
  const d = at(b, recipient);
  if (!d) return 0;
  const p = pending[targetKey({ obj: recipient })];
  if (p?.deathtouch) return 0;
  const left = Math.max(0, lethalSize(state, rb, d) - getObject(state, recipient).damage - (p?.n ?? 0));
  return hasDeathtouch(source.keywords) ? Math.min(1, left) : left;
}

/** What a recipient that is not a blocker still "needs": a planeswalker's loyalty left, 0 for a player. */
function lethalForTarget(b: Board, pending: Pending, t: Target): number {
  if (!('obj' in t)) return 0;
  const d = at(b, t.obj);
  const left = d && hasType(d, 'battle') ? d.counters.defense ?? 0 : d?.loyalty ?? 0;
  return Math.max(0, left - (pending[targetKey(t)]?.n ?? 0));
}

/** Lethal damage to each blocker in order, then the rest to the trample target or else the last blocker. */
function defaultAmounts(total: number, lethal: readonly number[], blockers: number, tramples: boolean): number[] {
  const amounts = lethal.map(() => 0);
  let left = total;
  for (let i = 0; i < blockers; i++) {
    const n = Math.min(left, lethal[i] ?? 0);
    amounts[i] = n;
    left -= n;
  }
  if (left > 0) {
    const last = tramples ? lethal.length - 1 : blockers - 1;
    amounts[last] = (amounts[last] ?? 0) + left;
  }
  return amounts;
}

/** A creature's assignment this step: the default, and the prompt body when its controller has a real choice. null: it assigns nothing. */
function planFor(
  state: GameState, b: Board, rb: RuleBoard, combat: CombatState, pending: Pending, src: ObjId,
): { assignment: Assignment; body: PromptBodyOf<'assignDamage'> | null } | null {
  const d = at(b, src);
  if (!d) return null;
  if (hasRule(state, rb, 'assignsNone', d)) return null;
  // CR 510.1a: its power, or its toughness when a rule says so; that of each of them for a swarm (swarm.ts).
  const total = forEach(assigned(state, rb, d), d);
  if (total <= 0) return null;   // CR 510.1a
  const attacker = combat.attackers.find((a) => a.id === src);
  let blockers: ObjId[];
  let target: Target | null = null;
  if (attacker) {
    target = liveTarget(state, b, attacker);
    if (!attacker.blocked) {
      // CR 510.1b: all of it to what it attacks, if anything.
      return target ? { assignment: { src, to: [target], amounts: [total] }, body: null } : null;
    }
    blockers = attacker.blockedBy.filter((id) => at(b, id) !== undefined && combat.blockers.some((x) => x.id === id && x.blocking.includes(src)));
    if (!hasTrample(d.keywords)) target = null;
    if (blockers.length === 0) {
      // CR 510.1c: no damage; CR 702.19d: with trample, all of it to what it attacks.
      return target ? { assignment: { src, to: [target], amounts: [total] }, body: null } : null;
    }
  } else {
    const blocker = combat.blockers.find((x) => x.id === src);
    if (!blocker) return null;
    // CR 510.1d: to the creatures it blocks that are still attacking.
    blockers = blocker.blocking.filter((id) => at(b, id) !== undefined && combat.attackers.some((a) => a.id === id));
    if (blockers.length === 0) return null;
  }
  const recipients: Target[] = blockers.map((id) => ({ obj: id }));
  const lethal = blockers.map((id) => lethalFor(state, rb, b, pending, d, id));
  if (target) {
    recipients.push({ ...target });
    lethal.push(lethalForTarget(b, pending, target));
  }
  const amounts = defaultAmounts(total, lethal, blockers.length, target !== null);
  const assignment: Assignment = { src, to: recipients, amounts };
  const lethalSum = lethal.slice(0, blockers.length).reduce((x, y) => x + y, 0);
  const choice = blockers.length >= 2 || (target !== null && total > lethalSum);
  return { assignment, body: choice ? { k: 'assignDamage', source: src, total, recipients, lethal, trample: target !== null } : null };
}

/** Why a damage assignment is illegal, or null (CR 510.1c-d, 702.19b). */
function assignProblem(body: PromptBodyOf<'assignDamage'>, answer: AnswerOf<'assignDamage'>): string | null {
  const sum = answer.amounts.reduce((x, y) => x + y, 0);
  if (sum !== body.total) return 'Assign exactly ' + body.total + ' damage (' + sum + ' assigned).';
  if (body.trample) {
    const last = body.recipients.length - 1;
    const short = body.lethal.slice(0, last).some((need, i) => (answer.amounts[i] ?? 0) < need);
    if ((answer.amounts[last] ?? 0) > 0 && short) return 'With trample, each blocker must be assigned lethal damage before any goes past it.';
  }
  return null;
}

/** The hits of every assignment, dealt at once (CR 510.2, 120.3): one simultaneous damage event. */
function hitsOf(state: GameState, lib: CardLibrary, plan: readonly Assignment[]): Hit[] {
  // Characteristics as damage is dealt; nothing changes them until the event is over.
  const b = board(state, lib);
  const hits: Hit[] = [];
  const combat = state.turn.combat;
  const inCombat = (id: ObjId): boolean => combat !== null && (combat.attackers.some((x) => x.id === id) || combat.blockers.some((x) => x.id === id));
  for (const a of plan) {
    const src = at(b, a.src);
    if (!src || !inCombat(a.src)) continue;
    // Of a swarm (swarm.ts) as many deal it as that takes.
    // (Where their total is more than can be counted, it says nothing about each.)
    const sum = a.amounts.reduce((x, y) => x + y, 0);
    const each = sum >= Number.MAX_SAFE_INTEGER ? Math.max(sum / howMany(src), powerOf(src)) : sum / howMany(src);
    let start = 0;
    const by = (n: number): Partial<Hit> => {
      if (howMany(src) === 1 || each <= 0) return {};
      start += n;
      return divided(start - n, n, Math.ceil(each));
    };
    a.to.forEach((to, i) => {
      const n = a.amounts[i] ?? 0;
      if (n <= 0) return;   // CR 120.8
      if ('player' in to) {
        if (isPlaying(state, to.player)) hits.push({ src, to, n, ...by(n) });
        return;
      }
      const r = at(b, to.obj);
      if (r && (hasType(r, 'creature') || hasType(r, 'planeswalker') || hasType(r, 'battle'))) hits.push({ src, to, n, ...by(n) });   // CR 120.1a
    });
  }
  return hits;
}

const planOf = (memo: Record<string, Json>): Assignment[] => (Array.isArray(memo.plan) ? (memo.plan as unknown as Assignment[]) : []);

/** Whether a blocked attacker's controller may have it assign its damage as though it weren't blocked, and has something to assign it to (CR 510.1c). */
function mayPassBlockers(state: GameState, b: Board, rb: RuleBoard, combat: CombatState, src: ObjId): boolean {
  const attacker = combat.attackers.find((a) => a.id === src);
  const d = at(b, src);
  return attacker?.blocked === true && d !== undefined && hasRuleOfOwn(state, rb, 'asUnblocked', d) && !hasRule(state, rb, 'assignsNone', d) && liveTarget(state, b, attacker) !== null && assigned(state, rb, d) > 0;
}
/** How much combat damage it assigns: its power, or its toughness when a rule says so (CR 510.1a). */
const assigned = (state: GameState, rb: RuleBoard, d: Derived): number => (damageByToughness(state, rb, d) ? Math.max(0, d.toughness ?? 0) : powerOf(d));

/** How much combat damage a creature assigns as it is now, for the view: none when a rule says so, and never less than 0 (CR 510.1a). Of a swarm, each of them. */
export function combatDamageOf(state: GameState, lib: CardLibrary, d: Derived): number {
  const rb = ruleBoard(state, lib);
  return hasRule(state, rb, 'assignsNone', d) ? 0 : Math.max(0, assigned(state, rb, d));
}

export const dealCombatDamage: CombatModule['dealCombatDamage'] = (state, lib, task) => {
  const combat = state.turn.combat;
  if (!combat) {
    // The combat is gone (a fix moved the game to another step) while a player was assigning
    // damage: their answer has nothing left to apply to, but it must still be taken (agenda.ts).
    if (task.stage > 0 && state.pending && !isWaiting(state)) takeAnswers(state);
    return;
  }
  const plan = planOf(task.memo).map((a) => ({ src: a.src, to: a.to.map((t) => ({ ...t })), amounts: [...a.amounts] }));
  if (task.stage === 0 && task.firstStrike) {
    // CR 510.4: who has first strike or double strike as this step begins.
    const b0 = board(state, lib);
    combat.firstStrikeStep = true;
    combat.dealtFirstStrike = damageSources(state, b0, combat, true);
  }
  // The creatures that could have dealt their damage as though they weren't blocked, and will not.
  const stays: ObjId[] = Array.isArray(task.memo.stays) ? [...(task.memo.stays as ObjId[])] : [];
  // What the affected players decided about shields that are used up (CR 615.7, 616.1), in order.
  const picks: number[] = Array.isArray(task.memo.picks) ? [...(task.memo.picks as number[])] : [];
  if (task.stage > 0 && state.pending && (state.pending.prompts[0]?.body.k === 'modes' || state.pending.prompts[0]?.body.k === 'replacement')) {
    picks.push(shieldPick(takeAnswers(state).answers[0]));
  } else if (task.stage > 0 && state.pending?.prompts[0]?.body.k === 'yesNo') {
    // "As though it weren't blocked": all of it to what it attacks, or as any blocked creature does.
    const { prompts, answers } = takeAnswers(state);
    const src = prompts[0]?.for ?? '';
    const b0 = board(state, lib);
    const attacker = combat.attackers.find((a) => a.id === src);
    const target = attacker ? liveTarget(state, b0, attacker) : null;
    const d = at(b0, src);
    const rb0 = ruleBoard(state, lib, Object.values(b0));
    // Asked again: what was so as the question came may have been put right by hand since.
    if (answers[0]?.k === 'yesNo' && answers[0].yes && target && d && mayPassBlockers(state, b0, rb0, combat, src)) plan.push({ src, to: [target], amounts: [assigned(state, rb0, d)] });
    else stays.push(src);
  } else if (task.stage > 0 && state.pending) {
    const { prompts, answers } = takeAnswers(state);
    const prompt = prompts[0];
    const answer = answers[0];
    if (!prompt || prompt.body.k !== 'assignDamage' || answer?.k !== 'assignDamage') throw new Error('combatDamage: expected an assignDamage answer');
    const use = assignProblem(prompt.body, answer) === null ? answer : (prompt.default as AnswerOf<'assignDamage'>);
    plan.push({ src: prompt.body.source, to: prompt.body.recipients.map((t) => ({ ...t })), amounts: [...use.amounts] });
  }
  const b = board(state, lib);
  const rb = ruleBoard(state, lib, Object.values(b));
  const done = new Set(plan.map((a) => a.src));
  for (const src of damageSources(state, b, combat, task.firstStrike)) {
    if (done.has(src)) continue;
    if (task.phase === 'assign' && !stays.includes(src) && mayPassBlockers(state, b, rb, combat, src)) {
      const d = at(b, src) as Derived;
      ask(state, makePrompt(state, {
        seat: d.controller, for: src, title: 'assigning combat damage',
        body: { k: 'yesNo', text: 'Have ' + d.name + " assign its combat damage as though it weren't blocked?" }, default: { k: 'yesNo', yes: true },
      }), { k: 'combatDamage', firstStrike: task.firstStrike, phase: 'assign', stage: task.stage + 1, memo: { plan: plan as unknown as Json, stays } });
      return;
    }
    const next = planFor(state, b, rb, combat, pendingOf(b, plan), src);
    if (!next) continue;
    if (next.body && task.phase === 'assign') {
      const prompt = makePrompt(state, {
        seat: (at(b, src) as Derived).controller,
        for: src,
        title: 'assigning combat damage',
        body: next.body,
        default: { k: 'assignDamage', amounts: next.assignment.amounts },
      });
      ask(state, prompt, {
        k: 'combatDamage', firstStrike: task.firstStrike, phase: 'assign', stage: task.stage + 1,
        memo: { plan: plan as unknown as Json, ...(stays.length > 0 ? { stays } : {}) },
      });
      return;
    }
    plan.push(next.assignment);
    done.add(src);
  }
  const hits = hitsOf(state, lib, plan);
  const question = shieldQuestion(state, lib, hits, true, picks);
  if (question) {
    ask(state, question, { k: 'combatDamage', firstStrike: task.firstStrike, phase: task.phase, stage: task.stage + 1, memo: { plan: plan as unknown as Json, picks } });
    return;
  }
  // CR 120.3: what damage does is the same for combat and for effects (damage.ts).
  dealDamage(state, lib, hits, true, picks);
};

// ---------------------------------------------------------------------------------------------
// Leaving combat, dispatch, answer checks
// ---------------------------------------------------------------------------------------------

export const removeFromCombat: CombatModule['removeFromCombat'] = (state, obj) => {
  const combat = state.turn.combat;
  if (!combat) return;
  // CR 506.4: it stops being an attacking, blocking, blocked or unblocked creature.
  if (combat.attackers.some((a) => a.id === obj)) {
    combat.attackers = combat.attackers.filter((a) => a.id !== obj);
    for (const x of combat.blockers) x.blocking = x.blocking.filter((id) => id !== obj);
  }
  if (combat.blockers.some((x) => x.id === obj)) {
    combat.blockers = combat.blockers.filter((x) => x.id !== obj);
    // CR 509.1h: an attacker stays blocked when its blockers leave.
    for (const a of combat.attackers) a.blockedBy = a.blockedBy.filter((id) => id !== obj);
  }
  combat.dealtFirstStrike = combat.dealtFirstStrike.filter((id) => id !== obj);
  // CR 506.4c: a planeswalker removed from combat leaves its attackers attacking nothing.
  // Its defending player stays (CombatAttacker.defender, CR 508.5).
  for (const a of combat.attackers) {
    if (a.target !== null && 'obj' in a.target && a.target.obj === obj) a.target = null;
  }
};

/**
 * CR 506.4: an attacking or blocking permanent that is no longer a creature is removed from
 * combat (a land that was a creature until its Aura left). Asked whenever state-based actions are
 * checked (sba.ts), which is before anybody could act on the difference.
 */
export function leaveCombatUnlessCreature(state: GameState, lib: CardLibrary): void {
  const combat = state.turn.combat;
  if (!combat || (combat.attackers.length === 0 && combat.blockers.length === 0)) return;
  for (const id of [...combat.attackers.map((a) => a.id), ...combat.blockers.map((b) => b.id)]) {
    const obj = state.objects[id];
    if (!obj || obj.zone !== 'battlefield') continue;
    const noted = combat.animated?.includes(id) ?? false;
    // A permanent that is a creature by its own values stays one but for an effect that says
    // otherwise, and that effect removes it itself (effects/become.ts).
    if (!noted && (printedValues(state, lib, obj)?.types.includes('creature') ?? true)) continue;
    const creature = chars(state, lib, id).types.includes('creature');
    if (creature && !noted) (combat.animated ??= []).push(id);
    else if (!creature && noted) {
      removeFromCombat(state, id);
      combat.animated = combat.animated?.filter((x) => x !== id);
    }
  }
}

export const runTask: CombatModule['runTask'] = (state, lib, task) => {
  switch (task.k) {
    case 'declareAttackers': return declareAttackers(state, lib, task);
    case 'declareBlockers': return declareBlockers(state, lib, task);
    case 'combatDamage': return dealCombatDamage(state, lib, task);
  }
};

export const checkAnswer: AnswerChecker = (state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer) => {
  const body = prompt.body;
  if (body.k !== answer.k) return 'That is not an answer to this question.';
  switch (body.k) {
    case 'attackers': return attackersProblem(state, lib, body, answer as AnswerOf<'attackers'>);
    case 'blockers': return blockersProblem(state, lib, prompt.seat, body, answer as AnswerOf<'blockers'>);
    case 'assignDamage': return assignProblem(body, answer as AnswerOf<'assignDamage'>);
    default: return null;
  }
};
