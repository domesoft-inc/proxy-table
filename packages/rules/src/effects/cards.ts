// Drawing, discarding, milling, looking at and searching a library (CR 121, 701.9, 701.13, 701.16,
// 701.22-701.25).
import { controllersOfEach } from './context.js';
import { amountPlan, looksAreCounted, markUsed, millEffects, orderPrompt, surveilsMore } from '../replace.js';
import { scryBecomes } from './replace.js';
import { sourceHere } from './linked.js';
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { isNamed, namesIn, sharesName, withinNames } from '../sameNames.js';
import { laterDuration } from '../later.js';
import { holdsNow } from './flow.js';
import type { ObjectFilter, StepIR } from '../ir.js';
import { wholeHand } from '../ir.js';
import { withSharedType } from '../landTypes.js';
import { matchBody } from '../layers.js';
import type { Answer, Prompt } from '../prompts.js';
import type { MoveRequest, ObjId, Seat, ZoneName } from '../state.js';
import { emit, eventsSince } from '../events.js';
import { noteLinks } from '../linked.js';
import { nextInt } from '../rng.js';
import { cantBeMadeToSacrifice, cantWin, drawCards, keepsTheirHand, searchedCards, searchForbidden } from '../playerRules.js';
import { apnapOrder, findObject, getObject, isPlaying, makeMoveRequest, opponentsOf, playerOf, turnLog, zoneList } from '../state.js';
import { eliminatePlayers } from '../multiplayer.js';
import { chooseAttacked, enterAttacking } from './attackWhat.js';
import * as zones from '../zones.js';
import { noteSearch } from './acted.js';
import { narrow } from './casts.js';
import type { Out, Run, StepOf } from './context.js';
import { chosenBy, durationOf, sourceOver, tiedDur, derivedOf, filterEnv, MANUAL, addRule, askFor, chosenOf, moveAll, objectsOf, players, playersOfRef, quantity, showTo, sourceDerived, speakingOf, topOf, whole } from './context.js';
import { began, moveGivenUp, moveNoted, noteHere, resultLog, setAside } from './results.js';
import { eachKindText } from '../text/explain.js';
import { tuck } from './tuck.js';
import { ableToEnter, statsOf, thenEnchant } from './aside.js';
import { OVER_IN_ORDER, UNDER_IN_ORDER, randomizeBottom } from './looks.js';
import { grantCast } from '../castWays.js';
import { holdsSecret } from '../hidden.js';

/** Each discards their whole hand, then draws as many as that was, less so many (CR 101.4: all discard before any draws). */
export function wheel(run: Run, step: StepOf<'wheel'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  // "... can't cause you to discard cards": such a player discards none, so draws none for them; cards put into a library are not discarded (CR 101.2, 701.9a).
  const kept = (seat: Seat): boolean => step.away === undefined && keepsTheirHand(state, lib, seat, run.you);
  let held = players(run, step.who, step.whoRef).map((seat) => [seat, kept(seat) ? [] : [...zoneList(state, 'hand', seat)]] as const);
  if (step.any) {
    // CR 101.4a: each chooses in secret, all at once; nobody sees how many another discards first.
    const asked = held.filter(([, ids]) => ids.length > 0);
    if (!answers && asked.length > 0) {
      return askFor(run, asked.map(([seat, ids]) => makePrompt(state, {
        seat, title: 'choosing what to discard', private: true,
        body: { k: 'chooseObjects', from: [...ids], min: 0, max: ids.length, text: 'Discard any number of cards, then draw that many.' }, default: { k: 'chooseObjects', objs: [] },
      })), 'parallel');
    }
    held = held.map(([seat, ids]) => { const chose = chosenBy(run, answers, seat) ?? []; return [seat, ids.filter((id) => chose.includes(id))] as const; });
  }
  if (step.away === 'bottom') {
    // CR 401.4: whose library it is says in which order they lie; asked of each before any is moved (CR 101.4).
    const asked = held.filter(([, ids]) => ids.length > 1);
    if (!answers && asked.length > 0) {
      return askFor(run, asked.map(([seat, ids]) => makePrompt(state, {
        seat, title: 'putting cards on the bottom of their library', private: true,
        body: { k: 'chooseObjects', from: [...ids], min: 0, max: ids.length, text: UNDER_IN_ORDER }, default: { k: 'chooseObjects', objs: [] },
      })));
    }
    for (const [seat, ids] of held) {
      const first = [...new Set(chosenBy(run, answers, seat) ?? [])].filter((id) => ids.includes(id));
      tuck(run, [...first, ...ids.filter((id) => !first.includes(id))], 'bottom');
    }
  } else if (step.away === 'shuffle') {
    moveAll(run, held.flatMap(([, ids]) => ids), 'library', 'effect');
    for (const [seat] of held) zones.shuffleLibrary(state, lib, seat);
  } else memo.them = moveNoted(run, 'discarded', held.flatMap(([, ids]) => ids), 'graveyard', 'discard');
  const { token } = step;
  if (token) {
    // All of them at the same time (CR 608.2f).
    return [{ op: '_loop', at: 'start' }, ...held.flatMap(([seat, ids]) => {
      if (ids.length === 0) return [];
      run.st.bindings['wheelSeat' + seat] = { player: seat };
      return [{ op: 'token' as const, spec: token, n: ids.length, under: 'thatPlayer' as const, underRef: { t: 'bound' as const, name: 'wheelSeat' + seat } }];
    }), { op: '_loop', at: 'end' }];
  }
  for (const [seat, ids] of held) {
    drawCards(state, lib, seat, Math.max(0, ids.length - step.less));
    winInstead(run, seat);
  }
  return 'next';
}

/** A draw from an empty library that an effect turns into winning the game: they win at once, not at the next check (CR 614.1a, 104.2b). */
function winInstead(run: Run, seat: Seat): void {
  const { state, lib } = run;
  if (!isPlaying(state, seat) || !playerOf(state, seat).wonByDraw) return;
  delete playerOf(state, seat).wonByDraw;
  if (cantWin(state, lib, seat)) return;
  eliminatePlayers(state, lib, opponentsOf(state, seat).map((o) => ({ seat: o, why: 'effect' as const, won: true as const })));
}

export function draw(run: Run, step: StepOf<'draw'>, answers: Answer[] | null = null): Out {
  const { state, lib } = run;
  let n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Draw the cards (the engine could not work out how many).');
  if (step.upTo && n > 0) {
    // "Its controller may draw up to two cards": each says how many, in turn order (CR 608.2d, 101.4).
    const seats = players(run, step.who, step.whoRef);
    if (seats.length === 0) return 'next';
    if (!answers) {
      return askFor(run, seats.map((seat) => makePrompt(state, {
        seat, for: run.obj.id, title: 'choosing how many cards to draw',
        body: { k: 'chooseNumber', min: 0, max: n, text: 'Draw how many cards, up to ' + n + '?' }, default: { k: 'chooseNumber', n },
      })), 'sequential');
    }
    began(run, 'drew');
    seats.forEach((seat) => {
      const a = answers[run.answeredBy?.indexOf(seat) ?? -1];
      drawCards(state, lib, seat, a?.k === 'chooseNumber' ? Math.max(0, Math.min(n, Math.floor(a.n))) : n);
      winInstead(run, seat);
    });
    return 'next';
  }
  began(run, 'drew');
  const since = state.eventSeq;
  const drawn: ObjId[] = [];
  const seats = players(run, step.who, step.whoRef);
  for (const seat of seats) {
    drawn.push(...drawCards(state, lib, seat, n));   // as far as the rules in force allow (CR 121.3)
    winInstead(run, seat);
  }
  if (step.op !== 'draw' || !step.note) return 'next';
  // Some of it waits for an answer (the order of two effects, CR 616.1; a commander's owner, CR 903.9b): what was drawn is known after that.
  if (state.pending) return [{ op: '_drew', seats, since }];
  run.memo.them = drawn.filter((id) => findObject(state, id)?.zone === 'hand');
  return 'next';
}

