// "~ becomes a copy of that card until end of turn", "you may have ~ become a copy of it until end
// of turn, except its name is ~ and it's legendary in addition to its other types" (CR 707.2,
// 707.9, 613.1a). The permanent that becomes the copy is the source itself, one the effect
// names, or each of a kind ("each creature you control becomes a copy of target creature"); what it
// copies is one object. The exceptions are those of a token copy (copies.ts) and
// two more: "its name is ~" and "it's legendary in addition to its other types". Each is read
// whole or the instruction is not read.
//
// "If you do, ~ becomes a copy of that card ..." straight after a search for one card: the copy is
// of the card found, and with no card found nothing is copied (effects/becomeCopy.ts), which is
// what "if you do" says.
import type { Ref, StepIR } from '../../ir.js';
import type { Modification } from '../../state.js';
import { exception, sizeException } from './copies.js';
import { alt, lazy, lit, many, map, opt, punct, seq, word, type P } from './kit.js';
import { filterPhrase } from './filter.js';
import { oneExiled } from './linked.js';
import { objectRef } from './target.js';
import type { Steps } from './kit.js';

type Copy = Extract<StepIR, { op: 'becomeCopy' }>;

/** One exception: a Modification, or 'name' for "its name is ~". */
const oneException: P<Modification | 'name' | 'ability'> = alt<P<Modification | 'name' | 'ability'>[]>(
  // "It has vigilance and this ability": the verb said once.
  map(alt(lit('it has this ability'), lit('this ability')), () => 'ability' as const),
  map(alt(lit('its name is ~'), lit("it's named ~"), lit('it is named ~')), () => 'name' as const),
  map(alt(lit("it's legendary in addition to its other types"), lit('it is legendary in addition to its other types')),
    (): Modification => ({ k: 'addTypes', supertypes: ['legendary'], types: [], subtypes: [] })),
  exception,
  sizeException,
);
const exceptions = seq(opt(punct(',')), word('except'), many(oneException, alt(seq(punct(','), word('and')), word('and'), punct(',')), 1));
const untilEot = alt(map(alt(lit('until end of turn'), lit('this turn')), () => 'untilEOT' as const), map(lit('until your next turn'), () => 'untilYourNextTurn' as const));

/** "A copy of another creature you control": one the controller picks as the instruction runs (CR 608.2d; effects/pick.ts). */
const oneYours: P<Ref> = map(seq(opt(word('a', 'an')), lazy(() => filterPhrase)), ([, f]): Ref | null =>
  (!f.plural && f.f.controller === 'you' && (f.f.zone ?? 'battlefield') === 'battlefield' ? { t: 'oneOf', of: { t: 'each', filter: f.f } } : null));

const becomes: P<Copy> = map(
  seq(opt(seq(untilEot, punct(','))), objectRef, word('becomes', 'become'), lit('a copy of'), alt(objectRef, oneExiled(filterPhrase), oneYours), opt(untilEot), opt(exceptions)),
  ([lead, what, , , of, tail, except]): Copy | null => {
    // One permanent, or each of a kind, and one thing to copy.
    const each = what.t === 'each' && (what.filter.zone ?? 'battlefield') === 'battlefield' && what.of === undefined && !('saidIt' in what);
    const one = (r: Ref): boolean => r.t === 'self' || r.t === 'it' || r.t === 'enchanted' || r.t === 'equipped' || (r.t === 'target' && r.req.max === 1 && r.req.what === 'object');
    if (!(each || one(what)) || !(one(of) || of.t === 'oneOf') || (what.t === of.t && what.t !== 'target')) return null;
    // The pick among yours is "it" from then on, so only ~ can be what becomes that copy; a target is still known beside an exiled card picked.
    if (of.t === 'oneOf' && what.t !== 'self' && (of.of.t === 'each' || what.t !== 'target')) return null;
    if (lead !== undefined && tail !== undefined) return null;
    const said = except ? except[2] : [];
    if (said.filter((x) => x === 'name').length > 1) return null;
    // "Except its name is ~" is the source's own name: read only when the source is what becomes the copy (CR 707.9b).
    if (said.includes('name') && what.t !== 'self') return null;
    if (said.includes('ability') && what.t !== 'self') return null;
    // "Each other token you control becomes a copy of that token": other than that token, not than the source.
    if (what.t === 'each' && what.filter.other && of.t === 'it') {
      const { other: _o, ...rest } = what.filter;
      what = { ...what, filter: { ...rest, notRef: { t: 'it' } } };
    }
    const mods = said.filter((x): x is Modification => x !== 'name' && x !== 'ability');
    return {
      op: 'becomeCopy', what, of, dur: lead?.[0] ?? tail ?? 'permanent',
      ...(said.includes('ability') ? { keepAbility: true as const } : {}),
      ...(said.includes('name') ? { keepName: true as const } : {}), ...(mods.length > 0 ? { except: { mods } } : {}),
    };
  });

export const becomeCopyClauses: P<Steps>[] = [map(becomes, (s): Steps => [s])];

/** "If you do, ~ becomes a copy of that card until end of turn": the whole sentence after "if you do,". */
export const copyIfFound: P<Steps> = map(seq(lit('if you do'), opt(punct(',')), becomes), ([, , s]): Steps | null => (s.of.t === 'it' ? [{ ...s, ifFound: true }] : null));

/** Whether the instruction before is a search for one card, whose finding "if you do" then speaks of. */
export const foundOne = (before: StepIR | undefined): boolean => before !== undefined && before.op === 'search' && before.n === 1 && !before.anyNumber && !before.split;
