// The question "As ~ enters, choose ..." (CR 614.12): a colour, a creature type, a card name, a
// player, an opponent, or one of the anchor words the card offers. chosen.ts keeps the answer on
// the permanent and says what reads it.
//
// The rules have the choice made before the permanent is on the battlefield (a replacement effect,
// CR 614.1c). Here, as for riot and for a planeswalker's unknown loyalty (keywordEnters.ts,
// zones.askLoyalty), zones.ts calls chooseAfterEntering once the permanent has entered and the
// question is the next thing the agenda runs: before state-based actions are next checked and
// before any trigger is put on the stack, so nothing sees the permanent between entering and the
// answer, and nobody can respond in between. A permanent a fix places is not asked: the fix tool
// sets its choice (fix.ts 'choice').
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { allChars, chars } from './characteristics.js';
import { isCreatureType } from './creatureTypes.js';
import { chosenOf, chosenWords, typeWord, writeChosen } from './chosen.js';
import type { Chosen } from './chosen.js';
import { emit } from './events.js';
import type { Color } from '@proxytable/shared';
import type { ObjectFilter, ReplacementOutcome } from './ir.js';
import { matchBody } from './layers.js';
import { nextInt } from './rng.js';
import { nameKindText } from './text/grammar/searchTheirs.js';
import type { CardLibrary } from './library.js';
import type { Prompt } from './prompts.js';
import type { Derived, GameState, ObjId, Seat, Task } from './state.js';
import { COLORS, apnapOrder, findObject, opponentsOf } from './state.js';
import { enteringAfterChoice } from './replace.js';
import { deedAfterEntering } from './enterDeed.js';
import { putCounters } from './replaceTasks.js';

type Choice = Extract<ReplacementOutcome, { k: 'chooseAsEnters' }>;

/** The choices a permanent with these abilities makes as it enters, one entry for each thing asked ("two creature types" is two). */
export function enterChoices(d: Pick<Derived, 'abilities'>): Choice[] {
  const out: Choice[] = [];
  for (const a of d.abilities) {
    const ir = a.ir;
    if (ir.kind !== 'replacement' || ir.conf !== 'understood' || ir.rep.event !== 'enter' || ir.rep.apply.k !== 'chooseAsEnters') continue;
    if (ir.rep.match.what !== undefined && ir.rep.match.what !== 'self') continue;
    const times = ir.rep.apply.of === 'creatureType' ? Math.max(1, Math.min(5, Math.floor(ir.rep.apply.n ?? 1))) : ir.rep.apply.of === 'player' && ir.rep.apply.n === 2 ? 2 : 1;
    for (let i = 0; i < times; i++) out.push(ir.rep.apply);
  }
  return out;
}

/** Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top. */
function queue(state: GameState, t: Task): void {
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** CR 614.12: queues the choices of a permanent that has just entered; group: what entered in the same moment. Its abilities are read as it is on the battlefield (a copy has those of what it copies, CR 707.2). */
export function chooseAfterEntering(state: GameState, lib: CardLibrary, id: ObjId, group: readonly ObjId[]): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || obj.status.faceDown) return;
  deedAfterEntering(state, lib, id);
  if (enterChoices(chars(state, lib, id)).length === 0) return;
  // What waits for its own choice entered together with this one: neither's effects are there for the other (CR 614.12).
  const beside: ObjId[] = group.filter((x) => x !== id);
  for (const t of state.agenda) {
    if (t.k !== 'custom' || t.name !== 'enterChoice' || typeof t.memo.obj !== 'string') continue;
    if (!beside.includes(t.memo.obj)) beside.push(t.memo.obj);
    t.memo.beside = [...besideOf(t), id];
  }
  queue(state, { k: 'custom', module: 'zones', name: 'enterChoice', stage: 0, memo: { obj: id, at: 0, beside } });
}

const besideOf = (t: Task): ObjId[] => (Array.isArray(t.memo.beside) ? t.memo.beside.filter((x): x is ObjId => typeof x === 'string') : []);

/** Remembers a choice, and has what only now applies to the permanent as it enters apply: "each other creature you control of the chosen type enters with an additional +1/+1 counter on it" (CR 616.1f). */
function settle(state: GameState, lib: CardLibrary, d: Derived, more: Chosen, beside: readonly ObjId[], random = false): void {
  remember(state, d, more, random);
  const late = enteringAfterChoice(state, lib, d, beside);
  const obj = findObject(state, d.id);
  if (obj && late.tapped) obj.status.tapped = true;
  if (obj && late.untapped) obj.status.tapped = false;
  for (const c of late.counters) putCounters(state, lib, d.id, c.kind, c.n, undefined, 0, undefined, false, true);
}

/** The types a player is offered: those everyone can see, and one to fall back on. */
export function typesToOffer(state: GameState, lib: CardLibrary): { options: string[]; fallback: string } {
  const options = seen(state, lib, 'types');
  return { options, fallback: options[0] ?? 'Human' };
}

