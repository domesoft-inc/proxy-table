// Cards revealed or exiled from the top of a library until one turns up, in the texts that say more
// around it than library.ts and aside.ts read:
//  - "Choose a card name. Exile the top six cards of your library, then reveal cards from the top of
//    your library until you reveal a card with the chosen name. ..." (CR 201.4, 701.20);
//  - "Each opponent exiles cards from the top of their library until they exile a nonland card. You
//    may cast any number of spells from among those nonland cards without paying their mana costs."
import type { StepIR } from '../../ir.js';
import { alt, lit, map, number, opt, punct, seq, word, type P, stop } from './kit.js';
import { goes, untilRest, untilStep, untilWhat } from './library.js';
import { nameSaid } from './searchTheirs.js';
import { amount } from './quantity.js';

const named: P<StepIR[]> = map(
  seq(word('choose'), nameSaid, stop, opt(map(seq(lit('exile the top'), amount, lit('cards of your library'), stop), ([, n]) => n)),
    lit('reveal cards from the top of your library until you reveal'), untilWhat, stop, goes, stop, untilRest,
    opt(seq(punct(','), lit('and you lose 1 life for each of the exiled cards')))),
  ([, { kind }, , top, , u, , g, , rest, lose]): StepIR[] | null => {
    const s = untilStep('you', u, g, rest);
    if (s === null || u.until.chosenName !== true || (lose !== undefined && s.rest !== 'exile')) return null;
    return [{ op: 'chooseValue', of: 'cardName', ...(kind ? { kind } : {}) }, ...(top === undefined ? [] : [{ op: 'exile' as const, what: { t: 'top' as const, n: top, who: 'you' as const } }]), s,
      ...(lose === undefined ? [] : [{ op: 'loseLife' as const, who: 'you' as const, n: { result: 'exiled' as const } }])];
  });

const eachExiles: P<StepIR[]> = map(
  seq(alt(map(lit('each player'), () => undefined), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('exiles cards from the top of their library until they exile a nonland card'), punct('.'),
    lit('you may cast any number of spells from among'), alt(lit('those nonland cards'), lit('the nonland cards exiled this way')), lit('without paying their mana costs')),
  ([who]): StepIR[] => [{ op: 'exileEach', until: { not: { types: ['land'] } }, ...(who ? { who } : {}) }, { op: 'castNow', what: { t: 'aside' }, free: true, optional: true, any: true }]);

/** "Each opponent exiles cards from the top of their library until that player has exiled cards with total mana value 20 or greater", and you yours (CR 202.3). */
const orGreater = lit('or greater');
const exilesWorth: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(alt(map(lit('each player'), () => undefined), map(lit('each opponent'), () => 'eachOpponent' as const)), lit('exiles cards from the top of their library until'), alt(lit('that player has'), lit('they have')),
    lit('exiled cards with total mana value'), number, orGreater, opt(lit('this way'))), ([who, , , , total]): StepIR[] => [{ op: 'exileEach', until: {}, total, ...(who ? { who } : {}) }]),
  map(seq(lit('exile cards from the top of your library until'), alt(lit('you exile'), lit("you've exiled"), lit('you have exiled')), lit('cards with total mana value'), number, orGreater,
    opt(seq(punct('.'), lit('you may cast any number of spells from among them without paying their mana costs')))), ([, , , total, , cast]): StepIR[] =>
    [{ op: 'exileEach', who: 'you', until: {}, total }, ...(cast ? [{ op: 'castNow' as const, what: { t: 'aside' as const }, free: true as const, optional: true as const, any: true as const }] : [])]),
);

export const untils: P<StepIR[]> = alt(named, eachExiles, exilesWorth);
