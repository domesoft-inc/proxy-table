// Copies (CR 707): a copy of a spell on the stack (CR 707.10), the token a copy of a permanent
// spell becomes as it resolves (CR 707.10f, 608.3f, 111.13), new targets for a copy (CR 707.10c),
// and the exceptions a copy effect states ("except it isn't legendary", CR 707.9).
//
// A copy of a spell is an object of kind 'spellCopy' (zones.createSpellCopy): no card, the
// copiable values of the spell it copies (CR 707.2) in GameObject.copyOf, and that spell's stack
// data: modes, X, targets, how an amount is divided, kicker and the other decisions made as it was
// cast. It is not cast (no 'cast' event, so "whenever you cast" does not see it and it is not
// counted among the spells of the turn), and it ceases to exist anywhere but on the stack.
//
// A spell that has left the stack before an ability copies it is copied as it last was (CR 608.2h):
// zones.ts keeps it in GameState.leftSpells.
//
// What is NOT done here, and is left to the players by the callers (effects/copies.ts):
//  - a copy of a double-faced permanent spell (CR 707.10g: the token would have two faces);
//  - a copy of a face-down spell (CR 708.4).
import { makePrompt } from './agenda.js';
import { isLegalTarget, isPermanentSpell, namedReqs, targetCandidates } from './casting.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { otherFace } from './copyValues.js';
import { announcedReqs } from './division.js';
import { emit } from './events.js';
import type { AbilityIR, TargetReq } from './ir.js';
import { withExceptions } from './exceptions.js';
import { markGifted, markKicked, wasGifted, wasKicked } from './kicker.js';
import type { CardLibrary } from './library.js';
import { findDef, isRoom, printedValues } from './library.js';
import type { Prompt } from './prompts.js';
import type { CopiableValues, GameObject, GameState, Modification, ObjId, Seat, StackData, Target, TokenDef } from './state.js';
import { cardOf, findObject, makeMoveRequest } from './state.js';
import * as zones from './zones.js';
import { apartProblem, firstTargets } from './targetChoice.js';

/** The most copies one instruction makes (docs section 7: nothing the engine does is unbounded). */
export const MAX_COPIES = 100;

/** Why the engine does not copy this spell by itself, in words for the player; null when it does. */
export function copyProblem(state: GameState, lib: CardLibrary, orig: GameObject | undefined): string | null {
  if (!orig || orig.zone !== 'stack' || orig.stack === null || !orig.stack.complete) return 'that spell is not on the stack any more';
  // An ability is all on the stack object itself (CR 113.7a, 707.10); one put there by hand is only words.
  if (orig.kind === 'ability') return orig.stack.ability !== null ? null : 'the game does not know what that ability does';
  if (orig.stack.kind !== 'spell') return 'that spell is not on the stack any more';
  if (orig.kind !== 'card' && orig.kind !== 'spellCopy') return 'that is not a spell';
  if (orig.status.faceDown) return 'the spell is face down';
  if (printedValues(state, lib, orig) === null) return 'the game cannot tell what the spell is';
  return null;
}

/**
 * Puts one copy of a spell onto the stack under a player's control (CR 707.10) and returns it.
 * Call copyProblem first. The copy has the decisions made for the spell; no mana was spent on it
 * (what was sacrificed, discarded or exiled to pay for the spell is the copy's too, CR 707.10).
 */
