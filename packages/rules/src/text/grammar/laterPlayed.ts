// More wordings of well-played cards that stand in no other file, each read in general (effects/laterPlayed.ts carries out what is new).
import type { AbilityIR, BecomeMod, ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import { filterPhrase } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import { target } from './target.js';
import { subtype } from './vocab.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
const here = (f: ObjectFilter): boolean => (f.zone ?? 'battlefield') === 'battlefield';

/** "Choose target creature. The next time one or more creatures or planeswalkers enter this turn, they enter as copies of the chosen creature" (CR 614.1c, 614.12, 707.2). */
const entersMirrored: P<Steps> = map(seq(word('choose'), target, punct('.'), lit('the next time one or more'), lazy(() => filterPhrase), lit('enter this turn'), punct(','), lit('they enter as copies of'), alt(lit('the chosen creature'), lit('that creature'))),
  ([, what, , , f]) => (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || !what.req.filter?.types?.includes('creature') || !f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'mirror', what, entering: f.f }]));

/** "Choose left or right. Each player gains control of all nonland permanents other than ~ controlled by the next player in the chosen direction" (CR 101.4, 611.2c): all at the same time. */
const passAround: P<Steps> = map(seq(lit('choose left or right'), punct('.'), lit('each player gains control of all'), lazy(() => filterPhrase), lit('controlled by the next player in the chosen direction')),
  ([, , , f]) => (!f.plural || !here(f.f) || f.f.controller !== undefined ? null : [{ op: 'passAround', filter: f.f }]));

/** "You may cast up to two instant and/or sorcery spells with total mana value 6 or less from your graveyard and/or hand without paying their mana costs. If those spells would be put into your graveyard, exile them instead" (CR 608.2g, 614.1a). */
const castSome: P<Steps> = map(seq(lit('you may cast up to'), number, lazy(() => filterPhrase), lit('with total mana value'), number, lit('or less'), lit('from your graveyard'), word('and'), punct('/'), lit('or hand without paying their mana costs'),
  opt(seq(punct('.'), lit('if those spells would be put into your graveyard'), punct(','), lit('exile them instead')))), ([, max, f, , total, , , , , , exile]) => {
  if (!f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined) return null;
  const { zone: _stack, ...only } = f.f;
  const from = (zone: 'graveyard' | 'hand'): Ref => ({ t: 'each', filter: { zone, controller: 'you' } });
  return [{ op: 'castNow', what: { t: 'several', of: [from('graveyard'), from('hand')] }, free: true, optional: true, any: true, max, total, only, ...(exile ? { exile: true as const } : {}) }];
});

/** "Each player rolls a d20. If one or more opponents had the highest result, ~ can't attack those players or planeswalkers they control this combat" (CR 706.2, 508.1c). */
const rollOff: P<Steps> = map(seq(lit('each player rolls a d'), number, punct('.'), lit('if one or more opponents had the highest result'), punct(','), lit("~ can't attack those players or planeswalkers they control this combat")), ([, sides]) => (sides < 2 ? null : [{ op: 'rollOff', sides }]));

/** A name that may have a comma in it, up to the end of the sentence. */
const cardName: P<string> = map(many(alt(map(tok((tk) => (tk.k === 'word' ? tk.raw : null)), (w) => ' ' + w), punct(',')), undefined, 1), (ws) => (ws[0]?.startsWith(' ') && ws.at(-1) !== ',' ? ws.join('').slice(1) : null));
const layer6 = (abilities: AbilityIR[]): BecomeMod[] => [{ layer: '6', modify: { k: 'removeAbilities', which: 'all' } }, { layer: '6', modify: { k: 'addAbilities', abilities } }];
const artifactOf = (kind: string, legendary: boolean): BecomeMod =>
  ({ layer: '4', modify: { k: 'setTypes', supertypes: legendary ? ['legendary'] : null, types: ['artifact'] as CardType[], subtypes: [kind] } });
/** "You may have ~ become a legendary Equipment artifact named X. If you do, it gains equip {3} and "..." and loses all other abilities" (CR 205.1a, 612.8, 613.1f): what it gains is what it is left with. */
export const becomesNamed = (granted: P<AbilityIR[]>): P<Steps> => map(seq(opt(lit('you may have ~ become a')), opt(word('legendary')), subtype, word('artifact'), word('named'), cardName, punct('.'), lit('if you do'), punct(','), lit('it gains'), granted, lit('and loses all other abilities')),
  ([may, legendary, kind, , , name, , , , , abilities]) => (!may || !['Equipment', 'Treasure', 'Clue', 'Food'].includes(kind.subtype) ? null
    : [{ op: 'may', who: 'you', body: { steps: [{ op: 'become', what: { t: 'self' }, dur: 'permanent', mods: [{ layer: '3', modify: { k: 'setName', name } }, artifactOf(kind.subtype, legendary !== undefined), ...layer6(abilities)] }] } }]));
/** "For as long as ~ remains on the battlefield, the chosen permanents become Treasure artifacts with "..." and lose all other abilities" (CR 205.1a, 611.2b, 613.1f). */
export const chosenBecome = (granted: P<AbilityIR[]>): P<Steps> => map(seq(lit('for as long as ~ remains on the battlefield'), punct(','), lit('the chosen permanents become'), subtype, word('artifacts'), word('with'), granted, lit('and lose all other abilities')),
  ([, , , kind, , , abilities]) => (!['Treasure', 'Clue', 'Food'].includes(kind.subtype) ? null : [{ op: 'become', what: IT, dur: 'whileSource', mods: [artifactOf(kind.subtype, false), ...layer6(abilities)] }]));

export const laterAcross: P<Steps> = alt(entersMirrored, passAround, castSome, rollOff);
