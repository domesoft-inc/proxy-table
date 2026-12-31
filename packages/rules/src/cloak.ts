// Cloak (CR 701.58): a card put onto the battlefield face down as a 2/2 creature with ward {2} (CR
// 708.2a), which its controller may turn face up for its mana cost if it is a creature card (CR
// 701.58b). Being cloaked is a mark on the object (GameObject.designations), so it ends with the
// object (CR 400.7) or when it is turned face up.
//
// Turning it face up is a special action (CR 116.2b): it is offered and paid like suspend's
// (suspend.ts, casting.ts), and nothing waits on the stack. Who sees which card it is stays with
// view.ts: its controller may look (CR 708.5), so only they see that it can be turned up.
import type { Out, Run, StepOf } from './effects/context.js';
import { askFor, chosenOf, moveAll, players, showTo, topOf } from './effects/context.js';
import { emit } from './events.js';
import { clone } from './clone.js';
import { DISGUISED, MORPHED, faceDownKeywords } from './faceDown.js';
import type { AbilityIR, CostIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { CardLibrary } from './library.js';
import { faceOf, getDef, printedValues } from './library.js';
import type { Derived, GameObject, GameState, ObjId } from './state.js';
import { getObject } from './state.js';
import { staticEffects } from './statics.js';
import { costText } from './text/explain.js';
import { makePrompt } from './agenda.js';
import type { Answer } from './prompts.js';
import { putCounters } from './replaceTasks.js';

const CLOAKED = 'cloaked';
/** The same without ward (CR 701.40a, 701.40b). */
const MANIFESTED = 'manifested';
const MARKS: readonly string[] = [CLOAKED, MANIFESTED, MORPHED, DISGUISED];

/** Puts the top card of a library onto the battlefield cloaked, under the control of the effect's controller, or manifested, under that of the player whose library it is. */
export function cloak(run: Run, step: StepOf<'cloak'>, answers: Answer[] | null = null): Out {
  if (step.dread) return manifestDread(run, answers);
  const { state, memo } = run;
  const seat = players(run, step.who, step.whoRef)[0];
  const moved = seat === undefined ? [] : moveAll(run, topOf(state, seat, 1), 'battlefield', 'effect', { controller: step.manifest ? seat : run.you, faceDown: true });
  for (const id of moved) getObject(state, id).designations = [step.manifest ? MANIFESTED : CLOAKED];
  if (moved.length > 0 && step.manifest) emit(state, 'public', { k: 'note', text: 'Seat ' + ((seat ?? run.you) + 1) + ' manifests the top card of their library: a face-down 2/2 creature.' });
  else if (moved.length > 0) emit(state, 'public', { k: 'note', text: 'Seat ' + (run.you + 1) + ' cloaks the top card of a library: a face-down 2/2 creature with ward {2}.' });
  memo.them = moved;
  return 'next';
}

/** CR 701.62a: the player looks at the top two cards, manifests one and puts the other into their graveyard. With one card there is nothing to choose. */
function manifestDread(run: Run, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const top = topOf(state, run.you, 2);
  if (top.length > 1 && !answers) {
    showTo(state, top, [run.you]);
    return askFor(run, makePrompt(state, {
      seat: run.you, title: 'manifesting dread', private: true,
      body: { k: 'chooseObjects', from: top, min: 1, max: 1, text: 'Choose the card to manifest. The other goes into your graveyard.' },
      default: { k: 'chooseObjects', objs: top.slice(0, 1) },
    }));
  }
  const one = chosenOf(answers ?? [], 0).find((id) => top.includes(id)) ?? top[0];
  const moved = one === undefined ? [] : moveAll(run, [one], 'battlefield', 'effect', { controller: run.you, faceDown: true });
  for (const id of moved) getObject(state, id).designations = [MANIFESTED];
  moveAll(run, top.filter((id) => id !== one), 'graveyard', 'effect');
  emit(state, 'public', { k: 'note', text: 'Seat ' + (run.you + 1) + ' manifests dread' + (moved.length > 0 ? ': a face-down 2/2 creature.' : '.') });
  memo.them = moved;
  return 'next';
}

/** Whether the card has no mana cost at all, which nobody can pay; {0} is one (CR 118.5). */
function noManaCost(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const def = obj.card === null ? undefined : state.cards[obj.card]?.def;
  return def === undefined || faceOf(getDef(lib, def), obj.face).noManaCost;
}

/** Adds the way to turn a cloaked creature card face up: a special action, which no effect on its abilities takes away. Its ward {2} comes with the face-down characteristics (layers.ts). */
export function cloakAbilities(state: GameState, lib: CardLibrary, d: Derived, look: (state: GameState, id: ObjId) => Derived): void {
  if (d.zone !== 'battlefield' || !d.faceDown) return;
  const obj = state.objects[d.id];
  if (!obj) return;
  const add = (ir: AbilityIR): void => { d.abilities = [...d.abilities, { ir, origin: { k: 'rule', rule: 'cloak' } }]; };
  const card = printedValues(state, lib, obj);
  // CR 702.37e, 702.168d: by the keyword of the card itself, however it came to be face down (CR 701.40c, 701.58c).
  const own = faceDownKeywords(card?.abilities ?? []);
  // CR 702.37e: only one it would have face up, with what applies to it then: the same game is looked at with the card turned up.
  // (Worked out only when something takes abilities away at all.)
  const lose = own.length > 0 && [...state.effects, ...staticEffects(state, lib)].some((e) => e.modify.k === 'removeAbilities');
  const up = !lose ? null : look({ ...state, objects: { ...state.objects, [d.id]: { ...obj, status: { ...obj.status, faceDown: false } } } }, d.id);
  for (const { kw, ir } of up === null ? own : faceDownKeywords(up.abilities.map((a) => a.ir))) {
    add({
      kind: 'activated', conf: 'understood', span: dataSpan('Turn it face up (' + kw + ' ' + costText(ir.cost as CostIR) + ')'), cost: clone(ir.cost as CostIR),
      effect: { steps: [] }, mana: false, timing: 'instant', special: { k: 'turnUp', ...(kw === 'megamorph' ? { mega: true as const } : {}) },
    });
  }
  if (!(obj.designations ?? []).some((x) => x === CLOAKED || x === MANIFESTED)) return;
  // A card without a mana cost has none to pay (CR 118.6).
  if (!card || !card.types.includes('creature') || noManaCost(state, lib, obj)) return;
  add({
    kind: 'activated', conf: 'understood', span: dataSpan('Turn it face up (pay its mana cost)'), cost: { mana: card.manaCost.map((s) => ({ ...s })), parts: [] },
    effect: { steps: [] }, mana: false, timing: 'instant', special: { k: 'turnUp' },
  });
}

/** CR 708.8: turned face up it is the same permanent, now with its own characteristics; it did not enter. */
export function turnUp(state: GameState, lib: CardLibrary, obj: GameObject, mega = false, x: number | null = null): void {
  if (obj.zone !== 'battlefield' || !obj.status.faceDown) return;
  obj.status.faceDown = false;
  obj.designations = (obj.designations ?? []).filter((x) => !MARKS.includes(x));
  emit(state, 'public', { k: 'note', text: 'Seat ' + (obj.controller + 1) + ' turns a face-down creature face up.' });
  // Everyone knows the card now, which also makes the action final (engine.ts isFinal).
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [obj.id] });
  emit(state, 'public', { k: 'acted', obj: obj.id, act: 'turnedFaceUp', ...(x === null ? {} : { x }) });
  // CR 702.37b: megamorph's counter goes on as it is turned up.
  if (mega) putCounters(state, lib, obj.id, '+1/+1', 1);
}
