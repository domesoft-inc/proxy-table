// "Exile the top two cards of your library. Choose one of them. Until the end of your next turn, you may play that card." (CR 601.2a,
// 608.2d, 611.2): the choice is made as the effect resolves, and the others only stay exiled.
import type { Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { amount } from './quantity.js';

type Dur = 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn';
const dur: P<Dur> = alt<P<Dur>[]>(
  map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const),
  map(lit('until the end of your next turn'), () => 'untilEndOfYourNextTurn' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
);
const whose: P<{ of?: Ref }> = alt<P<{ of?: Ref }>[]>(
  map(lit('your library'), () => ({})),
  map(lit("target opponent's library"), (): { of: Ref } => ({ of: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } } })),
);
const top: P<{ n: Quantity; of?: Ref }> = map(seq(lit('exile the top'), amount, lit('cards of'), whose), ([, n, , w]) => ({ n, ...w }));

export const oneOfExiled: P<StepIR[]> = map(
  seq(top, alt(seq(punct('.'), word('choose')), seq(opt(punct(',')), word('then'), word('choose'))), word('one'), opt(lit('of them')), punct('.'),
    alt(map(seq(lit('you may play that card'), dur), ([, d]) => d), map(seq(dur, opt(punct(',')), lit('you may play that card')), ([d]) => d)),
    opt(seq(opt(punct(',')), lit('and'), lit('you may spend mana as though it were mana of any color to cast'), alt(word('it'), lit('that spell'))))),
  ([{ n, of }, , , , , d, anyMana]) => [
    of === undefined ? { op: 'exile', what: { t: 'top', n, who: 'you' } } : { op: 'impulse', who: 'you', n, of, dur: 'untilEOT', now: true },
    { op: 'chooses', who: 'you', filter: {}, n: 1, among: true },
    { op: 'mayCast', what: { t: 'it' }, dur: d, play: true, ...(anyMana ? { anyMana: 'color' as const } : {}) },
  ],
);
