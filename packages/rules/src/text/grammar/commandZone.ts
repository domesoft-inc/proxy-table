// A commander put onto the battlefield from the command zone and back (CR 903.3, 903.6), and "for as long as you
// control ~, ... goaded" (CR 701.15, 611.2b).
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { objectRef } from './target.js';

type Steps = StepIR[];

/** "Put a commander you own from the command zone onto the battlefield": one of them, chosen as it is done (CR 608.2d). */
export const commanderIn: P<Steps> = map(lit('put a commander you own from the command zone onto the battlefield'), () => [
  { op: 'chooses', who: 'you', filter: { commander: true, owner: 'you', zone: 'command' }, n: 1, any: true },
  { op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you' },
]);
/** "Put all commanders from the command zone onto the battlefield under your control": everyone's (CR 903.3). */
export const commandersIn: P<Steps> = map(lit('put all commanders from the command zone onto the battlefield under your control'), () => [
  { op: 'move', what: { t: 'each', filter: { commander: true, zone: 'command' } }, to: 'battlefield', under: 'you' },
]);

/** "{1}{G}: Put ~ onto the battlefield from the command zone": an ability that works there (CR 113.6m; text/compile.ts sets its zone). */
export const selfFromCommand: P<Steps> = map(lit('put ~ onto the battlefield from the command zone'), () => [{ op: 'move', what: { t: 'self' }, to: 'battlefield', from: 'command', under: 'you' }]);

export const commanderBack: P<Steps> = map(seq(word('return', 'put'), objectRef, word('to', 'into'), lit('the command zone')), ([, what]) =>
  (what.t === 'it' ? [{ op: 'move', what, to: 'command' }] : null));

/** "~ and that creature are goaded for as long as you control ~". The other one first: "that creature" is what was spoken of before. */
export const goadedWhile: P<Steps> = map(seq(objectRef, opt(seq(word('and'), objectRef)), word('is', 'are'), lit('goaded for as long as'), alt(map(lit('you control ~'), () => 'whileYouControlSource' as const), map(lit('~ remains on the battlefield'), () => 'whileSource' as const))), ([a, more, , , dur]) => {
  const all = more ? [a, more[1]] : [a];
  if (all.filter((r) => r.t !== 'self').length > 1) return null;
  return all.sort((x, y) => Number(x.t === 'self') - Number(y.t === 'self')).map((what): StepIR => ({ op: 'goad', what, dur }));
});
