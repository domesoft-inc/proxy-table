// What a trigger event asks beyond the plain fields of TriggerIR (ir.ts TriggerMore), judged for one
// event: how much damage, what a spell is aimed at and by what mana it was paid, the first time each turn.
import type { ObjectFilter, TriggerIR } from './ir.js';
import type { Derived, GameState, ObjId, Seat, Target } from './state.js';
import { findObject, howMany, tally } from './state.js';
import { forEach } from './swarm.js';

/** What this file asks of the event (triggers.ts Fact). */
export interface MoreFact {
  /** Crewing: how many creatures were tapped for it. */
  crewers?: number;
  /** For a cast: how many spells were cast this turn before it, by anybody. */
  before?: number;
  ev: TriggerIR['ev'];
  subject: Derived | null;
  combat: boolean;
  bindings: Record<string, unknown>;
  nth?: number;
  attacked?: number | null;
  attackedOf?: number | null;
  result?: number;
  explored?: 'land' | 'nonland';
  sacrificed?: true;
  destroyed?: true;
  sides?: number;
  player: number | null;
  tapCost?: boolean;
  exploited?: Derived | null;
  natural?: number;
  won?: boolean;
  /** For tapped: tapped as it was declared as an attacker (CR 508.1f). */
  declared?: true;
  /** For a land that entered: whether it was played. */
  played?: boolean;
  /** Damage: all that one source dealt, or one permanent was dealt, at that moment (CR 510.2). */
  total?: number;
}

export interface MoreEnv {
  chars: (id: ObjId) => Derived;
  matches: (f: ObjectFilter, d: Derived) => boolean;
  source: ObjId | null;
  you: Seat | null;
  /** How many events of this turn before this one the ability would have triggered for. */
  earlier: () => number;
}