/** The cards an instruction had these players draw, where the draw had to wait for answers: each really drawn since then that is still in hand. */
export function drew(run: Run, step: StepOf<'_drew'>): Out {
  const { state } = run;
  run.memo.them = eventsSince(state, step.since).flatMap(({ e }) =>
    (e.k === 'zone' && e.cause === 'draw' && e.to === 'hand' && e.new !== null && step.seats.includes(e.seat) && findObject(state, e.new)?.zone === 'hand' ? [e.new] : []));
  return 'next';
}

export function mill(run: Run, step: StepOf<'mill'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Mill the cards (the engine could not work out how many).');
  // CR 701.13a.
  // One instruction, whoever mills (CR 608.2c): "the cards milled this way" are all of them.
  // How many it becomes, in the order that player chose where two or more effects change it (CR 616.1; picks in memo.scr), before anything is milled.
  const picks = Array.isArray(memo.scr) ? [...(memo.scr as number[])] : [];
  if (answers?.[0]?.k === 'replacement') picks.push(answers[0].choice);
  const p = { picks, used: 0 };
  const plans = [];
  for (const seat of players(run, step.who, step.whoRef)) {
    const plan = amountPlan(millEffects(state, run.lib, seat), n, p);
    if (plan.ask) {
      memo.scr = picks;
      return askFor(run, orderPrompt(state, { seat, options: plan.ask.map((o) => o + ' (' + n + ' milled)') }));
    }
    plans.push({ seat, plan });
  }
  memo.scr = null;
  for (const { plan } of plans) for (const c of plan.applied) markUsed(state, c);
  memo.them = moveNoted(run, 'milled', plans.flatMap(({ seat, plan }) => topOf(state, seat, plan.n)), 'graveyard', 'mill');
  return 'next';
}

export function shuffle(run: Run, step: StepOf<'shuffle'>): Out {
  const { state, lib } = run;
  for (const seat of players(run, step.who, step.whoRef)) zones.shuffleLibrary(state, lib, seat);
  return 'next';
}

export function impulse(run: Run, step: StepOf<'impulse'>): Out {
  const { state, memo } = run;
  const n = whole(quantity(run, step.n));
  const seat = players(run, step.who)[0];
  if (step.keepsX && n !== null) run.st.bindings.takenX = { n };
  if (n === null || seat === undefined) return MANUAL('Exile the cards from the top of the library; they may be played for the time the card says.');
  // "The top card of each opponent's library": from each of them, all at once (CR 608.2c).
  const poisoned = step.poisoned;
  const from = (step.of ? playersOfRef(run, step.of) : [seat]).filter((s) => poisoned === undefined || playerOf(state, s).poison >= poisoned);
  if (from.length === 0) return 'next';
  // Face down: only whoever may play it gets to look at it (CR 406.3).
  // Face up: "the cards exiled this way", "if you exiled a land card this way" are these (effects/results.ts).
  const taken = (s: Seat): ObjId[] => (step.end === 'bottom' ? zoneList(state, 'library', s).slice(0, n) : topOf(state, s, n));
  const moved = !step.faceDown ? moveNoted(run, 'exiled', from.flatMap(taken), 'exile', 'effect')
    : moveAll(run, from.flatMap(taken), 'exile', 'effect', { faceDown: true, onlyFor: [seat] });
  memo.them = moved;
  setAside(run, moved, moved.length === 1 ? moved : []);
  if (step.linked && run.st.source !== null) noteLinks(state, run.st.source, 'exiled', moved);
  if (step.now) {
    // "Cards you exiled that have fetch counters on them" (castWays.ts poolFits).
    for (const id of moved) { const card = findObject(state, id); if (card) card.exiledBy = run.you; }
    return 'next';
  }
  // "Until you exile another card with ~": what the same permanent let be played before is over now (CR 611.2a), and it remembers the new one (CR 607.2a). An empty library had no other card.
  if (step.untilNext && moved.length > 0) {
    state.ruleEffects = state.ruleEffects.filter((e) => !(e.cast?.untilNext && e.cast.source !== undefined && e.cast.source === run.st.source));
    if (run.st.source !== null) noteLinks(state, run.st.source, 'exiled', moved);
  }
  // What the permission says beyond "play them", and whose ability gave it ("a spell cast this way"): castWays.ts.
  // "Until your next end step": this turn's while it is still to come (later.ts, CR 611.2a).
  // "For as long as you control ~": over already when ~ has gone, and then nothing may be played (CR 611.2b).
  const lasts = tiedDur(step.dur);
  if (!lasts || !sourceOver(run, step.dur)) grantCast(state, moved, seat, step.dur === 'untilYourNextEndStep' || step.dur === 'untilYourNextUpkeep' ? laterDuration(state, seat, step.dur) : durationOf(run, step.dur), { ...narrow(step), ...(step.nextTurn ? { laterTurn: true as const, ownTurn: true as const } : {}), ...(step.payLife ? { payLife: true as const } : {}), ...(step.attackTurns ? { attackTurns: step.attackTurns } : {}), ...(step.free ? { free: true as const } : {}), ...(step.anyMana ? { anyMana: true as const } : {}), ...(step.anyMana === 'color' ? { anyColor: true as const } : {}), ...(step.commanderTurns ? { commanderTurns: true as const } : {}), ...(step.untilNext ? { untilNext: true as const, ...(run.st.source !== null ? { source: run.st.source } : {}) } : {}), ...(step.castOnly ? { spellsOnly: true as const } : {}), ...(step.less ? { less: step.less } : {}), ...(run.self !== null ? { source: run.self } : {}) }, lasts && run.self !== null ? { source: run.self, ...lasts } : undefined);
  memo.them = moved;
  memo.impulsed = true;
  return 'next';
}

// --- discard, scry, surveil ------------------------------------------------------------------

export type CountStep = Extract<StepIR, { op: 'draw' | 'discard' | 'mill' | 'scry' | 'surveil' }>;

