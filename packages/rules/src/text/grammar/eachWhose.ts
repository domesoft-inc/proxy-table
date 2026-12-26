// "Destroy each nonland permanent with mana value X whose controller was dealt combat damage by ~
// this turn." (CR 107.3, 202.3, 510.2): every permanent of a kind, told by the X of the spell or
// ability and by what happened to its controller this turn (ObjectFilter manaValueX,
// controllerDamagedBy). Read only here, in an instruction that resolves, where the engine knows X
// and the source (effects/context.ts filterEnv); at least one of the two must be said, the rest
// is effect.ts's.
import type { Comparison, ObjectFilter, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';

const valueX: P<Comparison> = alt<P<Comparison>[]>(
  map(lit('with mana value x or less'), () => '<=' as const),
  map(lit('with mana value x or greater'), () => '>=' as const),
  map(lit('with mana value less than x'), () => '<' as const),
  map(lit('with mana value greater than x'), () => '>' as const),
  map(lit('with mana value x'), () => '=' as const),
);
const damagedController = lit('whose controller was dealt combat damage by ~ this turn');

const eachWhose: P<StepIR[]> = map(
  seq(word('destroy', 'exile'), word('each', 'all'), filterPhrase, opt(valueX), opt(damagedController)),
  ([verb, , f, x, damaged]) => {
    if (x === undefined && damaged === undefined) return null;
    if (f.f.zone !== undefined && f.f.zone !== 'battlefield') return null;
    const filter: ObjectFilter = { ...f.f, ...(x !== undefined ? { manaValueX: x } : {}), ...(damaged !== undefined ? { controllerDamagedBy: 'self' as const } : {}) };
    return [{ op: verb === 'destroy' ? 'destroy' as const : 'exile' as const, what: { t: 'each' as const, filter } }];
  },
);

export const eachWhoseClauses: P<StepIR[]>[] = [eachWhose];
