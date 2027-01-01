// Cloak (CR 701.58): a card put onto the battlefield face down as a 2/2 creature with ward {2} (CR
// 708.2a), which its controller may turn face up for its mana cost if it is a creature card (CR
// 701.58b). Being cloaked is a mark on the object (GameObject.designations), so it ends with the
// object (CR 400.7) or when it is turned face up.
//
// Turning it face up is a special action (CR 116.2b): it is offered and paid like suspend's
// (suspend.ts, casting.ts), and nothing waits on the stack. Who sees which card it is stays with
// view.ts: its controller may look (CR 708.5), so only they see that it can be turned up.
import { deedAfterEntering } from './enterDeed.js';
import { objectCant } from './playerRules.js';
import type { Out, Run, StepOf } from './effects/context.js';
import { MANUAL, askFor, chosenOf, moveAll, objectsOf, players, quantity, showTo, topOf, whole } from './effects/context.js';
import { began, noteHere } from './effects/results.js';
import { emit } from './events.js';
import { clone } from './clone.js';
import { partTurns } from './merged.js';
import { partAlone } from './library.js';
import { DISGUISED, MORPHED, faceDownKeywords } from './faceDown.js';
import type { AbilityIR, CostIR } from './ir.js';
import { dataSpan } from './ir.js';
import { isFlipCard } from './halves.js';
import type { CardLibrary } from './library.js';
import { faceOf, getDef, printedValues } from './library.js';
import type { Derived, GameObject, GameState, ObjId, Seat } from './state.js';
import { findObject, getObject, stamp, zoneList } from './state.js';
import { chars } from './characteristics.js';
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
  if (step.dread) return manifestDread(run, step, answers);
  const { state, memo } = run;
  const seats = players(run, step.who, step.whoRef);
  const n = step.n === undefined ? 1 : whole(quantity(run, step.n));
  if (n === null) return MANUAL('Put the cards onto the battlefield face down (the engine could not work out how many).');
  // CR 101.4a: cards of a hand are chosen in secret, all at once; a hand no larger goes whole.
  const held = (seat: Seat): ObjId[] => [...zoneList(state, 'hand', seat)];
  const asking = step.hand ? seats.filter((seat) => held(seat).length > n && n > 0) : [];
  if (asking.length > 0 && !answers) {
    return askFor(run, asking.map((seat) => makePrompt(state, {
      seat, title: step.manifest ? 'choosing what to manifest' : 'choosing what to cloak', private: true,
      body: { k: 'chooseObjects', from: held(seat), min: n, max: n, text: 'Choose ' + (n === 1 ? 'a card' : n + ' cards') + ' to put onto the battlefield face down as a 2/2 creature.' },
      default: { k: 'chooseObjects', objs: held(seat).slice(0, n) },
    })), 'parallel');
  }
  const given = step.what === undefined ? undefined : objectsOf(run, step.what).filter((id) => findObject(state, id) !== undefined);
  const all: ObjId[] = [];
  began(run, 'entered');
  for (const seat of seats) {
    const controller = step.manifest && !step.mine ? seat : run.you;
    let cards = given ?? topOf(state, seat, n);
    if (step.hand) {
      const hand = held(seat);
      const chosen = [...new Set(chosenOf(answers ?? [], asking.indexOf(seat)))].filter((id) => hand.includes(id));
      cards = [...chosen, ...hand.filter((id) => !chosen.includes(id))].slice(0, n);
    }
    // CR 701.40e, 701.58e: one at a time.
    const moved = cards.flatMap((id) => {
      const [now] = moveAll(run, [id], 'battlefield', 'effect', { controller, faceDown: true });
      if (now === undefined) return [];
      getObject(state, now).designations = [step.manifest ? MANIFESTED : CLOAKED];
      noteHere(run, 'entered', now);
      return [now];
    });
    all.push(...moved);
    if (moved.length === 0) continue;
    const what = given ? (moved.length === 1 ? 'a card' : moved.length + ' cards') : step.hand ? (moved.length === 1 ? 'a card' : moved.length + ' cards') + ' from ' + (controller === seat ? 'their' : 'a') + ' hand' : 'the top ' + (moved.length === 1 ? 'card' : moved.length + ' cards') + ' of ' + (step.manifest && controller === seat ? 'their' : 'a') + ' library';
    emit(state, 'public', { k: 'note', text: 'Seat ' + (controller + 1) + (step.manifest ? ' manifests ' : ' cloaks ') + what + ': ' + (moved.length === 1 ? 'a face-down 2/2 creature' : 'face-down 2/2 creatures') + (step.manifest ? '.' : ' with ward {2}.') });
  }
  memo.them = all;
  return 'next';
}

