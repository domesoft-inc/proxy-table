// Conceding, losing, leaving the game, and the end of the game (CR 104, 800.4).
//
// Stage 1 item E. Players never leave state.players: a player who is out keeps a status and a
// loss reason, and everything they owned is gone from every zone (their PhysicalCards stay, with
// obj null, so commander damage they dealt still names a card that exists).
import { drawCards, lifeLocked } from './playerRules.js';
import { gainLife } from './replaceTasks.js';
import { zoneList } from './state.js';
import { startsOver } from './playerRules.js';
import { ask, dropPending, takeAnswers } from './agenda.js';
import { clone } from './clone.js';
import { endCast } from './casting.js';
import * as characteristics from './characteristics.js';
import * as combat from './combat.js';
import type { MultiplayerModule, Outcome } from './contracts.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { runAtOnce } from './atOnce.js';
import type { Applicable } from './replace.js';
import { describeEffect, lossEffects, markUsed, orderPrompt } from './replace.js';
import { effectText } from './text/explain.js';
import type { Derived, GameObject, GameState, Json, LossReason, ObjId, Seat, Task } from './state.js';
import {
  apnapOrder, findObject, isPlaying, livingSeats, makeMoveRequest, objectsIn, playerOf, ZONE_NAMES,
} from './state.js';
import { initiativeLeft } from './dungeons.js';
import { monarchLeft } from './monarch.js';
import { moveOn } from './priority.js';
import { dropExtraTurns, dropSkips } from './turnOrder.js';
import { forgetPhased } from './phasing.js';
import * as zones from './zones.js';

/** One player leaving, and why. */
export interface Leaving { seat: Seat; why: LossReason; /** Another player wins (CR 104.2b): nothing takes the place of losing by that. */ won?: true }

/** Conceding and being removed are leaving (CR 104.3a, 800.4a); every other reason is a loss by a rule or an effect. */
function statusFor(why: LossReason): 'lost' | 'left' {
  return why === 'conceded' || why === 'left' ? 'left' : 'lost';
}

/**
 * Several players leave the game at the same moment: state-based actions that make two players
 * lose at once (CR 704.3), which is a draw when nobody is left (CR 104.4a). Every status is set
 * before anything else happens, so checkGameEnd sees them all together. Players already out are
 * ignored. eliminate() is this for one player.
 */
export function eliminatePlayers(state: GameState, lib: CardLibrary, leaving: readonly Leaving[], board?: readonly Derived[]): void {
  const out: Leaving[] = [];
  const saved: { seat: Seat; ways: Way[] }[] = [];
  for (const l of leaving) {
    if (!isPlaying(state, l.seat) || out.some((o) => o.seat === l.seat) || saved.some((o) => o.seat === l.seat)) continue;
    // "If you would lose the game, instead ...": a player who concedes or leaves is not asked (CR 104.3a).
    const ways = l.why === 'conceded' || l.why === 'left' || l.won ? [] : insteadOfLosing(state, lib, l.seat, board);
    if (ways.length === 0) out.push(l); else saved.push({ seat: l.seat, ways });
  }
  // One player at a time, each asked where two or more effects could apply (CR 101.4, 616.1): what has to wait waits beneath the first question.
  const under = state.pending ? Math.max(0, state.agenda.length - 1) : state.agenda.length;
  const order = apnapOrder(state);
  for (const { seat, ways } of saved.sort((a, b) => order.indexOf(a.seat) - order.indexOf(b.seat))) {
    const t: Task = { k: 'custom', module: 'multiplayer', name: 'insteadOfLosing', stage: 0, memo: { seat, ways: clone(ways) as unknown as Json } };
    if (state.pending) state.agenda.splice(under, 0, t); else runInstead(state, lib, t);
  }
  if (out.length === 0) return;
  const seats = out.map((l) => l.seat);

  for (const l of out) {
    const p = playerOf(state, l.seat);
    p.status = statusFor(l.why);
    p.lossReason = l.why;
    p.pool = [];
  }
  for (const l of out) emit(state, 'public', { k: statusFor(l.why), seat: l.seat, why: l.why });
  // CR 726.4: the monarch leaving hands the designation on at that moment.
  monarchLeft(state, lib, seats);
  // CR 727.4: so does the initiative.
  initiativeLeft(state, seats);

  removeFromGame(state, lib, seats);
  dropTheirWork(state, seats);
  movePriorityOn(state, seats);
  checkGameEnd(state);
}

