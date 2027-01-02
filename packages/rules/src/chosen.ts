// What was chosen for a permanent as it entered the battlefield: "As ~ enters, choose a color" (a
// creature type, a card name, a player, an opponent, one of two anchor words), CR 614.12.
//
// The choice is kept on the object itself (GameObject.chosen), under the keys of Chosen. It is
// linked to that object alone (CR 607.2d): a new object has none (any zone change, CR 400.7), and
// a copy does not copy it (CR 707.2: a choice is not a copiable value), it makes its own as it
// enters. It is public. The other abilities of the card read it from here: "the chosen color",
// "creatures of the chosen type", "the chosen player", and an anchor word's ability, which the
// permanent has only while that word is the one chosen (CR 614.12b).
//
// This file is data only (no engine module is imported at run time but state.ts): the question
// itself is enterChoice.ts.
import type { Color } from '@proxytable/shared';
import type { AbilityIR, ObjectFilter } from './ir.js';
import type { Derived, GameObject, GameState, Json, ObjId, Seat } from './state.js';
import { hasSubtype } from './state.js';

/** The choices a permanent remembers. types: one or more creature types ("choose two creature types"). player: also a chosen opponent. */
export interface Chosen { color?: Color; types?: string[]; player?: Seat; /** The other one of "choose two players". */ second?: Seat; word?: string; name?: string; /** The type of mana last noted (StepIR noteMana), which may be colorless. */ noted?: string }

const COLORS5: readonly string[] = ['W', 'U', 'B', 'R', 'G'];
const COLOR_WORDS: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
/** The card types a permanent may ask for as it enters (CR 205.2a). */
export const CHOSEN_CARD_TYPES: readonly string[] = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];

const BASIC_TYPES: readonly string[] = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const OTHER_LAND_TYPES: readonly string[] = ['Cave', 'Desert', 'Gate', 'Lair', 'Locus', 'Mine', 'Planet', 'Power-Plant', 'Sphere', 'Tower', 'Town', "Urza's"];
/** The land types a player may choose among (CR 205.3i, 305.6). */
export const landTypesToChoose = (basic: boolean): string[] => (basic ? [...BASIC_TYPES] : [...BASIC_TYPES, ...OTHER_LAND_TYPES]);

/** Bounds on what a choice may hold, so a fix or a typed answer cannot make the state absurd. */
export const MAX_CHOSEN_TEXT = 100;
export const MAX_CHOSEN_TYPES = 5;

const text = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\s+/g, ' ').trim();
  return t !== '' && t.length <= MAX_CHOSEN_TEXT ? t : undefined;
};

/** A creature type as it is written: each word with a capital ("elf" is Elf, CR 205.3m). */
export const typeWord = (v: string): string => v.replace(/\s+/g, ' ').trim().split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** A choice read from stored or sent data: only what is well formed is kept. */
export function readChosen(raw: unknown): Chosen {
  const out: Chosen = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.color === 'string' && COLORS5.includes(r.color)) out.color = r.color as Color;
  if (Array.isArray(r.types)) {
    const types: string[] = [];
    for (const x of r.types) {
      const t = text(x);
      if (t !== undefined && types.length < MAX_CHOSEN_TYPES && !types.some((y) => y.toLowerCase() === t.toLowerCase())) types.push(typeWord(t));
    }
    if (types.length > 0) out.types = types;
  }
  if (typeof r.player === 'number' && Number.isInteger(r.player) && r.player >= 0) out.player = r.player;
  if (typeof r.second === 'number' && Number.isInteger(r.second) && r.second >= 0) out.second = r.second;
  const word = text(r.word);
  if (word !== undefined) out.word = word;
  const name = text(r.name);
  if (name !== undefined) out.name = name;
  if (typeof r.noted === 'string' && [...COLORS5, 'C'].includes(r.noted)) out.noted = r.noted;
  return out;
}

/** What was chosen for an object; nothing for an object that is gone. */
export function chosenOf(obj: Pick<GameObject, 'chosen'> | Pick<Derived, 'chosen'> | null | undefined): Chosen {
  return obj && obj.chosen ? readChosen(obj.chosen) : {};
}

export const hasChoice = (c: Chosen): boolean => Object.keys(c).length > 0;

/** Stores a choice on a permanent, in place of what was there. */
export function writeChosen(obj: GameObject, c: Chosen): void {
  obj.chosen = { ...readChosen(c) } as Record<string, Json>;
}

/** Whether an ability exists for a permanent with this choice: every ability but an anchor word's whose word was not chosen (CR 614.12b). */
export function wordHolds(a: AbilityIR, c: Chosen): boolean {
  return a.onlyIfWord === undefined || (c.word !== undefined && c.word.toLowerCase() === a.onlyIfWord.toLowerCase());
}

/**
 * The object's computed values with its choice: the abilities of an anchor word that was not
 * chosen are left out (CR 614.12b), and the choice is noted so that last known information keeps
 * it (CR 608.2h). characteristics.ts calls this on the copiable values, before the layers.
 */
export function applyChosen(d: Derived, obj: GameObject): void {
  const anchored = d.abilities.some((a) => a.ir.onlyIfWord !== undefined);
  if (!anchored && Object.keys(obj.chosen).length === 0) return;
  const c = chosenOf(obj);
  if (anchored) d.abilities = d.abilities.filter((a) => wordHolds(a.ir, c));
  if (hasChoice(c)) d.chosen = { ...c } as Record<string, Json>;
}

/** True when a filter asks about a choice ("of the chosen type"). */
export function asksChosen(f: ObjectFilter): boolean {
  return f.chosenType !== undefined || f.chosenColor !== undefined || f.chosenName !== undefined;
}

