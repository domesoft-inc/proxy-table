// Permissions to cast, and casting while an effect resolves (CR 601.2a, 601.3, 608.2g, 118.9):
// "you may cast that card this turn", "you may cast it without paying its mana cost".
// castWays.ts keeps the permissions and says what they cost; casting.castDuringResolution casts.
import { makePrompt } from '../agenda.js';
import { castAsPart, castDuringResolution, castNowProblem, castParts, partPrompt, playLandNowProblem, putPlayedLand } from '../casting.js';
import { grantCast, hiddenZone } from '../castWays.js';
import { chars } from '../characteristics.js';
import { isLaterWords, laterDuration } from '../later.js';
import { asPrototyped } from '../prototype.js';
import type { ObjectFilter } from '../ir.js';
import { matchBody } from '../layers.js';
import { manaValueOf, printedValues } from '../library.js';
import type { Answer } from '../prompts.js';
import type { Json, ObjId, Seat } from '../state.js';
import { findObject, getObject, zoneList } from '../state.js';
import { canSee } from '../view.js';
import { lookingAt } from './choices.js';
import { began as startsCasting, noteHere } from './results.js';
import type { Memo, Out, Run, StepOf } from './context.js';
import { durationOf, sourceOver, tiedDur, MANUAL, THOSE, askFor, filterEnv, objectsAfterCost, objectsOf, players, quantity } from './context.js';
import { costText } from '../text/explain.js';
import { emit } from '../events.js';
import { nextInt } from '../rng.js';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The cards a reference names that are the controller's own: a permission is given for those only (the rest is said by hand). */
function ownCards(run: Run, ids: readonly ObjId[]): { mine: ObjId[]; others: boolean } {
  const mine = ids.filter((id) => { const o = findObject(run.state, id); return o !== undefined && o.kind === 'card' && o.owner === run.you; });
  return { mine, others: mine.length < ids.length };
}

/** Each card for its own owner, for as long as it is in exile (CR 611.2a). */
export function ownerMayCast(run: Run, step: StepOf<'ownerMayCast'>): Out {
  for (const id of objectsOf(run, step.what)) {
    const o = findObject(run.state, id);
    if (o?.kind === 'card' && o.zone === 'exile') grantCast(run.state, [id], o.owner, 'permanent', { ...(step.play ? {} : { spellsOnly: true as const }), ...(step.free ? { free: true as const } : {}), ...(step.cost ? { cost: step.cost } : {}),
      ...(step.more && !(step.more.foes && o.owner === run.you) ? { more: step.more.mana } : {}), ...(run.self !== null ? { source: run.self } : {}) });
  }
  return 'next';
}

/** "A red spell from among them", "up to two of those cards": what the leave is narrowed to. */
export const narrow = (s: { only?: ObjectFilter; uses?: number }): { only?: ObjectFilter; uses?: number } => ({ ...(s.only ? { only: s.only } : {}), ...(s.uses === undefined ? {} : { uses: s.uses }) });

