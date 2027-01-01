// Copying spells (CR 707.10) and cascade (CR 702.85) as instructions. copies.ts makes the copy and
// says what its new targets may be; casting.castDuringResolution casts the card cascade finds.
import { makePrompt } from '../agenda.js';
import { announceTargets, targetCandidates, castDuringResolution, castNowProblem, castParts, partPrompt } from '../casting.js';
import { allChars, chars } from '../characteristics.js';
import { withExceptions } from '../exceptions.js';
import { announcedReqs } from '../division.js';
import { findDef, isRoom, printedValues } from '../library.js';
import { MAX_COPIES, copyProblem, copySpellOnStack, newTargetsOffer, newTargetsPrompt, targetsAt } from '../copies.js';
import { matchesObjectFilter } from '../layers.js';
import { ruleBoard } from '../rules.js';
import type { Ref } from '../ir.js';
import type { Answer } from '../prompts.js';
import type { GameObject, GameState, Json, ObjId, Seat, Target } from '../state.js';
import { apartProblem } from '../targetChoice.js';
import { apnapOrder, cardOf, findObject, makeMoveRequest, zoneList } from '../state.js';
import { emit } from '../events.js';
import * as zones from '../zones.js';
import type { Memo, Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, bindingObj, filterEnv, moveAll, objectsOf, players, quantity, whole } from './context.js';
import { randomizeBottom } from './looks.js';

const asJson = (m: Memo): Record<string, Json> => JSON.parse(JSON.stringify(m)) as Record<string, Json>;

// --- changeTarget ----------------------------------------------------------------------------

/**
 * CR 115.7a: the one target of a spell is changed to another that is legal for the spell, chosen by
 * whoever's effect this is. With no other legal target it stays as it was.
 */
export function changeTarget(run: Run, step: StepOf<'changeTarget'>, answers: Answer[] | null): Out {
  if (step.to) return changeTo(run, step, step.to, answers);
  const { state, lib } = run;
  const id = objectsOf(run, step.what).find((o) => findObject(state, o)?.zone === 'stack' && o !== run.obj.id);
  const spell = id === undefined ? undefined : findObject(state, id);
  // "You lose life equal to that spell's mana value" speaks of it afterwards, changed or not (CR 608.2c).
  if (spell) run.memo.them = [spell.id];
  if (!spell?.stack || spell.stack.targets.flat().length !== 1) return 'next';
  const offer = newTargetsOffer(state, lib, spell);
  if (!offer) return 'next';
  const i = offer.now.findIndex((list) => list.length === 1);
  const now = offer.now[i]?.[0];
  if (now === undefined) return 'next';
  const legal = offer.legal.map((list, j) => (j === i ? list.filter((t) => JSON.stringify(t) !== JSON.stringify(now) && (step.must === undefined || (step.must === 'player' ? 'player' in t : 'obj' in t && matchesObjectFilter(state, step.must, chars(state, lib, t.obj), run.you, run.self, filterEnv(run))))) : []));
  const others = legal[i] ?? [];
  if (others.length === 0) return 'next';
  const a = answers?.[0];
  if (!a) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: spell.id, title: 'choosing a new target for the spell',
      body: { k: 'targets', reqs: offer.reqs, legal },
      default: { k: 'targets', chosen: legal.map((list, j) => (j === i ? list.slice(0, 1) : [])) },
    }));
  }
  const chosen = a.k === 'targets' ? a.chosen[i]?.[0] : undefined;
  spell.stack.targets[i] = [{ ...(chosen ?? (others[0] as typeof now)) }];
  announceTargets(state, spell);
  return 'next';
}