/**
 * The choice a filter said from source speaks of: the source's own while it is there, or the one it
 * last had (lki, CR 608.2h). Nothing when neither is known: such a filter then fits nothing.
 */
export function chosenFor(state: GameState, source: ObjId | null, lki?: Pick<Derived, 'chosen'> | null): Chosen {
  const now = source !== null ? state.objects[source] : undefined;
  return now ? chosenOf(now) : chosenOf(lki ?? null);
}

/** Whether d passes the parts of f that ask about a choice. Nothing chosen: nothing fits, nothing is guessed. */
export function chosenFits(f: ObjectFilter, d: Pick<Derived, 'types' | 'subtypes' | 'colors' | 'name'>, c: Chosen): boolean {
  // A card type ("choose artifact, creature, or sorcery") is asked of the card types, any other word of the subtypes.
  if (f.chosenType && !(c.types ?? []).some((t) => (CHOSEN_CARD_TYPES.includes(t.toLowerCase()) ? (d.types as readonly string[]).includes(t.toLowerCase()) : hasSubtype(d, t)))) return false;
  if (f.chosenColor && !(c.color !== undefined && d.colors.includes(c.color))) return false;
  if (f.chosenName && !(c.name !== undefined && d.name.toLowerCase() === c.name.toLowerCase())) return false;
  return true;
}

/**
 * v, the instructions still to come of an ability that has just chosen something as it resolves (CR
 * 608.2d), with the choice written into them: a color, a type or a name is from here on that one,
 * whatever the ability's source has chosen for itself or chooses later. A spell keeps its choice on itself too,
 * but what it makes (an emblem, a token, a delayed trigger, an ability it grants) outlives it and has chosen nothing. kind: what a card must be to have the name ("a nonland card name", CR 201.4a).
 */
export function pinChosen<T>(v: T, c: Chosen, kind?: ObjectFilter): T {
  if (Array.isArray(v)) return v.map((x) => pinChosen(x, c, kind)) as T;
  if (typeof v !== 'object' || v === null) return v;
  const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pinChosen(x, c, kind)])) as Record<string, unknown>;
  const also = (f: Record<string, unknown>, key: string): void => {
    // A description that says something of the kind already must fit both.
    if (out[key] === undefined) Object.assign(out, f);
    else out.not = { anyOf: [{ not: f }, ...(out.not === undefined ? [] : [out.not])] };
  };
  if (out.chosenColor === true && c.color !== undefined) { delete out.chosenColor; also({ colors: [c.color] }, 'colors'); }
  if (out.chosenType === true && c.types !== undefined) { delete out.chosenType; also({ subtypes: [...c.types] }, 'subtypes'); }
  if (out.chosenName === true && c.name !== undefined) { delete out.chosenName; also({ name: c.name }, 'name'); if (kind) out.not = { anyOf: [{ not: kind }, ...(out.not === undefined ? [] : [out.not])] }; }
  if (out.op === 'addMana' && out.choices === 'chosenColor' && c.color !== undefined) out.choices = [[c.color]];
  return out as T;
}

/** "Landwalk of the chosen type" (CR 702.14a), and what is given for it: the land type that was chosen, named outright; nothing while none was. */
export const ofChosenLand = (a: AbilityIR): boolean => a.kind === 'keyword' && a.kw === 'landwalkOf' && a.filter?.chosenType === true;
export const landsNamed = (abilities: readonly AbilityIR[], types: readonly string[] | undefined): AbilityIR[] => abilities.flatMap((a): AbilityIR[] => {
  if (a.kind !== 'keyword' || !ofChosenLand(a)) return [a];
  const { chosenType: _c, ...rest } = a.filter ?? {};
  return types === undefined ? [] : [{ ...a, filter: { ...rest, subtypes: [...types] } }];
});

/** What "one mana of the chosen color" can make for a permanent: its chosen colour, or nothing while none was chosen (CR 106.5). */
export function manaOfChosen(d: Pick<Derived, 'chosen'>): string[][] {
  const { color, noted } = chosenOf(d);
  if (noted !== undefined) return [[noted]];
  return color === undefined ? [] : [[color]];
}

/** A choice in words, for the log and the card: "red", "Elf and Goblin", "Dawn", a player by who(). */
export function chosenWords(c: Chosen, who: (seat: Seat) => string = (s) => 'player ' + (s + 1)): string {
  const parts: string[] = [];
  if (c.word !== undefined) parts.push(c.word);
  if (c.noted !== undefined) parts.push((COLOR_WORDS[c.noted] ?? 'colorless') + ' mana');
  if (c.color !== undefined) parts.push(COLOR_WORDS[c.color] ?? c.color);
  if (c.types !== undefined) parts.push(c.types.join(' and '));
  if (c.name !== undefined) parts.push('"' + c.name + '"');
  const seats = [c.player, c.second].filter((s) => s !== undefined);
  if (seats.length > 0) parts.push(seats.map(who).join(' and '));
  return parts.join(', ');
}

/** What is wrong with a choice a player sent (a fix): null when it is well formed. An empty choice clears. */
export function chosenProblem(raw: unknown, seats: number): string | null {
  const bad = 'That is not a choice a permanent can remember.';
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return bad;
  const allowed = ['color', 'types', 'player', 'word', 'name'];
  if (Object.keys(raw).some((k) => !allowed.includes(k))) return bad;
  const c = readChosen(raw);
  if (Object.keys(c).length !== Object.keys(raw).length) return bad;
  if (Array.isArray((raw as { types?: unknown[] }).types) && (c.types ?? []).length !== (raw as { types: unknown[] }).types.length) return bad;
  if (c.player !== undefined && c.player >= seats) return 'There is no such player.';
  return null;
}