/** among: exactly these players discard, whoever the instruction names (discardTogether). */
export function discard(run: Run, step: CountStep, answers: Answer[] | null, among?: readonly Seat[]): Out {
  const { state, memo } = run;
  const same = step.op === 'discard' && step.all ? Number.MAX_SAFE_INTEGER : among && typeof step.n !== 'number' ? 0 : whole(quantity(run, step.n));
  // "Each player discards half the cards in their hand": worked out for each of them, before anybody discards (CR 608.2e).
  const own = new Map(among && typeof step.n !== 'number' && !(step.op === 'discard' && step.all) ? among.map((seat) => [seat, whole(speakingOf(run, seat, () => quantity(run, step.n)))] as const) : []);
  const manyOf = (seat: Seat): number => own.get(seat) ?? same ?? 0;
  if (same === null || [...own.values()].includes(null)) return MANUAL('Discard the cards (the engine could not work out how many).');
  const spared = step.op === 'discard' ? step.unlessControls : undefined;
  // "... unless they control a Plains": judged for each of them as the instruction is carried out (CR 608.2c).
  const seats = (among ?? players(run, step.who, step.whoRef))
    .filter((seat) => spared === undefined || !allChars(state, run.lib, 'battlefield').some((d) => d.controller === seat && matchBody(state, { ...spared, controller: 'any' }, d, seat, run.self, filterEnv(run))));
  // "Discard a black card": only the cards of the hand that fit.
  const only = step.op === 'discard' ? step.filter : undefined;
  const handOf = (seat: Seat): ObjId[] => (step.op === 'discard' && keepsTheirHand(state, run.lib, seat, run.you) ? [] : only === undefined ? [...zoneList(state, 'hand', seat)]
    : allChars(state, run.lib, 'hand').filter((d) => d.owner === seat && matchBody(state, { ...only, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id));
  if (step.op === 'discard') memo.missed = seats.filter((seat) => handOf(seat).length === 0);
  // "That player discards that card": the cards chosen before, if they are still in the hand.
  if (step.op === 'discard' && step.what) {
    const held = new Set(seats.flatMap((seat) => (keepsTheirHand(state, run.lib, seat, run.you) ? [] : zoneList(state, 'hand', seat))));
    memo.them = moveNoted(run, 'discarded', objectsOf(run, step.what).filter((id) => held.has(id)), 'graveyard', 'discard');
    return 'next';
  }
  if (step.op === 'discard' && step.random) {
    // CR 701.9b: at random. The generator picks among the cards that could be discarded; the
    // cards are seen only as they reach the graveyard, like any discard.
    const all: ObjId[] = [];
    for (const seat of seats) {
      const hand = handOf(seat);
      const take = Math.min(manyOf(seat), hand.length);
      if (take === 0) continue;
      emit(state, 'public', { k: 'random', seat, what: 'discard', obj: run.obj.id, n: take });
      for (let k = 0; k < take; k++) all.push(...hand.splice(nextInt(state, hand.length), 1));
    }
    memo.them = moveNoted(run, 'discarded', all, 'graveyard', 'discard');
    return 'next';
  }
  const upTo = step.op === 'discard' && step.upTo === true;
  const least = step.op === 'discard' && step.some ? 1 : 0;
  if (!answers) {
    // CR 701.9a, 101.4a: each player chooses in secret, all at once.
    const prompts: Prompt[] = [];
    const asked: Seat[] = [];
    for (const seat of seats) {
      const hand = handOf(seat);
      const n = manyOf(seat);
      // How many of a hand's cards are of a kind is its player's to know (CR 400.2): asked whatever fits (hidden.ts). What is discarded whole shows itself.
      const secret = only !== undefined && !(step.op === 'discard' && step.all) && holdsSecret(state, seat);
      if (n === 0 || (!secret && ((!upTo && hand.length <= n) || hand.length === 0))) continue;
      asked.push(seat);
      const most = Math.min(n, hand.length);
      prompts.push(makePrompt(state, {
        seat, title: 'choosing what to discard', private: true,
        body: { k: 'chooseObjects', from: hand, min: upTo ? Math.min(least, most) : most, max: most, text: most === 0 ? 'No card in your hand can be discarded this way.' : 'Discard ' + (upTo ? 'up to ' : '') + (most === 1 ? 'a card' : most + ' cards') + '.' },
        default: { k: 'chooseObjects', objs: hand.slice(0, upTo ? least : most) },
      }));
    }
    if (prompts.length > 0) {
      memo.scr = asked;
      return askFor(run, prompts, 'parallel');
    }
  }
  const asked = Array.isArray(memo.scr) ? (memo.scr as Seat[]) : [];
  const all: ObjId[] = [];
  for (const seat of seats) {
    const hand = handOf(seat);
    const n = manyOf(seat);
    const k = asked.indexOf(seat);
    let chosen = k >= 0 ? chosenOf(answers, k).filter((id) => hand.includes(id)) : [];
    chosen = [...new Set(chosen)];
    // A hand no larger than the number, or an answer the board outgrew: from the top of the list.
    if (least > chosen.length) chosen = hand.slice(0, 1);
    if (!upTo && chosen.length < Math.min(n, hand.length)) chosen = [...chosen, ...hand.filter((id) => !chosen.includes(id))].slice(0, Math.min(n, hand.length));
    all.push(...chosen.slice(0, n));
  }
  const gone = moveNoted(run, 'discarded', all, 'graveyard', 'discard');
  if (!(step.op === 'discard' && step.keepIt)) memo.them = gone;
  return 'next';
}

/** A discard several players make at the same time as it stands: a number of cards of each one's own hand, also one worked out for each of them, or all of it. */
export const discardedTogether = (s: StepIR | undefined): s is CountStep =>
  s?.op === 'discard' && s.who === 'thatPlayer' && !s.whoRef && (typeof s.n !== 'object' || wholeHand(s) || !/"result"|"t":"|"bound"/.test(JSON.stringify(s.n))) && !s.random && !s.unlessControls && !/"thatPlayer"/.test(JSON.stringify(s.filter ?? null));

/**
 * "Each player may discard a card" (CR 101.4, 101.4a): those who do choose in private, all at once, so
 * that nobody sees what another gives up first; then all the cards are discarded together. Who really
 * discarded one is kept for "each player who discarded a card this way" (memo.doers).
 */
export function discardTogether(run: Run, step: StepOf<'_discardTogether'>, answers: Answer[] | null): Out {
  const out = discard(run, wholeHand(step.step) ? { ...step.step, all: true as const } : step.step, answers, step.seats.filter((seat) => isPlaying(run.state, seat)));
  if (out !== 'next') return out;
  // Who discarded their hand did so also when it held no card (CR 118.5).
  if (wholeHand(step.step)) { if (!run.memo.retold) run.memo.doers = step.seats.filter((seat) => isPlaying(run.state, seat)); return 'next'; }
  const log = resultLog(run);
  const gone = log.objs.filter((o) => o.of === 'discarded' && o.at === log.ran.discarded).map((o) => o.lki.owner);
  if (!run.memo.retold) run.memo.doers = step.seats.filter((seat) => gone.includes(seat));
  return 'next';
}

/** "You and defending player each discard a card or sacrifice a permanent" (CR 101.4, 701.9a, 701.21a): each chooses one of either, then all of it is done at once. */
export function discardOrSacrifice(run: Run, step: StepOf<'discardOrSacrifice'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const told = players(run, step.who);
  const seats = apnapOrder(state).filter((s) => told.includes(s) || (step.andYou === true && s === run.you));
  const own = (seat: Seat): ObjId[] => [...(keepsTheirHand(state, lib, seat, run.you) ? [] : zoneList(state, 'hand', seat)), ...allChars(state, lib, 'battlefield').filter((d) => d.controller === seat && !cantBeMadeToSacrifice(state, lib, d.id)).map((d) => d.id)];
  if (!answers) {
    const asked = seats.filter((s) => own(s).length > 1);
    if (asked.length > 0) {
      memo.scr = asked;
      return askFor(run, asked.map((seat) => makePrompt(state, {
        seat, title: 'choosing what to discard or sacrifice', private: true,
        body: { k: 'chooseObjects', from: own(seat), min: 1, max: 1, text: 'Discard a card or sacrifice a permanent.' },
        default: { k: 'chooseObjects', objs: own(seat).slice(0, 1) },
      })));
    }
  }
  const asked = Array.isArray(memo.scr) ? (memo.scr as Seat[]) : [];
  const all = seats.flatMap((seat) => {
    const from = own(seat);
    const k = asked.indexOf(seat);
    const said = k < 0 ? undefined : chosenOf(answers, k).find((id) => from.includes(id));
    return (said ?? from[0]) === undefined ? [] : [(said ?? from[0]) as ObjId];
  });
  const held = (id: ObjId): boolean => findObject(state, id)?.zone === 'hand';
  memo.them = moveGivenUp(run, all.filter(held), all.filter((id) => !held(id)));
  return 'next';
}

export function scry(run: Run, step: CountStep, answers: Answer[] | null): Out {
  const said = whole(quantity(run, step.n));
  if (said === null) return MANUAL('Look at the cards (the engine could not work out how many).');
  return scryEach(run, step.op === 'surveil', said, players(run, step.who, step.whoRef), answers);
}

/** The players after one whose scry became something that had a question of its own (CR 101.4). */
export const scryRest = (run: Run, step: StepOf<'_scryRest'>, answers: Answer[] | null): Out =>
  scryEach(run, false, step.n, step.seats.filter((seat) => isPlaying(run.state, seat)), answers);

function scryEach(run: Run, surveil: boolean, said: number, seats: readonly Seat[], answers: Answer[] | null): Out {
  const { state, memo } = run;
  // One player at a time (CR 101.4): how many have finished, and what the one now asked said about the effects on their scry.
  // said: to which of the effects on a surveil they said yes or no, by the effect; asking: the one a question is open about.
  const at = (memo.scr ?? { done: 0, picks: [] }) as { done: number; picks: number[]; said?: Record<string, boolean>; asking?: string };
  let { done } = at;
  let picks = [...at.picks];
  if (answers?.[0]?.k === 'replacement') { picks.push(answers[0].choice); answers = null; }
  // (Whatever a fix made of the board meanwhile, the answer is about the effect that was asked about.)
  let yes: Record<string, boolean> = { ...at.said };
  if (at.asking !== undefined && answers?.[0]?.k === 'yesNo') { yes[at.asking] = answers[0].yes; answers = null; }
  for (;;) {
    const seat = seats[done];
    if (seat === undefined) return 'next';
    memo.scr = { done, picks, said: yes };
    let n = said;
    // A scry of nothing is none to replace (CR 701.22c).
    if (said > 0 && surveil) {
      // "You may look at an additional two cards": asked where something counts them; else whoever looks at more can leave it all as it was.
      const more = surveilsMore(state, run.lib, seat);
      const counted = more.length > 0 && looksAreCounted(state, run.lib);
      const next = counted ? more.find((m) => !Object.hasOwn(yes, m.key)) : undefined;
      if (next) {
        memo.scr = { done, picks, said: yes, asking: next.key };
        return askFor(run, makePrompt(state, {
          seat, for: run.obj.id, title: 'surveilling', body: { k: 'yesNo', text: next.name + ': look at ' + next.by + ' more card' + (next.by === 1 ? '' : 's') + ' as you surveil?' }, default: { k: 'yesNo', yes: true },
        }));
      }
      n += more.reduce((sum, m) => sum + (yes[m.key] ?? !counted ? m.by : 0), 0);
    }
    else if (said > 0) {
      const becomes = scryBecomes(run, seat, said, picks);
      if (becomes === 'asked') return 'asked';
      if (becomes === null) {
        // What took its place has a question open (an effect on that draw): the players after this one wait for it.
        if (state.pending) return [{ op: '_scryRest', seats: seats.slice(done + 1), n: said }];
        answers = null; done += 1; picks = []; yes = {}; continue;
      }
      n = becomes;
    }
    const top = topOf(state, seat, n);
    if (top.length > 0) {
      if (!answers) {
        // CR 701.22a, 701.25a: look at them, then choose which leave the top.
        showTo(state, top, [seat]);
        const where = !surveil ? 'on the bottom of your library' : 'into your graveyard';
        return askFor(run, makePrompt(state, {
          seat, title: !surveil ? 'scrying' : 'surveilling', private: true,
          body: { k: 'chooseObjects', from: top, min: 0, max: top.length, text: 'Choose the cards to put ' + where + '; the rest stay on top in the same order.' },
          default: { k: 'chooseObjects', objs: [] },
        }));
      }
      const chosen = [...new Set(chosenOf(answers, 0))].filter((id) => top.includes(id));
      answers = null;
      if (!surveil) moveAll(run, chosen, 'library', 'effect', { pos: 'bottom' });
      else for (const id of moveNoted(run, 'milled', chosen, 'graveyard', 'effect')) if (findObject(state, id)?.zone === 'graveyard') (turnLog(state).cameBy ??= {})[id] = 'surveil';
    }
    // CR 701.22c: a scry or surveil of nothing is no event.
    if (n > 0) emit(state, 'public', { k: 'scried', seat, ...(surveil ? { surveil: true as const } : {}), n: top.length });
    done += 1;
    picks = [];
    yes = {};
  }
}

// --- search, dig -----------------------------------------------------------------------------

/** Where a search looks (StepIR search zones); the library alone when the text names no zone. */
type SearchZone = 'library' | 'hand' | 'graveyard';

/** What becomes of the cards found, for the question which (CR 701.23a, 608.2d); nothing where the searcher is asked that next. */
function foundFor(s: Extract<StepIR, { op: 'search' }>): string {
  if (s.split || s.mayEnter) return '';
  return s.to === 'hand' ? ' to put into your hand' : s.to === 'battlefield' ? ' to put onto the battlefield' : s.to === 'graveyard' ? ' to put into your graveyard' : s.to === 'exile' ? ' to exile' : s.to === 'library' && s.n !== 1 ? ' to put on top of your library, the first one you choose on top' : '';
}

/**
 * How many must be found: as many as said, or as there are, of cards of no stated quality ("search your
 * library for three cards", CR 701.23d); none where a quality is stated, which nobody else can check (CR 701.23b).
 */
function mustFind(s: Extract<StepIR, { op: 'search' }>, max: number): number {
  return Object.keys(s.filter).length === 0 && !s.upTo && !s.anyNumber && !s.oneOf && !s.sameName && !s.namesOf && !s.notSelfName && !s.differentNames && !s.shareLandType ? max : 0;
}

export function search(run: Run, step: Extract<StepIR, { op: 'search' }>, answers: Answer[] | null): Out {
  // The search asks once for each of those creatures, not once for each player.
  const seats = step.who === 'controllerOfEach' ? controllersOfEach(run) : players(run, step.who, step.whoRef);
  // Read before the first search: what is found takes the place of what "each" spoke of.
  if (seats.length <= 1 && !step.shuffle) return searchBy(run, step, seats[0], answers);
  // "Each player searches their library": one after another in turn order (CR 101.4), what was found by all of them kept as "them".
  const kept = typeof run.memo.scr === 'object' && run.memo.scr !== null && !Array.isArray(run.memo.scr) ? (run.memo.scr as { at?: number; all?: ObjId[]; seats?: Seat[] }) : {};
  const turns = kept.seats ?? seats;
  let at = kept.at ?? 0;
  const all = kept.all ?? [];
  for (; at < turns.length; at++) {
    const out = searchBy(run, step, turns[at], answers);
    Object.assign(run.memo.scr as object, { at, all, seats: turns });
    if (out !== 'next') return out;
    all.push(...run.memo.them);
    run.memo.scr = { at: at + 1, all, seats: turns };
    answers = null;
  }
  run.memo.them = all;
  return 'next';
}

function searchBy(run: Run, step: Extract<StepIR, { op: 'search' }>, seat: Seat | undefined, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const n = step.anyNumber ? Number.MAX_SAFE_INTEGER : whole(quantity(run, step.n));
  if (seat === undefined) return 'next';
  if (n === null) return MANUAL('Search the library (the engine could not work out for how many cards).');
  const where: SearchZone[] = step.zones ?? ['library'];
  const other = where.filter((z) => z !== 'library');
  // The parts of this instruction, in memo.scr: whether the library is searched ("and/or": the
  // player says), then what was found, then where the cards found go when they go to two places.
  const scr: { lib?: boolean; found?: ObjId[]; placed?: ObjId[][]; field?: boolean; name?: string } = typeof memo.scr === 'object' && memo.scr !== null && !Array.isArray(memo.scr) ? (memo.scr as typeof scr) : {};
  memo.scr = scr;
  // CR 701.23h: "Search your library for A. Search your library for B, then shuffle" is one search of it, with one shuffle at its end.
  const next = memo.q[1];
  const goesOn = next?.op === 'search' && !step.shuffle && step.who === 'you' && next.who === 'you' && (next.zones ?? ['library']).includes('library');
  const begun = memo.searching === true;
  const shuffles = (): void => {
    memo.searching = goesOn;
    // (Of cards that stay where they are, the instructions after it say when to shuffle, found or not: StepIR search hold.)
    if (goesOn || step.hold) return;
    zones.shuffleLibrary(state, lib, seat);
    dropShuffle(run, seat);
  };
  /** The library was searched, or an earlier part of this same search did. */
  const searchedIt = (): boolean => scr.lib === true || begun;
  // CR 701.23, 101.2: a player who can't search libraries finds nothing there; the shuffle still happens.
  const forbidden = where.includes('library') && searchForbidden(state, lib, seat, run.you);
  if (forbidden && scr.lib === undefined) {
    emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + " can't search libraries: a rule in force stops it." });
    if (other.length === 0) {
      shuffles();
      memo.them = [];
      return 'next';
    }
    scr.lib = false;
  }
  if (scr.lib === undefined) {
    if (!where.includes('library')) scr.lib = false;
    else if (other.length === 0 || step.exileRest) scr.lib = true;
    else if (answers && scr.found === undefined) {
      const a = answers[0];
      scr.lib = a?.k === 'yesNo' && a.yes;
      answers = null;
    } else {
      // "your hand, graveyard, and/or library": searching the library is the player's choice, and it is shuffled only then.
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'deciding whether to search their library',
        body: { k: 'yesNo', text: 'Search your library as well? If you do, it is shuffled afterwards.' }, default: { k: 'yesNo', yes: true },
      }));
    }
  }
  const searched: SearchZone[] = [...other, ...(scr.lib ? ['library' as const] : [])];
  // "cards named ~": the name the source has, or last had (CR 201.2, 608.2h).
  const ownName = step.filter.name === '~' ? sourceDerived(run)?.name : undefined;
  if (step.filter.name === '~' && ownName === undefined) return MANUAL('Search for the cards with the same name as this one (the engine no longer knows that name).');
  const wanted = ownName === undefined ? step.filter : { ...step.filter, name: ownName };
  // "not named ~": no card with the name the source has, or last had (CR 201.2, 608.2h).
  const barred = typeof step.notSelfName === 'string' ? step.notSelfName.toLowerCase() : step.notSelfName ? sourceDerived(run)?.name.toLowerCase() : undefined;
  if (step.notSelfName && barred === undefined) return MANUAL('Search for the cards with another name than this one (the engine no longer knows that name).');
  // "With the same name as that card" (CR 201.2, 608.2h): a thing with no name shares none.
  const called = step.sameName === undefined ? undefined : (typeof scr.name === 'string' ? scr.name : (scr.name = derivedOf(run, step.sameName)?.name.toLowerCase() ?? ''));
  const limits = step.namesOf === undefined ? undefined : namesIn(run, step.namesOf);
  const seen = scr.lib ? new Set(searchedCards(state, lib, seat, seat)) : null;
  const fits = (): ObjId[] => searched.flatMap((zone) => allChars(state, lib, zone)
    .filter((d) => d.owner === seat && (zone !== 'library' || seen === null || seen.has(d.id)) && d.name.toLowerCase() !== barred && (called === undefined || sharesName(d.name, called)) && (limits === undefined || isNamed(limits, d.name)) && matchBody(state, { ...wanted, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id));
  /**
   * "that each have different names" (CR 201.2a): one card of each name. It counts how many can be
   * found; an answer with two cards of one name never gets here, answers.ts refuses it and the
   * question stays.
   */
  const oneOfEach = (ids: ObjId[]): ObjId[] => {
    const kinds = step.oneOf;
    if (kinds) {
      // "A Forest card and a Plains card": each card kept stands for a different one of them.
      return oneForEach(run, ids, kinds, seat);
    }
    if (step.shareLandType) return withSharedType(state, lib, ids);
    if (limits && step.namesOf?.each) return withinNames(ids, limits, (id) => chars(state, lib, id).name);
    if (!step.differentNames) return ids;
    const seen = new Set<string>();
    return ids.filter((id) => { const name = chars(state, lib, id).name.toLowerCase(); if (seen.has(name)) return false; seen.add(name); return true; });
  };
  if (scr.found === undefined) {
    if (!answers) {
      const library = scr.lib ? searchedCards(state, lib, seat, seat) : [];
      if (scr.lib && !begun) noteSearch(state, seat);
      if (scr.lib && library.length === 0 && other.length === 0) {
        // Nothing was found: "it" after this is no card, not what was spoken of before the search.
        memo.them = [];
        shuffles();
        return 'next';
      }
      // CR 701.23a-b: the searcher looks at every card; finding one is optional when the cards
      // are described by a quality nobody else can check.
      showTo(state, library, [seat]);
      const from = fits();
      const max = Math.min(n, oneOfEach(from).length);
      const must = mustFind(step, max);
      return askFor(run, makePrompt(state, {
        seat, title: scr.lib ? 'searching their library' : 'searching', private: true,
        body: { k: 'chooseObjects', from, min: must, max, ...(step.atMost ? { atMost: { ...step.atMost, values: statsOf(run, from, step.atMost.stat) } } : {}), ...(limits && step.namesOf?.each ? { perName: limits } : {}), text: 'Choose ' + (step.anyNumber ? 'any number' : must > 0 ? String(must) : 'up to ' + n) + ' of these' + (other.length === 0 ? ' from your library' : '') + foundFor(step) + (step.atMost ? ' with total ' + (step.atMost.stat === 'manaValue' ? 'mana value' : step.atMost.stat) + ' ' + step.atMost.n + ' or less' : '') + (step.differentNames ? ', each with a different name.' : step.shareLandType ? ' that share a land type.' : '.'), ...(step.differentNames ? { differentNames: true as const } : {}), ...(step.shareLandType ? { shareLandType: true as const } : {}) },
        default: { k: 'chooseObjects', objs: from.slice(0, must) },
      }));
    }
    const from = fits();
    scr.found = oneOfEach([...new Set(chosenOf(answers, 0))].filter((id) => from.includes(id))).slice(0, n);
    answers = null;
  }
  const found = scr.found.filter((id) => findObject(state, id) !== undefined);
  if (step.hold) {
    showTo(state, found, 'all');
    memo.them = found;
    return 'next';
  }
  // "put one of them into your hand and the other onto the battlefield": the searcher says which, place by place.
  const split = step.split ?? [];
  scr.placed ??= [];
  while (scr.placed.length < split.length) {
    const part = split[scr.placed.length] as NonNullable<typeof step.split>[number];
    const left = found.filter((id) => !(scr.placed as ObjId[][]).flat().includes(id));
    if (left.length <= part.n) scr.placed.push(left);
    else if (answers) {
      let chosen = [...new Set(chosenOf(answers, 0))].filter((id) => left.includes(id)).slice(0, part.n);
      if (chosen.length < part.n) chosen = [...chosen, ...left.filter((id) => !chosen.includes(id))].slice(0, part.n);
      scr.placed.push(chosen);
      answers = null;
    } else {
      const place = part.to === 'hand' ? 'into your hand' : part.to === 'graveyard' ? 'into your graveyard' : 'onto the battlefield' + (part.tapped ? ' tapped' : '');
      return askFor(run, makePrompt(state, {
        seat, title: 'choosing where the cards found go', private: true,
        body: { k: 'chooseObjects', from: left, min: part.n, max: part.n, text: 'Choose ' + (part.n === 1 ? 'the card' : 'the ' + part.n + ' cards') + ' to put ' + place + '.' },
        default: { k: 'chooseObjects', objs: left.slice(0, part.n) },
      }));
    }
  }
  const placed = scr.placed;
  const rest = found.filter((id) => !placed.flat().includes(id));
  const host = step.attachTo ? objectsOf(run, step.attachTo)[0] : undefined;
  // With nothing left to attach it to, it stays where it is (CR 303.4g).
  if (step.attachTo && host === undefined) { if (searchedIt()) shuffles(); memo.them = []; return 'next'; }
  const under = step.underRef === undefined ? seat : players(run, 'targetPlayer', step.underRef)[0];
  const arrive = (to: ZoneName, tapped: boolean | undefined): Partial<MoveRequest> => (to === 'battlefield' ? { tapped: tapped === true, controller: under ?? seat, ...(step.counters ? { counters: { ...step.counters } } : {}), ...(host !== undefined ? { attachTo: { obj: host } } : {}) } : {});
  if (step.to === 'library') {
    // "Search, then shuffle and put that card on top" (CR 701.23, 701.24): the card goes back
    // after the shuffle. A shuffle gives every card a new id, so the card is followed by its key.
    if (step.exileRest) {
      // (Nothing is left to shuffle: what was not found is exiled, all at once.)
      moveAll(run, [...other, 'library' as const].flatMap((zone) => state.zones[zone][seat] ?? []).filter((id) => !rest.includes(id)), 'exile', 'effect');
      memo.them = tuck(run, rest, 'top');
      showTo(state, memo.them, [seat]);
      return 'next';
    }
    const keys = rest.map((id) => getObject(state, id).card).filter((k): k is NonNullable<typeof k> => k !== null);
    if (searchedIt()) shuffles();
    const now = keys.map((k) => state.cards[k]?.obj).filter((id): id is ObjId => typeof id === 'string' && findObject(state, id) !== undefined);
    const top = step.at !== undefined ? moveAll(run, now, 'library', 'effect', { pos: step.at }) : tuck(run, now, 'top');
    // The searcher knows what they put there; with "reveal it", so does everyone (CR 701.20a).
    showTo(state, step.reveal ? [...top].sort() : top, step.reveal ? 'all' : [seat]);
    memo.them = top;
    return 'next';
  }
  // "If an opponent controls more lands than you, you may put that card onto the battlefield tapped": asked with the card in front of everyone.
  if (step.mayEnter && scr.field === undefined) {
    if (answers) scr.field = answers[0]?.k === 'yesNo' && answers[0].yes;
    else if (rest.length === 0) scr.field = false;
    else if (step.mayEnter.cond !== undefined && holdsNow({ ...run, memo: { ...memo, them: rest } }, step.mayEnter.cond) !== true) scr.field = false;
    else if (step.mayEnter.must) scr.field = true;
    else {
      if (step.reveal) showTo(state, rest, 'all');
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'deciding where the card found goes',
        body: { k: 'yesNo', text: 'Put the card you found onto the battlefield' + (step.mayEnter.tapped ? ' tapped' : '') + '? If not, it goes to your hand.' }, default: { k: 'yesNo', yes: true },
      }));
    }
  }
  const onto = scr.field === true;
  const moved: ObjId[] = [];
  const able = (ids: ObjId[], to: ZoneName): ObjId[] => (to === 'battlefield' ? ableToEnter(run, ids, under ?? seat) : ids);
  split.forEach((part, i) => moved.push(...moveAll(run, able(placed[i] ?? [], part.to), part.to, 'effect', arrive(part.to, part.tapped))));
  moved.push(...moveAll(run, able(rest, onto ? 'battlefield' : step.to), onto ? 'battlefield' : step.to, 'effect', step.faceDown ? { faceDown: true, onlyFor: [seat] } : arrive(onto ? 'battlefield' : step.to, onto ? step.mayEnter?.tapped : step.tapped)));
  // CR 701.20a: shown to everyone when the effect says so (a card put onto the battlefield or into a graveyard already is).
  if (step.reveal) showTo(state, moved.filter((id) => { const z = findObject(state, id)?.zone; return z === 'hand' || z === 'library'; }), 'all');
  // CR 701.23: every search of a library ends with its shuffle; a "then shuffle" that follows is this one.
  if (searchedIt()) shuffles();
  memo.them = moved.filter((id) => findObject(state, id) !== undefined);
  exiledWithSource(run, step, memo.them);
  // "Put the exiled card into your hand if it wasn't cast this way" (effects/aside.ts putRest).
  if (step.faceDown) memo.hits = memo.them;
  return thenEnchant(run, moved);
}

