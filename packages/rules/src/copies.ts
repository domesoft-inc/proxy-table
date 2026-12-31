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
import { announcedReqs } from './division.js';
import { emit } from './events.js';
import type { AbilityIR, TargetReq } from './ir.js';
import { OTHER_SUBTYPES } from './ir.js';
import { markGifted, markKicked, wasGifted, wasKicked } from './kicker.js';
import type { CardLibrary } from './library.js';
import { findDef, hasBack, printedValues } from './library.js';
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
  // CR 707.10g: the copy of a double-faced permanent spell has both faces, and so has the token it becomes.
  const card = cardOf(state, orig);
  const def = card ? findDef(lib, card.def) : undefined;
  if (def && hasBack(def) && isPermanentSpell(findObject(state, orig.id) ? chars(state, lib, orig.id) : printedValues(state, lib, orig) as CopiableValues)) return 'the spell is a double-faced permanent card';
  return null;
}

/**
 * Puts one copy of a spell onto the stack under a player's control (CR 707.10) and returns it.
 * Call copyProblem first. The copy has the decisions made for the spell; no mana was spent on it
 * (what was sacrificed, discarded or exiled to pay for the spell is the copy's too, CR 707.10).
 */
export function copySpellOnStack(state: GameState, lib: CardLibrary, orig: GameObject, controller: Seat): ObjId {
  const st = orig.stack as StackData;
  if (orig.kind === 'ability') {
    // CR 707.10: the copy has the same source and every decision; nothing was paid for it.
    const id = zones.createStackAbility(state, lib, { controller, kind: st.kind, text: st.text, confidence: st.confidence, source: st.source, sourceLki: st.sourceLki, ability: st.ability, abilityIndex: st.abilityIndex, bindings: st.bindings } as Parameters<typeof zones.createStackAbility>[2]);
    const copy = findObject(state, id) as GameObject;
    copy.stack = { ...clone(st), paid: { ...clone(st.paid), mana: [], life: 0, tax: 0 }, complete: true };
    return id;
  }
  const values = printedValues(state, lib, orig) as CopiableValues;
  const stack: StackData = {
    ...clone(st),
    source: null, sourceLki: null, ability: null, abilityIndex: null,
    paid: { ...clone(st.paid), mana: [], life: 0, tax: 0 },
    // Not cast from anywhere (CR 707.10): "cast from exile" and flashback's exile do not apply to it.
    castFrom: null,
    complete: true,
    copy: { def: cardOf(state, orig)?.def ?? st.copy?.def ?? null },
  };
  delete stack.castCopy;
  delete stack.enterWith;   // Said of the spell itself, not one of its decisions (CR 707.10).
  return zones.createSpellCopy(state, { values, face: orig.face, controller, stack });
}

const same = (a: Target, b: Target): boolean => ('obj' in a ? 'obj' in b && a.obj === b.obj : 'player' in b && a.player === b.player);

/**
 * What "you may choose new targets for the copy" can offer (CR 707.10c): for each target
 * requirement, as many targets as the copy has for it now (the number of targets is not a thing
 * the rule lets change), chosen among what is legal for the copy's controller. null when the copy
 * has no targets, when a requirement has fewer legal targets than it needs, or when "another
 * target" leaves no way to choose them all (CR 115.3): then every target stays as it is. stale: one or more of its present targets is no longer legal; such a target may
 * stay, so the player is asked whether to choose at all before being asked to choose legal ones.
 */
export function newTargetsOffer(state: GameState, lib: CardLibrary, copy: GameObject): { reqs: TargetReq[]; legal: Target[][]; now: Target[][]; stale: boolean } | null {
  const st = copy.stack;
  if (!st || st.targets.every((list) => list.length === 0)) return null;
  const announced = announcedReqs(state, lib, copy);
  const now = announced.map((_r, i) => [...(st.targets[i] ?? [])]);
  const reqs = announced.map((req, i) => ({ ...req, min: (now[i] as Target[]).length, max: (now[i] as Target[]).length }));
  const legal = reqs.map((req) => (req.max === 0 ? [] : targetCandidates(state, lib, copy, req)));
  if (reqs.some((req, i) => (legal[i] as Target[]).length < req.min)) return null;
  // Asked only when there is an answer: a question about targets cannot be taken back here.
  if (firstTargets(reqs, legal) === null) return null;
  const stale = now.some((list, i) => list.some((t) => !isLegalTarget(state, lib, copy, reqs[i] ?? null, t)));
  return { reqs, legal, now, stale };
}