export function copySpellOnStack(state: GameState, lib: CardLibrary, orig: GameObject, controller: Seat, except?: readonly Modification[], loyalty?: number): ObjId {
  const st = orig.stack as StackData;
  if (orig.kind === 'ability') {
    // CR 707.10: the copy has the same source and every decision; nothing was paid for it.
    const id = zones.createStackAbility(state, lib, { controller, kind: st.kind, text: st.text, confidence: st.confidence, source: st.source, sourceLki: st.sourceLki, ability: st.ability, abilityIndex: st.abilityIndex, bindings: st.bindings } as Parameters<typeof zones.createStackAbility>[2]);
    const copy = findObject(state, id) as GameObject;
    copy.stack = { ...clone(st), paid: { ...clone(st.paid), mana: [], life: 0, tax: 0 }, complete: true };
    return id;
  }
  const said = printedValues(state, lib, orig) as CopiableValues;
  const values = except ? { ...(withExceptions(said, except) ?? said), ...(loyalty === undefined ? {} : { loyalty: { n: loyalty, star: false } }) } : said;   // CR 707.9; the caller has asked whether they can be applied.
  const stack: StackData = {
    ...clone(st),
    source: null, sourceLki: null, ability: null, abilityIndex: null,
    paid: { ...clone(st.paid), mana: [], life: 0, tax: 0 },
    // Not cast from anywhere (CR 707.10): "cast from exile" and flashback's exile do not apply to it.
    castFrom: null,
    complete: true,
    copy: { def: cardOf(state, orig)?.def ?? st.copy?.def ?? null },
  };
  delete stack.castInMain;
  delete stack.castCopy;
  delete stack.uncounterable;
  delete stack.backTo;
  delete stack.enterWith;   // Said of the spell itself, not one of its decisions (CR 707.10).
  const { back } = otherFace(state, lib, orig);
  return zones.createSpellCopy(state, { values, ...(back ? { back: except ? withExceptions(back, except) ?? back : back } : {}), face: orig.face, controller, stack });
}

const same = (a: Target, b: Target): boolean => ('obj' in a ? 'obj' in b && a.obj === b.obj : 'player' in b && a.player === b.player);

/**
 * What "you may choose new targets for the copy" can offer (CR 707.10c): for each target
 * requirement, as many targets as the copy has for it now (the number of targets is not a thing
 * the rule lets change), chosen among what is legal for the copy's controller; each of the present
 * ones (now) may stay, also one that is no longer legal (CR 115.7d). null when the copy has no
 * targets, or when nothing could be chosen but what it has: then every target stays as it is.
 */
export function newTargetsOffer(state: GameState, lib: CardLibrary, copy: GameObject): { reqs: TargetReq[]; legal: Target[][]; now: Target[][] } | null {
  const st = copy.stack;
  if (!st || st.targets.every((list) => list.length === 0)) return null;
  const announced = announcedReqs(state, lib, copy);
  const now = announced.map((_r, i) => [...(st.targets[i] ?? [])]);
  const reqs = announced.map((req, i) => ({ ...req, min: (now[i] as Target[]).length, max: (now[i] as Target[]).length }));
  const legal = reqs.map((req) => (req.max === 0 ? [] : targetCandidates(state, lib, copy, req)));
  // Asked only when there is an answer: some new target that leaves a full choice ("another target", CR 115.3).
  const either = legal.map((list, i) => [...list, ...(now[i] as Target[]).filter((t) => !list.some((l) => same(l, t)))]);
  const some = legal.some((list, i) => list.some((t) => !(now[i] as Target[]).some((n) => same(n, t))
    && firstTargets(reqs, either.map((all, j) => (j === i ? [t, ...((reqs[j] as TargetReq).min > 1 ? all.filter((x) => !same(x, t)) : [])] : all))) !== null));
  // Two targets of a divided amount may also change places, each getting the other's share (CR 601.2d, 707.10c).
  const shares = (i: number): number[] => { const before = now.slice(0, i).reduce((n, list) => n + list.length, 0); return (now[i] as Target[]).flatMap((t, k) => ((legal[i] as Target[]).some((l) => same(l, t)) ? [st.division[before + k] ?? 0] : [])); };
  if (!some && !now.some((_list, i) => new Set(shares(i)).size > 1)) return null;
  return { reqs, legal, now };
}

