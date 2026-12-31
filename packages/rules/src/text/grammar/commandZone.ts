// A commander put onto the battlefield from the command zone and back (CR 903.3, 903.6), and "for as long as you
// control ~, ... goaded" (CR 701.15, 611.2b).
import type { Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, punct, lit, map, opt, seq, word } from './kit.js';
import { objectRef } from './target.js';

type Steps = StepIR[];

/** "Put a commander you own from the command zone onto the battlefield": one of them, chosen as it is done (CR 608.2d). */
export const commanderIn: P<Steps> = map(lit('put a commander you own from the command zone onto the battlefield'), () => [
  { op: 'chooses', who: 'you', filter: { commander: true, owner: 'you', zone: 'command' }, n: 1, any: true },
  { op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you' },
]);

export const commanderBack: P<Steps> = map(seq(word('return', 'put'), objectRef, word('to', 'into'), lit('the command zone')), ([, what]) =>
  (what.t === 'it' ? [{ op: 'move', what, to: 'command' }] : null));

/** "They're goaded for the rest of the game", "the token is goaded for the rest of the game" (CR 701.15). */
export const goadedForGood: P<Steps> = map(seq(alt(
  map(alt(lit("it's"), lit("they're"), lit('they are'), lit('the (token|tokens) (is|are)')), (): Ref => ({ t: 'it' })),
  map(seq(objectRef, word('is', 'are')), ([r]) => r),
), lit('goaded for the rest of the game')), ([what]) => [{ op: 'goad', what, dur: 'permanent' }]);

/** "For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen." */
export const handsOut: P<Steps> = map(seq(lit('for each of those'), word('permanents', 'creatures'), punct(','), lit('choose a different opponent'), punct('.'), lit('each opponent gains control of the'), word('permanent', 'creature'), lit('for which they were chosen')), () => [{ op: 'handOut', what: { t: 'it' } }]);

/** "~ and that creature are goaded for as long as you control ~". The other one first: "that creature" is what was spoken of before. */
export const goadedWhile: P<Steps> = map(seq(objectRef, opt(seq(word('and'), objectRef)), word('is', 'are'), lit('goaded for as long as you control ~')), ([a, more]) => {
  const all = more ? [a, more[1]] : [a];
  if (all.filter((r) => r.t !== 'self').length > 1) return null;
  return all.sort((x, y) => Number(x.t === 'self') - Number(y.t === 'self')).map((what): StepIR => ({ op: 'goad', what, dur: 'whileYouControlSource' }));
});
