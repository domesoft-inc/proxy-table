// Paying crew's cost (CR 702.122a): "tap any number of untapped creatures you control with total
// power N or more". costs.ts asks here what the creatures chosen add up to, which ones to suggest,
// and whether an answer to the question is enough; keywordCrewSuspend.ts builds the ability.
import { chars } from './characteristics.js';
import { crewBonus, ruleBoard } from './rules.js';
import type { CardLibrary } from './library.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameState, ObjId } from './state.js';
import { findObject } from './state.js';

/** What the power is for, when it is not to crew: teamwork (CR 702.194a), where nothing that helps to crew counts, or saddling (CR 702.171a), where only what speaks of that does. */
export interface PowerFor { team?: true; saddle?: true }

/** The power one permanent adds (CR 208.3: a permanent that is no creature has none). */
function powerOf(state: GameState, lib: CardLibrary, id: ObjId, by?: PowerFor): number {
  if (!findObject(state, id)) return 0;
  const d = chars(state, lib, id);
  return (d.power ?? 0) + (by?.team ? 0 : crewBonus(state, ruleBoard(state, lib), d, by?.saddle));
}

/** The total power of these permanents, as they are now (CR 702.122a). */
export function totalPower(state: GameState, lib: CardLibrary, ids: readonly ObjId[], by?: PowerFor): number {
  return ids.reduce((n, id) => n + powerOf(state, lib, id, by), 0);
}

/**
 * The creatures to suggest for a total of need or more: the strongest first, as few as it takes.
 * null when all of them together do not reach it, so the cost cannot be paid.
 */
export function suggestCrew(state: GameState, lib: CardLibrary, from: readonly ObjId[], need: number, by?: PowerFor): ObjId[] | null {
  const ranked = from.map((id, at) => ({ id, at, p: powerOf(state, lib, id, by) })).sort((a, b) => b.p - a.p || a.at - b.at);
  const picked: ObjId[] = [];
  let sum = 0;
  for (const c of ranked) {
    if (sum >= need) break;
    if (c.p <= 0) break;
    picked.push(c.id);
    sum += c.p;
  }
  return sum >= need ? picked : null;
}

/** What the question says. */
export const crewText = (need: number): string => 'Choose untapped creatures to tap, with total power ' + need + ' or more';

/**
 * Why an answer to the crew question does not pay (CR 702.122a), or null: the creatures chosen
 * must add up to the total asked for. Any other question is none of this file's business.
 */
export function crewAnswerProblem(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null {
  if (prompt.body.k !== 'chooseObjects' || answer.k !== 'chooseObjects' || prompt.body.totalPower === undefined) return null;
  const have = totalPower(state, lib, answer.objs, prompt.body);
  return have >= prompt.body.totalPower ? null : 'Those creatures have total power ' + have + ': tap creatures with total power ' + prompt.body.totalPower + ' or more.';
}