/** "Choose a creature type. ..." of a resolving spell (CR 608.2d): remembered on the spell, for the rest of what it says. */
export function rememberType(state: GameState, spell: ObjId, type: string): void {
  const obj = findObject(state, spell);
  if (obj) writeChosen(obj, { ...chosenOf(obj), types: [typeWord(type)] });
}

/** "Choose a color. ..." of a resolving spell (CR 608.2d): the same. */
export function rememberColor(state: GameState, spell: ObjId, color: Color): void {
  const obj = findObject(state, spell);
  if (obj) writeChosen(obj, { ...chosenOf(obj), color });
}

/** The card names a player is offered, those everyone can see that fit what is asked for (CR 201.4a), and one to fall back on: first of all a card of an opponent. */
export function namesToOffer(state: GameState, lib: CardLibrary, seat: Seat, kind?: ObjectFilter): { options: string[]; fallback: string } {
  const open = (['battlefield', 'graveyard', 'exile', 'command', 'stack'] as const).flatMap((zone) => allChars(state, lib, zone))
    .filter((d) => d.kind === 'card' && !d.faceDown && d.name !== '' && (kind === undefined || matchBody(state, kind, d, seat, null)));
  const options = [...new Set(open.map((d) => d.name))].sort((a, b) => a.localeCompare(b)).slice(0, 60);
  return { options, fallback: open.find((d) => d.owner !== seat)?.name ?? options[0] ?? 'Nothing' };
}

/** "Choose a nonland card name. ..." of a resolving spell (CR 608.2d): remembered on the spell, for the rest of what it says. */
export function rememberName(state: GameState, spell: ObjId, name: string): void {
  const obj = findObject(state, spell);
  if (obj) writeChosen(obj, { ...chosenOf(obj), name });
}

/** Creature types and card names everyone can see, to offer beside typing one: never anything from a hidden zone. */
function seen(state: GameState, lib: CardLibrary, what: 'types' | 'names'): string[] {
  const out: string[] = [];
  const add = (v: string): void => { if (v !== '' && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v); };
  for (const zone of ['battlefield', 'graveyard', 'exile', 'command', 'stack'] as const) {
    for (const d of allChars(state, lib, zone)) {
      if (d.faceDown || d.kind === 'ability' || d.kind === 'emblem') continue;
      if (what === 'names') add(d.name);
      else if ((d.types as string[]).some((t) => t === 'creature' || t === 'kindred' || t === 'tribal')) for (const s of d.subtypes.filter(isCreatureType)) add(s);   // a type of its other card types is none (CR 205.3m)
    }
  }
  return out.sort((a, b) => a.localeCompare(b)).slice(0, 60);
}

/** The question for one choice, or the answer itself when there is nothing to choose between. */
function question(state: GameState, lib: CardLibrary, d: Derived, c: Choice, have: Chosen): { prompt: Prompt } | { set: Chosen; random?: true } | null {
  const seat = d.controller;
  const base = { seat, for: d.id, title: 'making a choice as ' + d.name + ' enters' };
  const lead = 'As ' + d.name + ' enters: ';
  switch (c.of) {
    case 'color':
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseColor', options: COLORS.filter((x) => x !== c.except), text: lead + 'choose a color.' }, default: { k: 'chooseColor', color: c.except === 'W' ? 'U' : 'W' } }) };
    case 'creatureType': {
      if (c.options) return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options: [...c.options], free: false, text: lead + 'choose ' + c.options.slice(0, -1).join(', ') + ' or ' + c.options[c.options.length - 1] + '.' }, default: { k: 'chooseType', type: c.options[0] as string } }) };
      const taken = (have.types ?? []).map((t) => t.toLowerCase());
      const options = seen(state, lib, 'types').filter((t) => !taken.includes(t.toLowerCase()));
      const fallback = options[0] ?? ['Human', 'Elf', 'Goblin', 'Zombie', 'Wizard', 'Soldier'].find((t) => !taken.includes(t.toLowerCase())) ?? 'Human';
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options, free: true, text: lead + 'choose a' + (taken.length > 0 ? 'nother' : '') + ' creature type (one shown, or type any other).' }, default: { k: 'chooseType', type: fallback } }) };
    }
    case 'cardName': {
      const { options, fallback } = c.kind ? namesToOffer(state, lib, seat, c.kind) : { options: seen(state, lib, 'names'), fallback: undefined };
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options, free: true, text: lead + 'choose ' + nameKindText(c.kind) + ' (one shown, or type any other).' }, default: { k: 'chooseType', type: fallback ?? options[0] ?? d.name } }) };
    }
    case 'player': case 'opponent': {
      const first = c.n === 2 ? have.player : undefined;
      const options = (c.of === 'opponent' ? opponentsOf(state, seat) : apnapOrder(state)).filter((s) => s !== first);
      // CR 800.4a: nobody left to choose.
      if (options.length === 0) return null;
      if (options.length === 1) return { set: first === undefined ? { player: options[0] as Seat } : { second: options[0] as Seat } };
      return { prompt: makePrompt(state, { ...base, body: { k: 'choosePlayer', options, text: lead + 'choose ' + (c.of === 'opponent' ? 'an opponent.' : c.n === 2 ? (first === undefined ? 'the first of two players.' : 'the second player.') : 'a player.') }, default: { k: 'choosePlayer', seat: options[0] as Seat } }) };
    }
    case 'cardType': case 'word': {
      const options = [...(c.options ?? [])];
      if (options.length === 0) return null;
      if (options.length === 1) return { set: c.of === 'cardType' ? { types: [options[0] as string] } : { word: options[0] as string } };
      if (c.random && c.of === 'cardType') return { set: { types: [options[nextInt(state, options.length)] as string] }, random: true };
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options, free: false, text: lead + 'choose ' + options.slice(0, -1).join(', ') + ' or ' + options[options.length - 1] + '.' }, default: { k: 'chooseType', type: options[0] as string } }) };
    }
  }
}

