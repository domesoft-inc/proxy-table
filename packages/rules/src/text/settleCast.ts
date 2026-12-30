// "If you cast it" (ConditionIR youCast, CR 603.4) is said of the permanent itself as it enters:
// the reading stands only as the intervening "if" of "When ~ enters, ...". Anywhere else "it" could
// be something the engine keeps no such record of, and the line is left to the players.
import type { AbilityBody } from './templates/table.js';

/**
 * An ability's own words, without the quoted abilities it hands to something else (CR 113.3): each
 * of those is read, and judged, as the line it is.
 */
export const ownWords = (x: unknown): string => JSON.stringify(x, (key, value: unknown) => (key === 'abilities' ? undefined : value)) ?? '';

/** null when "you cast it" is said anywhere but there. */
export function settleCast(body: AbilityBody): AbilityBody | null {
  const words = ownWords(body);
  const said = (words.match(/"c":"youCast"/g) ?? []).length;
  if (said === 0) return body;
  if (body.kind !== 'triggered' || said !== 1 || body.ifCond?.c !== 'youCast') return null;
  const w = body.when;
  if (w.ev !== 'enters' || w.or) return null;
  return w.filter?.nameIsSelf === true ? body : { ...body, ifCond: { ...body.ifCond, ofIt: true } };
}