/** "Change a target of target spell or ability to ~" (CR 115.7b): one it already has becomes this object, where this is a legal target in its place. */
function changeTo(run: Run, step: StepOf<'changeTarget'>, to: Ref, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const id = objectsOf(run, step.what).find((o) => findObject(state, o)?.zone === 'stack' && o !== run.obj.id);
  const spell = id === undefined ? undefined : findObject(state, id);
  const into = objectsOf(run, to)[0];
  const st = spell?.stack;
  if (!spell || !st || into === undefined) return 'next';
  const it: Target = { obj: into };
  const reqs = announcedReqs(state, lib, spell);
  const has = (list: readonly Target[]): boolean => list.some((x) => 'obj' in x && x.obj === into);
  // The same object is chosen once for each time the text says "target" (CR 115.3).
  const places = reqs.flatMap((req, i) => {
    const now = st.targets[i] ?? [];
    return now.length === 0 || has(now) || !has(targetCandidates(state, lib, spell, { ...req, min: now.length, max: now.length })) ? [] : now.map((was, k) => ({ i, k, was }));
    // Together with the targets that stay it has to be a legal choice: "another target" is another one (CR 115.7e).
  }).filter(({ i, k }) => apartProblem(reqs, reqs.map((_r, j) => (st.targets[j] ?? []).map((t, n) => (j === i && n === k ? it : t)))) === null);
  const [first] = places;
  if (!first) return 'next';
  const a = answers?.[0];
  if (places.length > 1 && a?.k !== 'modes') {
    const named = (x: Target): string => ('player' in x ? 'seat ' + (x.player + 1) : findObject(state, x.obj) ? chars(state, lib, x.obj).name || 'the face-down one' : 'the one that is gone');
    return askFor(run, makePrompt(state, { seat: run.you, for: spell.id, title: 'choosing a new target for the spell', body: { k: 'modes', min: 1, max: 1, texts: places.map((p) => 'Change the target ' + named(p.was) + '.') }, default: { k: 'modes', modes: [0] } }));
  }
  const place = a?.k === 'modes' ? places[a.modes[0] ?? 0] ?? first : first;
  (st.targets[place.i] as Target[])[place.k] = it;
  announceTargets(state, spell);
  return 'next';
}

// --- newTargets ------------------------------------------------------------------------------

/**
 * CR 115.7d: whoever's effect this is may choose new targets for a spell or an ability on the stack,
 * legal ones for the player who controls that; each that is left as it is may be illegal by now. Only what was not a target already becomes one.
 */
export function newTargets(run: Run, step: StepOf<'newTargets'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const id = objectsOf(run, step.what).find((o) => findObject(state, o)?.zone === 'stack' && o !== run.obj.id);
  const spell = id === undefined ? undefined : findObject(state, id);
  if (!spell?.stack) return 'next';
  memo.them = [spell.id];
  const a = answers?.[0];
  if (a?.k !== 'targets') {
    const prompt = newTargetsPrompt(state, lib, spell, { seat: run.you, title: 'choosing new targets' });
    return prompt ? askFor(run, prompt) : 'next';
  }
  const was = spell.stack.targets.flat();
  spell.stack.targets = a.chosen.map((list) => list.map((t) => ({ ...t })));
  announceTargets(state, spell, was);
  return 'next';
}

// --- copySpell -------------------------------------------------------------------------------

/** Where a copySpell instruction is: the copies still to make, those made, and the question open. */
/** at: what the copies still to make are to target, one each (step aim). extra: how many of them, the last ones, a rule of the copier's adds (extraSpellCopy). */
interface CopyScr { orig: ObjId; seat: Seat; left: number; extra?: number; at?: Target[]; made: ObjId[]; cur: ObjId | null; ph: 'may' | 'targets' | null }

const isCopyScr = (v: unknown): v is CopyScr => typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as { orig?: unknown }).orig === 'string' && Array.isArray((v as { made?: unknown }).made);

/** A spell or ability on the stack, or a spell that has left it as it last was there (CR 608.2h). */
const spellAsItWas = (state: GameState, id: ObjId): GameObject | undefined => findObject(state, id) ?? state.leftSpells?.[id];

/** The spell this speaks of, when it is one that has left the stack and is kept. */
function wasSpell(run: Run, ref: Ref): ObjId | undefined {
  const id = ref.t === 'it' ? run.memo.them[0] ?? bindingObj(run.st.bindings.it) : ref.t === 'bound' ? bindingObj(run.st.bindings[ref.name]) : ref.t === 'self' ? run.st.source : null;
  return id !== null && id !== undefined && run.state.leftSpells?.[id] ? id : undefined;
}

/** Whether the spell is a Room, whose copy has the values of both doors (CR 709.5). */
function twoDoored(run: Run, id: ObjId): boolean {
  const o = spellAsItWas(run.state, id);
  const card = o ? cardOf(run.state, o) : undefined;
  const def = card ? findDef(run.lib, card.def) : undefined;
  return def !== undefined && isRoom(def);
}