/** One thing that could take the place of losing: a new start (by: null), or the instructions of an effect. */
interface Way { text: string; by: Applicable | null }

/** Everything that could take the place of this player losing the game (CR 614.1a). Several new starts are all the same. */
function insteadOfLosing(state: GameState, lib: CardLibrary, seat: Seat, board?: readonly Derived[]): Way[] {
  const over = startsOver(state, lib, seat).slice(0, 1).map((name): Way => ({ text: name + ': starts over instead', by: null }));
  return [...over, ...lossEffects(state, lib, seat, board).map((by): Way => ({ text: describeEffect(by), by }))];
}

/** Carries out the one way there is, or asks the player which of them applies and then carries that one out (CR 616.1; the stage rule, agenda.ts). */
function runInstead(state: GameState, lib: CardLibrary, t: Extract<Task, { k: 'custom' }>): void {
  const seat = t.memo.seat as Seat;
  const ways = t.memo.ways as unknown as Way[];
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (!isPlaying(state, seat)) return;
  if (ways.length > 1 && answer?.k !== 'replacement') {
    ask(state, orderPrompt(state, { seat, title: 'choosing what happens instead of losing the game', options: ways.map((w) => w.text) }), { ...t, stage: t.stage + 1 });
    return;
  }
  const way = ways[answer?.k === 'replacement' ? Math.min(answer.choice, ways.length - 1) : 0];
  if (!way) return;
  if (!way.by) { startOver(state, lib, seat); return; }
  const { by } = way;
  if (by.rep.apply.k !== 'instead') return;
  markUsed(state, by);
  const does = effectText(by.rep.apply.effect);
  emit(state, 'public', { k: 'note', text: 'A player would lose the game. Instead, by ' + by.name + ': ' + does });
  runAtOnce(state, lib, { by: by.controller, source: by.source, src: by.src, steps: by.rep.apply.effect.steps, bindings: { player: { player: seat } }, text: by.name + ': ' + does });
}

/** A new start in place of losing: hand, graveyard and every permanent the seat owns go into the library. */
function startOver(state: GameState, lib: CardLibrary, seat: Seat): void {
  const ids = [...zoneList(state, 'hand', seat), ...zoneList(state, 'graveyard', seat), ...objectsIn(state, 'battlefield').filter((o) => o.owner === seat).map((o) => o.id)];
  playerOf(state, seat).drewFromEmpty = false;
  const depth = state.agenda.length;
  const waiting = state.pending !== null;
  const moves = zones.moveObjects(state, lib, ids.map((id) => makeMoveRequest(id, 'library', 'effect')));
  if (moves.every((m) => m.k !== 'deferred')) { goOn(state, lib, seat); return; }
  // Their commander is among them and they are asked where it goes (CR 903.9b): the shuffle and the rest wait beneath that.
  state.agenda.splice(waiting ? Math.max(0, depth - 1) : depth, 0, { k: 'custom', module: 'multiplayer', name: 'startOver', stage: 0, memo: { seat } });
}

/** The task that asks what happens instead of losing, or that shuffles and draws once the cards of a player who starts over are where they go. */
export function runTask(state: GameState, lib: CardLibrary, t: Task): void {
  if (t.k === 'custom' && t.name === 'insteadOfLosing') { runInstead(state, lib, t); return; }
  const seat = t.k === 'custom' ? t.memo.seat : undefined;
  if (typeof seat === 'number' && isPlaying(state, seat)) goOn(state, lib, seat);
}

