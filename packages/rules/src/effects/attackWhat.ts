// What a creature put onto the battlefield attacking attacks (CR 508.4): its controller chooses the
// defending player, the planeswalker or the battle, unless the effect says which. It enters attacking
// what its source attacks (effects/zones.ts, effects/tokens.ts); with something else to attack, its
// controller is then asked, once for each other thing there is, which of them attack that instead.
import { attackable, defenderFor } from '../combat.js';
import { makePrompt } from '../agenda.js';
import type { Answer } from '../prompts.js';
import { chars } from '../characteristics.js';
import type { GameState, ObjId, Seat, Target } from '../state.js';
import type { CardLibrary } from '../library.js';
import { clone } from '../clone.js';
import { findObject, hasType, opponentsOf } from '../state.js';
import { seatWord } from '../turnOrder.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor } from './context.js';

const same = (a: Target | null, b: Target): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * CR 508.4: a creature put onto the battlefield attacking, in its controller's combat, attacks
 * what the source attacks, else what the first attacker attacks, else the first opponent, until its controller has chosen (attackWhat.ts). It was
 * never declared as an attacker, so there is no 'attack' event. Outside that combat it just enters.
 */
export function enterAttacking(run: Run, ids: readonly ObjId[], asked?: Target): void {
  putAttacking(run.state, run.lib, ids, asked, run.self ?? run.st.source);
}

/** The same outside an effect: a spell cast for its sneak cost becomes a permanent that is attacking (CR 702.190b; stack.ts). */
export function putAttacking(state: GameState, lib: CardLibrary, ids: readonly ObjId[], asked?: Target, source: ObjId | null = null): void {
  const combat = state.turn.combat;
  if (!combat) return;
  for (const id of ids) {
    const d = findObject(state, id)?.zone === 'battlefield' ? chars(state, lib, id) : null;
    if (!d || d.controller !== state.turn.active || !hasType(d, 'creature') || combat.attackers.some((a) => a.id === id)) continue;
    const src = combat.attackers.find((a) => a.id === source) ?? combat.attackers[0];
    const first = opponentsOf(state, d.controller)[0];
    const target: Target | null = asked ?? src?.target ?? (first !== undefined ? { player: first } : null);
    const defender = target === null ? null : defenderFor(state, lib, target);
    if (target !== null && defender !== null) combat.attackers.push({ id, target: clone(target), defender, blockedBy: [], blocked: false });
  }
}

/** Has the controller of these creatures asked next what they attack, when there is a choice. */
export function chooseAttacked(run: Run, ids: readonly ObjId[], only?: Seat): void {
  const { state, lib, memo } = run;
  const attackers = state.turn.combat?.attackers.filter((a) => ids.includes(a.id)) ?? [];
  if (attackers.length === 0) return;
  const others = attackable(state, lib).filter((t) => attackers.some((a) => !same(a.target, t)) && (only === undefined || defenderFor(state, lib, t) === only));
  if (others.length === 0) return;
  memo.q.splice(1, 0, { op: '_attackWhat', ids: attackers.map((a) => a.id), others });
}

export function attackWhat(run: Run, step: StepOf<'_attackWhat'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const [to, ...rest] = step.others;
  const ids = step.ids.filter((id) => state.turn.combat?.attackers.some((a) => a.id === id));
  if (!to || ids.length === 0) return 'next';
  if (!answers) {
    const what = 'player' in to ? seatWord(to.player) : findObject(state, to.obj) ? chars(state, lib, to.obj).name : 'it';
    return askFor(run, makePrompt(state, {
      seat: state.turn.active, for: run.obj.id, title: 'choosing what it attacks',
      body: { k: 'chooseObjects', from: ids, min: 0, max: ids.length, text: (ids.length === 1 ? 'It enters attacking. Choose it for it to attack ' : 'They enter attacking. Choose those that attack ') + what + ' (not chosen: ' + (ids.length === 1 ? 'it attacks' : 'they attack') + ' something else)' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  const a = answers[0];
  const chosen = a && a.k === 'chooseObjects' ? a.objs.filter((id) => ids.includes(id)) : [];
  const defender = defenderFor(state, lib, to);
  for (const at of state.turn.combat?.attackers ?? []) if (defender !== null && chosen.includes(at.id)) { at.target = clone(to); at.defender = defender; }
  const left = ids.filter((id) => !chosen.includes(id));
  return left.length === 0 || rest.length === 0 ? 'next' : [{ op: '_attackWhat', ids: left, others: rest }];
}