/** What the copies are to target, one each, in the order things lie (CR 707.10d-e): only what the spell could target, and nothing it targets now. */
function aimedAt(run: Run, aim: NonNullable<StepOf<'copySpell'>['aim']>, id: ObjId, seat: Seat): Target[] | 'gone' {
  const { state, lib } = run;
  const spell = findObject(state, id);
  if (!spell?.stack) return 'gone';
  const fits = (t: Target): boolean => targetsAt(state, lib, spell, seat, t) !== null;
  if ('at' in aim) return objectsOf(run, aim.at).slice(0, 1).map((obj): Target => ({ obj })).filter(fits);
  const now = spell.stack.targets.flat();
  const { controller, ...filter } = aim.each;
  const things = allChars(state, lib, 'battlefield').filter((d) => (controller === undefined || d.controller === seat) && !now.some((t) => 'obj' in t && t.obj === d.id) && matchesObjectFilter(state, filter, d, run.you, run.self, {}));
  const seats = aim.players ? apnapOrder(state).filter((s) => !now.some((t) => 'player' in t && t.player === s)) : [];
  return [...things.map((d): Target => ({ obj: d.id })), ...seats.map((player): Target => ({ player }))].filter(fits);
}

/**
 * "Copy that spell. You may choose new targets for the copy." (CR 707.10, 707.10c): each copy is
 * put onto the stack with the spell's targets, then its controller may give it others; the next
 * copy follows when that is settled. A spell that has left the stack is copied as it last was there
 * (CR 608.2h; GameState.leftSpells). Afterwards "it" and "them" are the copies.
 */
