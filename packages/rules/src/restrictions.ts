// When a spell may be cast and an ability activated beyond the usual timing (CR 601.3, 602.5):
// "Cast this spell only if ...", "Activate only during combat", "only twice each turn", "any
// player may activate this ability". casting.ts asks here, both for what it offers (legalActions)
// and when the action is taken; each answer is a sentence for the player. A fix asks nothing, so
// "Do it anyway" stays open (docs section 0.2).
import type { AbilityIR, AbilityOf } from './ir.js';
import type { CardLibrary } from './library.js';
import type { GameObject, GameState, ObjId, Seat, Step } from './state.js';
import { duringText } from './text/grammar/activateOnly.js';
import { condition } from './triggers.js';


/** Why the step being played is not one of during, or null (CR 602.5b, 601.3). */
function wrongStep(state: GameState, during: readonly Step[] | undefined, what: string): string | null {
  if (!during || during.includes(state.turn.step)) return null;
  return what + ' only during ' + duringText(during) + '.';
}

/** Whether the ability speaks of how often it was activated this turn: then every time is noted, as for one with a number of times a turn. */
export const asksHowOften = (ability: AbilityOf<'activated'>): boolean => JSON.stringify(ability.effect).includes('"activatedTimes"');

/**
 * Why the seat cannot activate this ability of the source now, beyond timing and costs, or null:
 * the steps it is limited to and how many times a turn (CR 602.5b). used: the source's usedAbilities.
 */
export function activationLimitProblem(state: GameState, ability: AbilityOf<'activated'>, index: number, used: readonly number[]): string | null {
  const step = wrongStep(state, ability.during, 'That ability can be activated');
  if (step !== null) return step;
  if (ability.perTurn !== undefined && used.filter((i) => i === index).length >= ability.perTurn) {
    return 'That ability can be activated only ' + (ability.perTurn === 2 ? 'twice' : ability.perTurn + ' times') + ' each turn.';
  }
  return null;
}

/**
 * Whether the seat is one who may activate the ability at all (CR 602.2): the controller of the
 * source (its owner where it has none), unless the ability says any player or any opponent may.
 * In a free-for-all every other player is an opponent (CR 102.2, 102.3).
 */
export function mayActivate(ability: AbilityOf<'activated'>, seat: Seat, controller: Seat): string | null {
  if (ability.who === 'anyPlayer') return null;
  if (ability.who === 'anyOpponent') return seat !== controller ? null : 'Only an opponent of its controller may activate that ability.';
  return seat === controller ? null : 'You do not control that.';
}

/**
 * Why the seat can't cast the card now by the card's own "Cast this spell only ..." (CR 601.3,
 * 101.2), or null. abilities: those of the face to cast. A condition the engine cannot judge
 * stops nothing: the players know.
 */
export function castOnlyProblem(state: GameState, lib: CardLibrary, seat: Seat, card: GameObject, name: string, abilities: readonly AbilityIR[]): string | null {
  const id: ObjId = card.id;
  for (const a of abilities) {
    if (a.kind !== 'static') continue;
    for (const m of a.mods) {
      if (!('rule' in m) || m.rule.k !== 'castOnlyIf') continue;
      if (m.rule.from && card.zone !== m.rule.from && card.zone !== 'stack') return name + ' can be cast only from a graveyard.';
      const step = wrongStep(state, m.rule.during, name + ' can be cast');
      if (step !== null) return step;
      if (m.rule.cond && condition(state, lib, m.rule.cond, { controller: seat, source: id }) === false) {
        return name + ' can be cast only if its condition holds: ' + a.span.text;
      }
    }
  }
  return null;
}
