// Extra turns and phases, skipping, ending the turn, from card text to IR and back (CR 500.7,
// 500.8, 500.11, 506.4, 614.10, 725). Invented cards only. What is not read whole stays unread.
import { describe, expect, it } from 'vitest';
import type { AbilityIR, StaticIR, StepIR } from '../ir.js';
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
const mods = (a: AbilityIR): StaticIR[] => (a.kind === 'static' ? a.mods : []);
/** Understood, carried out by the engine, and explained in words that read back to the same thing. */
const sound = (a: AbilityIR, isSpell = false): void => {
  expect([a.conf, isAutomatic(a)], explainAbility(a)).toStrictEqual(['understood', true]);
  expect(withoutSpans(compileText(explainAbility(a), { isSpell })), explainAbility(a)).toStrictEqual(withoutSpans([a]));
};
const spell = (text: string): StepIR[] => {
  const a = one(text, true);
  sound(a, true);
  return steps(a);
};

describe('extra turns (CR 500.7)', () => {
  it('"take an extra turn after this one", for you, a target player, and more than one', () => {
    expect(spell('Take an extra turn after this one.')).toStrictEqual([{ op: 'extraTurn', who: 'you' }]);
    expect(spell('Target player takes an extra turn after this one.')).toMatchObject([{ op: 'extraTurn', who: 'targetPlayer', whoRef: { t: 'target', i: 0 } }]);
    expect(spell('Take two extra turns after this one.')).toStrictEqual([{ op: 'extraTurn', who: 'you', n: 2 }]);
    expect(steps(one('Whenever ~ deals combat damage to a player, that player takes an extra turn after this one.'))).toStrictEqual([{ op: 'extraTurn', who: 'thatPlayer' }]);
  });

  it('"at the beginning of that turn\'s end step, ...": one instruction for that turn, read with the turn', () => {
    expect(spell("Take an extra turn after this one. At the beginning of that turn's end step, you lose the game."))
      .toStrictEqual([{ op: 'extraTurn', who: 'you', atEndStep: { steps: [{ op: 'loseGame', who: 'you' }] } }]);
    expect(spell("Take an extra turn after this one. At the beginning of that turn's end step, sacrifice ~."))
      .toStrictEqual([{ op: 'extraTurn', who: 'you', atEndStep: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } }]);
  });

  it('without "after this one", or with more said about that turn, the words stay with the players', () => {
    expect(one('Take an extra turn.', true).conf).not.toBe('understood');
    const more = compileText("Take an extra turn after this one. During that turn, you can't cast spells.", { isSpell: true });
    expect(more.some((a) => a.conf !== 'understood')).toBe(true);
    // A loss of the game beside words nobody read is never carried out on its own.
    const lose = compileText("Take an extra turn after this one. During that turn, you can't cast spells. At the beginning of that turn's end step, you lose the game.", { isSpell: true });
    expect(JSON.stringify(lose)).not.toContain('loseGame');
  });
});

describe('extra phases (CR 500.8)', () => {
  it('"after this phase, there is an additional combat phase", with a main phase after it, and said the other way round', () => {
    expect(spell('After this phase, there is an additional combat phase.')).toStrictEqual([{ op: 'extraPhase', phases: ['combat'] }]);
    expect(steps(one('After this main phase, there is an additional combat phase followed by an additional main phase.', true))).toStrictEqual([{ op: 'extraPhase', phases: ['combat', 'main'] }]);
    expect(steps(one('There is an additional combat phase after this one.', true))).toStrictEqual([{ op: 'extraPhase', phases: ['combat'] }]);
    expect(spell('Untap all creatures you control. After this phase, there is an additional combat phase followed by an additional main phase.'))
      .toMatchObject([{ op: 'untap' }, { op: 'extraPhase', phases: ['combat', 'main'] }]);
  });

  it('"untap all creatures that attacked this turn" goes with it', () => {
    expect(spell('Untap all creatures that attacked this turn. After this phase, there is an additional combat phase.'))
      .toStrictEqual([{ op: 'untap', what: { t: 'each', filter: { types: ['creature'], attackedThisTurn: true } } }, { op: 'extraPhase', phases: ['combat'] }]);
    expect(spell('Untap all creatures you control that attacked this turn.'))
      .toStrictEqual([{ op: 'untap', what: { t: 'each', filter: { types: ['creature'], controller: 'you', attackedThisTurn: true } } }]);
  });

  it('"untap it after this phase and there is an additional combat phase": what untaps as the phase begins', () => {
    const a = one('Whenever ~ attacks, untap it after this phase and there is an additional combat phase after this one.');
    expect(steps(a)).toStrictEqual([{ op: 'extraPhase', phases: ['combat'], untap: { t: 'it' } }]);
    sound(a);
  });

  it('inside what a payment buys it is read; in a sentence of its own after "If you do" it is not', () => {
    const a = one('Whenever ~ attacks, you may pay {1}{R}. If you do, untap it, remove it from combat, and after this phase, there is an additional combat phase.');
    expect(steps(a)).toMatchObject([{ op: 'pay', then: { steps: [{ op: 'untap' }, { op: 'removeFromCombat', what: { t: 'it' } }, { op: 'extraPhase', phases: ['combat'] }] } }]);
    sound(a);
    const b = one('Whenever ~ attacks, you may pay {2}{R}. If you do, untap all attacking creatures. After this phase, there is an additional combat phase.');
    expect([b.conf, isAutomatic(b)]).toStrictEqual(['none', false]);
    expect(steps(b).map((s) => s.op)).toStrictEqual(['manual']);
    const c = one('Whenever ~ attacks, you may sacrifice a creature. If you do, draw a card. Take an extra turn after this one.');
    expect(c.conf).toBe('none');
    expect(JSON.stringify(c)).not.toContain('extraTurn');
  });

  it('after a condition nobody read, or with more phases named than read, the phase is not given by the engine', () => {
    const a = one("Untap all creatures you control. If it's your singing phase, there is an additional combat phase after this phase.", true);
    expect(a.conf).toBe('none');
    // The unread conditional sentence stays whole for the players (CR 608.2c): the whole line is one by-hand step.
    expect(steps(a).map((s) => s.op)).toStrictEqual(['manual']);
    expect(JSON.stringify(a)).not.toContain('extraPhase');
    const b = one("Untap all creatures you control. If it's your singing phase, there is an additional combat phase after this phase, followed by an additional main phase.", true);
    expect(JSON.stringify(b)).not.toContain('extraPhase');
    const c = one('If the moon is full, end the turn.', true);
    expect(JSON.stringify(c)).not.toContain('endTurn');
    const d = one('If the moon is full, take an extra turn after this one.', true);
    expect(JSON.stringify(d)).not.toContain('extraTurn');
  });

  it('other moments stay unread', () => {
    expect(one('After your next combat phase, there is an additional combat phase.', true).conf).not.toBe('understood');
    expect(one('There is an additional upkeep step after this step.', true).conf).not.toBe('understood');
  });
});