export function copySpell(run: Run, step: StepOf<'copySpell'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  let scr: CopyScr | null = isCopyScr(memo.scr) ? memo.scr : null;
  if (scr === null) {
    const seat = step.by === undefined ? run.you : players(run, step.by)[0];
    if (seat === undefined) { memo.them = []; return 'next'; }
    // "Whenever you activate an ability ..., copy it": the ability, not the permanent it is of, which "it" is otherwise.
    const setOff = step.what.t === 'it' && (memo.them.length === 0 || (memo.them.length === 1 && memo.them[0] === bindingObj(run.st.bindings.it))) ? bindingObj(run.st.bindings.setOff) : null;
    const what: Ref = setOff === null ? step.what : { t: 'bound', name: 'setOff' };
    const id = objectsOf(run, what).find((x) => what.t === 'target' || spellAsItWas(state, x)) ?? wasSpell(run, what);
    if (id === undefined) {
      memo.them = [];
      // A target that is gone leaves nothing to copy (CR 608.2b). Anything else named a spell that has left the stack.
      if (step.what.t === 'target') return 'next';
      return MANUAL('Copy that spell: it has left the stack, and the game does not keep what it last was. Put the copy on the stack by hand if it should be made (CR 707.10).');
    }
    // "This spell can't be copied" (CR 101.2): the rest of the instructions go on.
    const was = spellAsItWas(state, id);
    if (was && printedValues(state, lib, was)?.abilities.some((a) => a.kind === 'static' && a.mods.some((m) => 'rule' in m && m.rule.k === 'cantBeCopied'))) { memo.them = []; return 'next'; }
    if (was?.stack?.ability?.kind === 'activated' && was.stack.ability.noCopy) { memo.them = []; return 'next'; }
    const problem = copyProblem(state, lib, spellAsItWas(state, id));
    if (problem !== null) { memo.them = []; return MANUAL('Copy that spell by hand: ' + problem + '.'); }
    const values = step.except ? printedValues(state, lib, spellAsItWas(state, id) as GameObject) : null;
    if (step.except && (values === null || withExceptions(values, step.except) === null || twoDoored(run, id))) { memo.them = []; return MANUAL('Copy that spell by hand: the game cannot make a copy that differs in the way the text says.'); }
    if (step.loyaltyX && spellAsItWas(state, id)?.stack?.casualtyX === undefined) { memo.them = []; return MANUAL('Copy that spell by hand: the game does not know any more what was chosen for X.'); }
    const at = step.aim === undefined ? null : aimedAt(run, step.aim, id, seat);
    if (at === 'gone') { memo.them = []; return MANUAL('Copy that spell by hand: it has left the stack, and the game cannot tell any more what it could target.'); }
    const n = at ? at.length : step.n === undefined ? 1 : whole(quantity(run, step.n));
    if (n === null) { memo.them = []; return MANUAL('Copy that spell: the game could not work out how many times.'); }
    // "... copy it that many times plus an additional time" (CR 614.1a): of a spell, and only when it is copied at all.
    const extra = n > 0 && was !== undefined && was.kind !== 'ability' ? ruleBoard(state, lib).mods.filter((m) => m.rule.k === 'extraSpellCopy' && m.src.controller === seat).length : 0;
    scr = { orig: id, seat, left: Math.max(0, Math.min(MAX_COPIES, n + extra)), made: [], cur: null, ph: null, ...(extra > 0 ? { extra } : {}), ...(at ? { at } : {}) };
    if (step.optional && scr.left > 0) scr.ph = 'may';
  }
  const save = (): void => { memo.scr = scr as unknown as Json; };
  const name = (): string => { const { orig } = scr as CopyScr; const o = findObject(state, orig); return o ? chars(state, lib, o.id).name : state.leftSpells?.[orig]?.copyOf?.name ?? 'that spell'; };
  const ask = (): Out => {
    const s = scr as CopyScr;
    save();
    if (s.ph === 'may') {
      return askFor(run, makePrompt(state, {
        seat: s.seat, for: run.obj.id, title: 'deciding whether to copy a spell',
        body: { k: 'yesNo', text: 'Copy ' + name() + (s.left > 1 ? ' ' + s.left + ' times' : '') + '?' }, default: { k: 'yesNo', yes: false },
      }));
    }
    const copy = s.cur === null ? undefined : findObject(state, s.cur);
    const prompt = s.ph === 'targets' && copy ? newTargetsPrompt(state, lib, copy) : null;
    if (prompt) return askFor(run, prompt);
    s.ph = null;
    return 'next';
  };
  /** The copy in hand has its targets: they are announced (CR 603.3d: "becomes the target" sees a copy too). */
  const settle = (): void => {
    const s = scr as CopyScr;
    const copy = s.cur === null ? undefined : findObject(state, s.cur);
    if (copy) announceTargets(state, copy);
    s.cur = null;
    s.ph = null;
  };
  if (scr.ph !== null) {
    if (!answers) { const out = ask(); if (out === 'asked') return out; settle(); }
    else {
      const a = answers[0];
      const copy = scr.cur === null ? undefined : findObject(state, scr.cur);
      if (scr.ph === 'may') {
        if (!(a?.k === 'yesNo' && a.yes)) { memo.them = []; return 'next'; }
        scr.ph = null;
      } else {
        // CR 707.10c: the targets the controller named, each legal or left as it was (casting.checkAnswer has checked).
        if (a?.k === 'targets' && copy && copy.stack) copy.stack.targets = a.chosen.map((list) => list.map((t) => ({ ...t })));
        settle();
      }
    }
  }
  while (scr.left > 0) {
    const orig = spellAsItWas(state, scr.orig);
    // The spell went away between two copies (a fix): the rest is the players'.
    if (copyProblem(state, lib, orig) !== null || !orig) break;
    scr.left -= 1;
    const made = copySpellOnStack(state, lib, orig, scr.seat, step.except, step.loyaltyX ? orig.stack?.casualtyX ?? 0 : undefined);
    scr.made.push(made);
    scr.cur = made;
    const at = scr.at?.shift();
    const copy = findObject(state, made);
    const targets = at && copy?.stack ? targetsAt(state, lib, orig, scr.seat, at) : null;
    if (copy?.stack && targets) copy.stack.targets = targets;
    const offer = step.newTargets || scr.left < (scr.extra ?? 0) ? newTargetsOffer(state, lib, findObject(state, made) as NonNullable<typeof orig>) : null;
    if (offer) {
      scr.ph = 'targets';
      const out = ask();
      if (out === 'asked') return out;
    }
    settle();
  }
  memo.them = scr.made.filter((id) => findObject(state, id) !== undefined);
  // "... then return it to its owner's hand": the spell that was copied.
  if (step.thenReturn && findObject(state, scr.orig)?.zone === 'stack') moveAll(run, [scr.orig], 'hand', 'effect');
  return 'next';
}