function goOn(state: GameState, lib: CardLibrary, seat: Seat): void {
  const p = playerOf(state, seat);
  zones.shuffleLibrary(state, lib, seat);
  emit(state, 'public', { k: 'note', text: 'A player starts over instead of losing the game.' });
  drawCards(state, lib, seat, 7);
  // The total is set by gaining or losing the difference, which a rule may forbid (CR 119.5, 119.7).
  const delta = 20 - p.life;
  if (delta !== 0 && !lifeLocked(state, lib, seat, delta > 0 ? 'gain' : 'lose')) {
    if (delta > 0) gainLife(state, lib, seat, delta);
    else {
      p.life += delta;
      emit(state, 'public', { k: 'life', seat, delta, cause: 'loss' });
    }
  }
}

/** Everything CR 800.4a does to the objects, in its order. */
function removeFromGame(state: GameState, lib: CardLibrary, seats: readonly Seat[]): void {
  const theirs = (s: Seat): boolean => seats.includes(s);

  // CR 506.4, 800.4a: out of combat before anything moves (zones also does this for each
  // permanent that leaves; this covers creatures that stay because they are only borrowed).
  const combatIds = state.turn.combat
    ? [...state.turn.combat.attackers.map((a) => a.id), ...state.turn.combat.blockers.map((b) => b.id)]
    : [];
  for (const id of combatIds) {
    const obj = findObject(state, id);
    if (obj && theirs(obj.owner)) combat.removeFromCombat(state, id);
  }

  // CR 702.26k: phased-out permanents they own leave with them, and nothing triggers on it.
  const phased = objectsIn(state, 'phased').filter((o) => theirs(o.owner));
  forgetPhased(state, phased.map((o) => o.id));
  for (const o of phased) {
    delete state.objects[o.id];
    const card = o.card === null ? undefined : state.cards[o.card];
    if (card) card.obj = null;
    for (const p of o.pile ?? []) if (p.card !== null && state.cards[p.card]) (state.cards[p.card] as { obj: string | null }).obj = null;
  }

  // CR 800.4a, first: every object they own leaves the game. zones makes anything owned by a
  // player who left cease to exist (PhysicalCard.obj becomes null), whatever the destination.
  const owned: GameObject[] = ZONE_NAMES.flatMap((zone) => objectsIn(state, zone)).filter((o) => theirs(o.owner));
  if (owned.length > 0) {
    zones.moveObjects(state, lib, owned.map((o) => makeMoveRequest(o.id, 'exile', 'left', { commanderChoiceMade: true })));
  }
  // ... and at the same time, effects that give them control of anything end (CR 800.4a).
  state.effects = state.effects.filter((e) => !(e.modify.k === 'control' && theirs(e.modify.to)));

  // Then the spells and abilities they control that are not cards cease to exist (CR 800.4a).
  const stackItems = objectsIn(state, 'stack').filter((o) => theirs(o.controller) && o.kind !== 'card');
  if (stackItems.length > 0) {
    zones.moveObjects(state, lib, stackItems.map((o) => makeMoveRequest(o.id, 'exile', 'left', { commanderChoiceMade: true })));
  }

  // Then whatever they still control is exiled (CR 800.4a): borrowed permanents (obj.controller
  // is theirs) and anything a control effect still gives them, and cards they control on the stack.
  const controllerNow = new Map<ObjId, Seat>();
  for (const d of characteristics.allChars(state, lib, 'battlefield')) controllerNow.set(d.id, d.controller);
  const stillTheirs = [
    ...objectsIn(state, 'battlefield').filter((o) => theirs(controllerNow.get(o.id) ?? o.controller)),
    ...objectsIn(state, 'stack').filter((o) => theirs(o.controller)),
  ];
  if (stillTheirs.length > 0) {
    zones.moveObjects(state, lib, stillTheirs.map((o) => makeMoveRequest(o.id, 'exile', 'left', { commanderChoiceMade: true })));
  }
}

