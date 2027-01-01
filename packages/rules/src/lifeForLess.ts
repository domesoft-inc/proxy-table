// "As an additional cost to cast green permanent spells, you may pay 2 life. Those spells cost {G}
// less to cast if you paid life this way": an additional cost a permanent offers for its controller's
// spells (CR 118.8, 601.2b). As the spell is cast its caster says for which of those permanents the
// life is paid; playerRules.ts then takes the mana off and adds the life (CR 601.2f, 119.4).
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import type { CardLibrary } from './library.js';
import { spellCostChanges } from './playerRules.js';
import type { GameState, ObjId, Task } from './state.js';
import { findObject } from './state.js';

/** The task that asks, or null when nothing of the kind is offered for this spell. */
export function lifeTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  const obj = findObject(state, spell);
  if (!obj?.stack || (spellCostChanges(state, lib, chars(state, lib, spell), obj.controller, 0).offers ?? []).length === 0) return null;
  return { k: 'custom', module: 'casting', name: 'lifeForLess', stage: 0, memo: { obj: spell } };
}

/** An offer as the player is told of it. */
const said = (o: { source: ObjId; life: number; less: string }): string => o.source + '/' + o.life + '/' + o.less;

/** Stage 0 asks, stage 1 notes for which of them the life is paid. No is always possible, and is the default. memo.offered: what was offered, place by place; what is no longer so as the answer comes (a fix) is asked again. */
export function runLife(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const offers = spellCostChanges(state, lib, chars(state, lib, id), obj.controller, 0).offers ?? [];
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    const offered = Array.isArray(t.memo.offered) ? t.memo.offered : [];
    const chosen = answer?.k === 'modes' ? [...new Set(answer.modes)].map((i) => offers.find((o) => said(o) === offered[i])?.source) : [];
    if (!chosen.includes(undefined)) { st.lifeFor = chosen as ObjId[]; return; }
  }
  if (offers.length === 0) { st.lifeFor = []; return; }
  const name = chars(state, lib, id).name;
  ask(state, makePrompt(state, {
    seat: obj.controller, for: id, title: 'deciding whether to pay life for less mana',
    body: { k: 'modes', min: 0, max: offers.length, texts: offers.map((o) => 'Pay ' + o.life + ' life: ' + name + ' costs ' + o.less + ' less (' + o.name + ')') },
    default: { k: 'modes', modes: [] },
  }), { ...t, stage: 1, memo: { ...t.memo, offered: offers.map(said) } });
}