// --- cascade ---------------------------------------------------------------------------------

/** found: the card being cast, for a cast that is taken back. */
/** limit: the spell cast must have lesser mana value than this. */
interface CascadeScr { exiled: ObjId[]; hit: ObjId | null; spell?: ObjId; found?: ObjId; limit?: number }
const isCascadeScr = (v: unknown): v is CascadeScr => typeof v === 'object' && v !== null && !Array.isArray(v) && Array.isArray((v as { exiled?: unknown }).exiled);

/**
 * The mana value cascade compares with (CR 702.85a): of the spell that has it. On the stack that
 * counts the X chosen for it (CR 202.3e); once the spell has left the stack, what it was when the
 * ability triggered (its source as it was), with X as it would be anywhere else. null: not known.
 */
function cascadeValue(run: Run, of: Ref | undefined): number | null {
  const { state, lib } = run;
  const b = of !== undefined && of.t === 'it' ? run.st.bindings.it : undefined;
  const id = of === undefined || of.t === 'self' ? run.st.source : b && 'obj' in b ? b.obj : null;
  const spell = id === null ? undefined : findObject(state, id);
  if (spell && spell.zone === 'stack' && spell.stack) {
    return chars(state, lib, spell.id).manaValue;
  }
  if (of === undefined || of.t === 'self') return run.st.sourceLki ? run.st.sourceLki.manaValue : null;
  // "Spells you cast have cascade": the spell as it left the stack, from the event of its leaving.
  for (let i = state.events.length - 1; i >= 0; i--) {
    const e = state.events[i]?.e;
    if (e && e.k === 'zone' && e.from === 'stack' && e.old === id) return e.lki.manaValue;
  }
  return null;
}

/**
 * Cascade (CR 702.85a). Cards are exiled from the top of the controller's library one at a time,
 * face up, so everyone sees each of them and nothing else of the library, until a nonland card
 * with lesser mana value than the spell's. That card may be cast without paying its mana cost
 * (casting.castDuringResolution: timing does not matter, CR 608.2g; X is 0). Whatever was exiled
 * this way and was not cast goes to the bottom of the library in an order nobody knows, from the
 * game's generator. A cast that is taken back counts as not cast.
 *
 * Discover (CR 701.57a) is the same with a mana value of n or less, except that the card found is
 * put into its player's hand when it is not cast.
 */
