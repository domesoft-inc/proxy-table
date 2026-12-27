// Condition wordings from card text to IR, and the ones that speak of the instruction before
// them (CR 603.4, 608.2c, 611.3a, 700.2). Invented cards only.
import { describe, expect, it } from 'vitest';
import type { AbilityIR, ConditionIR, StepIR } from '../ir.js';
import { isAutomatic } from '../effects.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { withoutSpans } from './testing.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const abs = compileText(text, { isSpell });
  expect(abs, text).toHaveLength(1);
  return abs[0] as AbilityIR;
};
const steps = (a: AbilityIR): StepIR[] => (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? a.effect.steps : []);
const condOf = (s: StepIR | undefined): ConditionIR | null => (s?.op === 'if' ? s.cond : null);

describe('conditions about the instruction before (CR 608.2c)', () => {
  it('"If you can\'t, ..." after a plain instruction', () => {
    const a = one("When ~ enters, return target creature you control to its owner's hand. If you can't, sacrifice ~.");
    expect(steps(a).map((s) => s.op)).toStrictEqual(['returnToHand', 'if']);
    expect(condOf(steps(a)[1])).toStrictEqual({ c: 'couldNot' });
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('"If you can\'t" after something the engine did not carry out itself stays by hand', () => {
    const a = one("When ~ enters, wibble a widget. If you can't, draw a card.");
    expect(steps(a).map((s) => s.op)).toStrictEqual(['manual']);
    expect(a.conf).toBe('none');
    const b = one("When ~ enters, you may draw a card. If you can't, you gain 1 life.");
    expect(b.conf).toBe('none');
  });

  it('"If they don\'t, ..." after "counter ... unless its controller pays" (CR 118.12)', () => {
    const a = one("Counter target spell unless its controller pays {2}. If they don't, you gain 3 life.", true);
    expect(steps(a).map((s) => s.op)).toStrictEqual(['counter', 'if']);
    expect(condOf(steps(a)[1])).toStrictEqual({ c: 'unpaid' });
    expect(isAutomatic(a)).toBe(true);
    // After anything else nobody was asked to pay: not guessed.
    const b = one("Target player discards a card. If they don't, you gain 3 life.", true);
    expect(steps(b).map((s) => s.op)).toStrictEqual(['manual']);
    expect(b.conf).toBe('none');
  });

  it('"they don\'t have ..." is another sentence, which nobody reads: the line is by hand', () => {
    const a = one("When ~ enters, draw a card. If they don't have wings, they gain wings.");
    expect(steps(a)).toStrictEqual([{ op: 'manual', text: "When ~ enters, draw a card. If they don't have wings, they gain wings." }]);
  });

  it('"If that target is a creature": the one target of the instruction before (CR 115.1)', () => {
    const a = one('{R}: ~ deals 3 damage to any target. If that target is a creature, you create a Treasure token.');
    const [damage, check] = steps(a);
    expect(damage?.op === 'damage' && condOf(check)).toStrictEqual({ c: 'is', what: damage?.op === 'damage' ? damage.to : null, filter: { types: ['creature'] } });
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('"that target" with two targets before it, or none, is never guessed', () => {
    const two = one('Target creature fights another target creature. If that target is a Dragon, draw a card.', true);
    expect(steps(two).map((s) => s.op)).toStrictEqual(['manual']);
    expect(two.conf).toBe('none');
    expect(one('Draw a card. If that target is a creature, draw a card.', true).conf).toBe('none');
  });

  it('"If it\'s the third spell you\'ve cast this turn" in a "whenever you cast" ability', () => {
    const a = one("Whenever you cast an instant spell, ~ gets +1/+0 until end of turn. If it's the third spell you've cast this turn, draw a card.");
    expect(condOf(steps(a)[1])).toStrictEqual({ c: 'compare', a: { bound: 'castNth' }, cmp: '=', b: 3 });
    expect(isAutomatic(a)).toBe(true);
    // Anywhere else no spell is spoken of.
    const b = one("When ~ enters, you gain 1 life. If it's the third spell you've cast this turn, draw a card.");
    expect(steps(b).map((s) => s.op)).toStrictEqual(['manual']);
    expect(b.conf).toBe('none');
  });

  it('"A, then B if <condition>": the condition is on B alone', () => {
    const a = one('Whenever ~ attacks, create a Treasure token, then draw a card if you control fewer creatures than the defending player.');
    expect(steps(a).map((s) => s.op)).toStrictEqual(['token', 'if']);
    expect(steps(a)[1]?.op === 'if' && steps(a)[1]).toMatchObject({ cond: { c: 'forPlayer', who: 'defendingPlayer' }, then: { steps: [{ op: 'draw', who: 'you', n: 1 }] } });
    // Without "then" the sentence is one thing done on a condition, as before.
    const b = one('Whenever ~ attacks, draw a card if you control an artifact.');
    expect(steps(b).map((s) => s.op)).toStrictEqual(['if']);
  });
});

describe('conditions on static abilities and triggers (CR 603.4, 611.3a)', () => {
  it('"can\'t block unless ...": a restriction with its condition turned round', () => {
    expect(withoutSpans([one("~ can't block unless you control three or more artifacts.")])).toStrictEqual([{
      kind: 'static', conf: 'understood', mods: [{ rule: { k: 'cantBlock', affected: { t: 'self' } } }],
      cond: { c: 'not', cond: { c: 'controls', filter: { types: ['artifact'] }, n: ['>=', 3] } },
    }]);
    const both = one("~ can't attack or block unless it has five or more +1/+1 counters on it.");
    expect(both.kind === 'static' && [both.mods.length, both.cond]).toStrictEqual([2, { c: 'not', cond: { c: 'compare', a: { countersOn: { t: 'self' }, kind: '+1/+1' }, cmp: '>=', b: 5 } }]);
  });

  it('"unless" with anything but a plain restriction, or a condition that is not read, stays unread', () => {
    expect(one('~ gets +1/+1 unless you control an artifact.').kind).toBe('unread');
    expect(one("~ can't block unless the moon is full.").kind).toBe('unread');
  });

  it('a token\'s quoted restriction is read the same way', () => {
    const a = one('{1}: Create a 1/1 colorless Golem artifact creature token with "This creature can\'t block unless you control three or more artifacts."');
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('"If enchanted creature is a Warrior, it has lifelink": the condition first', () => {
    const [a] = compileText('If enchanted creature is a Warrior, it has lifelink.');
    expect(a?.kind === 'static' && [a.cond, a.mods.map((m) => ('rule' in m ? null : m.affected))]).toStrictEqual([{ c: 'is', what: { t: 'enchanted' }, filter: { subtypes: ['Warrior'] } }, [{ t: 'enchanted' }]]);
    const [b] = compileText('If enchanted land is a Forest, it gets +1/+1 and has reach.');
    expect(b?.kind === 'static' && b.mods.length).toBe(2);
    expect(compileText('If enchanted creature is a Warrior, it wibbles.').map((x) => x.kind)).toStrictEqual(['unread']);
  });

  it.each([
    'Whenever ~ attacks, if an opponent has 10 or less life, ~ gets +2/+1 until end of turn.',
    'Whenever ~ attacks, if defending player controls more creatures than you, put a +1/+1 counter on ~.',
    'At the beginning of your upkeep, if ~ is equipped to a creature, you gain 1 life.',
    "At the beginning of your end step, if equipped creature didn't attack this turn, you lose 2 life.",
    'As long as you control more lands than each opponent, creatures you control get +1/+0 and have haste.',
    '{2}: Draw a card. Activate only if a graveyard has seven cards or more.',
    "~ gets -4/-4 as long as it doesn't have a shield counter on it.",
  ])('reads whole, and says it back in words that read the same: %s', (text) => {
    const a = one(text);
    expect([a.conf, isAutomatic(a)], a.why).toStrictEqual(['understood', true]);
    expect(withoutSpans(compileText(explainAbility(a))), explainAbility(a)).toStrictEqual(withoutSpans([a]));
  });
});

describe('"you may choose both" under a list of modes (CR 700.2)', () => {
  const text = 'Choose one —\n• You gain 2 life.\n• Draw a card.\nIf you control a Plains, you may choose both.';

  it('is part of the modal instruction, not an instruction of its own', () => {
    const a = one(text, true);
    expect(steps(a).map((s) => s.op)).toStrictEqual(['modal']);
    const modal = steps(a)[0];
    expect(modal?.op === 'modal' && [modal.min, modal.max, modal.maxIf]).toStrictEqual([1, 1, { cond: { c: 'controls', filter: { subtypes: ['Plains'] } }, max: 2 }]);
    expect(a.conf).toBe('understood');
    expect(withoutSpans(compileText(explainAbility(a), { isSpell: true }))).toStrictEqual(withoutSpans([a]));
  });

  it('a line about the modes that is not read leaves the whole list by hand', () => {
    const a = one('Choose one —\n• You gain 2 life.\n• Draw a card.\nIf the moon is full, you may choose both.', true);
    expect(steps(a).map((s) => s.op)).toStrictEqual(['manual']);
    expect(a.conf).toBe('none');
  });
});