/**
 * The targets of a copy that is to target this and nothing else (CR 707.10d-e): the same for each target the spell has.
 * null when it could not be the target of one of them, or of all of them together ("another target", CR 115.3), or a single "target" of the spell has several: then no such
 * copy is made. The spell is looked at as the one who will control the copy would have it.
 */
export function targetsAt(state: GameState, lib: CardLibrary, spell: GameObject, controller: Seat, at: Target): Target[][] | null {
  const st = spell.stack;
  if (!st || st.targets.every((list) => list.length === 0)) return null;
  const theirs = { ...spell, controller };
  const reqs = announcedReqs(state, lib, theirs);
  if (!st.targets.every((list, i) => list.length === 0 || (list.length === 1 && reqs[i] !== undefined && isLegalTarget(state, lib, theirs, reqs[i] as TargetReq, at)))) return null;
  const all = st.targets.map((list) => list.map(() => ({ ...at })));
  return apartProblem(reqs, all) === null ? all : null;
}

/** The question "which targets does the copy have?" for its controller; the default keeps every one as it is. */
export function newTargetsPrompt(state: GameState, lib: CardLibrary, copy: GameObject, asks?: { seat: Seat; title: string }): Prompt | null {
  const offer = newTargetsOffer(state, lib, copy);
  if (!offer) return null;
  return makePrompt(state, {
    seat: asks?.seat ?? copy.controller, for: copy.id, title: asks?.title ?? 'choosing new targets for a copy',
    body: { k: 'targets', reqs: namedReqs(state, lib, copy, offer.reqs), legal: offer.legal, now: offer.now },
    default: { k: 'targets', chosen: offer.now },
  });
}

/**
 * CR 707.10f, 608.3f, 111.13: a copy of a permanent spell becomes a token as it resolves. The token
 * has the copy's copiable values; it is not "created" for effects that change how many tokens are
 * created (those are applied by effects/tokens.ts, which this does not go through). An Aura
 * enters attached to its target (CR 608.3b, 303.4f). True when obj was such a copy and is done with.
 */
export function copyBecomesToken(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  if (obj.kind !== 'spellCopy' || obj.copyOf === null || obj.stack === null) return false;
  const d = chars(state, lib, obj.id);
  if (!isPermanentSpell(d)) return false;
  const def: TokenDef = { values: clone(printedValues(state, lib, obj) ?? obj.copyOf), def: obj.stack.copy?.def ?? null, ...otherFace(state, lib, obj) };
  // CR 709.5e, 608.3f: the copy of a Room spell is a Room with both doors, the one of the half that was cast unlocked.
  const card = def.def === null ? undefined : findDef(lib, def.def);
  const door: 0 | 1 | null = card && isRoom(card) ? (obj.face === 'back' ? 1 : 0) : null;
  if (card && door !== null) def.values.room = card.key;
  const target = d.subtypes.includes('Aura') ? obj.stack.targets[0]?.[0] ?? null : null;
  const kicked = wasKicked(obj);
  const gifted = wasGifted(obj);
  const made = zones.createToken(state, lib, def, obj.controller, { n: 1, tapped: false, attacking: null, copied: true, spell: obj, ...(door === null ? {} : { door }) })[0];
  if (made !== undefined && door !== null) emit(state, 'public', { k: 'unlocked', obj: made, door });
  const token = made === undefined ? undefined : findObject(state, made);
  if (token && target !== null && ('player' in target || findObject(state, target.obj)?.zone === 'battlefield')) {
    token.attachedTo = clone(target);
    emit(state, 'public', { k: 'attach', obj: token.id, to: clone(target) });
  }
  // CR 702.33e: the permanent's own abilities may ask whether it was kicked.
  if (token && kicked) markKicked(token, obj.stack.kickedBy);
  if (token && gifted) markGifted(token);   // CR 702.174
  zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'resolve'));
  return true;
}

// ---------------------------------------------------------------------------------------------
// Exceptions (CR 707.9)
// ---------------------------------------------------------------------------------------------

export { withExceptions };