export function cascade(run: Run, step: StepOf<'cascade'> | StepOf<'discover'>, answers: Answer[] | null): Out {
  const finds = step.op === 'discover' ? 'discover' : 'cascade';
  const Finds = step.op === 'discover' ? 'Discover' : 'Cascade';
  const { state, lib, memo } = run;
  const you = step.op === 'discover' && step.who !== undefined ? players(run, step.who)[0] ?? run.you : run.you;
  const bottom = (ids: readonly ObjId[]): void => {
    const rest = ids.filter((id) => findObject(state, id)?.zone === 'exile');
    randomizeBottom(state, you, moveAll(run, rest, 'library', 'effect', { pos: 'bottom' }));
  };
  /** What becomes of the card found when it is not cast: discover puts it into the hand first (CR 701.57a). */
  const notCast = (found: ObjId | null): void => {
    if (step.op === 'discover' && found !== null && findObject(state, found)?.zone === 'exile') moveAll(run, [found], 'hand', 'effect');
  };
  const scr: CascadeScr | null = isCascadeScr(memo.scr) ? memo.scr : null;
  if (scr && memo.sub >= 1) {
    // Back from the cast (1), or from a cast that was taken back (2).
    const spell = memo.sub === 1 && scr.spell !== undefined ? findObject(state, scr.spell) : undefined;
    if (memo.sub === 2) notCast(scr.found ?? null);
    memo.them = spell && spell.zone === 'stack' && spell.stack?.complete ? [spell.id] : [];
    bottom(scr.exiled);
    return 'next';
  }
  /** Whether the card found can be cast at all: some part of it, for a card in two. */
  const ways = (hit: ObjId, limit: number | undefined): boolean => {
    const parts = castParts(state, lib, you, hit, { free: true, ...(limit !== undefined ? { below: limit } : {}) });
    return parts ? parts.length > 0 : castNowProblem(state, lib, you, hit, { free: true }) === null;
  };
  const question = (hit: ObjId): Out => askFor(run, makePrompt(state, {
    seat: you, for: run.obj.id, title: 'deciding whether to cast the card ' + finds + ' found',
    body: { k: 'yesNo', text: Finds + ': cast ' + chars(state, lib, hit).name + ' without paying its mana cost?' + (step.op === 'discover' ? ' If you do not, it is put into your hand.' : ''), pick: true }, default: { k: 'yesNo', yes: false },
  }));
  if (scr === null) {
    const most = step.op === 'discover' ? quantity(run, step.n) : null;
    const limit = step.op === 'discover' ? (most === null ? null : most + 1) : cascadeValue(run, step.of);
    if (limit === null) { memo.them = []; return MANUAL(Finds + ': the game could not tell which mana value to look for, so nothing was exiled. Do it by hand.'); }
    const exiled: ObjId[] = [];
    let hit: ObjId | null = null;
    for (let guard = 0; guard < 1000; guard++) {
      const library = zoneList(state, 'library', you);
      const top = library[library.length - 1];
      if (top === undefined) break;
      const d = chars(state, lib, top);
      const moved = zones.moveObject(state, lib, makeMoveRequest(top, 'exile', 'effect'));
      // Something else decides where it goes (a replacement effect, a question): the rest is the players'.
      if (moved.k !== 'moved' || moved.obj === null || moved.to !== 'exile') {
        memo.them = [];
        return MANUAL(Finds + ': a card did not go to exile as expected. Finish it by hand; the cards exiled so far are still in exile.');
      }
      exiled.push(moved.obj);
      if (!d.types.includes('land') && d.manaValue < limit) { hit = moved.obj; break; }
    }
    const next: CascadeScr = { exiled, hit, limit };
    memo.scr = next as unknown as Json;
    if (step.op === 'discover') emit(state, 'public', { k: 'did', act: 'discovers', seat: you, n: limit - 1 });
    // "If the discovered card's mana value is less than 10": with none found there is no difference to speak of.
    if (step.op === 'discover') run.st.bindings.discovered = { n: hit === null ? limit - 1 : chars(state, lib, hit).manaValue };
    // A card that cannot be cast (no legal target, a rule that forbids it) is not offered.
    if (hit !== null && ways(hit, limit)) return question(hit);
    memo.them = [];
    notCast(hit);
    bottom(exiled);
    return 'next';
  }
  const hit = scr.hit !== null && findObject(state, scr.hit)?.zone === 'exile' ? scr.hit : null;
  if (hit !== null && !answers && ways(hit, scr.limit)) return question(hit);
  const a = answers?.[0];
  // Of a card in two parts one is cast, and which is asked when there is a choice (CR 709.3, 716.3).
  const parts = hit === null ? null : castParts(state, lib, you, hit, { free: true, ...(scr.limit !== undefined ? { below: scr.limit } : {}) });
  if (hit !== null && a?.k === 'yesNo' && a.yes && parts && parts.length > 1) return askFor(run, partPrompt(state, lib, you, hit, run.obj.id, parts, ' without paying its mana cost'));
  const part = parts?.[a?.k === 'modes' ? a.modes[0] ?? 0 : 0];
  if (hit === null || !((a?.k === 'yesNo' && a.yes) || a?.k === 'modes')) { memo.them = []; notCast(hit); bottom(scr.exiled); return 'next'; }
  const began = castDuringResolution(state, lib, you, hit, { free: true, via: run.self, ...(part ? { face: part } : {}) },
    (spell) => ({ ...run.t, memo: asJson({ ...memo, sub: 1, scr: { exiled: scr.exiled, hit: null, spell } as unknown as Json, asked: null }) }),
    { ...run.t, memo: asJson({ ...memo, sub: 2, scr: { exiled: scr.exiled, hit: null, found: hit } as unknown as Json, asked: null }) });
  if (!began.ok) { memo.them = []; notCast(hit); bottom(scr.exiled); return 'next'; }
  return 'asked';
}
