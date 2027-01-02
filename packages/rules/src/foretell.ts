// Foretell (CR 702.143). "Foretell [cost]" is a special action (CR 116.2h) and a way to cast the card:
//
//  - Any time its owner has priority during their own turn they may pay {2} and exile the card from
//    their hand face down. It is offered and paid like suspend's special action (suspend.ts): the
//    stand-in on the stack is hidden from everyone else (view.ts), since its text would tell the card.
//  - After that turn has ended its owner may cast it from exile for its foretell cost (castWays.ts).
//
// A foretold card is a face-down card in exile that only its owner may look at (view.canSee), with a
// designation of its own: a new object after any zone change has none (CR 400.7). "Was foretold" is
// kept with the spell, whatever cost it was cast for (CR 702.143c).
import { clone } from './clone.js';
import { emit } from './events.js';
import type { AbilityIR, AbilityOf, ConditionIR, ObjectFilter, Quantity, StepIR } from './ir.js';
import { dataSpan } from './ir.js';
import { chars } from './characteristics.js';
import type { CardLibrary } from './library.js';
import type { GameObject, GameState, Seat, ZoneName } from './state.js';
import { noteSort } from './costs.js';
import { findObject, makeMoveRequest } from './state.js';
import { quantity as amountAround } from './triggers.js';
import * as zones from './zones.js';

export const FORETOLD = 'foretold';
export const FORETELL_TAG = 'foretell';

export const isForetold = (obj: GameObject | undefined): boolean => obj !== undefined && obj.zone === 'exile' && (obj.designations ?? []).includes(FORETOLD);

/** CR 702.143a: its owner may cast it once the turn it was foretold on has ended. */
export const foretoldBefore = (state: GameState, obj: GameObject, seat: Seat): boolean =>
  isForetold(obj) && obj.owner === seat && obj.controlSinceTurn < state.turn.number;

/** The special action, written as an activated ability that never uses the stack (AbilityIR special). */
export function foretellAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!a.cost) return [];
  return [{
    kind: 'activated', conf: 'understood', span: dataSpan(a.span.text), cost: { mana: [{ kind: 'generic', n: 2 }], parts: [] },
    effect: { steps: [] }, mana: false, timing: 'instant', zone: 'hand', special: { k: 'foretell' },
  }];
}

/** Why seat cannot foretell a card of their hand now, or null; casting.activateProblem has checked priority, the zone and whose it is. */
export const foretellProblem = (state: GameState, seat: Seat, anyTurn: boolean): string | null =>
  (state.turn.active === seat || anyTurn ? null : 'You can foretell a card only during your own turn.');

/** The cost is paid: the card is exiled face down. */
export function foretell(state: GameState, lib: CardLibrary, card: GameObject, seat: Seat): void {
  const cost = chars(state, lib, card.id).abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'foretell' && a.ir.cost ? [{ given: a.origin.k === 'rule', cost: a.ir.cost }] : []))[0];
  const moved = zones.moveObject(state, lib, makeMoveRequest(card.id, 'exile', 'effect', { faceDown: true }));
  const now = moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
  if (!now || now.zone !== 'exile') return;
  now.designations = [FORETOLD];
  if (cost?.given) now.foretoldFor = clone(cost.cost);
  noteSort(state, seat, 'foretell');
  emit(state, 'public', { k: 'foretold', seat });
}

/** How the spell obj is, or the permanent it became, had been cast (ConditionIR castHow). */
export function castHow(state: GameState, obj: GameObject | undefined, c: Extract<ConditionIR, { c: 'castHow' }>): boolean {
  if (!obj) return false;
  // All of that name their caster has cast, this one among them unless it is a copy that was not (CR 707.10).
  if ('namesake' in c) {
    const st = obj.stack;
    return st !== null && st !== undefined && st.ownName !== undefined && (state.players[obj.controller]?.castNames?.[st.ownName] ?? 0) > (obj.kind === 'card' || st.castCopy === true ? 1 : 0);
  }
  // Before it is cast: whether it would be.
  if ('firstSpell' in c) { const first = state.players[obj.stack ? obj.controller : obj.owner]?.firstSpell; return obj.stack && state.casting?.obj !== obj.id ? first === obj.id : first === undefined || first === obj.id; }
  const marks = obj.designations ?? [];
  if ('yourMain' in c) return obj.stack?.castInMain === true;
  if ('foretold' in c) return obj.stack?.foretold === true || marks.includes(FORETOLD);
  if ('controlled' in c) return (obj.stack?.asCast?.[controlledKey(c.controlled)] ?? 0) > 0 || marks.includes(controlledKey(c.controlled));
  if ('paid' in c) return obj.stack?.way?.tag === c.paid || marks.includes(PAID + c.paid);
  // A copy of a spell was not cast (CR 707.10), unless an effect had the copy itself cast (CR 707.12).
  return obj.stack ? (obj.kind === 'card' || obj.stack.castCopy === true) && obj.stack.castFrom === c.from : marks.includes(CAST_FROM + c.from);
}

