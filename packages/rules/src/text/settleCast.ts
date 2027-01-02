// "If you cast it" (ConditionIR youCast, CR 603.4) is said of the permanent itself as it enters:
// the reading stands only as the intervening "if" of "When ~ enters, ...". Anywhere else "it" could
// be something the engine keeps no such record of, and the line is left to the players.
import type { ConditionIR, StepIR } from '../ir.js';
import type { AbilityBody } from './templates/table.js';

/**
 * An ability's own words, without the quoted abilities it hands to something else (CR 113.3): each
 * of those is read, and judged, as the line it is.
 */
export const ownWords = (x: unknown): string => JSON.stringify(x, (key, value: unknown) => (key === 'abilities' ? undefined : value)) ?? '';

/** The effects inside one instruction, in the order they are carried out; abilities it hands out are not its own. */
export const INNER = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'win', 'lose', 'then', 'otherwise'] as const;

/** null when "you cast it" is said anywhere but there. */
/**
 * "It enters with an additional counter" is said of a spell on the stack: by "whenever you cast", "when you
 * next cast ..." or mana spent on it, before anything else is spoken of. Elsewhere "it" is something else, and the words stay by hand.
 */
function enterWithFits(body: AbilityBody): boolean {
  // (A quoted ability it hands on is judged as the line it is.)
  const words = ownWords(body);
  const all = (words.match(/"op":"enterWith"/g) ?? []).length;
  if (all === 0) return true;
  // "It gains sunburst": +1/+1 counters only on what enters as a creature (CR 702.44a), so of creature spells only.
  if (words.includes('"of":"spell"') && !(body.kind === 'triggered' && [...(body.when.filter?.types ?? []), ...(body.when.filter?.allTypes ?? [])].includes('creature'))) return false;
  const first = (steps: readonly StepIR[]): number => (steps[0]?.op === 'enterWith' ? 1 : steps[0]?.op === 'if' ? first(steps[0].then.steps) : 0);
  let fit = body.kind === 'triggered' && body.when.ev === 'cast' && !body.when.or ? first(body.effect.steps) : 0;
  for (const s of 'effect' in body ? body.effect.steps : []) {
    if (s.op === 'delayed' && s.when.ev === 'cast' && !s.when.or) fit += first(s.body.steps);
    if (s.op === 'addMana' && s.whenSpent) fit += first(s.whenSpent.effect.steps);
  }
  return fit === all;
}

export function settleCast(body: AbilityBody): AbilityBody | null {
  if (!enterWithFits(body)) return null;
  const words = ownWords(body);
  const said = (words.match(/"c":"(?:youCast|cameFrom)"/g) ?? []).length;
  if (said === 0) return body;
  // "~ enters with a divinity counter on it if you cast it from your hand": replace.ts asks the spell.
  if (body.kind === 'replacement') return body.rep.event === 'enter' && (body.rep.match.what === 'self' || (typeof body.rep.match.what === 'object' && body.rep.match.what.controller === 'you')) && ((body.rep.unless?.c === 'not' && body.rep.unless.cond.c === 'youCast') || (body.rep.unless?.c === 'youCast' && !body.rep.unless.anyone && body.rep.unless.from === undefined)) ? body : null;
  if (body.kind !== 'triggered' || !body.ifCond || (JSON.stringify(body.ifCond).match(/"c":"(?:youCast|cameFrom)"/g) ?? []).length !== said) return null;
  const w = body.when;
  if (w.ev !== 'enters' || w.oneOrMore || (w.or ?? []).some((o) => o.ev !== 'enters' || o.oneOrMore)) return null;
  // Of ~ itself, or (with "~ or another creature", or something else altogether) of what the event was about.
  return w.filter?.nameIsSelf === true && !w.or ? body : { ...body, ifCond: ofTheEvent(body.ifCond) };
}
function ofTheEvent(c: ConditionIR): ConditionIR {
  if (c.c === 'youCast' || c.c === 'cameFrom') return { ...c, ofIt: true };
  if (c.c === 'not') return { ...c, cond: ofTheEvent(c.cond) };
  return c.c === 'all' || c.c === 'any' ? { ...c, conds: c.conds.map(ofTheEvent) } : c;
}
