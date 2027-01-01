// What the most played cards do that no other instruction does (text/grammar/mostPlayed.ts reads them).
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { pay } from '../costs.js';
import { matchesObjectFilter } from '../layers.js';
import { cantBeMadeToSacrifice, lifeLocked } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { findObject, makeMoveRequest, playerOf } from '../state.js';
import * as zones from '../zones.js';
import { HELD } from '../text/grammar/mostPlayed.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, derivedOf, filterEnv, moveAll, objectsOf, players, topOf } from './context.js';
import { began, moveNoted } from './results.js';

/** Keeps what "it" is, as it is or last was, for a description further on. */
export function hold(run: Run, step: StepOf<'hold'>): Out {
  const d = derivedOf(run, step.what);
  if (d) run.st.bindings[HELD] = { lki: clone(d) };
  else delete run.st.bindings[HELD];
  return 'next';
}

/** "Double the value of X" (CR 107.3): of a spell still on the stack. */
/** "It adapts as though it had no +1/+1 counters on it" the next time this turn. */
export function adaptsFresh(run: Run, step: StepOf<'adaptsFresh'>): Out {
  for (const id of objectsOf(run, step.what)) { const o = findObject(run.state, id); if (o?.zone === 'battlefield') o.adaptsFresh = run.state.turn.number; }
  return 'next';
}

/** "Note the type of mana spent to pay this activation cost" (CR 106.1b, 602.2b): with more than one type spent, any of them, the last. */
export function noteMana(run: Run): Out {
  const source = run.self === null ? undefined : findObject(run.state, run.self);
  const spent = run.obj.stack?.paid.mana ?? [];
  const last = spent[spent.length - 1];
  if (source && last) source.chosen = { ...source.chosen, noted: last.type };
  return 'next';
}

export function doubleX(run: Run, step: StepOf<'doubleX'>): Out {
  for (const id of objectsOf(run, step.what)) {
    const st = findObject(run.state, id)?.stack;
    if (typeof st?.x === 'number') st.x *= 2;
  }
  return 'next';
}

/** Cards exiled from the top one after the other, until one is taken or two have the same name (CR 201.2a, 608.2c). */
export function exileUntilAlike(run: Run, _step: StepOf<'exileUntilAlike'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seen: ObjId[] = Array.isArray(memo.scr) ? [...(memo.scr as ObjId[])] : [];
  const nameOf = (id: ObjId): string | null => (findObject(state, id)?.zone === 'exile' ? chars(state, lib, id).name : null);
  if (answers) {
    const last = seen.at(-1);
    if (last !== undefined && answers[0]?.k === 'yesNo' && answers[0].yes) {
      if (findObject(state, last)?.zone === 'exile') memo.them = moveAll(run, [last], 'hand', 'effect');
      return 'next';
    }
  } else began(run, 'exiled');
  for (;;) {
    const top = topOf(state, run.you, 1);
    const [now] = top.length === 0 ? [] : moveNoted(run, 'exiled', top, 'exile', 'effect');
    if (now === undefined) return 'next';
    const name = nameOf(now);
    // It went somewhere else, or it has no name to compare: there is nothing here to put into the hand, or nothing alike.
    if (name === null) continue;
    if (name !== '' && seen.some((id) => nameOf(id) === name)) return 'next';
    seen.push(now);
    memo.scr = seen;
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'exiling cards one after another',
      body: { k: 'yesNo', text: 'You exiled ' + name + '. Put it into your hand? If not, the next card is exiled.' }, default: { k: 'yesNo', yes: true },
    }));
  }
}

