// Actions from the opening hand (CR 103.6): "If ~ is in your opening hand, you may begin the game with
// it on the battlefield" (103.6a) and "You may reveal ~ from your opening hand. If you do, ..." (103.6b).
// Once the mulligans are over and before the first turn (turn.ts, the 'beginGame' task), the starting
// player and then the others in turn order choose which of these cards they use.
//
// Hidden information (CR 402.3): when any deck of the game has such a card, every player is asked, each in
// private, whatever the hands hold: that a question comes or not says nothing of anybody's hand.
import type { Color } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { choosesColor, dealHands } from './commander.js';
import { emit } from './events.js';
import { showInHand } from './hidden.js';
import type { AbilityIR, RuleModIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { findDef } from './library.js';
import type { AnswerOf } from './prompts.js';
import { newId } from './rng.js';
import type { GameState, ObjId, Seat, TaskOf } from './state.js';
import { apnapOrder, findObject, makeMoveRequest, zoneList } from './state.js';
import * as zones from './zones.js';

export type OpeningRule = Extract<RuleModIR, { k: 'openingHand' }>;
const COLOR_WORDS: Readonly<Record<Color, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
type BeginTask = TaskOf<'beginGame'>;

/**
 * The colors of the commanders whose color is chosen before the game begins (CR 607.2p, 903.4b), player by
 * player from the starting player on, and then the first hands. The choice is kept with the card, so it
 * stays through every zone; it is public, as the commander is (CR 103.2c).
 */
export function commanderColors(state: GameState, lib: CardLibrary, t: TaskOf<'commanderColor'>): void {
  // (Without answers the question was dropped to be asked again, agenda.ts: the loop below asks it.)
  if (t.card !== undefined && state.pending) {
    const { answers } = takeAnswers(state);
    const card = state.cards[t.card];
    const color = (answers[0] as AnswerOf<'chooseColor'> | undefined)?.color;
    if (card && color !== undefined) {
      card.color = color;
      emit(state, 'public', { k: 'choice', seat: card.owner, text: COLOR_WORDS[color] + ' for ' + (card.obj === null ? 'their commander' : chars(state, lib, card.obj).name) });
    }
  }
  for (const seat of apnapOrder(state, state.turn.startingPlayer)) {
    const card = Object.values(state.cards).find((c) => c.owner === seat && choosesColor(lib, c));
    if (!card || card.obj === null) continue;
    ask(state, makePrompt(state, {
      seat, title: 'choosing a color for their commander', private: false,
      body: { k: 'chooseColor', options: ['W', 'U', 'B', 'R', 'G'], text: 'Before the game begins: choose the color of ' + chars(state, lib, card.obj).name + '. It is that color for the whole game.' },
      default: { k: 'chooseColor', color: 'W' },
    }), { ...t, card: card.key, stage: t.stage + 1 });
    return;
  }
  dealHands(state, lib);
}

const ruleAmong = (abilities: readonly AbilityIR[]): OpeningRule | null => {
  for (const ir of abilities) if (ir.kind === 'static') for (const m of ir.mods) if ('rule' in m && m.rule.k === 'openingHand') return m.rule;
  return null;
};

/** What this card lets its owner do with it from their opening hand, or null. */
const openingRule = (state: GameState, lib: CardLibrary, id: ObjId): OpeningRule | null => ruleAmong(chars(state, lib, id).abilities.map((a) => a.ir));

/** Whether a player may use such a card: some only when they do not start (CR 103.6). */
const mayUse = (state: GameState, r: OpeningRule | null, seat: Seat): boolean => r !== null && !(r.notFirst && state.turn.startingPlayer === seat);

/** The cards of a seat's hand it may use so, in hand order. */
const usable = (state: GameState, lib: CardLibrary, seat: Seat): ObjId[] => zoneList(state, 'hand', seat).filter((id) => mayUse(state, openingRule(state, lib, id), seat));

/** Whether any deck has such a card, in a hand or not: asked of the decks, so that the answer tells nobody what is in a hand. */
const inSomeDeck = (state: GameState, lib: CardLibrary): boolean => Object.values(state.cards)
  .some((c) => !c.commander && mayUse(state, ruleAmong(findDef(lib, c.def)?.faces[0]?.abilities ?? []), c.owner));

/**
 * The questions before the first turn: true while one waits, false when the game can begin. t.asked is whose
 * question it is and t.exiling which of the two; with no answers there, that question is asked again (agenda.ts),
 * or for the first time once what the cards used had to ask is settled.
 */
export function openingActions(state: GameState, lib: CardLibrary, t: BeginTask): boolean {
  const { asked, exiling, ...rest } = t;
  if (asked === undefined) return inSomeDeck(state, lib) && askNext(state, lib, rest, null);
  if (!state.pending) return exiling === undefined ? askCards(state, lib, rest, asked) : askExile(state, lib, rest, asked, exiling);
  const chosen = (takeAnswers(state).answers[0] as AnswerOf<'chooseObjects'> | undefined)?.objs ?? [];
  const depth = state.agenda.length;
  let due = 0;
  if (exiling === undefined) due = chosen.filter((id) => use(state, lib, asked, id)).length;
  else for (const id of chosen) zones.moveObject(state, lib, makeMoveRequest(id, 'exile', 'effect'));
  // What a card chooses as it enters comes first (CR 614.12): this goes on beneath it, before the next player or the first turn.
  if (state.pending || state.agenda.length > depth) { state.agenda.splice(depth, 0, { ...rest, asked, exiling: due }); return true; }
  return askExile(state, lib, rest, asked, due);
}

/** Asks the player after this one in turn order, the first of them for null; false when there is none. */
function askNext(state: GameState, lib: CardLibrary, t: BeginTask, after: Seat | null): boolean {
  const place = (s: Seat): number => (s - state.turn.startingPlayer + state.seats) % state.seats;
  const seat = apnapOrder(state, state.turn.startingPlayer).find((s) => after === null || place(s) > place(after));
  return seat !== undefined && askCards(state, lib, t, seat);
}

function askCards(state: GameState, lib: CardLibrary, t: BeginTask, seat: Seat): boolean {
  const from = usable(state, lib, seat);
  ask(state, makePrompt(state, {
    seat, title: 'taking actions with their opening hand', private: true,
    body: { k: 'chooseObjects', from, min: 0, max: from.length, text: from.length === 0
      ? 'Before the first turn: no card of your opening hand has anything to do now.'
      : 'Before the first turn: choose the cards of your opening hand to use now: put onto the battlefield, or revealed, as each of them says.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, asked: seat, stage: t.stage + 1 });
  return true;
}

/** "If you do, exile a card from your hand": a card for each that was put there, by the same player at once (CR 103.6a, 608.2c); then the next player. */
function askExile(state: GameState, lib: CardLibrary, t: BeginTask, seat: Seat, due: number): boolean {
  const hand = zoneList(state, 'hand', seat);
  const n = Math.min(due, hand.length);
  if (n === 0) return askNext(state, lib, t, seat);
  ask(state, makePrompt(state, {
    seat, title: 'taking actions with their opening hand', private: true,
    body: { k: 'chooseObjects', from: [...hand], min: n, max: n, text: 'Exile ' + (n === 1 ? 'a card' : n + ' cards') + ' from your hand.' },
    default: { k: 'chooseObjects', objs: hand.slice(0, n) },
  }), { ...t, asked: seat, exiling: due, stage: t.stage + 1 });
  return true;
}

/** Uses a card; whether a card of the hand is to be exiled for it. */
function use(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId): boolean {
  const obj = findObject(state, id);
  const rule = obj?.zone === 'hand' && obj.owner === seat ? openingRule(state, lib, id) : null;
  if (!obj || !rule) return false;
  if (!rule.later) {
    const r = zones.moveObject(state, lib, makeMoveRequest(id, 'battlefield', 'effect', { controller: seat, ...(rule.counter ? { counters: { [rule.counter]: 1 } } : {}) }));
    return rule.exiles === true && r.k === 'moved';
  }
  showInHand(state, id, 'all');
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [id] });
  // CR 603.7: a delayed triggered ability, of the player who revealed the card.
  state.delayed.push({
    id: newId(state, 'd', (x) => state.delayed.some((d) => d.id === x)), created: state.eventSeq, controller: seat, source: id,
    when: rule.later.when, effect: rule.later.effect, bindings: {}, once: true, duration: 'permanent', confidence: 'understood',
    text: chars(state, lib, id).name + ', revealed from the opening hand',
  });
  return false;
}