/** "You may cast that card this turn", "you may play it until the end of your next turn" (CR 611.2): a permission, for as long as it says. */
export function mayCast(run: Run, step: StepOf<'mayCast'>): Out {
  const { state, memo } = run;
  // "Cards exiled with ~": also those it exiles later, while the leave lasts.
  if (step.what.t === 'linked') {
    if (run.self !== null) grantCast(state, [], run.you, durationOf(run, step.dur), { linked: true, source: run.self, ...narrow(step), ...(step.anyMana ? { anyMana: true as const, ...(step.anyMana === 'color' ? { anyColor: true as const } : {}) } : {}), ...(step.less ? { less: step.less } : {}), ...(step.free ? { free: true as const } : {}), ...(step.play ? {} : { spellsOnly: true as const }) });
    return 'next';
  }
  // (A token that was exiled is no card and nobody plays it, CR 111.7, 111.8.)
  const ids = objectsAfterCost(run, step.what).filter((id) => { const o = findObject(state, id); return o?.kind !== 'token' && (!step.yard || (o?.zone === 'graveyard' && o.owner === run.you)); });
  // Another player's card that lies face up in exile, for all to see, is cast like one's own: it
  // resolves under its caster's control and goes to its owner's zones (CR 400.3, 601.2a, 608.3).
  const open = ids.every((id) => { const o = findObject(state, id); return o?.kind === 'card' && (o.zone === 'graveyard' || (o.zone === 'exile' && (!o.status.faceDown || canSee(state, o, run.you)))); });
  const { mine, others } = open ? { mine: ids, others: false } : ownCards(run, ids);
  // Elsewhere: where it goes and who may see it is not worked out here. By hand, never half done.
  if (others) return MANUAL("You may cast or play that card as the effect says: the game does this by itself only for your own cards.");
  const lasts = tiedDur(step.dur);
  const time = isLaterWords(step.dur) ? laterDuration(state, run.you, step.dur) : durationOf(run, step.dur);
  // "Each player may play the card they exiled this way": whose card it is may play it.
  const takers: [Seat, ObjId[]][] = step.owners ? state.players.map((p): [Seat, ObjId[]] => [p.seat, mine.filter((id) => getObject(state, id).owner === p.seat)]).filter(([, l]) => l.length > 0) : [[run.you, mine]];
  if (!lasts || !sourceOver(run, step.dur)) for (const [taker, cards] of takers) grantCast(state, cards, taker, time, {
    ...narrow(step), ...(step.whileYou ? { whileYou: step.whileYou } : {}), ...(step.eachType ? { eachType: [] } : {}), ...(step.payLife ? { payLife: true as const } : {}),
    ...(step.free ? { free: true as const } : {}), ...(step.anyMana ? { anyMana: true as const } : {}), ...(step.anyMana === 'color' ? { anyColor: true as const } : {}), ...(step.after ? { after: step.after } : {}), ...(step.play ? {} : { spellsOnly: true as const }), ...(step.asAdventure ? { backOnly: true as const } : {}), ...(run.self !== null ? { source: run.self } : {}),
  }, lasts && run.self !== null ? { source: run.self, ...lasts } : undefined);
  memo.them = mine;
  return 'next';
}

/**
 * "You may cast that card without paying its mana cost" (CR 608.2g): one of the cards named is
 * cast now, while this effect resolves. Asked first when optional or when there are several;
 * a card that cannot be cast (a land, no legal target, a rule that forbids) is not offered. When
 * the cast is taken back, the effect goes on as though the player had said no. Afterwards "it" is
 * the spell, and "if you do" (the condition couldNot) sees whether anything was cast.
 * unsaid: what is taken for the answer of a player who gives none.
 */