/** Cards exiled from the top as often as the player wants, for a total mana value that must not go over max (CR 608.2c, 202.3). */
export function exileUpToTotal(run: Run, step: StepOf<'exileUpToTotal'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seen: ObjId[] = Array.isArray(memo.scr) ? [...(memo.scr as ObjId[])] : [];
  const total = (): number => seen.reduce((n, id) => n + (findObject(state, id)?.zone === 'exile' ? chars(state, lib, id).manaValue : 0), 0);
  const end = (): Out => { memo.aside = total() <= step.max ? seen.filter((id) => findObject(state, id)?.zone === 'exile') : []; return 'next'; };
  if (answers) {
    if (answers[0]?.k !== 'yesNo' || !answers[0].yes) return end();
    seen.push(...moveNoted(run, 'exiled', topOf(state, run.you, 1), 'exile', 'effect'));
    memo.scr = seen;
  } else began(run, 'exiled');
  // Over the limit no more card helps, and with no library left there is none.
  if (total() > step.max || topOf(state, run.you, 1).length === 0) return end();
  return askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title: 'exiling cards one after another',
    body: { k: 'yesNo', text: 'Exile the top card of your library? Cards exiled so far: ' + seen.length + ', total mana value ' + total() + ' (more than ' + step.max + ' and you may cast none of them).' },
    default: { k: 'yesNo', yes: total() + 3 <= step.max },
  }));
}

/** For each of the cards: so much life, or it goes on top of its owner's library (CR 119.4); all is said at once, and the cards are never shown. */
export function keptForLife(run: Run, step: StepOf<'keptForLife'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'hand');
  if (ids.length === 0) return 'next';
  const most = step.life === 0 ? ids.length : lifeLocked(state, lib, run.you, 'lose', 'payment') ? 0 : Math.min(ids.length, Math.floor(Math.max(0, playerOf(state, run.you).life) / step.life));
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing which cards to keep', private: true,
      body: { k: 'chooseObjects', from: ids, min: ids.length - most, max: ids.length, text: 'Choose the cards that go on top of your library, the top one last. You pay ' + step.life + ' life for each card you do not choose.' },
      default: { k: 'chooseObjects', objs: ids },
    }));
  }
  const back = [...new Set(chosenOf(answers, 0))].filter((id) => ids.includes(id));
  const kept = Math.min(most, ids.length - back.length);
  for (let i = 0; i < kept; i++) pay(state, run.you, step.life);
  for (const id of back) moveAll(run, [id], 'library', 'effect', { pos: 'top' });
  return 'next';
}

/** Out goes the one, in comes the other, at the same time (CR 608.2b): with either of them no longer a legal target nothing happens. */
export function tradeWithYard(run: Run, step: StepOf<'tradeWithYard'>): Out {
  const { state, lib } = run;
  const [out] = objectsOf(run, step.out).filter((id) => findObject(state, id)?.zone === 'battlefield');
  const [back] = objectsOf(run, step.in).filter((id) => findObject(state, id)?.zone === 'graveyard');
  run.memo.them = [];
  if (out === undefined || back === undefined) return 'next';
  const stays = cantBeMadeToSacrifice(state, lib, out);
  const moved = zones.moveObjects(state, lib, [...(stays ? [] : [makeMoveRequest(out, 'graveyard', 'sacrifice')]), makeMoveRequest(back, 'battlefield', 'effect', { controller: chars(state, lib, out).controller })]);
  const last = moved.at(-1);
  if (last?.k === 'moved' && last.obj !== null) run.memo.them = [last.obj];
  return 'next';
}

/** As many as you like of a player's cards that lie face up in exile, onto the battlefield under your control (CR 608.2d). */
export function takeFromExile(run: Run, step: StepOf<'takeFromExile'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  // "That player": the one aimed at, where a player was ("target opponent exiles ..., then you may put any number of land cards that player owns ...").
  const aimed = step.whose === 'thatPlayer' ? (run.obj.stack?.targets ?? []).flat().flatMap((x) => ('player' in x ? [x.player] : [])) : [];
  const owners = aimed.length > 0 ? aimed : players(run, step.whose);
  const from = allChars(state, lib, 'exile').filter((d) => { const o = findObject(state, d.id); return o?.kind === 'card' && !o.status.faceDown && owners.includes(o.owner) && matchesObjectFilter(state, step.filter, d, run.you, run.self, filterEnv(run)); }).map((d) => d.id);
  if (from.length === 0) return 'next';
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'putting exiled cards onto the battlefield',
      body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'Choose the cards to put onto the battlefield under your control.' }, default: { k: 'chooseObjects', objs: from },
    }));
  }
  run.memo.them = moveAll(run, chosenOf(answers, 0).filter((id) => from.includes(id)), 'battlefield', 'effect', { controller: run.you });
  return 'next';
}
