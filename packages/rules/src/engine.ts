// The public API behind index.ts: new game, apply an action, what a seat can do (docs section 2.1).
//
// apply() is copy-on-apply: the state passed in is never touched. The action is carried out on
// a clone (the draft); if anything throws, the draft is dropped and the caller gets a Refusal.
import { dropPending, isWaiting, openPrompts, pushTask, recordAnswer } from './agenda.js';
import { validateAnswer } from './answers.js';
import * as casting from './casting.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import * as commander from './commander.js';
import { refreshPayPrompt } from './costs.js';
import type { EngineModule, Outcome, Refusal } from './contracts.js';
import type { Action } from './actions.js';
import type { GameEvent } from './events.js';
import { eventsSince } from './events.js';
import * as fix from './fix.js';
import type { CardLibrary } from './library.js';
import { learnedHidden } from './learned.js';
import * as loops from './loops.js';
import * as piles from './piles.js';
import { activateManaAbility } from './mana.js';
import * as multiplayer from './multiplayer.js';
import { acknowledge, begin as beginPassing, glimpse } from './passing.js';
import type { Glimpse } from './passing.js';
import * as priority from './priority.js';
import { isAnswerShape } from './prompts.js';
import type { GameState, ObjId, Seat, StopPrefs } from './state.js';
import { defaultSettings, findObject, isPlaying, makeState, STEPS, task } from './state.js';
import { CROWD, gather, topUp, single, singleAll } from './swarm.js';

const no = (reason: string): Refusal => ({ ok: false, reason, fix: null });

// ---------------------------------------------------------------------------------------------
// New game (CR 103)
// ---------------------------------------------------------------------------------------------

export const newGame: EngineModule['newGame'] = (lib, setup, seed) => {
  const seats = setup.decks.length;
  if (seats < 2 || seats > 4) throw new Error('newGame: a game has 2 to 4 players, not ' + seats);
  const state = makeState(seats, clone(seed), { ...defaultSettings(seats), ...setup.settings });
  // CR 103.1-103.4, 903.6-903.7: starting player, commanders, libraries, life, opening hands.
  commander.setup(state, lib, setup);
  // CR 103.5: mulligans, then mulligan.ts queues 'beginGame' (CR 103.8).
  pushTask(state, task({ k: 'mulligan', round: 0, phase: 'declare' }));
  // Before them, and before the hands: the colors of commanders that have one chosen (CR 903.4b).
  if (commander.colorsToChoose(state, lib)) pushTask(state, task({ k: 'commanderColor' }));
  priority.advance(state, lib);
  return state;
};

/**
 * The events of setting a game up (CR 103: the shuffles, the opening hands, the first mulligan
 * question), for a caller of newGame, which returns only the state: every event the state still
 * remembers, oldest first. Call it on the state newGame returned, before any action; send each
 * seat eventsFor(state, lib, seat, setupEvents(state)).
 */
export function setupEvents(state: GameState): GameEvent[] {
  return eventsSince(state, 0);
}

// ---------------------------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------------------------

/**
 * The copy an action works on. Events are never changed once emitted (events.ts), and they
 * are half of a mid-game state, so the draft shares them with the old state: only the list
 * itself is new.
 */
function draftOf(state: GameState): GameState {
  const { events, ...rest } = state;
  const draft = clone(rest) as GameState;
  draft.events = events.slice();
  return draft;
}

