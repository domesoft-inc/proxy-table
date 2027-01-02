// Legality of answers to prompts: the generic checks, then the asking module's own.
//
// validateAnswer first checks the shape (prompts.isAnswerShape), then everything the prompt body
// settles by itself (chosen items were offered, counts and amounts fit, an order is a
// permutation), then, for the kinds in PROMPT_OWNER, asks the module that knows the game rules.
// Kinds nobody owns are fully decided here. Pure: nothing is changed.
import * as casting from './casting.js';
import * as combat from './combat.js';
import type { AnswerChecker, AnswersModule, ModuleName } from './contracts.js';
import { PROMPT_OWNER } from './contracts.js';
import * as costs from './costs.js';
import { chars } from './characteristics.js';
import { withinNames } from './sameNames.js';
import { crewAnswerProblem } from './crew.js';
import { goTogether, UNLIKE, withSharedType } from './landTypes.js';
import * as mulligan from './mulligan.js';
import { outsideProblem } from './outside.js';
import type { CardLibrary } from './library.js';
import type { Answer, AnswerOf, Prompt } from './prompts.js';
import { isAnswerShape } from './prompts.js';
import type { GameState, Target } from './state.js';
import { findObject, sameTarget } from './state.js';
import { apartProblem, shortProblem, totalProblem } from './targetChoice.js';

/** The modules that decide the rules behind a prompt. Looked up at call time, so import cycles cannot matter. */
function ownerCheckers(): Partial<Record<ModuleName, AnswerChecker>> {
  return { mulligan: mulligan.checkAnswer, casting: casting.checkAnswer, costs: costs.checkAnswer, combat: combat.checkAnswer };
}

const NOT_AN_ANSWER = 'That is not an answer to this question.';
const noRepeats = <T>(list: readonly T[], same: (a: T, b: T) => boolean = (a, b) => a === b): boolean =>
  list.every((x, i) => list.findIndex((y) => same(x, y)) === i);
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
const plural = (n: number, one: string, many: string): string => n + ' ' + (n === 1 ? one : many);