/** Remembers a choice on the permanent and says it to the table: the choice is public (CR 614.12). */
function remember(state: GameState, d: Derived, more: Chosen, random = false): void {
  const obj = findObject(state, d.id);
  if (!obj) return;
  const have = chosenOf(obj);
  const types = more.types ? [...(have.types ?? []), ...more.types] : have.types;
  writeChosen(obj, { ...have, ...more, ...(types ? { types } : {}) });
  // A player is said by name (the log's own event for a chosen player); anything else in words.
  const who = more.player ?? more.second;
  // (Chance chose, not the player; whoever has seen what it chose can't take the action back, engine.ts isFinal.)
  if (random) emit(state, 'public', { k: 'random', seat: d.controller, what: 'enters', obj: d.id, text: chosenWords(more) });
  else if (who !== undefined) emit(state, 'public', { k: 'chosen', seat: d.controller, player: who });
  else emit(state, 'public', { k: 'choice', seat: d.controller, text: chosenWords(more) + ' for ' + d.name });
}

/** The 'enterChoice' task: stage 0 asks the controller for the choice numbered at, stage 1 remembers the answer; then the next one. */
export function runEnterChoice(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const at = typeof t.memo.at === 'number' ? t.memo.at : 0;
  const obj = findObject(state, id);
  if (t.stage >= 1 && state.pending) {
    const answer = takeAnswers(state).answers[0];
    if (obj && obj.zone === 'battlefield' && answer) {
      const d = chars(state, lib, id);
      const c = enterChoices(d)[at];
      const put = (more: Chosen): void => settle(state, lib, d, more, besideOf(t));
      if (c) {
        if (answer.k === 'chooseColor' && c.of === 'color') put({ color: answer.color });
        else if (answer.k === 'choosePlayer' && (c.of === 'player' || c.of === 'opponent')) put(c.n === 2 && chosenOf(obj).player !== undefined ? { second: answer.seat } : { player: answer.seat });
        else if (answer.k === 'chooseType' && answer.type.trim() !== '') {
          if (c.of === 'cardType') put({ types: [(c.options ?? []).find((o) => o === answer.type) ?? (c.options ?? [])[0] ?? answer.type] });
          else if (c.of === 'creatureType') put({ types: [typeWord(answer.type)] });
          else if (c.of === 'cardName') put({ name: answer.type.trim() });
          else if (c.of === 'word') put({ word: (c.options ?? []).find((o) => o === answer.type) ?? answer.type });
        }
      }
    }
    queue(state, { k: 'custom', module: 'zones', name: 'enterChoice', stage: 0, memo: { obj: id, at: at + 1, beside: besideOf(t) } });
    return;
  }
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  const all = enterChoices(d);
  for (let i = at; i < all.length; i++) {
    const q = question(state, lib, d, all[i] as Choice, chosenOf(obj));
    if (q === null) continue;
    if ('set' in q) { settle(state, lib, d, q.set, besideOf(t), q.random); continue; }
    ask(state, q.prompt, { ...t, stage: 1, memo: { obj: id, at: i, beside: besideOf(t) } });
    return;
  }
}

/**
 * "When ~ enters, choose Dawn or Dusk." (a triggered ability, as some cards word it): the word is
 * remembered on the source if it is still the permanent the ability came from (CR 400.7).
 */
export function rememberWord(state: GameState, lib: CardLibrary, source: ObjId | null, word: string): void {
  const obj = source !== null ? findObject(state, source) : undefined;
  if (!obj || obj.zone !== 'battlefield') return;
  writeChosen(obj, { ...chosenOf(obj), word });
}