export const apply: EngineModule['apply'] = (state, lib, seat, action, v, seen) => {
  const from = v === state.v ? glimpse(state) : seen?.v === v ? seen : null;
  if (v !== state.v && !takesLate(state, seat, action, from)) return no('The table changed before that arrived. Look again and retry.');
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.seats) return no('There is no such seat.');
  if (typeof action !== 'object' || action === null || typeof action.t !== 'string') return no('That is not an action.');
  if (loops.readyToRun(state) && action.t !== 'fix' && action.t !== 'concede' && action.t !== 'setStops') return no('A loop is being played out. Wait until it is done.');
  // A finished game, and a player who is out of it, can still be corrected, and nothing else.
  if (action.t !== 'fix') {
    if (state.stage === 'over') return no('The game is over.');
    if (!isPlaying(state, seat)) return no('You are no longer in the game.');
  }

  try {
    let draft = draftOf(state);
    const seq0 = draft.eventSeq;
    // Whatever they do answers what their passing stopped for.
    if (action.t !== 'setStops') delete draft.players[seat]!.passStop;
    loops.acted(draft, seat, action);
    const outcome = carryOut(draft, lib, seat, action, from);
    if (!outcome.ok) {
      // "Do it anyway" (docs section 0.2): the fix that has the same effect, when there is one.
      const gameAction = action.t === 'playLand' || action.t === 'cast' || action.t === 'activate';
      return gameAction && outcome.fix === null ? { ...outcome, fix: fix.fixFor(state, lib, seat, action) } : outcome;
    }
    draft.v = state.v + 1;
    piles.acted(state, draft, seat, action);
    const castBegun = draft.casting?.obj ?? null;
    priority.advance(draft, lib);
    // A payment still being asked gets a proposal for the board as it is now.
    refreshPayPrompt(draft, lib);
    if (action.t === 'fix') reaskStale(draft, lib, action.op.op === 'separate' ? action.op.obj : null);

    // A crowd of like tokens is kept as one from here on (swarm.ts).
    const makesMana = makesManaOn(draft, lib);
    gather(draft, makesMana);
    topUp(draft, makesMana);

    const events = eventsSince(draft, seq0);
    let shown = false;
    if (loops.readyToRun(state)) {
      // A fix or a concession while a loop is played ends it where it is.
      if (action.t !== 'setStops') {
        delete draft.loops;
        piles.stop(draft);
        const from = draft.eventSeq;
        priority.advance(draft, lib);
        events.push(...eventsSince(draft, from));
      }
    } else if (piles.goesOn(draft)) {
      const ran = playPiles(draft, lib);
      draft = ran.state;
      shown = ran.final;
      events.push(...ran.events);
    } else if (loops.readyToRun(draft)) {
      const ran = playLoop(draft, lib);
      draft = ran.state;
      shown = ran.final;
      events.push(...ran.events);
    } else {
      loops.remember(draft, lib, loops.beforeAction(state, seat, action), events, performer(lib));
      const from = draft.eventSeq;
      if (loops.offerDraw(draft)) events.push(...eventsSince(draft, from));
    }
    if (castBegun !== null && draft.casting === null && findObject(draft, castBegun) === undefined
      && (action.t === 'cast' || action.t === 'activate' || action.t === 'answer')
      && events.some((ev) => ev.e.k === 'cancelled' && ev.e.obj === castBegun)) {
      // CR 601.2c, 601.2e: it turned out it could not be cast, and casting.ts went back to
      // before it began (CR 734.1). Saying no, with the original state kept (the draft and its
      // 'cancelled' event are dropped), tells the player why and lets them choose again.
      const least = action.t === 'activate' ? chars(state, lib, action.obj).abilities[action.ability]?.ir : undefined;
      if (least?.kind === 'activated' && (least.xMin ?? 0) > 0) return no("X can't be 0 here, and there is not enough to pay for more, or there is no legal target.");
      return no(action.t === 'answer' ? 'With that choice there is no legal target, so it cannot be cast.' : 'There is no legal target for that.');
    }
    const showed = shown || events.some(isFinal) || showsTheOthers(state, action);
    // A card somebody may look at from now on cannot be unseen either. (It does not keep a fix from being made during a cast.)
    const final = showed || learnedHidden(state, draft, lib, seat);
    keepVerdict(state, draft, action, final);
    if (showed && action.t === 'fix' && draft.casting !== null) {
      // CR 734.1: a cast can be taken back only while nothing hidden was shown since it began.
      return no('Finish or cancel the spell being cast before drawing, shuffling or revealing cards.');
    }
    return { ok: true, state: draft, events, final };
  } catch (e) {
    // A bug, not something the player did (contracts.ts): the draft is dropped, state is as it was.
    return no('That action could not be applied (' + (e instanceof Error ? e.message : 'engine error') + ').');
  }
};