/** Checks that do not need the game: only the prompt body and the answer. */
function checkBody(prompt: Prompt, answer: Answer): string | null {
  const body = prompt.body;
  switch (body.k) {
    case 'bottom': {
      const a = answer as AnswerOf<'bottom'>;
      if (!a.objs.every((o) => body.from.includes(o))) return 'Choose cards from your hand.';
      if (!noRepeats(a.objs)) return 'Choose each card only once.';
      const want = Math.min(body.n, body.from.length);
      return a.objs.length === want ? null : 'Put ' + plural(want, 'card', 'cards') + ' on the bottom.';
    }
    case 'targets': {
      const a = answer as AnswerOf<'targets'>;
      for (const [i, req] of body.reqs.entries()) {
        const chosen = a.chosen[i] ?? [];
        const legal = [...(body.legal[i] ?? []), ...(body.now?.[i] ?? [])];
        if (chosen.length < req.min || chosen.length > req.max) {
          return req.min === req.max ? 'Choose ' + plural(req.min, 'target', 'targets') + ' for ' + req.text + '.' : 'Choose ' + req.min + ' to ' + req.max + ' targets for ' + req.text + '.';
        }
        if (!chosen.every((t) => legal.some((l) => sameTarget(l, t)))) return 'That is not a legal target for ' + req.text + '.';
        if (!noRepeats<Target>(chosen, sameTarget)) return 'Choose each target only once for ' + req.text + '.';
      }
      // Every target may be left as it is, whatever has become of it (CR 115.7d).
      if (body.now?.every((list, i) => list.length === (a.chosen[i] ?? []).length && list.every((t) => (a.chosen[i] ?? []).some((c) => sameTarget(c, t))))) return null;
      // CR 601.2c, 115.3: "another target" is none of the targets before it.
      return apartProblem(body.reqs, a.chosen);
    }
    case 'modes': {
      const a = answer as AnswerOf<'modes'>;
      if (!a.modes.every((m) => m < body.texts.length)) return 'That mode does not exist.';
      if (!noRepeats(a.modes)) return 'Choose each mode only once.';
      if (body.orNone && a.modes.length === 0) return null;
      if (body.worth && a.modes.reduce((n, m) => n + (body.worth?.[m] ?? 0), 0) > body.max) return 'Choose modes worth ' + body.max + ' at most.';
      if (a.modes.length < body.min || a.modes.length > body.max) return 'Choose ' + (body.min !== body.max ? body.min + ' to ' + body.max + ' modes' : body.max === 1 ? 'one mode' : body.max + ' modes') + '.';
      return null;
    }
    case 'x': {
      const a = answer as AnswerOf<'x'>;
      if (body.only && !body.only.includes(a.x)) return 'X can be ' + body.only.join(', ').replace(/, (\d+)$/, ' or $1') + ' here.';
      if (body.min !== undefined && a.x < body.min) return 'X must be at least ' + body.min + '.';
      return body.max !== null && a.x > body.max ? 'X can be at most ' + body.max + '.' : null;
    }
    case 'divide': {
      const a = answer as AnswerOf<'divide'>;
      if (a.amounts.some((n) => n < body.min)) return 'Each target must get at least ' + body.min + '.';
      if (a.amounts.some((n, i) => n > (body.most?.[i] ?? n))) return 'One of them does not have that many.';
      if (body.upTo) return sum(a.amounts) <= body.total ? null : 'The amounts can add up to ' + body.total + ' at most.';
      return sum(a.amounts) === body.total ? null : 'The amounts must add up to ' + body.total + '.';
    }
    case 'orderTriggers': {
      const a = answer as AnswerOf<'orderTriggers'>;
      const ids = body.items.map((i) => i.id);
      const ok = a.order.length === ids.length && noRepeats(a.order) && a.order.every((id) => ids.includes(id));
      return ok ? null : 'Put every ability in the order, once each.';
    }
    case 'attackers': {
      const a = answer as AnswerOf<'attackers'>;
      for (const { id, target } of a.attacks) {
        const option = body.options.find((o) => o.id === id);
        if (!option) return 'That creature cannot attack.';
        if (!option.targets.some((t) => sameTarget(t, target))) return 'That creature cannot attack there.';
      }
      return noRepeats(a.attacks.map((x) => x.id)) ? null : 'A creature attacks only once.';
    }
    case 'blockers': {
      const a = answer as AnswerOf<'blockers'>;
      for (const { id, attackers } of a.blocks) {
        const option = body.options.find((o) => o.id === id);
        if (!option) return 'That creature cannot block.';
        if (attackers.length === 0) return 'A blocking creature must block something.';
        if (!noRepeats(attackers)) return 'A creature blocks each attacker only once.';
        if (!attackers.every((x) => option.canBlock.includes(x))) return 'That creature cannot block that attacker.';
        if (attackers.length > option.maxBlocks) return 'That creature can block at most ' + plural(option.maxBlocks, 'attacker', 'attackers') + '.';
      }
      return noRepeats(a.blocks.map((x) => x.id)) ? null : 'A creature blocks only once.';
    }
    case 'assignDamage': {
      const a = answer as AnswerOf<'assignDamage'>;
      return sum(a.amounts) === body.total ? null : 'Assign exactly ' + body.total + ' damage.';
    }
    case 'replacement': {
      const a = answer as AnswerOf<'replacement'>;
      return a.choice < body.options.length ? null : 'That option does not exist.';
    }
    case 'chooseObjects': {
      const a = answer as AnswerOf<'chooseObjects'>;
      if (!a.objs.every((o) => body.from.includes(o))) return 'Choose from the choices shown.';
      if (!noRepeats(a.objs)) return 'Choose each one only once.';
      // Fewer choices than the minimum: everything must be chosen.
      const min = Math.min(body.min, body.from.length);
      if (a.objs.length < min || a.objs.length > body.max) return 'Choose ' + (min === body.max ? String(min) : min + ' to ' + body.max) + '.';
      if (body.allOrNone && a.objs.length > 0 && a.objs.length < body.max) return 'Choose ' + body.max + ', or none.';
      if (body.atLeast) return shortProblem(body.atLeast, body.atLeast.values, a.objs);
      return body.atMost ? totalProblem(body.atMost, body.atMost.values, a.objs) : null;
    }
    case 'outside': {
      const a = answer as AnswerOf<'outside'>;
      if (!a.objs.every((o) => body.exile?.includes(o))) return 'Choose from the choices shown.';
      if (!noRepeats(a.objs) || !noRepeats(a.defs)) return 'Choose each card only once.';
      return a.defs.length + a.objs.length <= body.max ? null : 'Choose at most ' + plural(body.max, 'card', 'cards') + '.';
    }
    case 'choosePlayer': {
      const a = answer as AnswerOf<'choosePlayer'>;
      return body.options.includes(a.seat) ? null : 'Choose one of the players shown.';
    }
    case 'chooseColor': {
      const a = answer as AnswerOf<'chooseColor'>;
      return body.options.includes(a.color) ? null : 'Choose one of the colors shown.';
    }
    case 'chooseNumber': {
      const a = answer as AnswerOf<'chooseNumber'>;
      return a.n >= body.min && a.n <= body.max ? null : 'Choose a number from ' + body.min + ' to ' + body.max + '.';
    }
    case 'chooseType': {
      const a = answer as AnswerOf<'chooseType'>;
      if (!body.free) return body.options.includes(a.type) ? null : 'Choose one of the choices shown.';
      return a.type.length <= MAX_FREE_TEXT ? null : 'That is too long.';
    }
    case 'legend': {
      const a = answer as AnswerOf<'legend'>;
      return body.objs.includes(a.keep) ? null : 'Keep one of the permanents shown.';
    }
    case 'yesNo': {
      const { after } = answer as AnswerOf<'yesNo'>;
      const draw = body.loop?.draw === true;
      const most = (body.loop?.times ?? 0) - (draw ? 0 : 1);
      return after === undefined || (after >= 1 && after <= most) ? null : most < 1 ? (draw ? 'Agree to a draw, or stop it now.' : 'Let it run, or respond now.') : 'Let it run 1 to ' + most + ' times before you respond.';
    }
    // Nothing to check against the body: the asking module decides, or any answer of the right shape is legal.
    case 'mulligan': case 'pay': case 'commanderToCommand': case 'confirmReading': case 'resolveByHand':
      return null;
  }
}

