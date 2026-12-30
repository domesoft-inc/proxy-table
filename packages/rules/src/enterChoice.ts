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
import { chosenOf, chosenWords, typeWord, writeChosen } from './chosen.js';
import type { Chosen } from './chosen.js';
import { emit } from './events.js';
import type { ReplacementOutcome } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Prompt } from './prompts.js';
import type { Derived, GameState, ObjId, Seat, Task } from './state.js';
import { COLORS, apnapOrder, findObject, opponentsOf } from './state.js';

type Choice = Extract<ReplacementOutcome, { k: 'chooseAsEnters' }>;

/** The choices a permanent with these abilities makes as it enters, one entry for each thing asked ("two creature types" is two). */
export function enterChoices(d: Pick<Derived, 'abilities'>): Choice[] {
  const out: Choice[] = [];
  for (const a of d.abilities) {
    const ir = a.ir;
    if (ir.kind !== 'replacement' || ir.conf !== 'understood' || ir.rep.event !== 'enter' || ir.rep.apply.k !== 'chooseAsEnters') continue;
    if (ir.rep.match.what !== undefined && ir.rep.match.what !== 'self') continue;
    const times = ir.rep.apply.of === 'creatureType' ? Math.max(1, Math.min(5, Math.floor(ir.rep.apply.n ?? 1))) : 1;
    for (let i = 0; i < times; i++) out.push(ir.rep.apply);
  }
  return out;
}

/** Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top. */
function queue(state: GameState, t: Task): void {
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** CR 614.12: queues the choices of a permanent that has just entered. Its abilities are read as it is on the battlefield (a copy has those of what it copies, CR 707.2). */
export function chooseAfterEntering(state: GameState, lib: CardLibrary, id: ObjId): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || obj.status.faceDown) return;
  if (enterChoices(chars(state, lib, id)).length > 0) queue(state, { k: 'custom', module: 'zones', name: 'enterChoice', stage: 0, memo: { obj: id, at: 0 } });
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

/** Creature types and card names everyone can see, to offer beside typing one: never anything from a hidden zone. */
function seen(state: GameState, lib: CardLibrary, what: 'types' | 'names'): string[] {
  const out: string[] = [];
  const add = (v: string): void => { if (v !== '' && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v); };
  for (const zone of ['battlefield', 'graveyard', 'exile', 'command', 'stack'] as const) {
    for (const d of allChars(state, lib, zone)) {
      if (d.faceDown || d.kind === 'ability' || d.kind === 'emblem') continue;
      if (what === 'names') add(d.name);
      else if ((d.types as string[]).some((t) => t === 'creature' || t === 'kindred' || t === 'tribal')) for (const s of d.subtypes) add(s);
    }
  }
  return out.sort((a, b) => a.localeCompare(b)).slice(0, 60);
}

/** The question for one choice, or the answer itself when there is nothing to choose between. */
function question(state: GameState, lib: CardLibrary, d: Derived, c: Choice, have: Chosen): { prompt: Prompt } | { set: Chosen } | null {
  const seat = d.controller;
  const base = { seat, for: d.id, title: 'making a choice as ' + d.name + ' enters' };
  const lead = 'As ' + d.name + ' enters: ';
  switch (c.of) {
    case 'color':
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseColor', options: COLORS.filter((x) => x !== c.except), text: lead + 'choose a color.' }, default: { k: 'chooseColor', color: c.except === 'W' ? 'U' : 'W' } }) };
    case 'creatureType': {
      const taken = (have.types ?? []).map((t) => t.toLowerCase());
      const options = seen(state, lib, 'types').filter((t) => !taken.includes(t.toLowerCase()));
      const fallback = options[0] ?? ['Human', 'Elf', 'Goblin', 'Zombie', 'Wizard', 'Soldier'].find((t) => !taken.includes(t.toLowerCase())) ?? 'Human';
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options, free: true, text: lead + 'choose a' + (taken.length > 0 ? 'nother' : '') + ' creature type (one shown, or type any other).' }, default: { k: 'chooseType', type: fallback } }) };
    }
    case 'cardName': {
      const options = seen(state, lib, 'names');
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options, free: true, text: lead + 'choose a card name (one shown, or type any other).' }, default: { k: 'chooseType', type: options[0] ?? d.name } }) };
    }
    case 'player': case 'opponent': {
      const options = c.of === 'opponent' ? opponentsOf(state, seat) : apnapOrder(state);
      // CR 800.4a: nobody left to choose.
      if (options.length === 0) return null;
      if (options.length === 1) return { set: { player: options[0] as Seat } };
      return { prompt: makePrompt(state, { ...base, body: { k: 'choosePlayer', options, text: lead + 'choose ' + (c.of === 'opponent' ? 'an opponent.' : 'a player.') }, default: { k: 'choosePlayer', seat: options[0] as Seat } }) };
    }
    case 'cardType': case 'word': {
      const options = [...(c.options ?? [])];
      if (options.length === 0) return null;
      if (options.length === 1) return { set: c.of === 'cardType' ? { types: [options[0] as string] } : { word: options[0] as string } };
      return { prompt: makePrompt(state, { ...base, body: { k: 'chooseType', options, free: false, text: lead + 'choose ' + options.slice(0, -1).join(', ') + ' or ' + options[options.length - 1] + '.' }, default: { k: 'chooseType', type: options[0] as string } }) };
    }
  }
}

/** Remembers a choice on the permanent and says it to the table: the choice is public (CR 614.12). */
function remember(state: GameState, d: Derived, more: Chosen): void {
  const obj = findObject(state, d.id);
  if (!obj) return;
  const have = chosenOf(obj);
  const types = more.types ? [...(have.types ?? []), ...more.types] : have.types;
  writeChosen(obj, { ...have, ...more, ...(types ? { types } : {}) });
  // A player is said by name (the log's own event for a chosen player); anything else in words.
  if (more.player !== undefined) emit(state, 'public', { k: 'chosen', seat: d.controller, player: more.player });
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
      if (c) {
        if (answer.k === 'chooseColor' && c.of === 'color') remember(state, d, { color: answer.color });
        else if (answer.k === 'choosePlayer' && (c.of === 'player' || c.of === 'opponent')) remember(state, d, { player: answer.seat });
        else if (answer.k === 'chooseType' && answer.type.trim() !== '') {
          if (c.of === 'cardType') remember(state, d, { types: [(c.options ?? []).find((o) => o === answer.type) ?? (c.options ?? [])[0] ?? answer.type] });
          else if (c.of === 'creatureType') remember(state, d, { types: [typeWord(answer.type)] });
          else if (c.of === 'cardName') remember(state, d, { name: answer.type.trim() });
          else if (c.of === 'word') remember(state, d, { word: (c.options ?? []).find((o) => o === answer.type) ?? answer.type });
        }
      }
    }
    queue(state, { k: 'custom', module: 'zones', name: 'enterChoice', stage: 0, memo: { obj: id, at: at + 1 } });
    return;
  }
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, id);
  const all = enterChoices(d);
  for (let i = at; i < all.length; i++) {
    const q = question(state, lib, d, all[i] as Choice, chosenOf(obj));
    if (q === null) continue;
    if ('set' in q) { remember(state, d, q.set); continue; }
    ask(state, q.prompt, { ...t, stage: 1, memo: { obj: id, at: i } });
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