/** Plays the next part of an agreed loop on the draft (loops.ts). */
function playLoop(draft: GameState, lib: CardLibrary): { state: GameState; events: GameEvent[]; final: boolean } {
  const perform = performer(lib);
  const held = draft.loops?.run?.hold === true;
  const ran = loops.run(draft, lib, (s, seat, action) => {
    const from = s.eventSeq;
    const done = perform(s, seat, action);
    // (On that state: a round that was only tried is thrown away with what it showed.)
    if (done.ok && eventsSince(s, from).some(isFinal)) loops.markShown(s);
    return done;
  });
  const showed = (): boolean => loops.wasShown(ran.state);
  // Nobody's settings passed while it was played: from here on they do again.
  if (!held || loops.readyToRun(ran.state)) return { ...ran, final: showed() };
  const from = ran.state.eventSeq;
  priority.advance(ran.state, lib);
  const more = eventsSince(ran.state, from);
  return { state: ran.state, events: [...ran.events, ...more], final: showed() || more.some(isFinal) };
}

const makesManaOn = (state: GameState, lib: CardLibrary) => (id: ObjId): boolean => chars(state, lib, id).abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana);

/** Plays the next part of the piles of triggers that are resolving (piles.ts). */
function playPiles(draft: GameState, lib: CardLibrary): { state: GameState; events: GameEvent[]; final: boolean } {
  const perform = performer(lib);
  const ran = piles.run(draft, lib, (s, seat, action) => {
    const from = s.eventSeq;
    const done = perform(s, seat, action);
    if (done.ok && eventsSince(s, from).some(isFinal)) loops.markShown(s);
    // What one of them makes is gathered before the next, as after an action, or the table would be full of single tokens.
    if (done.ok && s.zones.battlefield.length > CROWD && piles.resting(s)) gather(s, makesManaOn(s, lib), s.piles?.[0]?.since);
    return done;
  });
  const { state } = ran;
  if (loops.readyToRun(state) || state.stage !== 'playing') return { ...ran, final: loops.wasShown(state) };
  const from = state.eventSeq;
  priority.advance(state, lib);
  const more = eventsSince(state, from);
  if (piles.goesOn(state)) state.pileRun = true;
  return { state, events: [...ran.events, ...more], final: loops.wasShown(state) || more.some(isFinal) };
}

/** Plays an action on the state itself, for loops.ts. */
const performer = (lib: CardLibrary): loops.Perform => (s, seat, action) => {
  const done = carryOut(s, lib, seat, action, null);
  if (!done.ok) return done;
  priority.advance(s, lib);
  refreshPayPrompt(s, lib);
  return done;
};

/** The next part of a loop the table agreed to, for the caller of apply to ask for until there is none (null). */
export function goOn(state: GameState, lib: CardLibrary): Extract<ReturnType<EngineModule['apply']>, { ok: true }> | null {
  if (!loops.readyToRun(state)) return null;
  const draft = draftOf(state);
  draft.v = state.v + 1;
  try {
    const by = draft.pileRun ? null : state.loops?.run?.owner ?? null;
    const ran = draft.pileRun ? playPiles(draft, lib) : playLoop(draft, lib);
    return { ok: true, ...ran, final: ran.final || learnedHidden(state, ran.state, lib, by) };
  } catch {
    // A bug: the loop ends where the last part left it.
    const stopped = draftOf(state);
    stopped.v = state.v + 1;
    delete stopped.loops;
    piles.stop(stopped);
    return { ok: true, state: stopped, events: [], final: false };
  }
}

