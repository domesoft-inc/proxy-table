// Looking at and revealing cards of a hidden zone without taking any (CR 701.20, 401.2, 402.3):
// the top cards of a library, a hand, and cards revealed from a library until one of a kind turns
// up. This is the hidden-information boundary of the executors: a card is shown only to the seats
// the instruction names (GameObject.revealedTo, which view.ts and the events obey).
//
// How long a card stays shown: a card of a hand until the spell or ability has resolved (CR 701.20a,
// hidden.ts; the log names it). A card of a library revealed to everyone, and a card of your own
// library you looked at, stay known for as long as the card stays where it is, as with scry; when more of the effect follows a reveal, the game waits
// for the player who revealed, so that the cards are seen before anything moves them. Somebody else's cards you looked at in private are shown
// to you until the spell or ability has finished resolving, and the game waits for you to have
// seen them. Cards revealed on their way elsewhere are shown, the game waits for their
// controller to go on, and then they move (CR 400.7: as new objects nobody has seen).
import { tuck } from './tuck.js';
import { emit } from '../events.js';
import { nextInt } from '../rng.js';
import { makePrompt } from '../agenda.js';
import { randomizeBottom } from '../bottom.js';
export { randomizeBottom } from '../bottom.js';
import { allChars } from '../characteristics.js';
import { matchBody } from '../layers.js';
import type { Answer } from '../prompts.js';
import type { GameState, ObjId, Seat } from '../state.js';
import { findObject, getObject, zoneList } from '../state.js';
import { chooseAttacked, enterAttacking } from './attackWhat.js';
import * as zones from '../zones.js';
import type { Memo, Out, Run, StepOf } from './context.js';
import { oneForEach, sharedSoFar, type Shared } from './control.js';
import { ableToEnter, thenEnchant } from './aside.js';
import { asksAbout } from './flow.js';
import { began, moveNoted, noteHere, setAside } from './results.js';
import { filterEnv, MANUAL, askFor, chosenOf, moveAll, players, quantity, showTo, topOf, whole } from './context.js';

/** The question in which order the rest of the cards go under a library (CR 401.4). */
export const UNDER_IN_ORDER = 'These cards go on the bottom of your library. Choose them in the order they go there: the first is the highest, and those you do not choose go under the others as they lie.';

/** The same for cards that go back on top of a library. */
export const OVER_IN_ORDER = 'These cards go back on top of your library. Choose them in the order they go there: the first is the top card, and those you do not choose go under the others as they lie.';

/**
 * Shows cards for the time of this resolution only: as showTo, and the memo keeps who could see
 * each card before, so that endLooks can put that back (CR 701.20a: a revealed card stays revealed
 * only as long as the effect needs it).
 */
export function showForNow(run: Run, ids: readonly ObjId[], to: Seat[] | 'all'): void {
  const { state, memo } = run;
  const looked = (memo.looked ??= []);
  for (const id of ids) {
    if (!looked.some((l) => l.id === id)) looked.push({ id, prev: getObject(state, id).revealedTo === 'all' ? 'all' : [...(getObject(state, id).revealedTo as Seat[])] });
  }
  showTo(state, ids, to);
}

/**
 * Ends every look of a resolution: each card still where it was is seen again only by those who
 * saw it before. A card that moved is a new object (CR 400.7) and is not touched. effects.ts
 * calls this wherever a resolution ends, also when its spell or ability left the stack early.
 */
export function endLooks(state: GameState, memo: Memo): void {
  for (const l of memo.looked ?? []) {
    const o = findObject(state, l.id);
    if (o && (o.zone === 'library' || o.zone === 'hand')) o.revealedTo = l.prev === 'all' ? 'all' : [...l.prev];
  }
  delete memo.looked;
}