/** A search several players make at the same time as it stands; one with more to decide on the way (where, which goes where) is not. */
export const searchedTogether = (s: StepIR | undefined): s is Extract<StepIR, { op: 'search' }> =>
  s?.op === 'search' && s.who === 'thatPlayer' && !s.zones && !s.hold && !s.split && !s.mayEnter && !s.oneOf && !s.shareLandType && !s.differentNames && !s.notSelfName && s.filter.name !== '~'
    && s.to !== 'library' && !/"thatPlayer"/.test(JSON.stringify([s.n, s.filter]));

/**
 * "Each player searches their library for a basic land card, puts it onto the battlefield tapped, then
 * shuffles" (CR 101.4, 101.4a, 701.23a): everybody looks and chooses at the same time and in private, so
 * that nobody knows what an earlier player found; then all the cards found move at once, and the
 * libraries are shuffled in turn order.
 */
export function searchTogether(run: Run, step: StepOf<'_searchTogether'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const s = step.step;
  const n = s.anyNumber ? Number.MAX_SAFE_INTEGER : whole(quantity(run, s.n));
  if (n === null) return MANUAL('Each of those players searches their library (the engine could not work out for how many cards).');
  const seats = step.seats.filter((seat) => isPlaying(state, seat));
  const seen = new Map(seats.map((seat) => [seat, new Set(searchedCards(state, lib, seat, seat))]));
  const fits = (seat: Seat): ObjId[] => allChars(state, lib, 'library')
    .filter((d) => d.owner === seat && seen.get(seat)?.has(d.id) === true && matchBody(state, { ...s.filter, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id);
  if (!answers) {
    if (!memo.retold) memo.doers = [...seats];
    // CR 701.23, 101.2: who can't search finds nothing; the shuffle still happens.
    const asked = seats.filter((seat) => !searchForbidden(state, lib, seat, run.you) && zoneList(state, 'library', seat).length > 0);
    for (const seat of seats) if (searchForbidden(state, lib, seat, run.you)) emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + " can't search libraries: a rule in force stops it." });
    memo.scr = asked;
    if (asked.length > 0) {
      return askFor(run, asked.map((seat) => {
        noteSearch(state, seat);
        showTo(state, searchedCards(state, lib, seat, seat), [seat]);
        const from = fits(seat);
        const must = mustFind(s, Math.min(n, from.length));
        return makePrompt(state, {
          seat, for: run.obj.id, title: 'searching their library', private: true,
          body: { k: 'chooseObjects', from, min: must, max: Math.min(n, from.length), text: 'Choose ' + (s.anyNumber ? 'any number' : must > 0 ? String(must) : 'up to ' + n) + ' of these from your library' + foundFor(s) + '.' },
          default: { k: 'chooseObjects', objs: from.slice(0, must) },
        });
      }), 'parallel');
    }
  }
  const asked = Array.isArray(memo.scr) ? (memo.scr as Seat[]) : [];
  const requests = asked.flatMap((seat, k) => {
    const from = fits(seat);
    const found = [...new Set(chosenOf(answers, k))].filter((id) => from.includes(id)).slice(0, n);
    return (s.to === 'battlefield' ? ableToEnter(run, found, seat) : found)
      .map((id) => makeMoveRequest(id, s.to, 'effect', s.to === 'battlefield' ? { tapped: s.tapped === true, controller: seat } : {}));
  });
  const moved = requests.length === 0 ? [] : zones.moveObjects(state, lib, requests).flatMap((r) => (r.k === 'moved' && r.obj !== null ? [r.obj, ...(r.also ?? [])] : []));
  if (s.reveal) showTo(state, moved.filter((id) => findObject(state, id)?.zone === 'hand'), 'all');
  for (const seat of seats) zones.shuffleLibrary(state, lib, seat);
  memo.them = moved.filter((id) => findObject(state, id) !== undefined);
  return thenEnchant(run, moved);
}

