// "Unlock a locked door of a Room you control", "lock or unlock a door of target Room you control" (CR 709.5).
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq } from './kit.js';
import { target } from './target.js';

export const doorWork: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(lit('unlock a'), opt(lit('locked')), lit('door of a room you control')), (): StepIR[] => [{ op: 'unlock' }]),
  map(seq(alt(map(lit('lock or unlock a door of'), () => true), map(seq(lit('unlock a'), opt(lit('locked')), lit('door of')), () => false)), target), ([lock, of]): StepIR[] | null =>
    (of.t === 'target' && of.req.what === 'object' && of.req.max === 1 && of.req.filter?.subtypes?.join() === 'Room' ? [{ op: 'unlock', of, ...(lock ? { lock: true as const } : {}) }] : null)),
);
