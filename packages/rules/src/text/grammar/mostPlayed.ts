// Wordings of the most played cards that stand in no other file, each read in general (effects/mostPlayed.ts carries out what is new).
import type { ObjectFilter, Ref, StepIR } from '../../ir.js';
import { CHOSEN_VALUE } from './chanceWords.js';
import { filterPhrase } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
/** The binding that keeps what was spoken of while other things are done (StepIR hold). */
export const HELD = 'held';

/** "Choose 1, 2, or 3 at random" (CR 608.2d): the generator picks. */
const atRandom: P<Steps> = map(seq(word('choose'), number, punct(','), many(seq(number, punct(','))), word('or'), number, lit('at random')), ([, a, , more, , z]) => {
  const values = [a, ...more.map((m) => m[0]), z];
  return new Set(values).size !== values.length ? null : [{ op: 'chooseValue', of: 'number', values, random: true }];
});

/**
 * "Its controller mills that many cards, then exiles cards from the top of their library until they exile a nonland card with a
 * different name than that spell. They may cast that card without paying its mana cost. Then they put the exiled cards on the
 * bottom of their library in a random order" (CR 701.17, 608.2g): one player does it all, and the name is the one of what was spoken of first.
 */
const millsThenDigs: P<Steps> = map(seq(lit('its controller mills'), alt(map(lit('that many'), () => 0), number), word('card', 'cards'), punct(','), lit('then exiles cards from the top of their library until they exile a'), lazy(() => filterPhrase), lit('with a different name than that'), word('spell', 'card', 'permanent', 'creature'), punct('.'),
  lit('they may cast that card without paying its mana cost'), punct('.'), opt(word('then')), lit('they put the exiled cards on the bottom of their library in a random order')), ([, n, , , , f]) => {
  if (f.plural || f.f.zone !== undefined || f.f.controller !== undefined) return null;
  const until: ObjectFilter = { ...f.f, not: undefined, anyOf: undefined };
  delete until.not; delete until.anyOf;
  if (Object.keys(until).length > 0 || f.f.anyOf) return null;
  const notNamed: ObjectFilter = { sharesNameWith: { t: 'bound', name: HELD } };
  return [{ op: 'hold', what: IT }, { op: 'eachDoes', who: 'controllerOfIt', body: { steps: [
    { op: 'mill', who: 'thatPlayer', n: n === 0 ? { bound: CHOSEN_VALUE } : n },
    { op: 'revealUntil', who: 'thatPlayer', until: { not: f.f.not ? { anyOf: [f.f.not, notNamed] } : notNamed }, exiles: true, to: 'exile', rest: 'aside' },
    { op: 'castNow', what: IT, free: true, optional: true, by: 'thatPlayer' },
    { op: 'putRest', to: 'bottomRandom', all: true },
  ] } }];
});

/** "Put the exiled cards on the bottom of your library in a random order", all that this effect exiled and is still there. */
const exiledUnder: P<Steps> = map(lit('put the exiled cards on the bottom of your library in a random order'), () => [{ op: 'putRest', to: 'bottomRandom', all: true }]);

/**
 * "Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled
 * this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first".
 */
const untilTwoAlike: P<Steps> = map(seq(lit('exile the top card of your library'), punct('.'), lit('you may put that card into your hand unless it has the same name as another card exiled this way'), punct('.'),
  lit('repeat this process until you put a card into your hand or you exile two cards with the same name'), opt(seq(punct(','), lit('whichever comes first')))), () => [{ op: 'exileUntilAlike' }]);

/** "Choose two cards in your hand drawn this turn. For each of those cards, pay 4 life or put the card on top of your library" (CR 119.4, 608.2d). */
const drawnPaidFor: P<Steps> = map(seq(word('choose'), number, lit('cards in your hand drawn this turn'), punct('.'), lit('for each of those cards'), punct(','), word('pay'), number, lit('life or put the card on top of your library')), ([, n, , , , , , life]) => [
  { op: 'chooses', who: 'you', filter: { zone: 'hand', diedThisTurn: 'drawn' }, n },
  { op: 'keptForLife', what: IT, life },
]);

/** "You may cast the discarded card without paying its mana cost" (CR 608.2g). */
const castDiscarded: P<Steps> = map(seq(opt(lit('you may')), lit('cast the discarded card without paying its mana cost')), ([may]) => [{ op: 'castNow', what: { t: 'result', of: 'discarded' }, free: true, ...(may ? { optional: true as const } : {}) }]);

export const mostClauses: P<Steps>[] = [atRandom, exiledUnder, castDiscarded];
export const mostAcross: P<Steps> = alt(millsThenDigs, untilTwoAlike, drawnPaidFor);
