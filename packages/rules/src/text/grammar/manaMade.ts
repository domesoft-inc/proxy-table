// What a permanent tapped for mana produces instead (CR 106.12b): "If you tap a permanent for mana, it produces twice as
// much of that mana instead", "If a land is tapped for mana, it produces {B} instead of any other type and amount". The
// same, and "whenever a player taps an Island for mana, that player adds an additional {U}" (CR 605.1b), for one turn.
import type { ObjectFilter, PlayerRuleIR, RuleModIR, StaticIR, StepIR } from '../../ir.js';
import type { ManaType } from '../../state.js';
import { manaRun } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, punct, seq, word } from './kit.js';

type TapMade = Extract<RuleModIR, { k: 'tapMade' }>;

/** A run of symbols that is mana of one kind each, no generic. */
const pure: P<ManaType[]> = map(manaRun, (run) => {
  const out = run.map((s) => (s.kind === 'color' ? (s.c as ManaType) : s.kind === 'colorless' ? 'C' as const : null));
  return out.length === 0 || out.some((t) => t === null) ? null : out as ManaType[];
});

const insteadOfType = seq(lit('instead of any other type'), opt(lit('and amount')));
type Out = Pick<TapMade, 'make' | 'times' | 'one'>;
const produces: P<Out> = alt<P<Out>[]>(
  map(seq(lit('it produces'), alt(map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => n)), lit('as much of that mana instead')), ([, times]) => (times < 2 ? null : { times })),
  map(seq(lit('it produces'), pure, insteadOfType), ([, t, [, one]]) => (t.length !== 1 || !t[0] ? null : { make: [t[0]], ...(one ? { one: true as const } : {}) })),
  map(seq(lit('it produces colorless mana'), insteadOfType), ([, [, one]]) => (one ? null : { make: ['C' as const] })),
  map(seq(lit('it produces mana of a color of your choice'), insteadOfType), ([, [, one]]) => (one ? null : { make: 'anyColor' as const })),
);

const permanent: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : f.f));

const tapped: P<TapMade> = alt<P<TapMade>[]>(
  map(seq(word('if'), alt(map(lit('you tap'), () => true), map(lit('a player taps'), () => false)), permanent, lit('for mana'), punct(','), produces), ([, mine, of, , , out]) =>
    (of.controller !== undefined || (out.make === 'anyColor' && !mine) ? null : { k: 'tapMade' as const, of, ...(mine ? { youTap: true as const } : {}), ...out })),
  map(seq(word('if'), permanent, lit('is tapped for'), opt(seq(number, lit('or more'))), word('mana'), punct(','), produces), ([, of, , least, , , out]) =>
    // "Of your choice" is the chooser's own land only.
    (out.make === 'anyColor' && of.controller !== 'you' ? null : { k: 'tapMade' as const, of, ...(least ? { atLeast: least[0] } : {}), ...out })),
);

/** "Plains produce {R}, ... and Forests produce {B}": one after the other. */
const kindMakes: P<TapMade> = map(seq(filterPhrase, word('produce'), pure), ([f, , t]) =>
  (f.f.subtypes?.length !== 1 || t.length !== 1 || !t[0] ? null : { k: 'tapMade' as const, of: sortFilter(f.f), make: [t[0]] }));
const eachKind: P<TapMade[]> = map(seq(lit('if tapped for mana'), punct(','), many(kindMakes, alt(seq(punct(','), word('and')), punct(','), word('and')), 2), lit('instead of any other type')), ([, , all]) => all);

/** As abilities of a permanent. */
export const tapMadeStatic: P<{ mods: StaticIR[] }> = map(alt(map(tapped, (r) => [r]), eachKind), (all) => ({ mods: all.map((rule) => ({ rule })) }));

const oneKind = (f: ObjectFilter): string | null => {
  const { subtypes, zone: _zone, types: _types, ...rest } = f;
  return subtypes?.length !== 1 || Object.keys(rest).length > 0 ? null : subtypes[0] as string;
};
const extra: P<PlayerRuleIR> = map(seq(lit('whenever a player taps'), permanent, lit('for mana'), punct(','), lit('that player adds an additional'), pure), ([, f, , , , add]) => {
  const of = oneKind(f);
  return of === null ? null : { k: 'tapBonus' as const, on: 'each' as const, of, add };
});
/** "Whenever you tap a Mountain for mana, add an additional {R}". */
const yoursExtra: P<PlayerRuleIR> = map(seq(lit('whenever you tap'), permanent, lit('for mana'), punct(','), opt(word('you')), lit('add an additional'), pure), ([, f, , , , , add]) => {
  const of = oneKind(f);
  return of === null ? null : { k: 'tapBonus' as const, on: 'yours' as const, of, add };
});

/** "Until end of turn, whenever a player taps an Island for mana, that player adds an additional {U}", "until end of turn, if a player taps ...". */
export const tapsThisTurn: P<StepIR[]> = map(seq(lit('until end of turn'), punct(','), alt<P<PlayerRuleIR>[]>(tapped, extra, yoursExtra)), ([, , rule]) =>
  (rule.k === 'tapBonus' && rule.on === 'yours' ? [{ op: 'playerRule' as const, who: 'you' as const, rule, dur: 'untilEOT' as const }]
    : 'youTap' in rule || (rule.k === 'tapMade' && rule.of.controller !== undefined) ? null : [{ op: 'playerRule' as const, who: 'eachPlayer' as const, rule, dur: 'untilEOT' as const }]));
