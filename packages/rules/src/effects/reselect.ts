// "You may reselect which player or permanent target attacking creature is attacking" (CR 508.7): the
// creature stays in combat and has not attacked a second time, so nothing that watches for attacks
// sees it (CR 508.7a), and no requirement or restriction on declaring attackers is asked (CR 508.7b).
import { makePrompt } from '../agenda.js';
import { controllerOf, chars } from '../characteristics.js';
import { defenderFor } from '../combat.js';
import { emit } from '../events.js';
import type { Answer } from '../prompts.js';
import type { ObjId, Target } from '../state.js';
import { findObject, getObject, hasType, objectsIn, opponentsOf } from '../state.js';
import { seatWord } from '../turnOrder.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, objectsOf } from './context.js';

/** What the prompt is called; the computer player knows the question by it (bot/mind.ts). */
export const RESELECT_TITLE = 'choosing what a creature attacks';

/** CR 508.7c: an opponent of the creature's controller, a planeswalker such a player controls or a battle one protects. */
function choices(run: Run, attacker: ObjId): Target[] {
  const { state, lib } = run;
  const foes = opponentsOf(state, controllerOf(state, lib, getObject(state, attacker)));
  const held = objectsIn(state, 'battlefield').filter((o) => {
    const d = chars(state, lib, o.id);
    return (hasType(d, 'planeswalker') && !hasType(d, 'battle') && foes.includes(d.controller)) || (hasType(d, 'battle') && o.protector !== undefined && foes.includes(o.protector));
  });
  return [...foes.map((player) => ({ player })), ...held.map((o) => ({ obj: o.id }))];
}

const same = (a: Target | null, b: Target): boolean => a !== null && JSON.stringify(a) === JSON.stringify(b);

export function reselect(run: Run, step: StepOf<'reselect'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const plan = objectsOf(run, step.what).flatMap((id) => {
    const a = state.turn.combat?.attackers.find((x) => x.id === id);
    const other = a && findObject(state, id)?.zone === 'battlefield' ? choices(run, id).filter((x) => !same(a.target, x)) : [];
    return a && other.length > 0 ? [{ a, other }] : [];
  });
  if (plan.length === 0) return 'next';
  const word = (x: Target): string => ('player' in x ? seatWord(x.player) + (x.player === run.you ? ' (you)' : '') : chars(state, lib, x.obj).name);
  if (!answers) {
    return askFor(run, plan.map(({ a, other }) => makePrompt(state, {
      seat: run.you, for: run.obj.id, title: RESELECT_TITLE,
      body: { k: 'modes', min: 1, max: 1, texts: [chars(state, lib, a.id).name + ' goes on attacking ' + (a.target ? word(a.target) : 'nothing') + '.', ...other.map((x) => chars(state, lib, a.id).name + ' attacks ' + word(x) + ' instead.')] },
      default: { k: 'modes', modes: [0] },
    })));
  }
  plan.forEach(({ a, other }, i) => {
    const said = answers[i];
    const to = said?.k === 'modes' ? other[(said.modes[0] ?? 0) - 1] : undefined;
    const defender = to ? defenderFor(state, lib, to) : null;
    if (!to || defender === null) return;
    a.target = { ...to };
    a.defender = defender;
    emit(state, 'public', { k: 'reselected', obj: a.id, target: { ...to } });
  });
  memo.them = plan.map(({ a }) => a.id);
  return 'next';
}