/** Triggers they would control (CR 800.4d), their extra turns (CR 800.4k), their casting, their prompts. */
function dropTheirWork(state: GameState, seats: readonly Seat[]): void {
  const theirs = (s: Seat): boolean => seats.includes(s);
  state.pendingTriggers = state.pendingTriggers.filter((t) => !theirs(t.controller));
  state.delayed = state.delayed.filter((d) => !theirs(d.controller));
  dropExtraTurns(state, theirs);
  dropSkips(state, (s) => theirs(s.seat));
  // Their own cast, and anybody's cast of something that left the game with them, is over: its
  // sub-steps and its question go with it (casting.endCast).
  const cast = state.casting;
  if (cast && (theirs(cast.seat) || findObject(state, cast.obj) === undefined)) endCast(state, 'abandoned');

  // A cast or payment whose spell or ability is gone has nothing left to do: drop it, and the
  // prompt it waits on if it is the task on top.
  const orphan = (t: GameState['agenda'][number]): boolean =>
    (t.k === 'cast' || t.k === 'pay') && findObject(state, t.obj) === undefined;
  const top = state.agenda[state.agenda.length - 1];
  if (state.pending && top && orphan(top)) dropPending(state);
  state.agenda = state.agenda.filter((t) => !orphan(t));

  // Their other open prompts are answered with the prompt's own default, which is always legal
  // (prompts.ts): the task waiting on the group can then go on, and skips players who are out.
  const group = state.pending;
  if (group) {
    group.prompts.forEach((p, i) => {
      if (theirs(p.seat) && group.answers[i] === null) group.answers[i] = p.default;
    });
  }
}

/**
 * Priority moves on (CR 800.4a, 800.4j): a player who passed and then left is no longer among
 * the passes; when the player holding priority leaves, the next player in turn order gets it,
 * unless everyone left has already passed in succession, in which case the top of the stack
 * resolves or the step ends, as if the last of them had passed (CR 117.4).
 */
function movePriorityOn(state: GameState, seats: readonly Seat[]): void {
  const turn = state.turn;
  turn.passes = turn.passes.filter((s) => !seats.includes(s));
  if (turn.priority === null || !seats.includes(turn.priority)) return;
  if (livingSeats(state).length === 0 || state.stage !== 'playing') {
    turn.priority = null;
    return;
  }
  // priority.moveOn is the one place that decides what a round of passes leads to.
  moveOn(state, turn.priority);
}

/** CR 800.4a: one player leaves the game; see eliminatePlayers. */
export const eliminate: MultiplayerModule['eliminate'] = (state, lib, seat, why) => {
  eliminatePlayers(state, lib, [{ seat, why }]);
};

/** CR 104.3a: a player may concede at any time, and leaves the game at once. */
export const concede: MultiplayerModule['concede'] = (state, lib, seat): Outcome => {
  if (state.result !== null) return { ok: false, reason: 'The game is already over.', fix: null };
  if (!isPlaying(state, seat)) return { ok: false, reason: 'You are already out of the game.', fix: null };
  eliminate(state, lib, seat, 'conceded');
  return { ok: true };
};

/**
 * CR 104.2a: the last player in the game wins; CR 104.4a: when the last players all leave at
 * once, the game is a draw. Nobody holds priority in a finished game.
 */
export const checkGameEnd: MultiplayerModule['checkGameEnd'] = (state) => {
  if (state.result !== null) return;
  const living = livingSeats(state);
  if (living.length > 1) return;
  state.result = { winners: living, draw: living.length === 0 };
  state.stage = 'over';
  state.turn.priority = null;
  state.turn.passes = [];
  emit(state, 'public', { k: 'gameOver', winners: [...living], draw: living.length === 0 });
};
