// What a card says of how it was cast, and of the player who has the most life or is the monarch:
//  - "if this spell was cast from exile", "if this spell was foretold" (CR 702.143c);
//  - "the greatest power among creatures you controlled as you cast this spell" (CR 608.2h);
//  - "if it's attacking the player with the most life or tied for most life" (CR 702.105a).
import type { ConditionIR, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { countedNow } from './quantity.js';

const thisCard = alt(lit('~'), lit('this spell'));
/** "you controlled a Dragon as you cast this spell" (CR 608.2h): of permanents, one or more of them. */
const controlledLoose: P<ConditionIR> = map(seq(word('controlled'), word('a', 'an'), filterPhrase, lit('as you cast'), thisCard), ([, , f]) => {
  const { zone, ...of } = f.f;
  return f.plural || of.controller !== undefined || of.other || (zone !== undefined && zone !== 'battlefield') ? null : { c: 'castHow' as const, controlled: sortFilter(of) };
});
const controlledAsCast: P<ConditionIR> = map(seq(word('you'), controlledLoose), ([, c]) => c);
/** "the player with the most life or tied for most life", "the monarch". */
export const which: P<'mostLife' | 'monarch' | 'initiative'> = alt(
  map(seq(lit('the player with the most life or tied for'), opt(word('the')), lit('most life')), () => 'mostLife' as const),
  map(lit('the monarch'), () => 'monarch' as const),
  map(lit('the player who has the initiative'), () => 'initiative' as const),
);

export const castRecordCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  controlledAsCast,
  // "If you revealed a Dragon card or controlled a Dragon as you cast this spell": the card's additional cost is that it may be revealed (compile.ts sees to it).
  map(seq(lit('you revealed'), word('a', 'an'), filterPhrase, word('or'), controlledLoose), ([, , f, , c]) => (!f.plural && c.c === 'castHow' && 'controlled' in c && JSON.stringify(sortFilter((({ zone: _z, ...rest }) => rest)(f.f))) === JSON.stringify(c.controlled)
    ? { c: 'any' as const, conds: [{ c: 'extraPaid' as const }, c] } : null)),
  map(seq(thisCard, lit('was cast from exile')), () => ({ c: 'castHow' as const, from: 'exile' as const })),
  map(seq(thisCard, lit('was cast from anywhere other than your hand')), () => ({ c: 'any' as const, conds: (['graveyard', 'exile', 'command', 'library'] as const).map((from) => ({ c: 'castHow' as const, from })) })),
  map(seq(thisCard, lit("wasn't cast from your hand")), () => ({ c: 'not' as const, cond: { c: 'castHow' as const, from: 'hand' as const } })),
  map(seq(thisCard, lit('was cast from your hand')), () => ({ c: 'castHow' as const, from: 'hand' as const })),
  map(seq(thisCard, lit("is the first spell you've cast this game")), () => ({ c: 'castHow' as const, firstSpell: true as const })),
  map(lit("you've cast another spell named ~ this game"), () => ({ c: 'castHow' as const, namesake: true as const })),
  map(seq(thisCard, lit('was cast from'), alt(lit('your graveyard'), lit('a graveyard'))), () => ({ c: 'castHow' as const, from: 'graveyard' as const })),
  map(seq(lit('you cast'), thisCard, lit('during your main phase')), () => ({ c: 'castHow' as const, yourMain: true as const })),
  map(seq(thisCard, lit('was foretold')), () => ({ c: 'castHow' as const, foretold: true as const })),
  // CR 607.2: "if its prowl cost was paid", of the way it was cast (castWays.ts tags).
  map(seq(alt(lit("~ 's"), lit("this spell's"), lit('its')), word('prowl', 'surge', 'freerunning', 'sneak', 'emerge', 'spectacle', 'madness', 'mayhem', 'overload'), lit('cost was paid')), ([, w]) => ({ c: 'castHow' as const, paid: w })),
  // "If the {1}{B} cost was paid" (sameWords.ts): the alternative cost the card itself words.
  map(seq(alt(lit("~ 's"), lit("this spell's")), lit('own alternative cost'), alt(map(lit('was paid'), () => true), map(lit("wasn't paid"), () => false))), ([, , was]): ConditionIR => (was ? { c: 'castHow', paid: 'own' } : { c: 'not', cond: { c: 'castHow', paid: 'own' } })),
  map(alt(lit('you have the most life or are tied for most life'), lit('you have the most life or are tied for the most life')), () => ({ c: 'playerIs' as const, as: 'mostLife' as const })),
  map(seq(lit("it's attacking"), which), ([, as]) => ({ c: 'attackingPlayer' as const, as })),
);

const stat: P<'power' | 'toughness' | 'manaValue'> = alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const));
/** "the greatest power among creatures you controlled as you cast this spell". */
export const asCastAmount: P<Quantity> = alt(map(
  seq(opt(word('the')), word('greatest', 'highest'), stat, word('among'), filterPhrase, opt(lit('you controlled')), lit('as you cast'), thisCard),
  ([, , s, , f, past]) => {
    if (!f.plural || (past === undefined ? f.f.controller !== 'you' : f.f.controller !== undefined)) return null;
    return { asCast: { total: s, of: sortFilter({ ...f.f, controller: 'you' }), greatest: true as const } };
  },
),
  // "the number of Mountains you control as you cast ~" (CR 608.2h).
  map(seq(lazy(() => countedNow), lit('as you cast'), thisCard), ([n]) => (typeof n === 'object' && 'count' in n && n.of === undefined ? { asCast: n } : null)),
);
