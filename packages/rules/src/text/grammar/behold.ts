// "Behold a Dragon" (CR 701.4a) as an instruction: a permanent of that kind the player controls is
// chosen, or a card of that kind in their hand is revealed. As a cost ("as an additional cost to cast
// this spell, behold ...") it is not read.
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { map, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';

export const behold: P<StepIR[]> = map(seq(word('behold'), word('a', 'an'), filterPhrase), ([, , f]) =>
  (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'behold', filter: f.f }]));
