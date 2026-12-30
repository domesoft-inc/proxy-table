// What an activated mana ability does beyond adding mana (CR 605.1a, 605.3b): "{T}: Add {B} or {G}.
// ~ deals 1 damage to you", "{T}: Add {G}. You gain 1 life", "{T}: Add {U}. When you next cast an
// instant spell this turn, ...". The ability never uses the stack, so its whole effect happens as it
// is activated, also in the middle of paying for something. The mana itself is added by mana.ts; the
// other instructions are its rider, carried out here by the executor every effect goes through.
// A trigger the rider sets up is an ability of its own and goes on the stack the usual way (CR 603.7).
import { clone } from './clone.js';
import { amountNow } from './couldProduce.js';
import { allChars } from './characteristics.js';
import { effectsRunner } from './effectsRunner.js';
import type { CardLibrary } from './library.js';
import type { AbilityOf, EffectIR, Quantity, StepIR } from './ir.js';
import type { Derived, GameState, Json, ObjId, Seat, TaskOf } from './state.js';
import { findObject } from './state.js';
import type { DamagePlan } from './replace.js';
import { damagePlan } from './replace.js';
import { condition } from './triggers.js';
import { createStackAbility } from './zones.js';

/**
 * The instructions a payment may set off by itself: nobody is asked anything, nothing hidden is
 * seen and nothing is left to chance. A source whose rider does more (a card drawn, scry, a die) is
 * tapped by its player only.
 */
const PLAIN: ReadonlySet<StepIR['op']> = new Set<StepIR['op']>(['damage', 'loseLife', 'gainLife', 'counters', 'rule', 'delayed']);

export const plainRider = (steps: readonly StepIR[]): boolean => steps.every((s) => (s.op === 'if'
  ? s.cond.c !== 'manual' && plainRider(s.then.steps) && plainRider(s.otherwise?.steps ?? [])
  : PLAIN.has(s.op)));

/** Damage to that player with what changes it, a doubling for one (CR 614.1a); where the order of several changes matters, the most it can be. What prevents damage is not counted on. */
function harm(state: GameState, lib: CardLibrary, src: Derived, n: number): number {
  const plan = (first: number): DamagePlan => damagePlan(state, lib, allChars(state, lib, 'battlefield'), new Map(), [{ src, to: { player: src.controller }, n }], false, [first], () => false);
  const one = plan(0);
  const picks = one.used === 0 ? 1 : 8;
  return Math.max(...Array.from({ length: picks }, (_, k) => plan(k).n[0] ?? n));
}

/** The life the rider takes from the ability's controller, as far as can be told before it happens. */
export function riderLife(state: GameState, lib: CardLibrary, d: Derived, steps: readonly StepIR[]): number {
  const n = (q: Quantity): number => Math.max(0, amountNow(state, lib, d, allChars(state, lib, 'battlefield'), q) ?? 1);
  const of = (e: EffectIR | undefined): number => (e ? riderLife(state, lib, d, e.steps) : 0);
  return steps.reduce((sum, s) => {
    if (s.op === 'damage') return sum + (s.to.t === 'player' && (s.to.p === 'you' || s.to.p === 'eachPlayer') ? harm(state, lib, d, n(s.n)) : 0);
    if (s.op === 'loseLife') return sum + (s.who === 'you' || s.who === 'eachPlayer' ? n(s.n) : 0);
    if (s.op === 'if') {
      const holds = condition(state, lib, s.cond, { controller: d.controller, source: d.id });
      return sum + (holds === true ? of(s.then) : holds === false ? of(s.otherwise) : Math.max(of(s.then), of(s.otherwise)));
    }
    return sum;
  }, 0);
}

/**
 * Carries out the rider at once. d: the source as it was before the cost was paid (it may be gone
 * now, CR 113.7a). An instruction that asks somebody something leaves its question open and its work
 * on the agenda, like any other effect; the player who activated the ability has priority after it.
 */
export function runRider(state: GameState, lib: CardLibrary, seat: Seat, d: Derived, index: number, ability: AbilityOf<'activated'>, steps: readonly StepIR[], x: number): void {
  const id = createStackAbility(state, lib, {
    kind: 'activated', controller: seat, source: d.id, ability: { ...clone(ability), effect: { steps: clone(steps) as StepIR[] } }, abilityIndex: index,
    text: ability.span.text, confidence: ability.conf, bindings: {}, sourceLki: d,
  });
  const obj = findObject(state, id);
  if (!obj || !obj.stack) return;
  obj.stack.complete = true;
  obj.stack.atOnce = true;
  if (x > 0) obj.stack.x = x;
  const depth = state.agenda.length;
  // The question of the payment this mana is made for (CR 605.3a) waits meanwhile; activateNow made sure that the rider asks none.
  const held = state.pending;
  state.pending = null;
  // Begun already (Memo started): what the whole ability did was to add mana, so it is never one that did nothing.
  const memo: Record<string, Json> = { obj: id, started: true, q: clone(steps) as unknown as Json, sub: 0, scr: null, asked: null, mark: null, them: [] };
  effectsRunner(state, lib, { k: 'resolveTop', phase: 'effects', step: 0, stage: 0, memo } as TaskOf<'resolveTop'>);
  const top = state.agenda[state.agenda.length - 1];
  if (state.agenda.length === depth + 1 && top?.k === 'resolveTop' && top.phase === 'finish' && top.memo.obj === id) {
    state.agenda.pop();
    dropAtOnce(state, id);
    state.pending ??= held;
  }
}

/** The ability is over: it was never on the stack for anyone to see or answer (CR 605.3b), so it ceases to exist without a word. */
export function dropAtOnce(state: GameState, id: ObjId): void {
  state.zones.stack = state.zones.stack.filter((o) => o !== id);
  delete state.objects[id];
}