/**
 * The confirmation of a "wins the game" or "loses the game" effect (effects/gameEnd.ts). When this
 * action answered it with yes, the game as it stood before the answer, with the question open, is
 * kept so that the 'undoVerdict' fix can go back to it. The copy is dropped once the game has
 * moved on: by any later action that is not a fix, and by a fix that showed hidden cards.
 */
function keepVerdict(state: GameState, draft: GameState, action: Action, final: boolean): void {
  const now = draft.verdict;
  if (!now || !now.applied) return;
  if (!state.verdict?.applied) {
    const { verdict: _old, ...before } = state;
    now.checkpoint = clone({ ...before, verdict: { text: now.text, applied: false } } as GameState);
  } else if (action.t !== 'fix' || final) {
    delete draft.verdict;
  }
}

/** Questions in which a stack is picked whole. (Where one permanent is, it is taken out of the stack as it is chosen.) */
const OFFERS: ReadonlySet<string> = new Set(['attackers', 'blockers']);

/**
 * After a fix: a question the fix made unanswerable is asked again for the board as it now is.
 * A fix may take away what an open question is about (the spell being paid for, the only legal
 * target); the question's own default would then be refused, and whoever takes defaults (an
 * away player's clock, "OK") could not go on. Asking again is what the 'reaskPrompt' fix does,
 * and what every asking task supports (the stage rule, agenda.ts).
 * divided: a stack of tokens that the fix divided (swarm.ts). A question that offers it has to offer both parts.
 */
function reaskStale(draft: GameState, lib: CardLibrary, divided: ObjId | null): void {
  for (let round = 0; round < 3; round++) {
    const group = draft.pending;
    if (!group) return;
    const stale = group.prompts.some((p, k) => group.answers[k] === null && (validateAnswer(draft, lib, p, p.default) !== null
      || (round === 0 && divided !== null && OFFERS.has(p.body.k) && JSON.stringify(p.body).includes('"' + divided + '"'))));
    if (!stale) return;
    const waiting = dropPending(draft);
    if (waiting) pushTask(draft, { ...waiting, stage: Math.max(0, waiting.stage - 1) });
    priority.advance(draft, lib);
    refreshPayPrompt(draft, lib);
  }
}

/**
 * An event after which the action cannot be undone: it was random or showed someone a hidden
 * card (a draw, a shuffle, a reveal or look, a mulligan, a coin, a die, a choice at random, anything leaving a library).
 */
function isFinal(event: GameEvent): boolean {
  const e = event.e;
  return e.k === 'draw' || e.k === 'shuffle' || e.k === 'reveal' || e.k === 'mulligan' || e.k === 'coin' || e.k === 'roll' || e.k === 'random' || ((e.k === 'chosen' || e.k === 'note') && e.chance === true) || (e.k === 'zone' && e.from === 'library');
}

/**
 * The last answer to a question several players were asked in secret (CR 101.4a): what the others chose is known now, so it
 * cannot be taken back and given again.
 */
function showsTheOthers(state: GameState, action: Action): boolean {
  const group = state.pending;
  if (action.t !== 'answer' || group?.order !== 'parallel') return false;
  // Agreeing to a loop tells nobody anything. A no says that this player can respond: from then on it stands.
  if (group.prompts.every((p) => p.body.k === 'yesNo' && p.body.loop !== undefined)) return action.answer.k === 'yesNo' && !action.answer.yes;
  return group.prompts.length > 1 && group.answers.filter((a) => a === null).length === 1;
}

