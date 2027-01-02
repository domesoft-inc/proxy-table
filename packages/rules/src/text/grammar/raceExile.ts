// Sentences that several players carry out with their libraries, read together because each speaks of
// what the others revealed or exiled (effects/raceExile.ts).
import type { Ref, StepIR } from '../../ir.js';
import { filterPhrase } from './filter.js';
import { assimilated } from './keywordsMore.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';

/** "Create a ... token. If that enchantment is an Aura, you may attach it to the token": the permanent the event was about, and the token just made (CR 303.4, 701.3a). */
export const auraToToken = (create: P<StepIR[]>): P<StepIR[]> => map(seq(create, punct('.'), lit('if that enchantment is an aura'), opt(punct(',')), lit('you may attach it to the token')), ([made]) => {
  const it: Ref = { t: 'bound', name: 'it' };
  return made.length !== 1 || made[0]?.op !== 'token' || made[0].n !== 1 ? null
    : [...made, { op: 'if', cond: { c: 'is', what: it, filter: { subtypes: ['Aura'] } }, then: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'attach', what: it, to: { t: 'it' } }] } }] } }];
});

export const raceExile: P<StepIR[]> = alt<P<StepIR[]>[]>(
  // "You and target opponent each reveal the top card of your library. You each lose life equal to the
  // mana value of the card revealed by the other player. You each put the card you revealed into your hand."
  map(seq(lit('you and target opponent each reveal the top card of your library'), punct('.'), lit('you each lose life equal to the mana value of the card revealed by the other player'), punct('.'),
    opt(word('then')), lit('you each put the card you revealed into your hand')), (): StepIR[] =>
    [{ op: 'revealSwap', who: 'targetOpponent', whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } } }]),
  // "Two target players each reveal the top card of their library. They each lose life equal to ...": the same of those two.
  map(seq(lit('two target players each reveal the top card of their library'), punct('.'), lit('they each lose life equal to the mana value of the card revealed by the other player'), punct('.'),
    opt(word('then')), lit('they each put the card they revealed into their hand')), (): StepIR[] =>
    [{ op: 'revealSwap', who: 'targetPlayer', whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 2, max: 2, text: 'two target players' } }, both: true }]),
  // "Each opponent reveals cards from the top of their library until they reveal a creature card. Assimilate one of the creature cards
  // revealed this way. Then each opponent puts the other cards they revealed this way on the bottom of their library in a random order."
  map(seq(lit('each opponent reveals cards from the top of their library until they reveal a'), filterPhrase, punct('.'),
    alt(map(seq(lit('assimilate one of the'), filterPhrase, lit('revealed this way')), ([, f]) => ({ f, then: assimilated({ t: 'it' }) })),
      map(seq(lit('put one of the'), filterPhrase, lit('revealed this way onto the battlefield under your control')), ([, f]) => ({ f, then: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you' }] as StepIR[] }))), punct('.'),
    opt(word('then')), lit('each opponent puts the other cards they revealed this way on the bottom of their library in a random order')), ([, until, , one]): StepIR[] | null => {
    const { zone: _zone, ...kind } = until.f;
    const { zone: _z, ...said } = one.f.f;
    if (until.plural || !one.f.plural || kind.controller !== undefined || JSON.stringify(kind) !== JSON.stringify(said)) return null;
    return [{ op: 'exileEach', until: kind, who: 'eachOpponent', reveals: true }, { op: 'chooses', who: 'you', filter: kind, n: 1, aside: true }, ...one.then, { op: 'putRest', to: 'bottomRandom' }];
  }),
  // "Each player exiles cards from the top of their library until they exile a nonland card. An opponent
  // chooses a nonland card exiled this way. You may cast up to two spells from among the other cards exiled
  // this way without paying their mana costs."
  map(seq(lit('each player exiles cards from the top of their library until they exile a'), filterPhrase, punct('.'), lit('an opponent chooses a'), filterPhrase, lit('exiled this way'), punct('.'),
    lit('you may cast up to'), number, lit('spells from among the other cards exiled this way without paying their mana costs')), ([, until, , , chosen, , , , max]): StepIR[] | null =>
    (until.f.zone !== undefined || until.plural || JSON.stringify(until.f) !== JSON.stringify(chosen.f) ? null
      : [{ op: 'exileEach', until: until.f }, { op: 'choosePlayer', from: 'opponent' }, { op: 'keepOut', by: 'thatPlayer' }, { op: 'castNow', what: { t: 'aside' }, free: true, any: true, optional: true, max }])),
);
