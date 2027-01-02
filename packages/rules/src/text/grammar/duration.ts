// Durations of one-shot continuous effects (CR 611.2a, 514.2).
import type { Duration } from '../../ir.js';
import type { P } from './kit.js';
import { counterKind } from './counterWords.js';
import { alt, lit, map, opt, seq, word } from './kit.js';

export const duration: P<Duration> = alt<P<Duration>[]>(
  map(lit('until end of turn'), () => 'untilEOT' as const),
  map(lit('until the end of turn'), () => 'untilEOT' as const),
  map(lit('until the end of the turn'), () => 'untilEOT' as const),
  map(lit('this turn'), () => 'untilEOT' as const),
  map(alt(lit('until end of combat'), lit('until the end of combat')), () => 'untilEndOfCombat' as const),
  // As with an effect that says no end (CR 611.2a).
  map(lit('for the rest of the game'), () => 'permanent' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
  // A later turn of the controller's (CR 611.2a-b; later.ts says when each ends).
  map(alt(lit('until the end of your next turn'), lit('until end of your next turn')), () => 'untilEndOfYourNextTurn' as const),
  map(alt(lit('until the beginning of your next end step'), lit('until your next end step')), () => 'untilYourNextEndStep' as const),
  map(alt(lit('until the beginning of your next upkeep'), lit('until your next upkeep')), () => 'untilYourNextUpkeep' as const),
  // CR 611.2b: it also ends when another player gains control of the source.
  // "For as long as you control ~ and ~ remains tapped" (CR 611.2b).
  map(seq(lit('for as long as you control ~ and'), alt(lit('~'), word('it')), lit('remains tapped')), () => 'whileYouControlSourceTapped' as const),
  map(lit('for as long as ~ remains tapped'), () => 'whileSourceTapped' as const),
  map(alt(lit('for as long as you control ~'), lit('as long as you control ~')), () => 'whileYouControlSource' as const),
  map(lit('for as long as ~ remains on the battlefield'), () => 'whileSource' as const),
  map(alt(lit('until ~ leaves the battlefield'), lit('for as long as ~ is on the battlefield')), () => 'whileSource' as const),
  map(lit('until ~ is cast from exile'), () => 'untilSelfCast' as const),
  // CR 611.2b: which instructions may say it is settled in effects/automatic.ts.
  map(seq(lit('for as long as (it|they|that)'), opt(word('creature', 'land', 'artifact', 'permanent')), word('has', 'have'), word('a', 'an'), counterKind, lit('counter on (it|them)')), ([, , , , kind]): Duration => `whileCounter:${kind}`),
);

/** The two ways to say "until end of turn" of a leave to play or cast. */
export const forThisTurn = map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const);

export const DURATION_WORDS: Readonly<Record<Duration, string>> = {
  untilEOT: 'until end of turn', untilEndOfCombat: 'until end of combat', untilYourNextTurn: 'until your next turn',
  whileSource: 'until ~ leaves the battlefield', whileYouControlSource: 'for as long as you control ~', permanent: '',
  untilEndOfYourNextTurn: 'until the end of your next turn', untilYourNextEndStep: 'until the beginning of your next end step',
  whileSourceTapped: 'for as long as ~ remains tapped', whileYouControlSourceTapped: 'for as long as you control ~ and ~ remains tapped',
  untilYourNextUpkeep: 'until the beginning of your next upkeep', untilSelfCast: 'until ~ is cast from exile',
};
