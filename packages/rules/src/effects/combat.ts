// Combat rules made by a resolving effect, and an attacker made blocked (CR 508.1c-h, 509.1b-h, 611.2).
import { emit } from '../events.js';
import type { Duration } from '../ir.js';
import { newId } from '../rng.js';
import type { CombatRuleEffect, Seat } from '../state.js';
import { getObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { tiedDur, durationOf, objectsOf, players, spokenOf } from './context.js';
import { laterDuration } from '../later.js';
import type { CombatRuleIR } from '../ir.js';

/** The source an effect lasts with ("until ~ leaves the battlefield", "for as long as you control ~", CR 611.2b). */
const tiedTo = (run: Run, dur: Duration): Pick<CombatRuleEffect, 'source' | 'youControl' | 'sourceTapped'> => {
  const lasts = tiedDur(dur);
  return run.self === null || !lasts ? {} : { source: run.self, ...lasts };
};

/**
 * What an effect about another player adds ("~ attacks that player this combat if able", "can't attack
 * you ... during their next turn"): who that is, is settled now (CR 608.2h). null: nobody is meant.
 */
function aboutThem(run: Run, r: CombatRuleIR): Partial<CombatRuleEffect> | null {
  if (r.k === 'mustAttackYou' && r.what === 'source' && run.self === null) return null;   // gone: nothing to attack
  const it = r.k === 'mustAttackYou' && r.what === 'source' && run.self !== null ? { attacked: run.self } : {};
  const who = (r.k === 'mustAttackYou' || r.k === 'cantAttackYou' ? r.inNextTurnOf : undefined) ?? (r.k === 'mustAttackYou' ? r.who : undefined);
  if (who === undefined) return it;
  const seat = run.memo.nobody ? undefined : players(run, who)[0];
  if (seat === undefined) return null;
  return r.k === 'mustAttackYou' && r.inNextTurnOf === undefined ? { whom: seat } : { ...it, inTurnOf: seat, duration: laterDuration(run.state, seat, 'untilEndOfYourNextTurn') };
}
/** The rule as it is kept: without the words aboutThem has settled. */
const kept = (r: CombatRuleIR): CombatRuleEffect['rule'] => JSON.parse(JSON.stringify(r, (k, v: unknown) => (k === 'who' || k === 'inNextTurnOf' || k === 'alsoBlock' ? undefined : v))) as CombatRuleEffect['rule'];

/** "Unless their controller pays {X}": the X of the spell or ability, settled as the effect begins (CR 107.3a, 608.2h). */
const withX = (run: Run, r: CombatRuleIR): CombatRuleIR => ((r.k !== 'attackCost' && r.k !== 'blockCost') || !r.cost.mana?.some((s) => s.kind === 'x') ? r
  : { ...r, cost: { ...r.cost, mana: r.cost.mana.map((s) => (s.kind === 'x' ? { kind: 'generic' as const, n: run.st.x ?? 0 } : s)) } });

export function combatRule(run: Run, given: StepOf<'combatRule'>): Out {
  const step = { ...given, rule: withX(run, given.rule) };
  const { state, memo } = run;
  // "During its controller's next turn": of the creature this is about.
  if (step.rule.k === 'mustAttackYou' && step.rule.inNextTurnOf === 'controllerOfIt') memo.them = objectsOf(run, step.what);
  const them = aboutThem(run, step.rule);
  if (them === null) return 'next';
  // "Creatures without flying can't attack you this turn" and "creatures you control can block an
  // additional creature this turn" change no characteristic, so it is not
  // fixed on the creatures there are now: whatever fits as attackers are declared (CR 611.2c).
  if ((step.rule.k === 'cantAttackYou' || step.rule.k === 'extraBlocks' || step.rule.k === 'maxBlockers' || step.rule.k === 'minBlockers' || step.rule.k === 'mustAttackYou' || (step.rule.k === 'attackCost' && step.rule.defender !== undefined) || ((step.rule.k === 'attackCost' || step.rule.k === 'blockCost') && step.what.t === 'each' && step.what.of === undefined && step.what.on === undefined)) && step.what.t === 'each') {
    // "That player" is known only now: the seat is kept beside the description.
    const seen = spokenOf(run, step.what.filter);
    if (seen === null) { run.blind = 'whose creatures are meant'; return 'next'; }
    // What a later "them" speaks of is the creatures there are now; the rule itself stays open.
    memo.them = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
    const all = state.combatRules ?? (state.combatRules = []);
    const also = step.rule.k === 'attackCost' && step.rule.alsoBlock ? [{ ...kept(step.rule), k: 'blockCost' } as CombatRuleEffect['rule']] : [];
    for (const rule of [kept(step.rule), ...also]) all.push({
      id: newId(state, 'c', (id) => all.some((e) => e.id === id)), rule, objs: [], ...tiedTo(run, step.dur), match: JSON.parse(JSON.stringify(seen.filter)) as NonNullable<CombatRuleEffect['match']>,
      ...(seen.seat !== undefined ? { matchSeat: seen.seat } : {}),
      controller: run.you, duration: durationOf(run, step.dur), createdTurn: state.turn.number, ...(step.thisCombat ? { combat: true as const } : {}), ...them,
    });
    return 'next';
  }
  // CR 611.2c: the objects are fixed as the effect begins.
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  // "blocks it this combat if able": the creature meant as the effect resolves ("it" is still what
  // the ability was about, not the creatures this instruction names).
  const about = step.rule.k === 'mustBlock' || step.rule.k === 'cantBlockIt' ? step.rule.whom : undefined;
  const whom = about ? objectsOf(run, about)[0] ?? null : null;
  // "It" with nothing spoken of before: the engine cannot tell which creature is meant, so the step is asked by hand.
  if (about?.t === 'it' && memo.them.length === 0) { run.blind = 'which creature the blocking is about'; return 'next'; }
  memo.them = ids;
  if (ids.length === 0) return 'next';
  let rule: CombatRuleEffect['rule'];
  let bySeat: Seat | undefined;
  if (step.rule.k === 'mustBlock') {
    // Gone, or the blocker itself: there is nothing to block.
    if (step.rule.whom && (whom === null || ids.includes(whom))) return 'next';
    rule = { k: 'mustBlock', whom };
  } else if (step.rule.k === 'cantBlockIt') {
    if (whom === null) return 'next';
    rule = { k: 'cantBlockIt', whom };
  } else {
    rule = kept(step.rule);
    if (rule.k === 'cantBeBlockedBy') {
      // "By creatures that player controls": who that is, is known only now; the seat is kept beside the description.
      const seen = spokenOf(run, rule.by);
      if (seen === null) { run.blind = 'whose creatures are meant'; return 'next'; }
      bySeat = seen.seat;
      rule = { ...rule, by: seen.filter };
    }
  }
  const all = state.combatRules ?? (state.combatRules = []);
  const add = (r: CombatRuleEffect['rule']): void => {
    all.push({
      id: newId(state, 'c', (id) => all.some((e) => e.id === id)), rule: r, objs: [...ids], ...tiedTo(run, step.dur), controller: run.you,
      duration: durationOf(run, step.dur), createdTurn: state.turn.number, ...(step.thisCombat ? { combat: true as const } : {}), ...(step.whileCounter !== undefined ? { whileCounter: step.whileCounter } : {}), ...them, ...(bySeat !== undefined && r.k === 'cantBeBlockedBy' ? { bySeat } : {}),
    });
  };
  add(rule);
  // "can't attack or block unless ...": one cost to attack, the same to block (CR 508.1g, 509.1d).
  if (step.rule.k === 'attackCost' && step.rule.alsoBlock) add({ ...(JSON.parse(JSON.stringify(rule)) as typeof rule), k: 'blockCost' } as CombatRuleEffect['rule']);
  return 'next';
}

export function becomeBlocked(run: Run, step: StepOf<'becomeBlocked'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what);
  // CR 509.1h: an attacking creature that is not blocked becomes blocked; no creature is blocking it.
  for (const id of ids) {
    const a = state.turn.combat?.attackers.find((x) => x.id === id);
    if (!a || a.blocked) continue;
    a.blocked = true;
    emit(state, 'public', { k: 'becameBlocked', obj: id });
  }
  memo.them = ids;
  return 'next';
}