/** Validates the action for the seat and makes its own change to the draft; advance does the rest. */
function carryOut(draft: GameState, lib: CardLibrary, seat: Seat, action: Action, from: Glimpse | null): Outcome {
  // What a player names is one permanent: one out of a swarm (swarm.ts). Attackers are declared by the whole swarm.
  if (action.t === 'activate' || action.t === 'manaAbility') single(draft, action.obj);
  else if (action.t === 'answer' && action.answer.k !== 'attackers' && !openPrompts(draft, seat).some((p) => p.id === action.prompt && p.body.k === 'chooseObjects' && p.body.whole)) singleAll(draft, action.answer);
  switch (action.t) {
    case 'pass': {
      // CR 117.3d.
      const problem = casting.priorityProblem(draft, seat);
      if (problem !== null) return no(problem);
      acknowledge(draft, seat);
      priority.pass(draft, lib, seat);
      return { ok: true };
    }
    case 'playLand': return casting.playLand(draft, lib, seat, action.obj, action.face === 'back' ? 'back' : 'front');
    case 'cast': return casting.startCast(draft, lib, seat, action.obj, action.face === 'back' ? 'back' : 'front');
    case 'activate': return casting.startActivate(draft, lib, seat, action.obj, action.ability);
    case 'manaAbility': {
      // CR 605.3a: with priority, or while a payment is asked of the seat.
      const paying = openPrompts(draft, seat).some((p) => p.body.k === 'pay');
      if (!paying) {
        const problem = draft.stage !== 'playing' ? 'The game is not being played right now.'
          : isWaiting(draft) || draft.agenda.length > 0 ? 'The game is waiting for a decision first.'
          : draft.turn.priority !== seat ? 'You do not have priority.' : null;
        if (problem !== null) return no(problem);
      }
      return activateManaAbility(draft, lib, seat, action.obj, action.ability, action.choice ?? null);
    }
    case 'cancel':
      // CR 734.1: back to before the spell or ability was begun.
      if (!casting.canCancel(draft, seat)) return no('You are not casting or activating anything.');
      casting.endCast(draft, 'cancelled');
      return { ok: true };
    case 'answer': {
      const prompt = openPrompts(draft).find((p) => p.id === action.prompt);
      if (!prompt) return no('That question is no longer open.');
      if (prompt.seat !== seat) return no('That question is for another player.');
      if (!isAnswerShape(prompt.body, action.answer)) return no('That is not an answer to this question.');
      const illegal = validateAnswer(draft, lib, prompt, action.answer);
      if (illegal !== null) return no(illegal);
      // Blocks chosen: the attack is no news to them any more (passing.ts).
      if (prompt.body.k === 'blockers' && draft.players[seat]?.passing) draft.players[seat].passing.attack = true;
      const refused = recordAnswer(draft, seat, prompt.id, action.answer);
      if (refused === null) loops.answered(draft, seat, prompt.id, action.answer);
      return refused === null ? { ok: true } : no(refused);
    }
    case 'fix':
      return fix.applyFix(draft, lib, seat, action.op);
    case 'concede': {
      // CR 104.3a: at any time.
      const out = multiplayer.concede(draft, lib, seat);
      if (!out.ok) return out;
      const cast = draft.casting;
      // Their own cast ended as they left (multiplayer.ts). Somebody else's goes on; cancelling
      // it must not bring the player back.
      if (cast !== null && isPlaying(cast.checkpoint, seat)) multiplayer.concede(cast.checkpoint, lib, seat);
      return { ok: true };
    }
    case 'loop': return loops.propose(draft, seat, action);
    case 'setStops': {
      if (!isStopPrefs(action.stops)) return no('Those are not stop settings.');
      const stops = clone(action.stops);
      const player = draft.players[seat] as GameState['players'][number];
      const before = player.stops.passUntil;
      player.stops = stops;
      beginPassing(draft, seat, before, from);
      // Preferences are not part of a cast: cancelling one keeps them.
      const kept = draft.casting?.checkpoint.players[seat];
      if (kept) {
        kept.stops = clone(stops);
        if (player.passing) kept.passing = clone(player.passing);
        else delete kept.passing;
      }
      return { ok: true };
    }
    default:
      return no('That is not an action.');
  }
}

