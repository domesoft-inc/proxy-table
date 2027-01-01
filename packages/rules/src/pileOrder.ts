// The order of the cards of a merged permanent that went to a graveyard or a library (CR 731.3a): their
// owner arranges them. In a library only the owner knows how they lie then (CR 401.4). Asked after they
// have moved, among the places they have there.
import { ask, makePrompt, takeAnswer } from './agenda.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { PILE_ORDER_TITLE } from './promptTitles.js';
import type { GameObject, GameState, ObjId, Seat, Task, ZoneName } from './state.js';
import { findObject, zoneList } from './state.js';

/** The custom task that asks for it. */
export const PILE_ORDER = 'pileOrder';

/** Queues the question about these cards; one that still waits in exile for its owner's answer (a commander, CR 903.9b) is looked for when it is asked. */
export function orderPile(state: GameState, seat: Seat, zone: ZoneName, objs: readonly ObjId[]): void {
  if (objs.length < 2 || (zone !== 'graveyard' && zone !== 'library')) return;
  const t: Task = { k: 'custom', module: 'zones', name: PILE_ORDER, stage: 0, memo: { objs: [...objs], seat, zone } };
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** What the id is now: itself, or what it became when it moved on from exile. */
function nowOf(state: GameState, id: ObjId): GameObject | undefined {
  const there = findObject(state, id);
  if (there) return there;
  const moved = [...state.events].reverse().find(({ e }) => e.k === 'zone' && e.old === id && e.from === 'exile')?.e;
  return moved?.k === 'zone' && moved.new !== null ? findObject(state, moved.new) : undefined;
}

export function runPileOrder(state: GameState, _lib: CardLibrary, t: Task): void {
  const { seat } = t.memo;
  const zone = t.memo.zone === 'library' ? 'library' : 'graveyard';
  if (typeof seat !== 'number' || !Array.isArray(t.memo.objs)) return;
  const list = zoneList(state, zone, seat);
  // The highest first. What was shuffled away meanwhile is another object (CR 701.20d): there is nothing to arrange.
  const lie = t.memo.objs.flatMap((id) => (typeof id === 'string' ? nowOf(state, id) ?? [] : [])).filter((o) => o.zone === zone && o.owner === seat).map((o) => o.id)
    .sort((a, b) => list.indexOf(b) - list.indexOf(a));
  if (t.stage === 0) {
    if (lie.length < 2) return;
    // They were on the battlefield just now: their owner knows them, and nobody else learns how they lie.
    if (zone === 'library') {
      for (const id of lie) { const o = findObject(state, id); if (o && o.revealedTo !== 'all') o.revealedTo = [...new Set([...o.revealedTo, seat])]; }
      emit(state, [seat], { k: 'reveal', to: [seat], objs: [...lie] });
    }
    ask(state, makePrompt(state, {
      seat, title: PILE_ORDER_TITLE, private: zone === 'library',
      body: { k: 'chooseObjects', from: lie, min: 0, max: lie.length, text: 'These cards were one permanent and go to your ' + zone + '. Choose them in the order they lie there: the first is the highest, and those you do not choose go under the others as they lie.' },
      default: { k: 'chooseObjects', objs: [] },
    }), { ...t, stage: 1 });
    return;
  }
  const said = [...new Set(takeAnswer(state, 'chooseObjects').objs)].filter((id) => lie.includes(id));
  const order = [...said, ...lie.filter((id) => !said.includes(id))];
  const places = lie.map((id) => list.indexOf(id));
  order.forEach((id, i) => { list[places[i] as number] = id; });
  if (zone === 'library') for (const id of lie) { const o = findObject(state, id); if (o && o.revealedTo !== 'all') o.revealedTo = o.revealedTo.filter((s) => s !== seat); }
}