const holds = (a: number, cmp: string, b: number): boolean => (cmp === '=' ? a === b : cmp === '!=' ? a !== b : cmp === '>' ? a > b : cmp === '>=' ? a >= b : cmp === '<' ? a < b : a <= b);
const sameTarget = (a: Target, b: Target): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether the event is as when.more says. */
export function moreMatches(state: GameState, when: TriggerIR, fact: MoreFact, env: MoreEnv): boolean {
  const m = when.more;
  if (!m) return true;
  if (m.amount) {
    const one = fact.bindings.amount as { n?: number } | undefined;
    const n = when.whose === undefined && !when.victim ? fact.total ?? one?.n : one?.n;
    if (n === undefined || !holds(n, m.amount[0], m.amount[1])) return false;
  }
  // Of an ability activated, the ability itself; the subject is its source.
  const aimed = (): Target[] => { const by = fact.ev === 'activates' ? (fact.bindings.setOff as { obj?: ObjId } | undefined)?.obj : fact.subject?.id; return by === undefined ? [] : findObject(state, by)?.stack?.targets.flat() ?? []; };
  if (m.aims) {
    const { opponent, player, filter } = m.aims;
    if (!aimed().some((t) => ('player' in t ? player || (opponent && t.player !== env.you) : filter && findObject(state, t.obj)?.zone === 'battlefield' && env.matches(filter, env.chars(t.obj))))) return false;
  }
  if (m.toOwner && (fact.player === null || fact.player !== fact.subject?.owner)) return false;
  if (m.noTap) {
    const cost = findObject(state, (fact.bindings.setOff as { obj?: ObjId } | undefined)?.obj ?? '')?.stack?.ability;
    if (cost?.kind === 'activated' ? cost.cost.tap : fact.tapCost !== false) return false;
  }
  if (m.exploited && !(fact.exploited && env.matches(m.exploited, fact.exploited))) return false;
  if (m.targetsOnly) {
    // CR 115.1: every target it has is that one object.
    const at = aimed();
    const [first] = at;
    if (!first || !('obj' in first) || !at.every((t) => sameTarget(t, first))) return false;
    if (findObject(state, first.obj)?.zone !== 'battlefield' || !env.matches(m.targetsOnly, env.chars(first.obj))) return false;
  }
  if (m.by !== undefined || m.byAbility) {
    const by = fact.bindings.targeter as { obj?: ObjId } | undefined;
    const it = by?.obj === undefined ? undefined : findObject(state, by.obj);
    if (!it?.stack || (it.stack.kind === 'spell') !== (m.by !== undefined)) return false;
    if (m.by && !env.matches(m.by, env.chars(it.id))) return false;
  }
  if (m.manaFromSource) {
    const paid = fact.subject ? findObject(state, fact.subject.id)?.stack?.paid.mana ?? [] : [];
    if (env.source === null || !paid.some((u) => u.source === env.source)) return false;
  }
  if (m.notDeclared && fact.declared) return false;
  const { who } = m;
  if (who && !state.zones.battlefield.some((id) => { const d = env.chars(id); return d.controller === fact.player && env.matches(who, d); })) return false;
  if (m.notPlayed && fact.played) return false;
  if (m.singleTarget && (fact.subject ? findObject(state, fact.subject.id)?.stack?.targets.flat() ?? [] : []).length !== 1) return false;
  if (m.blockers && !holds(tally((state.turn.combat?.blockers ?? []).filter((x) => fact.subject !== null && x.blocking.includes(fact.subject.id)).map((x) => findObject(state, x.id) ?? {})), m.blockers[0], m.blockers[1])) return false;
  if (m.blocking && !holds((state.turn.combat?.blockers ?? []).find((x) => x.id === fact.subject?.id)?.blocking.length ?? 0, m.blocking[0], m.blocking[1])) return false;
  if (m.givenUpOrDestroyed && !fact.sacrificed && !fact.destroyed) return false;
  if (m.crewers && !holds(fact.crewers ?? 0, m.crewers[0], m.crewers[1])) return false;
  if (m.withOthers) {
    const [cmp, n, f] = m.withOthers;
    // The rest of the subject's own stack are others too (swarm.ts).
    const others = (state.turn.combat?.attackers ?? []).filter((a) => findObject(state, a.id) !== undefined && env.matches(f, env.chars(a.id)))
      .reduce((sum, a) => sum + howMany(findObject(state, a.id)) - (a.id === fact.subject?.id ? 1 : 0), 0);
    if (!holds(others, cmp, n)) return false;
  }
  // A battle is neither a player nor a planeswalker (CR 310.5).
  if (m.atBattle && !(fact.attacked === null && (fact.attackedOf ?? null) === null)) return false;
  if (m.onlyThere && (state.turn.combat?.attackers ?? []).some((a) => (a.id !== fact.subject?.id || howMany(findObject(state, a.id)) > 1) && a.target !== null && 'player' in a.target && a.target.player === fact.attacked)) return false;
  if (m.chosen && fact.bindings.it === undefined) return false;
  if (m.explored && fact.explored !== m.explored) return false;
  if (m.totalPower) {
    const who = fact.subject?.controller;
    const mine = (state.turn.combat?.attackers ?? []).flatMap((a) => { const d = findObject(state, a.id) ? env.chars(a.id) : null; return d && d.controller === who ? [forEach(d.power ?? 0, findObject(state, a.id))] : []; });
    if (!holds(mine.reduce((a, b) => a + b, 0), m.totalPower[0], m.totalPower[1])) return false;
  }
  if (m.highest && fact.natural !== fact.sides) return false;
  if (m.won && !fact.won) return false;
  if (m.spellOfTurn !== undefined && fact.before !== m.spellOfTurn - 1) return false;
  if (m.time) {
    const nth = when.ev === 'cast' && !when.filter && fact.nth !== undefined ? fact.nth : env.earlier() + 1;
    if (!holds(nth, m.time[0], m.time[1])) return false;
  }
  return true;
}
