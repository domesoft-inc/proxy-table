// Actions from the opening hand (CR 103.6): "If ~ is in your opening hand, you may begin the game with
// it on the battlefield" (103.6a) and "You may reveal ~ from your opening hand. If you do, ..." (103.6b).
// Once the mulligans are over and before the first turn (turn.ts, the 'beginGame' task), the starting
// player and then the others in turn order choose which of these cards they use.
//
// Hidden information (CR 402.3): when anyone holds such a card, every player is asked, each in private,
// so that nobody learns who held one and kept it to themselves.
import type { Color } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { choosesColor, dealHands } from './commander.js';
import { emit } from './events.js';
import { showInHand } from './hidden.js';
import type { RuleModIR } from './ir.js';
import type { CardLibrary } from './library.js';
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
  if (t.card !== undefined) {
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

/** What this card lets its owner do with it from their opening hand, or null. */
function openingRule(state: GameState, lib: CardLibrary, id: ObjId): OpeningRule | null {
  for (const { ir } of chars(state, lib, id).abilities) {
    if (ir.kind === 'static') for (const m of ir.mods) if ('rule' in m && m.rule.k === 'openingHand') return m.rule;
  }
  return null;
}

/** The cards of a seat's hand it may use so, in hand order. */
const usable = (state: GameState, lib: CardLibrary, seat: Seat): ObjId[] => zoneList(state, 'hand', seat)
  .filter((id) => { const r = openingRule(state, lib, id); return r !== null && !(r.notFirst && state.turn.startingPlayer === seat); });

/** The questions before the first turn: true while one waits, false when the game can begin. */
export function openingActions(state: GameState, lib: CardLibrary, t: BeginTask): boolean {
  const order = apnapOrder(state, state.turn.startingPlayer);
  let at = t.stage;
  if (at === 0 && !order.some((s) => usable(state, lib, s).length > 0)) return false;
  if (at > 0) {
    const { prompts, answers } = takeAnswers(state);
    const seat = prompts[0]?.seat;
    const chosen = (answers[0] as AnswerOf<'chooseObjects'> | undefined)?.objs ?? [];
    if (seat !== undefined && t.exiling) for (const id of chosen) zones.moveObject(state, lib, makeMoveRequest(id, 'exile', 'effect'));
    else if (seat !== undefined) {
      const due = chosen.filter((id) => use(state, lib, seat, id)).length;
      // "If you do, exile a card from your hand": a card for each that was put there, by the same player at once (CR 103.6a, 608.2c).
      const hand = zoneList(state, 'hand', seat);
      const n = Math.min(due, hand.length);
      if (n > 0) {
        ask(state, makePrompt(state, {
          seat, title: 'taking actions with their opening hand', private: true,
          body: { k: 'chooseObjects', from: [...hand], min: n, max: n, text: 'Exile ' + (n === 1 ? 'a card' : n + ' cards') + ' from your hand.' },
          default: { k: 'chooseObjects', objs: hand.slice(0, n) },
        }), { ...t, exiling: true });
        return true;
      }
    }
  }
  delete t.exiling;
  const seat = order[at];
  if (seat === undefined) return false;
  const from = usable(state, lib, seat);
  at += 1;
  ask(state, makePrompt(state, {
    seat, title: 'taking actions with their opening hand', private: true,
    body: { k: 'chooseObjects', from, min: 0, max: from.length, text: from.length === 0
      ? 'Before the first turn: no card of your opening hand has anything to do now.'
      : 'Before the first turn: choose the cards of your opening hand to use now: put onto the battlefield, or revealed, as each of them says.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: at });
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
