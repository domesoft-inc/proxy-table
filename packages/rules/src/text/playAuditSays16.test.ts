// How cards of the sixteenth list of the audit by play are read, and what the engine says of them, in invented wording.
import { describe, expect, it } from 'vitest';
import type { StepIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const last = (text: string): StepIR | undefined => {
  const ir = compileText(text, { isSpell: true })[0];
  return ir?.kind === 'spell' ? ir.effect.steps.at(-1) : undefined;
};
const says = (text: string): string => compileText(text, { isSpell: true }).map((a) => explainAbility(a)).join(' ');

describe('"a creature card put into a graveyard this way" is a card, "a creature sacrificed this way" is not (CR 109.2, 608.2c)', () => {
  it('what is read', () => {
    expect(last('Destroy all creatures, then return a creature card put into a graveyard this way to the battlefield under your control.'))
      .toMatchObject({ op: 'move', what: { t: 'result', of: 'died', card: true } });
    expect(last('Sacrifice any number of creatures, then return up to two creatures sacrificed this way to the battlefield.')).not.toMatchObject({ what: { card: true } });
    // Cards all along: there is nothing to tell apart.
    expect(last('You discard two cards, then return a creature card discarded this way to the battlefield.')).not.toMatchObject({ what: { card: true } });
  });
  it('what is said', () => {
    expect(says('Destroy all creatures, then return a creature card put into a graveyard this way to the battlefield under your control.')).toMatch(/creature card /);
  });
});
