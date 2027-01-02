// Linked abilities carried out (CR 607, 610.3; linked.ts keeps what they link): an exile that lasts
// until the source leaves the battlefield, an exile or a choice another ability of the same card
// speaks of, and the references "the exiled card", "a card exiled with ~", "the chosen creature".
import { withOthers } from '../merged.js';
import { chars } from '../characteristics.js';
import { emit } from '../events.js';
import type { Comparison, Ref } from '../ir.js';
import { matchBody } from '../layers.js';
import { linkedIds, noteHidden, noteLinks } from '../linked.js';
import type { ObjId, Seat, ZoneName } from '../state.js';
import { canSee } from '../view.js';
import { findObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, filterEnv, moveAll, objectsOf, showTo, sourceDerived } from './context.js';
import { began, moveNoted, resultItems, vanished } from './results.js';

const compare = (a: number, cmp: Comparison, b: number): boolean =>
  cmp === '<' ? a < b : cmp === '<=' ? a <= b : cmp === '=' ? a === b : cmp === '>=' ? a >= b : cmp === '>' ? a > b : a !== b;

/** The permanent whose ability this is, while it is still on the battlefield as the object it was (CR 400.7). */
export function sourceHere(run: Run): ObjId | null {
  if (run.st.kind === 'spell' || run.self === null) return null;
  return findObject(run.state, run.self)?.zone === 'battlefield' ? run.self : null;
}

/** An exile with until, linked or faceDown (ir.ts); effects/zones.ts hands those here. */
export function exileLinked(run: Run, step: StepOf<'exile'>): Out {
  const { state, memo } = run;
  if (step.until === 'opponentMonarch') {
    // It does not matter what becomes of the source (CR 610.3).
    const there = moveNoted(run, 'exiled', objectsOf(run, step.what), 'exile', 'effect');
    memo.them = there;
    const items = (resultItems(run, 'exiled') ?? []).flatMap((x) => (x.now !== null && there.includes(x.now) ? withOthers(state, [x.now]).map((id) => ({ id, to: x.lki.zone })) : []));
    if (items.length > 0) state.untilMonarch = [...(state.untilMonarch ?? []), { controller: run.you, held: items }];
    return 'next';
  }
  // Only a permanent can be waited for: a spell that says so is the players' to work out.
  if (step.until && !step.holder && run.st.kind === 'spell') return MANUAL('Exile it until this leaves the battlefield (the engine only reads that on a permanent).');
  const named = step.holder ? objectsOf(run, step.holder)[0] : undefined;
  const before = step.holder ? (named !== undefined && findObject(state, named)?.zone === 'battlefield' ? named : null) : sourceHere(run);
  if (step.until && before === null) {
    // CR 610.3: the source left before this resolved, so the duration is already over and nothing is exiled.
    began(run, 'exiled');
    memo.them = [];
    emit(state, 'public', { k: 'note', text: (sourceDerived(run)?.name ?? 'Its source') + ' has already left the battlefield: nothing is exiled.' });
    return 'next';
  }
  const what = objectsOf(run, step.what);
  const arrived = moveNoted(run, 'exiled', what, 'exile', 'effect', step.faceDown ? { faceDown: true, ...(step.mayLook ? { onlyFor: [run.you] } : lookers(run, what)) } : {});
  memo.them = [...arrived, ...vanished(run)];
  if (arrived.length === 0 || before === null) return 'next';
  // Where each came from, as the record of what this instruction did has it (results.ts).
  const from = new Map<ObjId, ZoneName>();
  for (const x of resultItems(run, 'exiled') ?? []) if (x.now !== null) from.set(x.now, x.lki.zone);
  const held = step.until ? arrived.map((id) => ({ id, to: from.get(id) ?? ('battlefield' as ZoneName) })) : [];
  if (noteLinks(state, before, 'exiled', arrived, held)) {
    // "You may look at cards exiled with ~" (CR 406.3): whoever controls it.
    if (step.looked) { noteHidden(state, before, arrived); showTo(state, arrived, [run.you]); }
    return 'next';
  }
  // The source went with what it exiled ("exile all creatures until ..."): the duration ended as it began (CR 610.3).
  if (step.until) {
    for (const h of held) moveAll(run, [h.id], h.to, 'effect');
    memo.them = [];
  }
  return 'next';
}

/**
 * Who may look at cards of a library, or of another player's hand, once they are exiled face down: those who could
 * see them just before ("look at the top card of that player's library, then exile it face down"), nobody else, not their owner, and nobody at all for a card taken unseen (CR 406.3).
 */
function lookers(run: Run, ids: readonly ObjId[]): { onlyFor?: Seat[] } {
  const { state } = run;
  const objs = ids.flatMap((id) => { const o = findObject(state, id); return o && (o.zone === 'library' || o.zone === 'hand') ? [o] : []; });
  if (objs.length < ids.length || objs.every((o) => o.owner === run.you && o.zone === 'hand')) return {};
  return { onlyFor: Array.from({ length: state.seats }, (_x, seat) => seat).filter((seat) => objs.every((o) => canSee(state, o, seat))) };
}

/** What an ability whose source has left chose itself: no other ability can speak of it. */
const CHOSEN_HERE = 'chosenHere';

/** "choose a creature an opponent controls" that another ability speaks of: the source remembers the choice (CR 607.2d). "It" stays what it was. */
export function link(run: Run, step: StepOf<'link'>): Out {
  const { state } = run;
  const src = sourceHere(run);
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'battlefield');
  if (src === null) {
    // "When ~ dies, choose a creature you control. The chosen creature ...": nothing is left to remember it but this ability (CR 608.2c).
    if (step.as === 'chosen' && ids[0] !== undefined) run.st.bindings[CHOSEN_HERE] = { obj: ids[0] };
    return 'next';
  }
  noteLinks(state, src, step.as, ids);
  return 'next';
}

/** The objects a linked reference names now (context.ts objectsOf). */
export function linkedObjects(run: Run, ref: Extract<Ref, { t: 'linked' }>): ObjId[] {
  const { state, lib } = run;
  // The source as it is, or by the id it had when the ability left it (CR 113.7a).
  const source = run.st.kind === 'spell' ? null : run.self ?? run.st.source;
  const x = run.st.x ?? 0;
  const here = ref.key === 'chosen' ? run.st.bindings[CHOSEN_HERE] : undefined;
  const ids = here && 'obj' in here ? (findObject(state, here.obj)?.zone === 'battlefield' ? [here.obj] : []) : linkedIds(state, source, ref.key);
  return ids.filter((id) => {
    if (ref.only === undefined && ref.mvX === undefined) return true;
    const d = chars(state, lib, id);
    if (ref.mvX !== undefined && !compare(d.manaValue, ref.mvX, x)) return false;
    if (ref.only === undefined) return true;
    const { zone: _z, linkedTo: _l, ...f } = ref.only;
    return matchBody(state, f, d, run.you, run.self, filterEnv(run));
  });
}
