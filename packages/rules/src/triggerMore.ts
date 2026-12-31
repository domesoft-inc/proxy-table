// What a trigger event asks beyond the plain fields of TriggerIR (ir.ts TriggerMore), judged for one
// event: how much damage, what a spell is aimed at and by what mana it was paid, the first time each turn.
import type { ObjectFilter, TriggerIR } from './ir.js';
import type { GameEvent } from './events.js';
import type { Derived, GameState, ObjId, Target } from './state.js';
import { findObject } from './state.js';

/** What this file asks of the event (triggers.ts Fact). */
export interface MoreFact {
  ev: TriggerIR['ev'];
  subject: Derived | null;
  combat: boolean;
  bindings: Record<string, unknown>;
  nth?: number;
  attacked?: number | null;
  attackedOf?: number | null;
  result?: number;
  sides?: number;
  won?: boolean;
  /** Damage: all that one source dealt, or one permanent was dealt, at that moment (CR 510.2). */
  total?: number;
}

export interface MoreEnv {
  chars: (id: ObjId) => Derived;
  matches: (f: ObjectFilter, d: Derived) => boolean;
  source: ObjId | null;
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
  if (m.targetsOnly) {
    // CR 115.1: every target it has is that one object.
    const at = fact.subject ? findObject(state, fact.subject.id)?.stack?.targets.flat() ?? [] : [];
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
  if (m.withOthers) {
    const [cmp, n, f] = m.withOthers;
    const others = (state.turn.combat?.attackers ?? []).filter((a) => a.id !== fact.subject?.id && findObject(state, a.id) !== undefined && env.matches(f, env.chars(a.id))).length;
    if (!holds(others, cmp, n)) return false;
  }
  // A battle is neither a player nor a planeswalker (CR 310.5).
  if (m.atBattle && !(fact.attacked === null && (fact.attackedOf ?? null) === null)) return false;
  if (m.highest && fact.result !== fact.sides) return false;
  if (m.won && !fact.won) return false;
  if (m.time) {
    const nth = when.ev === 'cast' && !when.filter && fact.nth !== undefined ? fact.nth : env.earlier() + 1;
    if (!holds(nth, m.time[0], m.time[1])) return false;
  }
  return true;
}

/** An object that has left since, as it last was: what an earlier event of the turn was about. */
export function lastKnown(state: GameState, id: ObjId, after: number): Derived | null {
  for (const e of state.events) if (e.seq > after && e.e.k === 'zone' && e.e.old === id) return e.e.lki;
  return null;
}

/** The events of this turn before that one, oldest first (as far back as the state remembers them, events.ts). */
export function turnBefore(state: GameState, seq: number): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i] as GameEvent;
    if (e.e.k === 'step' && e.e.step === 'untap') break;
    if (e.seq < seq) out.push(e);
  }
  return out.reverse();
}