/**
 * Why a choice of cards that must "each have different names" is no answer (CR 201.2a), or null:
 * no two of the cards chosen may have the same name. Any other question passes.
 */
function sameNameProblem(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null {
  if (prompt.body.k !== 'chooseObjects' || answer.k !== 'chooseObjects' || !prompt.body.differentNames) return null;
  const by = prompt.body.differentNames;
  const names = answer.objs.filter((id) => findObject(state, id) !== undefined).map((id) => { const d = chars(state, lib, id); return by === true ? d.name.toLowerCase() : String(d[by] ?? 0); });
  if (by !== true) return new Set(names).size === names.length ? null : 'Two of those have the same ' + (by === 'manaValue' ? 'mana value' : by) + ': choose ones that each have a different one.';
  return new Set(names).size === names.length ? null : 'Two of those have the same name: choose cards that each have a different name.';
}

/** Why a choice with more cards of one name than there are things of that name is no answer (CR 201.2, 608.2d), or null. */
function perNameProblem(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null {
  if (prompt.body.k !== 'chooseObjects' || answer.k !== 'chooseObjects' || !prompt.body.perName) return null;
  const there = answer.objs.filter((id) => findObject(state, id) !== undefined);
  return withinNames(there, prompt.body.perName, (id) => chars(state, lib, id).name).length === there.length ? null : 'There are more cards of one name among those than there are permanents with that name: choose one card for each.';
}

/** Why a choice of cards that must "share a land type" is no answer (CR 205.3i), or null. */
function landTypeProblem(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null {
  if (prompt.body.k !== 'chooseObjects' || answer.k !== 'chooseObjects' || !prompt.body.shareLandType) return null;
  const there = answer.objs.filter((id) => findObject(state, id) !== undefined);
  return withSharedType(state, lib, there).length === there.length ? null : 'Those have no land type in common: choose cards that share one.';
}

/** Why a choice of cards that must "share a card type" (CR 205.2a), a color or a name is no answer, or null. */
function cardTypeProblem(state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer): string | null {
  if (prompt.body.k !== 'chooseObjects' || answer.k !== 'chooseObjects' || !prompt.body.alike) return null;
  return goTogether(state, lib, answer.objs.filter((id) => findObject(state, id) !== undefined), prompt.body.alike) ? null : UNLIKE[prompt.body.alike];
}

/** The longest free text a player may answer with (a creature type, a name). */
export const MAX_FREE_TEXT = 200;

export const validateAnswer: AnswersModule['validateAnswer'] = (state: GameState, lib: CardLibrary, prompt: Prompt, answer: Answer) => {
  if (!isAnswerShape(prompt.body, answer)) return NOT_AN_ANSWER;
  const generic = checkBody(prompt, answer);
  if (generic !== null) return generic;
  // Crew's "total power N or more" (CR 702.122a) needs the game to add up (crew.ts).
  const crew = crewAnswerProblem(state, lib, prompt, answer);
  if (crew !== null) return crew;
  // "that each have different names" (CR 201.2a) needs the game to know the names.
  const names = sameNameProblem(state, lib, prompt, answer) ?? perNameProblem(state, lib, prompt, answer);
  if (names !== null) return names;
  const lands = landTypeProblem(state, lib, prompt, answer);
  if (lands !== null) return lands;
  const kinds = cardTypeProblem(state, lib, prompt, answer);
  if (kinds !== null) return kinds;
  // CR 400.11b: which cards may come in from outside the game (outside.ts).
  const outside = outsideProblem(lib, prompt, answer);
  if (outside !== null) return outside;
  const owner = PROMPT_OWNER[prompt.body.k];
  if (owner === undefined) return null;
  const check = ownerCheckers()[owner];
  if (!check) throw new Error('validateAnswer: no checkAnswer for module ' + owner);
  return check(state, lib, prompt, answer);
};

/** Whether all of these lists have one entry in common (fewer than two lists always do). */
export function sharesOne(lists: readonly (readonly string[])[]): boolean {
  const [first, ...rest] = lists;
  return first === undefined || rest.length === 0 || first.some((x) => rest.every((l) => l.includes(x)));
}