/**
 * A spell's instructions with "if you cast this spell during your main phase" already answered: that is
 * settled as it is cast, so at any other time it has no target for that part (CR 601.2c).
 */
export const settleCastInMain = (obj: GameObject, steps: StepIR[]): StepIR[] =>
  steps.flatMap((s): StepIR[] => (s.op === 'if' && s.cond.c === 'castHow' && 'yourMain' in s.cond ? (obj.stack?.castInMain === true ? s.then : s.otherwise)?.steps ?? [] : [s]));

/** What a card asks was controlled as it was cast, as the spell keeps it (StackData asCast) and as the permanent it becomes does (designations). */
const controlledKey = (f: ObjectFilter): string => 'controlledAsCast:' + JSON.stringify(f);
export const controlledMarks = (asCast: Record<string, number> | undefined): string[] =>
  Object.entries(asCast ?? {}).flatMap(([key, n]) => (key.startsWith('controlledAsCast:') && n > 0 ? [key] : []));

const CAST_FROM = 'castFrom:';
const PAID = 'paidCost:';
/** The mark of a permanent whose own abilities ask whether that cost was paid ("if its prowl cost was paid"). */
export const paidMarks = (tag: string | undefined, abilities: string): string[] => (tag !== undefined && abilities.includes('"castHow","paid":"' + tag + '"') ? [PAID + tag] : []);

/** What the permanent a spell becomes keeps of how it was cast (only what a card can ask, grammar/castRecord.ts): marks to add to its designations. */
export const castMarks = (from: ZoneName | null | undefined, foretold: boolean | undefined, asked = ''): string[] =>
  [...(from === 'exile' || from === 'graveyard' || (from && asked.includes('"castHow","from":"' + from + '"')) ? [CAST_FROM + from] : []), ...(foretold ? [FORETOLD] : [])];

/** "The greatest power among creatures you control as you cast ~" (Quantity asCast), "if you controlled a Dragon as you cast ~": worked out as the spell becomes cast. */
export function noteAsCast(state: GameState, lib: CardLibrary, obj: GameObject): void {
  const st = obj.stack;
  if (!st || st.kind !== 'spell') return;
  const by = state.players[obj.controller];
  // Kept also while no card asks: one that does may come into the game later, from outside it (CR 400.11b).
  if (by && by.firstSpell === undefined) by.firstSpell = obj.id;
  const look = (x: unknown): void => {
    if (typeof x !== 'object' || x === null) return;
    if ('asCast' in x) {
      const q = x.asCast as Quantity;
      const n = amountAround(state, lib, q, { controller: obj.controller, source: obj.id });
      if (n !== null) (st.asCast ??= {})[JSON.stringify(q)] = n;
      return;
    }
    if ('c' in x && x.c === 'castHow' && 'controlled' in x) {
      const f = x.controlled as ObjectFilter;
      (st.asCast ??= {})[controlledKey(f)] = amountAround(state, lib, { count: { ...f, controller: 'you' } }, { controller: obj.controller, source: obj.id }) ?? 0;
      return;
    }
    if ('c' in x && x.c === 'castHow' && 'namesake' in x && st.ownName === undefined) {
      const caster = state.players[obj.controller];
      st.ownName = chars(state, lib, obj.id).name;
      if (caster) caster.castNames = { ...caster.castNames, [st.ownName]: (caster.castNames?.[st.ownName] ?? 0) + 1 };
      return;
    }
    for (const v of Object.values(x)) look(v);
  };
  for (const a of chars(state, lib, obj.id).abilities) {
    if (a.ir.kind === 'spell') look(a.ir.effect);
    else if (JSON.stringify(a.ir).includes('"controlled":')) look(a.ir);
  }
}
