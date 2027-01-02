// Small faults of the card-text reader (issue 233): each wording is read as it is meant, or left by hand, next to the wordings beside it.
import { describe, expect, it } from 'vitest';
import type { AbilityIR, StepIR } from '../ir.js';
import { explainAbility } from './explain.js';
import { written } from '../testing/play.js';

const one = (text: string, type = 'Sorcery', cost = '{2}{G}'): AbilityIR => written('Test Words', type, cost, text, type.startsWith('Creature') ? { pt: '2/2' } : {}).extra[0] as AbilityIR;
const conf = (text: string, type?: string, cost?: string) => one(text, type, cost).conf;
const steps = (text: string, type?: string, cost?: string): StepIR[] => { const a = one(text, type, cost); return 'effect' in a && a.effect ? a.effect.steps : []; };
/** Said by the engine and read again: the same. */
const again = (text: string, type?: string, cost?: string): void => {
  const a = one(text, type, cost);
  expect(a.conf, text).toBe('understood');
  expect(steps(explainAbility(a), type, cost), explainAbility(a)).toStrictEqual(steps(text, type, cost));
};

describe('the kind of counter that was put this way', () => {
  const tap = (put: string, asked: string) => conf(`Put a ${put} counter on target creature. Tap each creature that had a ${asked} counter put on it this way.`);
  it('only the kind that was put', () => {
    expect(tap('+1/+1', '+1/+1')).toBe('understood');
    expect(tap('charge', 'charge')).toBe('understood');
    expect(tap('charge', '+1/+1')).not.toBe('understood');
  });
  it('and it is said so', () => { again('Put a +1/+1 counter on each creature you control. Tap each creature that had a +1/+1 counter put on it this way.'); });
});