export function look(run: Run, step: StepOf<'look'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seats = players(run, step.who, step.whoRef);
  const n = step.zone === 'hand' ? 0 : whole(quantity(run, step.n));
  if (n === null) {
    memo.them = [];
    return MANUAL('Look at the cards (the engine could not work out how many).');
  }
  // (Asked again with an answer, "it" is the cards looked at by now.)
  if (step.keepsX && !answers) run.st.bindings.takenX = { n };
  const some = step.random === undefined ? undefined : whole(quantity(run, step.random));
  if (some === null) {
    memo.them = [];
    return MANUAL('Reveal the cards at random (the engine could not work out how many).');
  }
  // Which ones chance took is settled once, before anybody is asked to go on.
  const taken = Array.isArray(memo.scr) ? (memo.scr as ObjId[]) : [];
  if (some !== undefined && !answers) {
    for (const seat of seats) {
      const hand = [...zoneList(state, 'hand', seat)];
      const n1 = Math.min(some, hand.length);
      if (n1 > 0) emit(state, 'public', { k: 'random', seat, what: 'reveal', obj: run.obj.id, n: n1 });
      for (let k = 0; k < n1; k++) taken.push(...hand.splice(nextInt(state, hand.length), 1));
    }
    memo.scr = taken;
  }
  const cardsOf = (seat: Seat): ObjId[] => (some !== undefined ? zoneList(state, 'hand', seat).filter((id) => taken.includes(id)) : step.zone === 'hand' ? [...zoneList(state, 'hand', seat)] : topOf(state, seat, n));
  // Who looks: everyone for a reveal, the controller for "look at target opponent's ...", else the player themself.
  const looker = (seat: Seat): Seat => (step.by === 'you' ? run.you : step.by !== undefined ? players(run, step.by)[0] ?? seat : seat);
  if (step.reorder && seats.length > 1) {
    memo.them = [];
    return MANUAL('Each of those players looks at the cards and puts them back in any order.');
  }
  const first = seats[0];
  if (answers && first !== undefined && step.reorder) {
    // CR 401.4: back on top in the order chosen, the first chosen on top. Each card becomes a new
    // object as it is put back (CR 400.7), so the look ends here.
    const top = cardsOf(first);
    let order = [...new Set(chosenOf(answers, 0))].filter((id) => top.includes(id));
    order = [...order, ...top.filter((id) => !order.includes(id))];
    memo.them = tuck(run, order, 'top');
    return 'next';
  }
  if (answers) {
    memo.them = [...(step.plus ? memo.them.filter((id) => findObject(state, id) !== undefined && !seats.flatMap(cardsOf).includes(id)) : []), ...seats.flatMap(cardsOf)];
    return 'next';
  }
  const all: ObjId[] = step.plus ? memo.them.filter((id) => findObject(state, id) !== undefined) : [];
  if (step.reveal) began(run, 'revealed');
  for (const seat of seats) {
    const ids = cardsOf(seat);
    if (step.reveal) for (const id of ids) noteHere(run, 'revealed', id);
    all.push(...ids);
    if (step.reveal) showTo(state, ids, 'all');
    else if (looker(seat) === seat) showTo(state, ids, [seat]);
    else showForNow(run, ids, [looker(seat)]);
  }
  memo.them = all;
  setAside(run, all, all.length === 1 ? all : []);
  if (first === undefined || all.length === 0) return 'next';
  if (step.reorder) {
    if (all.length < 2) return 'next';
    return askFor(run, makePrompt(state, {
      seat: looker(first), title: 'putting cards back on top of a library', private: true,
      body: { k: 'chooseObjects', from: all, min: all.length, max: all.length, text: 'Choose all of these in the order they go back on the library: the first you choose will be the top card.' },
      default: { k: 'chooseObjects', objs: all },
    }));
  }
  // A look in private at somebody else's cards ends with the resolution: the game waits until
  // the player has seen them, unless what comes next asks that same player something anyway.
  const theirs = seats.flatMap((seat) => (looker(seat) === seat ? [] : cardsOf(seat)));
  const next = memo.q[1];
  // Cards revealed that the rest of the effect may move: the game waits for the player who
  // revealed them, so that every view and the log name them where they are first.
  if (step.reveal && next !== undefined) {
    return askFor(run, makePrompt(state, {
      seat: first, title: 'revealing cards',
      body: { k: 'chooseObjects', from: all, min: 0, max: 0, text: 'These cards are revealed. Go on when everyone has seen them.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  // A hand shown as the last thing done is hidden again at once (hidden.ts), so whoever had it shown says when they have seen it.
  if (step.reveal && step.zone === 'hand' && first !== run.you) {
    return askFor(run, makePrompt(state, {
      seat: run.you, title: 'revealing cards',
      body: { k: 'chooseObjects', from: all, min: 0, max: 0, text: 'These cards are revealed. Go on when you have seen them.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  const asksAnyway = next !== undefined && (((next.op === 'may' || next.op === 'chooses') && next.who === 'you') || (next.op === 'if' && asksAbout(run, next)));
  // (Another player who looks at your cards is the one who has seen them.)
  const sees = looker(first);
  const sorts = step.by === 'thatPlayer' && next?.op === 'piles' && next.maker === undefined;
  if (step.reveal || theirs.length === 0 || sorts || (asksAnyway && sees === run.you)) return 'next';
  return askFor(run, makePrompt(state, {
    seat: sees, title: 'looking at cards', private: true,
    body: { k: 'chooseObjects', from: theirs, min: 0, max: 0, text: 'You are looking at these cards. Go on when you have seen them.' },
    default: { k: 'chooseObjects', objs: [] },
  }));
}

export function revealUntil(run: Run, step: StepOf<'revealUntil'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seat = players(run, step.who, step.whoRef)[0];
  if (seat === undefined) {
    memo.them = [];
    return 'next';
  }
  // From the top down, to the first card that fits (CR 701.20a); with none, the whole library.
  const top = [...zoneList(state, 'library', seat)].reverse();
  const fits = new Set(allChars(state, lib, 'library')
    .filter((d) => d.owner === seat && matchBody(state, { ...step.until, controller: 'any' }, d, seat, run.self, filterEnv(run))).map((d) => d.id));
  if (!answers) {
    const want = step.n === undefined ? 1 : whole(quantity(run, step.n));
    if (want === null) return MANUAL('the number of cards to reveal until');
    let seen = 0;
    const at = want <= 0 ? -1 : top.findIndex((id) => fits.has(id) && ++seen === want);
    // Until none: nothing is revealed. The number is kept: what comes back may be counted differently by then.
    const revealed = want <= 0 ? [] : at < 0 ? top : top.slice(0, at + 1);
    memo.want = want;
    if (revealed.length === 0) {
      memo.them = [];
      setAside(run, []);
      // "Then shuffle the rest": the library is shuffled all the same (CR 701.24).
      if (step.rest === 'shuffle') zones.shuffleLibrary(state, lib, seat);
      return 'next';
    }
    memo.scr = revealed;
    // Exiled one at a time, face up (CR 406.3): nothing is shown on the library first.
    if (step.exiles) return revealUntil(run, step, []);
    // Everyone sees the cards where they are, and their controller says when to go on: the log
    // and every view name them before they move.
    showTo(state, revealed, 'all');
    began(run, 'revealed');
    for (const id of revealed) noteHere(run, 'revealed', id);
    return askFor(run, makePrompt(state, {
      seat, title: 'revealing cards from the top of a library',
      body: { k: 'chooseObjects', from: revealed, min: 0, max: 0, text: 'These cards are revealed. Go on when everyone has seen them.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  // The cards that were shown and are still there (a fix may have moved one meanwhile).
  const said = memo.scr !== null && typeof memo.scr === 'object' && !Array.isArray(memo.scr) && Array.isArray(memo.scr.under) ? (memo.scr.under as ObjId[]) : null;
  const revealed = (said ?? (Array.isArray(memo.scr) ? (memo.scr as ObjId[]) : [])).filter((id) => top.includes(id));
  const found = revealed.filter((id) => fits.has(id)).slice(0, memo.want ?? 1);
  // An Aura with nothing to enchant can't be put onto the battlefield (CR 303.4g): it goes where the rest go.
  let hit = step.to === 'battlefield' ? ableToEnter(run, found, seat) : found;
  let rest = revealed.filter((id) => !hit.includes(id));
  // CR 401.4: the player whose library it is puts them there in the order they like. Asked before anything moves.
  if (step.rest === 'bottom' && step.to !== 'aside' && !step.exiles && rest.length > 1) {
    if (said === null) {
      memo.scr = { under: revealed };
      return askFor(run, makePrompt(state, {
        seat, title: 'putting cards on the bottom of their library', private: true,
        body: { k: 'chooseObjects', from: rest, min: 0, max: rest.length, text: UNDER_IN_ORDER },
        default: { k: 'chooseObjects', objs: [] },
      }));
    }
    const order = [...new Set(chosenOf(answers, 0))].filter((id) => rest.includes(id));
    rest = [...order, ...rest.filter((id) => !order.includes(id))];
  }
  let whose: Shared | null = null;
  if (step.oneEach) {
    const { of, ask } = oneForEach(run, hit, sharedSoFar(memo.scr), answers);
    // (In the order the rest will lie: it was asked for before this.)
    if (ask !== undefined) { memo.scr = { under: [...hit, ...rest], share: of }; return ask; }
    whose = of;
    rest = [...hit.filter((id) => of[id] === undefined), ...rest];
    hit = hit.filter((id) => of[id] !== undefined);
  }
  if (step.exiles || step.to === 'aside') {
    // Set aside for what follows: exiled face up, or left on the library as shown (Ref aside).
    const wanted = new Set(hit.map((id) => getObject(state, id).card));
    const all = step.exiles ? moveNoted(run, 'exiled', revealed, 'exile', 'effect') : revealed;
    const found = step.exiles ? all.filter((id) => wanted.has(getObject(state, id).card)) : hit;
    // "... then shuffles the rest into their library": all but what was looked for goes back (CR 701.24).
    if (step.exiles && step.rest === 'shuffle') {
      moveAll(run, all.filter((id) => !found.includes(id)), 'library', 'effect');
      zones.shuffleLibrary(state, lib, seat);
      setAside(run, found, found);
      memo.them = found;
      return 'next';
    }
    setAside(run, all, found);
    memo.them = found;
    return 'next';
  }
  const moved = step.to === 'exile' ? moveNoted(run, 'exiled', hit, 'exile', 'effect') : moveAll(run, hit, step.to, 'effect', step.to === 'battlefield' ? { controller: seat, tapped: step.tapped === true } : {}, (id) => (whose?.[id] === undefined ? {} : { controller: whose[id] }));
  if (step.attacking) { enterAttacking(run, moved); chooseAttacked(run, moved); }
  if (step.rest === 'graveyard') moveAll(run, rest, 'graveyard', 'effect');
  else if (step.rest === 'exile') moveNoted(run, 'exiled', rest, 'exile', 'effect');
  else if (step.rest === 'shuffle') zones.shuffleLibrary(state, lib, seat);
  else {
    const under = tuck(run, rest, 'bottom');
    if (step.rest === 'bottomRandom') randomizeBottom(state, seat, under);
  }
  memo.them = moved;
  return thenEnchant(run, moved);
}