/**
 * Drops a "shuffle" that directly follows a search: the search has already shuffled the library of
 * the player who searched (seat). A shuffle that is other players' too ("then each player
 * shuffles") stays for them (CR 701.24).
 */
export function dropShuffle(run: Run, seat: Seat): void {
  const next = run.memo.q[1];
  // "Search ... If you do, ~ becomes a copy of that card until end of turn. Then shuffle.": that shuffle too.
  const shuffle = (op: string | undefined): boolean => op === 'shuffle' || op === '_shuffleLibraries';
  const at = shuffle(next?.op) ? 1 : next?.op === 'becomeCopy' && shuffle(run.memo.q[2]?.op) ? 2 : -1;
  const step = run.memo.q[at];
  if (!step || (step.op !== 'shuffle' && step.op !== '_shuffleLibraries')) return;
  const all = step.op === 'shuffle' ? players(run, step.who) : step.seats;
  if (!all.includes(seat)) return;
  const others = all.filter((s) => s !== seat);
  if (others.length === 0) run.memo.q.splice(at, 1);
  else run.memo.q.splice(at, 1, { op: '_shuffleLibraries', seats: others });
}

/** Those of these cards, in their order, that can be taken when each stands for a different one of the kinds. */
function oneForEach(run: Run, ids: readonly ObjId[], kinds: readonly ObjectFilter[], seat: Seat): ObjId[] {
  const held = new Map<number, ObjId>();
  const place = (id: ObjId, seen: Set<number>): boolean => kinds.some((f, i) => {
    if (seen.has(i) || !matchBody(run.state, { ...f, controller: 'any' }, chars(run.state, run.lib, id), seat, run.self, filterEnv(run))) return false;
    seen.add(i);
    const other = held.get(i);
    if (other !== undefined && !place(other, seen)) return false;
    held.set(i, id);
    return true;
  });
  return ids.filter((id) => place(id, new Set()));
}