/** The question "which targets does the copy have?" for its controller; the default keeps what is legal of the present ones. */
export function newTargetsPrompt(state: GameState, lib: CardLibrary, copy: GameObject): Prompt | null {
  const offer = newTargetsOffer(state, lib, copy);
  if (!offer) return null;
  const keep = offer.now.map((list, i) => {
    const ok = list.filter((t) => (offer.legal[i] as Target[]).some((l) => same(l, t)));
    const more = (offer.legal[i] as Target[]).filter((l) => !ok.some((t) => same(l, t)));
    return [...ok, ...more].slice(0, (offer.reqs[i] as TargetReq).min);
  });
  return makePrompt(state, {
    seat: copy.controller, for: copy.id, title: 'choosing new targets for a copy',
    body: { k: 'targets', reqs: namedReqs(state, lib, copy, offer.reqs), legal: offer.legal },
    default: { k: 'targets', chosen: apartProblem(offer.reqs, keep) === null ? keep : firstTargets(offer.reqs, offer.legal) ?? keep },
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
  const def: TokenDef = { values: clone(obj.copyOf), def: obj.stack.copy?.def ?? null };
  const target = d.subtypes.includes('Aura') ? obj.stack.targets[0]?.[0] ?? null : null;
  const kicked = wasKicked(obj);
  const gifted = wasGifted(obj);
  const made = zones.createToken(state, lib, def, obj.controller, { n: 1, tapped: false, attacking: null, copied: true, spell: obj })[0];
  const token = made === undefined ? undefined : findObject(state, made);
  if (token && target !== null && ('player' in target || findObject(state, target.obj)?.zone === 'battlefield')) {
    token.attachedTo = clone(target);
    emit(state, 'public', { k: 'attach', obj: token.id, to: clone(target) });
  }
  // CR 702.33e: the permanent's own abilities may ask whether it was kicked.
  if (token && kicked) markKicked(token);
  if (token && gifted) markGifted(token);   // CR 702.174
  zones.moveObject(state, lib, makeMoveRequest(obj.id, 'graveyard', 'resolve'));
  return true;
}

// ---------------------------------------------------------------------------------------------
// Exceptions (CR 707.9)
// ---------------------------------------------------------------------------------------------

/** A static ability that defines its own object's power and toughness (CR 604.3), which a copy given other numbers does not get (CR 707.9d). */
const definesPT = (a: AbilityIR): boolean =>
  a.kind === 'static' && a.mods.some((m) => !('rule' in m) && m.layer === '7a' && m.modify.k === 'setPT' && 't' in m.affected && m.affected.t === 'self');

/**
 * Copiable values with the exceptions of a copy effect applied in order (CR 707.9a-b): the result
 * is what the copy is. null when an exception is one this cannot apply without working something
 * out (an amount that is not a plain number): the caller leaves the copy to the players.
 */
export function withExceptions(values: CopiableValues, mods: readonly Modification[]): CopiableValues | null {
  const v = clone(values) as CopiableValues;
  const lower = (s: string): string => s.toLowerCase();
  const add = <T extends string>(list: T[], more: readonly T[], eq: (a: string) => string = (a) => a): T[] => [...list, ...more.filter((m) => !list.some((x) => eq(x) === eq(m)))];
  for (const m of mods) {
    switch (m.k) {
      case 'removeTypes':
        v.supertypes = v.supertypes.filter((s) => !m.supertypes.includes(s));
        v.types = v.types.filter((s) => !m.types.includes(s));
        v.subtypes = v.subtypes.filter((s) => !m.subtypes.map(lower).includes(lower(s)));
        break;
      case 'addTypes':
        v.supertypes = add(v.supertypes, m.supertypes);
        v.types = add(v.types, m.types);
        v.subtypes = add(v.subtypes, m.subtypes, lower);
        break;
      case 'setTypes':
        if (m.supertypes !== null) v.supertypes = [...m.supertypes];
        if (m.types !== null) v.types = [...m.types];
        // CR 205.1a: a creature type takes the place of the creature types only.
        if (m.subtypes !== null) v.subtypes = m.creatureTypes ? [...v.subtypes.filter((s) => OTHER_SUBTYPES.has(s.toLowerCase())), ...m.subtypes] : [...m.subtypes];
        break;
      case 'setPT':
        if ((m.power !== null && typeof m.power !== 'number') || (m.toughness !== null && typeof m.toughness !== 'number')) return null;
        if (m.power !== null) v.power = { n: m.power, star: false };
        if (m.toughness !== null) v.toughness = { n: m.toughness, star: false };
        v.abilities = v.abilities.filter((a) => !definesPT(a));
        break;
      case 'setColors': v.colors = [...m.colors]; break;
      case 'noManaCost': v.manaCost = []; break;
      case 'addColors': v.colors = add(v.colors, m.colors); break;
      case 'addAbilities': v.abilities = [...v.abilities, ...(clone(m.abilities) as AbilityIR[])]; break;
      default: return null;
    }
  }
  return v;
}