describe('skipping (CR 500.11, 614.10)', () => {
  it('the next turn, step or combat phase of a player', () => {
    expect(spell('Skip your next turn.')).toStrictEqual([{ op: 'skip', who: 'you', unit: 'turn' }]);
    expect(spell('Target player skips their next turn.')).toMatchObject([{ op: 'skip', who: 'targetPlayer', unit: 'turn' }]);
    expect(spell('Each player skips their next turn.')).toStrictEqual([{ op: 'skip', who: 'eachPlayer', unit: 'turn' }]);
    expect(spell('Target opponent skips their next two draw steps.')).toMatchObject([{ op: 'skip', who: 'targetOpponent', unit: 'draw', n: 2 }]);
    expect(spell('Skip your next untap step.')).toStrictEqual([{ op: 'skip', who: 'you', unit: 'untap' }]);
    expect(spell('Each opponent skips their next upkeep step.')).toStrictEqual([{ op: 'skip', who: 'eachOpponent', unit: 'upkeep' }]);
    expect(spell('Target player skips their next combat phase this turn.')).toMatchObject([{ op: 'skip', who: 'targetPlayer', unit: 'combat', thisTurn: true }]);
  });

  it('words that do not fit one player, or a turn "this turn", are not read', () => {
    expect(one('Target player skips your next turn.', true).conf).not.toBe('understood');
    expect(one('Skip their next turn.', true).conf).not.toBe('understood');
    expect(one('Target player skips their next turn this turn.', true).conf).not.toBe('understood');
    expect(one('Target player skips their next end step.', true).conf).not.toBe('understood');
  });

  it('static: a step or the combat phase of every turn, with a condition before or after', () => {
    const rules = (a: AbilityIR) => mods(a).map((m) => ('rule' in m ? m.rule : null));
    const a = one('Skip your draw step.');
    expect(rules(a)).toStrictEqual([{ k: 'skip', who: 'you', what: 'draw' }]);
    sound(a);
    const b = one('Players skip their untap steps.');
    expect(rules(b)).toStrictEqual([{ k: 'skip', who: 'eachPlayer', what: 'untap' }]);
    sound(b);
    const c = one('Your opponents skip their upkeep steps.');
    expect(rules(c)).toStrictEqual([{ k: 'skip', who: 'eachOpponent', what: 'upkeep' }]);
    sound(c);
    const d = one('As long as ~ has fewer than five charge counters on it, skip your combat phase.');
    expect(d).toMatchObject({ kind: 'static', mods: [{ rule: { k: 'skip', who: 'you', what: 'combat' } }], cond: { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'charge' }, cmp: '<', b: 5 } });
    expect([d.conf, isAutomatic(d)]).toStrictEqual(['understood', true]);
    expect(explainAbility(d)).toContain('fewer than 5 charge counters');
    const e = one('As long as you control no creatures, skip your draw step.');
    expect(e).toMatchObject({ kind: 'static', mods: [{ rule: { k: 'skip', who: 'you', what: 'draw' } }], cond: { c: 'not' } });
    sound(e);
    // A whole turn skipped every time is not read.
    expect(one('Skip your turn.').conf).not.toBe('understood');
  });
});

describe('ending the turn, leaving combat (CR 725, 506.4)', () => {
  it('"end the turn", "end the combat phase", also with the reminder text and with more after it', () => {
    expect(spell('End the turn.')).toStrictEqual([{ op: 'endTurn' }]);
    expect(spell('End the combat phase.')).toStrictEqual([{ op: 'endCombat' }]);
    expect(steps(one("End the combat phase. (Exile all spells and abilities from the stack, including this spell. The attacking player's creatures are removed from combat.)", true))).toStrictEqual([{ op: 'endCombat' }]);
    expect(spell('End the turn. Take an extra turn after this one.')).toStrictEqual([{ op: 'endTurn' }, { op: 'extraTurn', who: 'you' }]);
    const a = one('{3}, {T}: End the turn.');
    expect(steps(a)).toStrictEqual([{ op: 'endTurn' }]);
    sound(a);
  });

  it('"remove target attacking creature from combat"', () => {
    expect(spell('Remove target attacking creature from combat.')).toMatchObject([{ op: 'removeFromCombat', what: { t: 'target', i: 0, req: { filter: { types: ['creature'], attacking: true } } } }]);
    const a = one('Whenever ~ blocks, remove it from combat.');
    expect(steps(a)).toStrictEqual([{ op: 'removeFromCombat', what: { t: 'it' } }]);
    sound(a);
  });
});