export function castNow(asked: Run, step: StepOf<'castNow'>, answers: Answer[] | null, unsaid = false): Out {
  // "They may cast that card": everything below is about the player who may. Once the spell is on the stack nobody is asked any more.
  const by = step.by && asked.memo.sub !== 1 ? players(asked, step.by, step.byRef)[0] : asked.you;
  if (by === undefined) return 'next';
  const run: Run = by === asked.you ? asked : { ...asked, you: by };
  const { state, lib, memo } = run;
  if (step.maxOf !== undefined) {
    const { maxOf, ...rest } = step;
    const max = quantity(run, maxOf);
    return max === null ? MANUAL('You may cast those spells (the engine could not work out how many).') : max <= 0 ? 'next' : [{ ...rest, max }];
  }
  const again = memo.sub === 1;
  if (memo.sub === 1) {
    // Back from the cast: the spell is on the stack above this, or it is gone again.
    const scr = memo.scr as { spell?: string; card?: string } | null;
    const spell = scr && typeof scr.spell === 'string' ? findObject(state, scr.spell) : undefined;
    const cast = spell && spell.zone === 'stack' && spell.stack?.complete ? [spell.id] : [];
    for (const id of cast) noteHere(run, 'cast', id);
    if (!step.any || cast.length === 0) { if (!step.any) memo.them = cast; return 'next'; }
    // "With total mana value 6 or less": what the one just cast leaves for the others, as it is on the stack (CR 202.3).
    if (step.total !== undefined) step = { ...step, total: step.total - chars(state, lib, cast[0] as ObjId).manaValue };
    // Of the cards copied, each is copied once (CR 707.12): the card itself is still where it was.
    if (step.copy && scr && typeof scr.card === 'string') {
      const max = step.max === undefined ? undefined : step.max - 1;
      return max === 0 ? 'next' : [{ ...step, ...(max === undefined ? {} : { max }), except: [...(step.except ?? []), scr.card as ObjId] }];
    }
    // "Up to two": that many fewer of the same cards.
    if (step.max !== undefined) return step.max > 1 ? [{ ...step, max: step.max - 1 }] : 'next';
    // "Any number": on to the next one.
    memo.sub = 0;
    memo.scr = null;
    answers = null;
  }
  // ("Any number": all of them are what this instruction cast.)
  if (!answers && !again) startsCasting(run, 'cast');
  const free = step.free === true;
  // "The exiled card" of a permanent that changed hands may be another player's (CR 607.2a): it is cast
  // or played from exile all the same, and goes to its owner's zones afterwards.
  let ids = objectsOf(run, step.what);
  // "For each player, you may cast a card that player milled this way": a milled or exiled card went to its owner's zone (CR 400.3).
  if (step.whose) { const theirs = players(run, step.whose)[0]; ids = ids.filter((id) => findObject(state, id)?.owner === theirs); }
  // A delayed trigger that was handed the cards its effect exiled (flow.ts delayed): "copy the exiled card", as long as it is there.
  if (step.copy && step.what.t === 'result' && memo.res?.ran.exiled === undefined) ids = Object.entries(run.st.bindings).flatMap(([name, b]) => (THOSE.test(name) && 'obj' in b && findObject(state, b.obj)?.zone === 'exile' ? [b.obj] : []));
  if (step.except) ids = ids.filter((id) => !step.except?.includes(id));
  // "Choose one of them at random" (CR 608.2d): settled before anything is asked, so the question speaks of that one.
  if (step.random && !again) {
    if (ids.length === 0) { memo.them = []; return 'next'; }
    const { random: _r, ...rest } = step;
    memo.them = [ids[nextInt(state, ids.length)] as ObjId];
    if (ids.length > 1) emit(state, 'public', { k: 'note', text: 'One of the cards is chosen at random.', chance: true });
    return [{ ...rest, what: { t: 'it' } }];
  }
  // A copy is its caster's own, whoever owns the card; of a card nobody else may see none is made here.
  const copied = step.copy === true && ids.every((id) => { const o = findObject(state, id); return o?.kind === 'card' && (o.zone === 'exile' || o.zone === 'graveyard' || (o.zone === 'hand' && (o.owner === run.you || o.revealedTo === 'all'))) && !o.status.faceDown; });
  const linked = step.what.t === 'linked' && ids.every((id) => { const o = findObject(state, id); return o?.kind === 'card' && o.zone === 'exile'; });
  const faceUp = ((step.any === true && (step.what.t === 'each' ? step.what.filter.zone === 'exile' : step.total === undefined)) || step.what.t === 'aside' || step.what.t === 'it' || step.what.t === 'result' || step.mv !== undefined || (memo.hits ?? []).some((id) => ids.includes(id))) && ids.every((id) => { const o = findObject(state, id); return o === undefined || o.zone !== 'exile' || (o.kind === 'card' && !o.status.faceDown); });
  // Any player's card in a graveyard, which all may see, is cast like one's own; afterwards it goes to its owner's zones (CR 400.3, 601.2a).
  const dead = ids.every((id) => { const o = findObject(state, id); return o?.kind === 'card' && o.zone === 'graveyard'; });
  const named = copied || dead ? { mine: ids, others: false } : linked || faceUp ? { mine: ids.filter((id) => ['exile', 'library'].includes(findObject(state, id)?.zone ?? '') || !step.any), others: false } : ownCards(run, ids);
  if (named.others) return MANUAL('Cast that card as the effect says: the game does this by itself only for your own cards.');
  const faces = step.transformed ? { face: 'back' as const, transformed: true } : {};
  /** The face that can be played as a land now: either one of a modal double-faced card (CR 712.11b). */
  /** "If that spell's mana value is 8 or less", "an instant or sorcery spell from among them": asked of the part that would be cast. */
  const allowed = (id: ObjId, face: 'front' | 'back'): boolean => {
    if (!step.mv && !step.only && step.total === undefined) return true;
    const o = findObject(state, id);
    const inPart = o !== undefined && !step.transformed && castAsPart(state, lib, o);
    const v = o ? printedValues(state, lib, { ...o, face, ...(inPart ? { half: true as const } : {}) }) : null;
    if (!o || !v) return false;
    const d = o.kind === 'card' && o.face === face && !inPart ? chars(state, lib, id) : { ...chars(state, lib, id), name: v.name, manaValue: manaValueOf(v.manaCost), types: v.types, subtypes: v.subtypes, supertypes: v.supertypes, colors: v.colors };
    const most = step.mv ? quantity(run, step.mv.n) : null;
    const filter: ObjectFilter = { ...step.only, controller: 'any', ...(step.mv ? { manaValue: [step.mv.cmp, most ?? -1] } : step.total !== undefined ? { manaValue: ['<=', step.total] } : {}) };
    const fits = (x: typeof d): boolean => matchBody(state, filter, x, run.you, run.self, filterEnv(run));
    // Or prototyped: the small mana cost is what is looked at then (CR 719.3a).
    return fits(d) || (face === 'front' && d.keywords.includes('prototype') && fits(asPrototyped(d)));
  };
  const land = (id: ObjId): 'front' | 'back' | undefined => (step.play ? (['front', 'back'] as const).find((face) => playLandNowProblem(state, lib, run.you, id, face) === null) : undefined);
  /** The parts a split, adventurer or omen card can be cast as now (CR 709.3, 716.3, 721.3); null for any other card. */
  const parts = (id: ObjId): ('front' | 'back')[] | null => (step.transformed ? null : castParts(state, lib, run.you, id, { free: free || step.instead !== undefined, below: Infinity })?.filter((face) => allowed(id, face)) ?? null);
  const castable = (id: ObjId): boolean => { const of = parts(id); return of ? of.length > 0 : allowed(id, step.transformed ? 'back' : 'front') && castNowProblem(state, lib, run.you, id, { free: free || step.instead !== undefined, ...faces }) === null; };
  const cands = named.mine.filter((id) => land(id) !== undefined || castable(id));
  /** The name of the face that would be cast. */
  const nameOf = (id: ObjId): string => {
    const o = findObject(state, id);
    return (o && step.transformed ? printedValues(state, lib, { ...o, face: 'back' })?.name : undefined) ?? chars(state, lib, id).name;
  };
  // Of cards looked at, also with none that can be cast: see lookingAt.
  if (cands.length === 0 && !answers && step.what.t === 'aside' && !again && lookingAt(run, run.you)) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing a card to ' + (step.play ? 'play' : 'cast'), private: true,
      body: { k: 'chooseObjects', from: [], min: 0, max: 0, text: 'You are looking at these cards. None of them can be ' + (step.play ? 'played' : 'cast') + '.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  // Nor of a hand: that none of its cards can be cast is for its player alone to know (CR 400.2). An empty one hides nothing.
  if (cands.length === 0 && !answers && step.what.t === 'each' && step.what.filter.zone === 'hand' && zoneList(state, 'hand', run.you).some((id) => findObject(state, id)?.revealedTo !== 'all')) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing a card to ' + (step.play ? 'play' : 'cast'), private: true,
      body: { k: 'chooseObjects', from: [], min: 0, max: 0, text: 'No card in your hand can be ' + (step.play ? 'played' : 'cast') + ' this way.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  // Nor of a card named by the effect that only this player knows: on a library, or face down in exile (CR 406.3).
  const unseen = named.mine.filter((id) => { const o = findObject(state, id); return o !== undefined && (hiddenZone(o.zone) || o.status.faceDown) && !canSee(state, o, null) && canSee(state, o, run.you); });
  if (cands.length === 0 && !answers && !again && step.optional && unseen.length > 0 && step.what.t !== 'each' && step.what.t !== 'aside') {
    const verb = step.play ? 'play' : 'cast';
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: named.mine.length > 1 ? 'choosing a card to ' + verb : 'deciding whether to ' + verb + ' a card', private: true,
      body: { k: 'chooseObjects', from: [], min: 0, max: 0, text: (named.mine.length > 1 ? 'None of the cards' : nameOf(named.mine[0] as ObjId)) + ' ' + (named.mine.length > 1 ? 'can' : 'cannot') + ' be ' + (step.play ? 'played' : 'cast') + ' now.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  if (cands.length === 0) { memo.them = []; return 'next'; }
  let chosen: ObjId | undefined;
  let asLand: boolean | undefined;
  let part: 'front' | 'back' | undefined;
  const how = free ? ' without paying its mana cost' : step.instead ? ' by paying ' + costText(step.instead) + ' rather than its mana cost' : '';
  if (memo.sub === 2 && answers) {
    // Back from the question which face of a modal double-faced card is played.
    chosen = cands.find((id) => id === (memo.scr as { card?: string } | null)?.card);
    asLand = answers[0]?.k === 'yesNo' && answers[0].yes;
    memo.sub = 0;
    memo.scr = null;
  } else if (memo.sub === 3 && answers) {
    // Back from the question which part of the card is cast.
    chosen = cands.find((id) => id === (memo.scr as { card?: string } | null)?.card);
    const of = chosen === undefined ? [] : parts(chosen) ?? [];
    part = of[answers[0]?.k === 'modes' ? answers[0].modes[0] ?? 0 : 0] ?? of[0];
    memo.sub = 0;
    memo.scr = null;
  } else if (!answers) {
    const secret = cands.some((id) => { const o = findObject(state, id); return o !== undefined && (hiddenZone(o.zone) || o.status.faceDown) && o.revealedTo !== 'all'; });
    const verb = step.play ? 'play' : 'cast';
    // Of a kind the player may pick from (a spell from the hand) even the only one is shown, not just spoken of.
    if (cands.length > 1 || (secret && named.mine.length > 1) || step.what.t === 'each' || step.what.t === 'aside' || step.total !== undefined) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a card to ' + verb, private: secret,
        body: { k: 'chooseObjects', from: cands, min: step.optional ? 0 : 1, max: 1, text: (step.optional ? 'You may ' + verb + ' ' : cap(verb) + ' ') + (step.copy ? 'a copy of ' : '') + 'one of these' + how + '.' },
        default: { k: 'chooseObjects', objs: step.optional ? [] : cands.slice(0, 1) },
      }));
    }
    if (step.optional) {
      const name = nameOf(cands[0] as ObjId);
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'deciding whether to ' + verb + ' a card', private: secret,
        body: { k: 'yesNo', text: cap(verb) + ' ' + (secret ? 'that card' : (step.copy ? 'a copy of ' : '') + name) + how + '?', ...(free ? { pick: true as const } : {}) }, default: { k: 'yesNo', yes: unsaid },
      }));
    }
    chosen = cands[0];
  } else {
    const a = answers[0];
    if (a?.k === 'yesNo') chosen = a.yes ? cands[0] : undefined;
    else if (a?.k === 'chooseObjects') chosen = a.objs.find((id) => cands.includes(id)) ?? (step.optional ? undefined : cands[0]);
    else chosen = step.optional ? undefined : cands[0];
  }
  if (chosen === undefined) { memo.them = []; return 'next'; }
  const face = land(chosen);
  if (face !== undefined && castable(chosen) && asLand === undefined) {
    memo.sub = 2;
    memo.scr = { card: chosen };
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing which face to play', private: true,
      body: { k: 'yesNo', text: 'Play it as a land? No: cast the other face' + how + '.' }, default: { k: 'yesNo', yes: false },
    }));
  }
  if (face !== undefined && asLand !== false) {
    const put = putPlayedLand(state, lib, run.you, chosen, face);
    if (step.any) { memo.sub = 0; memo.scr = null; return castNow(run, step, null); }
    memo.them = put === null ? [] : [put];
    return 'next';
  }
  const of = part === undefined ? parts(chosen) : null;
  if (of && of.length > 1) {
    memo.sub = 3;
    memo.scr = { card: chosen };
    return askFor(run, partPrompt(state, lib, run.you, chosen, run.obj.id, of, how));
  }
  if (of) part = of[0];
  // The effect as it goes on when the cast is taken back (CR 734.1): past this instruction, nothing cast.
  const without: Memo = { ...memo, q: memo.q.slice(1), sub: 0, scr: null, asked: null, them: [], ...(typeof memo.pre === 'number' ? { pre: null, did: false } : {}) };
  const asJson = (m: Memo): Record<string, Json> => JSON.parse(JSON.stringify(m)) as Record<string, Json>;
  const began = castDuringResolution(state, lib, run.you, chosen, { free, anyMana: step.anyMana === true, exile: step.exile === true, copy: step.copy === true, ...(step.instead ? { instead: step.instead } : {}), ...(step.as ? { as: step.as } : {}), ...(step.less ? { less: step.less } : {}), via: run.self, ...faces, ...(part ? { face: part } : {}),
    // "A creature spell from among them": the Aura a card with bestow could be cast as is none (CR 702.103d).
    fits: (d) => {
      const kinds: ObjectFilter[] = [...(step.what.t === 'each' ? [step.what.filter] : []), ...(step.only ? [step.only] : []), ...(step.mv ? [{ manaValue: [step.mv.cmp, quantity(run, step.mv.n) ?? -1] } as ObjectFilter] : []), ...(step.total !== undefined ? [{ manaValue: ['<=', step.total] } as ObjectFilter] : [])];
      return kinds.every((f) => matchBody(state, { ...f, controller: 'any' }, d, run.you, run.self, filterEnv(run)));
    } },
    (spell) => ({ ...run.t, memo: asJson({ ...memo, sub: 1, scr: { spell, ...(step.copy ? { card: chosen as ObjId } : {}) }, asked: null }) }),
    { ...run.t, memo: asJson(without) });
  if (!began.ok) { memo.them = []; return 'next'; }
  return 'asked';
}