/**
 * An action worth taking though the table changed since it was chosen: pressing or stopping a "pass
 * until". With several players acting it would otherwise be refused about as often as not, and it
 * says nothing of the table: what the player had not seen still stops for them (passing.begin).
 * Not one that also changes other stops (they may be out of date), nor a press on a table nobody
 * remembers any more, or that was undone (from is null): what the player had seen is then unknown.
 */
export function takesLate(state: GameState, seat: Seat, action: Action, from: Glimpse | null): boolean {
  if (action?.t !== 'setStops' || !isStopPrefs(action.stops)) return false;
  const now = state.players[seat]?.stops;
  if (!now || (action.stops.passUntil !== null && from === null)) return false;
  return (Object.keys(now) as (keyof StopPrefs)[]).every((k) => k === 'passUntil' || JSON.stringify(now[k]) === JSON.stringify(action.stops[k]));
}

/** A well-formed StopPrefs, whatever JSON arrived. */
function isStopPrefs(v: unknown): v is StopPrefs {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const s = v as Record<string, unknown>;
  const keys = ['own', 'opponents', 'onOpponentStack', 'whenAttacked', 'skipWhenNothingToDo', 'autoCommanderToCommand', 'passUntil'];
  if (Object.keys(s).length !== keys.length || !keys.every((k) => Object.hasOwn(s, k))) return false;
  const steps = (x: unknown): boolean => Array.isArray(x) && x.length <= STEPS.length && x.every((step) => (STEPS as readonly unknown[]).includes(step));
  const flag = (x: unknown): boolean => typeof x === 'boolean';
  const count = (x: unknown): boolean => typeof x === 'number' && Number.isInteger(x) && x >= 0;
  if (!steps(s.own) || !steps(s.opponents)) return false;
  if (!flag(s.onOpponentStack) || !flag(s.whenAttacked) || !flag(s.skipWhenNothingToDo) || !flag(s.autoCommanderToCommand)) return false;
  const until = s.passUntil;
  if (until === null) return true;
  if (typeof until !== 'object' || Array.isArray(until)) return false;
  const u = until as Record<string, unknown>;
  if (u.k === 'endOfTurn' || u.k === 'myTurn') return Object.keys(u).length === 2 && count(u.turn);
  return u.k === 'change' && Object.keys(u).length === 2 && count(u.sinceSeq);
}

// ---------------------------------------------------------------------------------------------
// What a seat can do, and who the game waits for
// ---------------------------------------------------------------------------------------------

export const legalActions: EngineModule['legalActions'] = (state, lib, seat) => {
  if (state.stage === 'over' || !isPlaying(state, seat) || loops.readyToRun(state)) return [];
  return casting.playableActions(state, lib, seat);
};

export const defaultAnswer: EngineModule['defaultAnswer'] = (state, lib, seat) => {
  if (state.stage === 'over' || !isPlaying(state, seat)) return null;
  const prompt = openPrompts(state, seat)[0];
  if (prompt) {
    // A payment with no proposal cannot be made as things stand (costs.ts: plan null). Its
    // default answer is legal but only asks again (CR 601.2h), so the way on is to cancel (CR 734.1).
    if (prompt.body.k === 'pay' && prompt.body.plan === null && casting.canCancel(state, seat)) return { t: 'cancel' };
    return { t: 'answer', prompt: prompt.id, answer: prompt.default };
  }
  if (!isWaiting(state) && !loops.readyToRun(state) && state.turn.priority === seat && casting.priorityProblem(state, seat) === null) return { t: 'pass' };
  return null;
};

export const waitingOn: EngineModule['waitingOn'] = (state) => {
  if (state.stage === 'over') return [];
  const open = openPrompts(state);
  if (open.length > 0) return open.map((p) => ({ seat: p.seat, what: p.title }));
  const holder = state.turn.priority;
  return holder === null || loops.readyToRun(state) ? [] : [{ seat: holder, what: 'has priority' }];
};