/** CR 701.62a: the player looks at the top two cards, manifests one and puts the other into their graveyard. With one card there is nothing to choose. */
function manifestDread(run: Run, step: StepOf<'cloak'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  // "Its controller manifests dread": that player looks, chooses and gets the creature.
  const you = players(run, step.who, step.whoRef)[0];
  if (you === undefined) { memo.them = []; return 'next'; }
  const top = topOf(state, you, 2);
  if (top.length > 1 && !answers) {
    showTo(state, top, [you]);
    return askFor(run, makePrompt(state, {
      seat: you, title: 'manifesting dread', private: true,
      body: { k: 'chooseObjects', from: top, min: 1, max: 1, text: 'Choose the card to manifest. The other goes into your graveyard.' },
      default: { k: 'chooseObjects', objs: top.slice(0, 1) },
    }));
  }
  const one = chosenOf(answers ?? [], 0).find((id) => top.includes(id)) ?? top[0];
  const moved = one === undefined ? [] : moveAll(run, [one], 'battlefield', 'effect', { controller: you, faceDown: true });
  for (const id of moved) getObject(state, id).designations = [MANIFESTED];
  const buried = moveAll(run, top.filter((id) => id !== one), 'graveyard', 'effect');
  emit(state, 'public', { k: 'did', act: 'manifestsDread', seat: you, ...(buried[0] === undefined ? {} : { obj: buried[0] }) });
  emit(state, 'public', { k: 'note', text: 'Seat ' + (you + 1) + ' manifests dread' + (moved.length > 0 ? ': a face-down 2/2 creature.' : '.') });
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
export function turnUp(state: GameState, lib: CardLibrary, obj: GameObject, mega = false, x: number | null = null, by?: Seat): void {
  if (obj.zone !== 'battlefield' || !obj.status.faceDown || objectCant(state, lib, obj.id, 'beTurnedUp')) return;
  // CR 701.40g, 701.58g: an instant or sorcery card is shown and stays as it is.
  // CR 731.2g: so does a merged permanent with such a card anywhere in it.
  const card = [obj, ...(obj.pile ?? []).map((p) => partAlone(obj, p))].map((o) => printedValues(state, lib, o)).find((v) => v?.types.some((k) => k === 'instant' || k === 'sorcery')) ?? printedValues(state, lib, obj);
  if (card?.types.some((k) => k === 'instant' || k === 'sorcery')) {
    emit(state, 'public', { k: 'note', text: 'Seat ' + (obj.controller + 1) + ' shows a face-down creature: it is ' + card.name + ', and stays face down.' });
    // Everyone has seen the card, so the action is final (engine.ts isFinal).
    emit(state, 'public', { k: 'reveal', to: 'all', objs: [obj.id] });
    return;
  }
  obj.status.faceDown = false;
  delete obj.downAs;
  for (const p of obj.pile ?? []) p.faceDown = false;   // CR 731.2f
  obj.designations = (obj.designations ?? []).filter((x) => !MARKS.includes(x));
  emit(state, 'public', { k: 'note', text: 'Seat ' + (obj.controller + 1) + ' turns a face-down creature face up.' });
  // Everyone knows the card now, which also makes the action final (engine.ts isFinal).
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [obj.id] });
  // CR 708.11: "as ~ is turned face up", by what it is now.
  for (const a of chars(state, lib, obj.id).abilities) {
    if (a.ir.kind === 'static') for (const m of a.ir.mods) if ('rule' in m && m.rule.k === 'asTurnedUp') putCounters(state, lib, obj.id, m.rule.kind, m.rule.n, obj.controller);
  }
  deedAfterEntering(state, lib, obj.id, 'turnedUp');
  emit(state, 'public', { k: 'acted', obj: obj.id, act: 'turnedFaceUp', ...(x === null ? {} : { x }), ...(by === undefined ? {} : { by }) });
  // CR 702.37b: megamorph's counter goes on as it is turned up.
  if (mega) putCounters(state, lib, obj.id, '+1/+1', 1);
}

/** CR 712.13, 713.7: a permanent with another face on its other side can't be turned face down. */
export function twoSided(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  if (obj.melded || obj.tokenDef?.back) return true;
  if (obj.pile?.some((p) => partTurns(state, lib, p))) return true;   // CR 731.2j
  const def = obj.card === null ? undefined : state.cards[obj.card]?.def;
  const faces = def === undefined ? undefined : getDef(lib, def);
  return faces !== undefined && faces.faces.length > 1 && !faces.two && !isFlipCard(faces);
}

/** "Turn target face-down creature face up", "turn ~ face down": what is so already, or can't be, stays as it is (CR 708.2b). */
export function turnFace(run: Run, step: StepOf<'turnFace'>): Out {
  const { state, lib, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  for (const id of ids) {
    const obj = getObject(state, id);
    if (step.up) { turnUp(state, lib, obj, false, null, run.you); continue; }
    if (obj.status.faceDown || twoSided(state, lib, obj)) continue;
    emit(state, 'public', { k: 'note', text: chars(state, lib, id).name + ' is turned face down: a 2/2 creature.' });
    obj.status.faceDown = true;
    if (step.as) obj.downAs = clone(step.as);
    for (const p of obj.pile ?? []) p.faceDown = true;   // CR 731.2f
    // Which card it is, only its controller may look up from now on (CR 708.5).
    obj.revealedTo = [];
    obj.timestamp = stamp(state);   // CR 613.7f
  }
  memo.them = ids;
  return 'next';
}

/** "Look at target face-down creature" (CR 708.5, 701.20e): shown to that player alone, who goes on when they have seen it. */
export function peek(run: Run, step: StepOf<'peek'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => { const o = getObject(state, id); return o.zone === 'battlefield' && o.status.faceDown; });
  if (answers || ids.length === 0) { memo.them = ids; return 'next'; }
  showTo(state, ids, step.all ? 'all' : [run.you]);
  return askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title: 'looking at a face-down permanent', ...(step.all ? {} : { private: true }),
    body: { k: 'chooseObjects', from: ids, min: 0, max: 0, text: step.all ? 'This is revealed. Go on when everyone has seen it.' : 'You are looking at this. Go on when you have seen it.' }, default: { k: 'chooseObjects', objs: [] },
  }));
}
