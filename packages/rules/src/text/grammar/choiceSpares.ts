// "Each player chooses six lands they control. Destroy all other permanents.", "Choose a creature at random, then destroy the
// rest.", "Return all nonland permanents not chosen this way to their owners' hands." (CR 101.4, 608.2c-d): what was chosen is
// spared, whoever chose it, and "other" is other than that, never other than the source.
import type { ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { count } from './quantity.js';

type Steps = StepIR[];

/** Permanents on the battlefield, nothing said of whose they are. */
function onBoard(f: ObjectFilter, plural: boolean, many: boolean): ObjectFilter | null {
  const { controller, ...rest } = f;
  return (f.zone !== undefined && f.zone !== 'battlefield') || (controller !== undefined && controller !== 'thatPlayer') || rest.notRef !== undefined || plural !== many ? null : sortFilter(rest);
}

const chosen: P<{ step: StepIR; of: ObjectFilter }> = alt<P<{ step: StepIR; of: ObjectFilter }>[]>(
  map(seq(lit('each player chooses'), count, filterPhrase, lit('they control')), ([, n, f]) => {
    const of = f.f.other ? null : onBoard(f.f, f.plural, n !== 1);
    return of === null ? null : { step: { op: 'chooses', who: 'eachPlayer', filter: of, n }, of };
  }),
  map(seq(word('choose'), word('a', 'an'), filterPhrase, opt(lit('at random'))), ([, , f, random]) => {
    const of = f.f.other || f.f.controller !== undefined ? null : onBoard(f.f, f.plural, false);
    return of === null ? null : { step: { op: 'chooses', who: 'you', filter: of, n: 1, any: true, ...(random !== undefined ? { random: true as const } : {}) }, of };
  }),
);

/** Every permanent of the kind but the chosen ones; without a kind of its own ("the rest"), of the kind they were chosen from. */
type Spared = { does: 'destroy' | 'return'; f: ObjectFilter | null };
const others: P<ObjectFilter> = map(filterPhrase, (f) => { const { other: _o, ...rest } = f.f; return onBoard(rest, f.plural, true); });
const spares: P<Spared> = alt<P<Spared>[]>(
  map(lit('destroy the rest'), () => ({ does: 'destroy' as const, f: null })),
  map(seq(lit('destroy all other'), others), ([, f]) => ({ does: 'destroy' as const, f })),
  map(seq(lit('return all'), others, lit("not chosen this way to their owners' hands")), ([, f]) => ({ does: 'return' as const, f })),
);

export const choiceSpares: P<Steps> = map(seq(chosen, alt(seq(punct('.'), opt(word('then'))), seq(opt(punct(',')), word('then'))), spares), ([{ step, of }, , { does, f }]): Steps => {
  const what: Ref = { t: 'each', filter: sortFilter({ ...(f ?? of), notRef: { t: 'it' } }) };
  return [step, does === 'destroy' ? { op: 'destroy', what } : { op: 'returnToHand', what }];
});