export function dig(run: Run, step: Extract<StepIR, { op: 'dig' }>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seat = players(run, step.who)[0];
  const n = whole(quantity(run, step.n));
  const take = whole(quantity(run, step.take));
  const owner = step.of ? playersOfRef(run, step.of)[0] : seat;
  if (seat === undefined || owner === undefined) return 'next';
  if (n === null || take === null) return MANUAL('Look at the top cards of the library and do what the card says with them.');
  const top = topOf(state, owner, n);
  const your = step.of ? 'that' : 'your', their = step.of ? "that player's" : 'your';
  if (top.length === 0) {
    if (step.to === 'hand') began(run, 'returned');
    if (step.to === 'exile') began(run, 'exiled');
    // Nothing is looked at, so nothing is taken: what follows speaks of no card, and all of "for each card fewer" is short.
    memo.them = [];
    return step.shortProliferates && take > 0 ? Array.from({ length: take }, () => ({ op: 'proliferate' as const })) : 'next';
  }
  const fitting = (): ObjId[] => (step.filter
    ? allChars(state, lib, 'library').filter((d) => top.includes(d.id) && matchBody(state, { ...step.filter, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id)
    : top);
  const fits = (): ObjId[] => (step.to === 'battlefield' ? ableToEnter(run, fitting(), seat) : fitting());
  if (!answers) {
    showTo(state, top, step.reveal ? 'all' : [seat]);
    const from = fits();
    const max = Math.min(take, step.oneOf ? oneForEach(run, from, step.oneOf, seat).length : from.length);
    // Without a quality to check, the cards must be taken (CR 608.2d); with one, taking is up to the player.
    const min = step.filter && !step.must ? 0 : max;
    if (step.all) return digRest(run, step, seat, top, from);
    // Asked even when nothing can be taken: the player is looking at the cards (CR 701.16a).
    const where = step.to === 'hand' ? 'into your hand' : step.to === 'library' ? 'on top of ' + your + ' library' : step.to === 'graveyard' ? 'into ' + their + ' graveyard' : step.to === 'exile' ? 'into exile' + (step.faceDown ? ' face down' : '') : 'onto the battlefield' + (step.tapped ? ' tapped' : '');
    const others = top.length <= min ? '' : step.rest === 'hand' ? ' The rest go into your hand.' : step.rest === 'exile' ? ' The rest are exiled.' : step.rest === 'graveyard' ? ' The rest go into ' + their + ' graveyard.' : step.rest === 'bottom' ? ' The rest go on the bottom of ' + your + ' library' + (step.random ? ' in a random order.' : '.') : '';
    return askFor(run, makePrompt(state, {
      seat, title: step.of ? 'looking at the top of a library' : 'looking at the top of their library', private: !step.reveal,
      body: { k: 'chooseObjects', from, min, max, ...(step.whole && max > 1 ? { allOrNone: true as const } : {}), text: stays(step) ? (max === 0 ? 'This card cannot be revealed.' : 'You may reveal this card.') : max === 0 ? 'None of these cards can be put ' + where + '.' : 'Choose ' + (min === max ? max : step.whole ? max + ', or none,' : 'up to ' + max) + ' to put ' + where + (step.oneOf ? ': at most ' + eachKindText(step.oneOf) : '') + (step.to === 'library' && max > 1 ? ', the first one you choose on top' : '') + '.' + others },
      default: { k: 'chooseObjects', objs: from.slice(0, min) },
    }));
  }
  // The answer about the order of the rest: what was taken was settled by the one before it.
  const taken = memo.scr as { taken?: ObjId[] } | null | undefined;
  if (taken && typeof taken === 'object' && Array.isArray(taken.taken)) {
    memo.scr = null;
    const rest = top.filter((id) => !taken.taken?.includes(id));
    const said = [...new Set(chosenOf(answers, 0))].filter((id) => rest.includes(id));
    return finishDig(run, step, seat, [...taken.taken, ...said, ...rest.filter((id) => !said.includes(id))], taken.taken);
  }
  const from = fits();
  let chosen = [...new Set(chosenOf(answers, 0))].filter((id) => from.includes(id)).slice(0, take);
  if (step.oneOf) chosen = oneForEach(run, chosen, step.oneOf, seat);
  if (step.whole && chosen.length < Math.min(take, from.length)) chosen = [];
  if ((!step.filter || step.must) && chosen.length < Math.min(take, from.length)) chosen = [...chosen, ...from.filter((id) => !chosen.includes(id))].slice(0, Math.min(take, from.length));
  return digRest(run, step, seat, top, chosen);
}

/** Asks in which order the cards not taken go on the bottom, or back on top, where the card leaves it to the player (CR 401.4). */
function digRest(run: Run, step: Extract<StepIR, { op: 'dig' }>, seat: Seat, top: readonly ObjId[], chosen: ObjId[]): Out {
  const rest = top.filter((id) => !chosen.includes(id));
  if (rest.length < 2 || !(step.rest === 'bottom' ? !step.random : step.rest === 'top' && step.order)) return finishDig(run, step, seat, top, chosen);
  run.memo.scr = { taken: chosen };
  return askFor(run, makePrompt(run.state, {
    seat, title: step.rest === 'top' ? 'putting cards back on top of a library' : step.of ? 'putting cards on the bottom of a library' : 'putting cards on the bottom of their library', private: step.rest === 'bottom' || !step.reveal,
    body: { k: 'chooseObjects', from: rest, min: 0, max: rest.length, text: step.rest === 'top' ? OVER_IN_ORDER : UNDER_IN_ORDER },
    default: { k: 'chooseObjects', objs: [] },
  }));
}

/** "Look at the top card of your library. If it's an Elf card, you may reveal it": it stays there. */
const stays = (step: Extract<StepIR, { op: 'dig' }>): boolean => step.to === 'library' && step.rest === 'top';

/** "Exiled with ~" (CR 607.2a): the source remembers what a search or a look at the top of a library exiled. */
function exiledWithSource(run: Run, step: { linked?: true; to: ZoneName }, moved: readonly ObjId[]): void {
  const source = step.linked && step.to === 'exile' ? sourceHere(run) : null;
  if (source !== null) noteLinks(run.state, source, 'exiled', moved);
}

/** The cards taken go where they go, and the rest after them. */
function finishDig(run: Run, step: Extract<StepIR, { op: 'dig' }>, seat: Seat, top: readonly ObjId[], chosen: ObjId[]): Out {
  const { state, memo } = run;
  if (stays(step)) {
    began(run, 'revealed');
    showTo(state, chosen, 'all');
    for (const id of chosen) noteHere(run, 'revealed', id);
    memo.them = chosen;
    return 'next';
  }
  const rest = top.filter((id) => !chosen.includes(id));
  // Put into a hand is what "if you put a card into your hand this way" asks about (CR 608.2c).
  const moved = step.to === 'hand' ? moveNoted(run, 'returned', chosen, 'hand', 'effect') : step.to === 'library' ? tuck(run, chosen, 'top') : step.to === 'exile' ? moveNoted(run, 'exiled', chosen, 'exile', 'effect', step.faceDown ? { faceDown: true, onlyFor: [seat] } : {}) : moveAll(run, chosen, step.to, 'effect', step.to === 'battlefield' ? { controller: seat, ...(step.tapped ? { tapped: true } : {}), ...(step.counters ? { counters: { ...step.counters } } : {}) } : {});
  exiledWithSource(run, step, moved);
  const foe = step.attacking === 'thatPlayer' ? players(run, 'thatPlayer')[0] : undefined;
  if (foe !== undefined) enterAttacking(run, moved, { player: foe });
  else if (step.attacking === true) { enterAttacking(run, moved); chooseAttacked(run, moved); }
  // "You may reveal a creature card from among them": only what was taken is shown (CR 701.16a).
  if (step.revealTaken && (step.to === 'hand' || step.to === 'library')) showTo(state, moved, 'all');
  if (step.rest === 'bottom') {
    const under = tuck(run, rest, 'bottom');
    // "in a random order": nobody knows which of them is where, the player who looked included.
    const [owner] = under.map((id) => getObject(state, id).owner);
    if (step.random && owner !== undefined) randomizeBottom(state, owner, under);
  } else if (step.rest === 'top' && step.order && rest.length > 1) {
    // The first chosen on top; each is a new object, so the look ends here (CR 400.7, 401.4).
    tuck(run, rest, 'top');
  } else if (step.rest === 'graveyard') moveNoted(run, 'milled', rest, 'graveyard', 'effect');   // "each card put into your graveyard this way" (results.ts)
  else if (step.rest === 'hand' || step.rest === 'exile') moveAll(run, rest, step.rest, 'effect');
  memo.them = moved;
  const short = step.shortProliferates ? Math.max(0, (whole(quantity(run, step.take)) ?? 0) - moved.length) : 0;
  if (short > 0) return Array.from({ length: short }, () => ({ op: 'proliferate' as const }));
  return thenEnchant(run, moved);
}
