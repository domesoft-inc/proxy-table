// What a test reads off a table it has played on, by the names of the cards. play.ts hands all of it on.
import { chars } from '../characteristics.js';
import { legalActions } from '../engine.js';
import type { GameEvent } from '../events.js';
import { charsOnBoard } from '../rules.js';
import type { Prompt } from '../prompts.js';
import type { ObjId, Seat } from '../state.js';
import { findObject } from '../state.js';
import type { PlayTable } from './play.js';

/** The characteristics of a permanent or card by its name. */
export const now = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
/** The same, as characteristics.charsOnBoard() works them out. */
export const nowOnBoard = (t: PlayTable, name: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(name).id);
export const sizeOf = (t: PlayTable, name: string): [number | null, number | null] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };
export const powerOf = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
export const keywordsOf = (t: PlayTable, name: string): readonly string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
export const hasKeyword = (t: PlayTable, name: string, kw: string): boolean => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);
export const controllerNow = (t: PlayTable, name: string): Seat => chars(t.sc.state, t.sc.lib, t.sc.id(name)).controller;
/** Which of its abilities is the first activated one. */
export const firstActivated = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
/** The name of what it is attached to, if that is an object. */
export const attachedTo = (t: PlayTable, name: string): string | null => {
  const at = findObject(t.sc.state, t.sc.id(name))?.attachedTo;
  return at && 'obj' in at ? chars(t.sc.state, t.sc.lib, at.obj).name : null;
};
export const damageOn = (t: PlayTable, name: string): number => t.sc.find(name).damage;
export const isTapped = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;

export const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
export const zonesOf = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
/** The names on the battlefield, in the order they came. */
export const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
export const boardSorted = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
export const onBoard = (t: PlayTable, name: string): boolean => t.names(t.sc.state.zones.battlefield).includes(name);
/** What a seat controls by the objects' own word, without control-changing effects. */
export const boardOf = (t: PlayTable, seat: Seat): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat));
/** The permanents that have that name now. */
export const allNamed = (t: PlayTable, name: string): ObjId[] => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === name);
export const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
export const graveyard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
export const handNames = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.hand[seat] ?? []);
export const zoneNames = (t: PlayTable, zone: 'graveyard' | 'hand' | 'library', seat: Seat): string[] => t.names(t.sc.state.zones[zone][seat] ?? []);
/** A seat's library from the top down. */
export const libraryDown = (t: PlayTable, seat: Seat): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());

export const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
/** How many cards each player holds. */
export const handSizes = (t: PlayTable): number[] => t.sc.state.players.map((p) => t.hand(p.seat).length);
/** How much mana the first player has floating, and of which types. */
export const poolSize = (t: PlayTable): number => t.sc.state.players[0]!.pool.length;
export const poolTypes = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).sort().join('');
/** Whether that seat is offered to cast it. */
export const mayCast = (t: PlayTable, seat: Seat, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));

/** The first question that is open; a test that calls this knows there is one. */
export const openPrompt = (t: PlayTable): Prompt => t.sc.state.pending?.prompts[0] as Prompt;
/** The kinds of every question asked so far. */
export const askedKinds = (t: PlayTable): string[] => t.asked.map((p) => p.body.k);
/** How often something was left to the players. */
export const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
/** The words of every yes/no question asked so far. */
export const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
/** The words of every choice among objects asked so far. */
export const choices = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : []));

/** What happened of that kind: the body of each event. */
export const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
/** The same, whole events. */
export const eventsOf = (events: readonly GameEvent[], k: string): GameEvent[] => events.filter((ev) => ev.e.k === k);
export const triggersIn = (events: readonly GameEvent[]): number => events.filter((ev) => ev.e.k === 'trigger').length;
export const notes = (events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.e.k === 'note' ? [e.e.text] : []));
export const damageIn = (events: readonly GameEvent[]) => events.flatMap((e) => (e.e.k === 'damage' ? [e.e] : []));
/** Whether doing this throws, as the table does when the engine refuses an action. */
export const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
