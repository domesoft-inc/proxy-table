// "Creatures you control gain flying until end of turn if a creature you control has flying. The same
// is true for first strike, protection and trample": every one of those that some of them has, for all.
import type { KeywordId, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, opt, punct, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';

const one = (...kws: KeywordId[]) => (): KeywordId[] => kws;
const NAMES: P<KeywordId[]> = alt<P<KeywordId[]>[]>(
  map(lit('first strike'), one('firstStrike')), map(lit('double strike'), one('doubleStrike')),
  map(word('flying'), one('flying')), map(word('fear'), one('fear')), map(word('trample'), one('trample')), map(word('vigilance'), one('vigilance')),
  map(word('deathtouch'), one('deathtouch')), map(word('haste'), one('haste')), map(word('hexproof'), one('hexproof')), map(word('indestructible'), one('indestructible')),
  map(word('lifelink'), one('lifelink')), map(word('menace'), one('menace')), map(word('reach'), one('reach')), map(word('shroud'), one('shroud')),
  // Of whatever land types, and from whatever it is, that one of them has (CR 702.14, 702.16).
  map(word('landwalk'), one('forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk', 'nonbasicLandwalk')),
  map(word('protection'), one('protection')),
);
const list: P<KeywordId[]> = map(seq(NAMES, many(map(seq(alt(seq(punct(','), opt(word('and'))), word('and')), NAMES), ([, k]) => k))), ([k, more]) => [...k, ...more.flat()]);

export const sharedKeywords: P<StepIR[]> = map(
  seq(filterPhrase, word('gain'), NAMES, lit('until end of turn'), word('if'), word('a', 'an'), filterPhrase, word('has'), NAMES, opt(map(seq(punct('.'), lit('the same is true for'), list), ([, , l]) => l))),
  ([all, , k, , , , some, , has, rest]): StepIR[] | null =>
    (!all.plural || some.plural || JSON.stringify(all.f) !== JSON.stringify(some.f) || all.f.controller !== 'you' || k.join() !== has.join() ? null
      : [{ op: 'shareKeywords', filter: all.f, kws: [...k, ...(rest ?? [])], dur: 'untilEOT' }]),
);
