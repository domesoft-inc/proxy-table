// Combat restrictions, requirements, costs and damage rules, from card text to IR and back
// (CR 508.1c-h, 509.1a-h, 510.1a, 615.12). Invented cards only. What is not read whole stays unread.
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
const rules = (a: AbilityIR) => mods(a).map((m) => ('rule' in m ? m.rule : null));
/** Understood, carried out by the engine, and explained in words that read back to the same thing. */
const sound = (a: AbilityIR, isSpell = false): void => {
  expect([a.conf, isAutomatic(a)], explainAbility(a)).toStrictEqual(['understood', true]);
  expect(withoutSpans(compileText(explainAbility(a), { isSpell })), explainAbility(a)).toStrictEqual(withoutSpans([a]));
};
const two = { mana: [{ kind: 'generic', n: 2 }], parts: [] };
const flying = { types: ['creature'], keyword: 'flying' };

describe("static: who can't block it (CR 509.1b)", () => {
  it('"except by creatures with greater power", and the other way round', () => {
    const a = one("~ can't be blocked except by creatures with greater power.");
    expect(rules(a)).toStrictEqual([{ k: 'cantBeBlockedBy', affected: { t: 'self' }, by: {}, byPower: '<=' }]);
    sound(a);
    const b = one("~ can't be blocked by creatures with greater power.");
    expect(rules(b)).toStrictEqual([{ k: 'cantBeBlockedBy', affected: { t: 'self' }, by: {}, byPower: '>' }]);
    sound(b);
  });

  it('"except by A or B": each kind is kept apart; a bare keyword goes on from the kind before', () => {
    const a = one("~ can't be blocked except by creatures with flying or Dragons.");
    expect(rules(a)).toStrictEqual([{ k: 'cantBeBlockedBy', affected: { t: 'self' }, by: {}, unlessBy: [flying, { subtypes: ['Dragon'] }] }]);
    sound(a);
    const b = one("Creatures you control can't be blocked except by creatures with flying or reach.");
    expect(rules(b)).toMatchObject([{ k: 'cantBeBlockedBy', unlessBy: [flying, { types: ['creature'], keyword: 'reach' }] }]);
    sound(b);
  });

  it('one kind is still read as before, and a list that ends in something unknown is not read', () => {
    expect(rules(one("~ can't be blocked except by creatures with flying."))).toStrictEqual([{ k: 'cantBeBlockedBy', affected: { t: 'self' }, by: { not: flying } }]);
    expect(one("~ can't be blocked except by creatures with flying or by wobbling.").conf).toBe('none');
    expect(one("~ can't be blocked except by creatures with greater power or toughness.").conf).toBe('none');
  });
});

describe('static: requirements, costs and limits (CR 508.1c-g, 509.1a-d, 510.1a)', () => {
  it('"All creatures able to block ~ do so"', () => {
    const a = one('All creatures able to block ~ do so.');
    expect(rules(a)).toStrictEqual([{ k: 'lure', affected: { t: 'self' } }]);
    sound(a);
    expect(rules(one('All creatures able to block enchanted creature do so.'))).toStrictEqual([{ k: 'lure', affected: { t: 'enchanted' } }]);
    // Said of a creature another sentence named, with no time given: not guessed.
    expect(one('All creatures able to block that creature do so.', true).conf).not.toBe('understood');
  });

  it('a cost to attack the player: "for each of those creatures" or "for each creature they control that\'s attacking you"', () => {
    const want = [{ k: 'attackCost', affected: { filter: { types: ['creature'] } }, cost: { mana: [{ kind: 'generic', n: 1 }], parts: [] }, defender: 'you' }];
    const a = one("Creatures can't attack you unless their controller pays {1} for each of those creatures.");
    expect(rules(a)).toStrictEqual(want);
    sound(a);
    expect(rules(one("Creatures can't attack you unless their controller pays {1} for each creature they control that's attacking you."))).toStrictEqual(want);
    // "you or planeswalkers you control": the same for both; anything else of yours stays unread.
    expect(rules(one("Creatures can't attack you or planeswalkers you control unless their controller pays {1} for each of those creatures."))).toStrictEqual([{ ...want[0], defender: 'yours' }]);
    expect(one("Creatures can't attack you or battles you protect unless their controller pays {1} for each of those creatures.").conf).toBe('none');
  });

  it('a cost to attack or to block; a group must say "for each", one creature need not', () => {
    const a = one("~ can't attack or block unless its controller pays {2}.");
    expect(rules(a)).toStrictEqual([{ k: 'attackCost', affected: { t: 'self' }, cost: two }, { k: 'blockCost', affected: { t: 'self' }, cost: two }]);
    sound(a);
    const b = one("Creatures can't block unless their controller pays {2} for each of those creatures.");
    expect(rules(b)).toStrictEqual([{ k: 'blockCost', affected: { filter: { types: ['creature'] } }, cost: two }]);
    sound(b);
    expect(one("Creatures your opponents control can't attack unless their controller pays {2}.").conf).toBe('none');
    // A cost that is not mana is not charged by guesswork.
    expect(one("~ can't attack unless its controller pays 2 life.").conf).not.toBe('understood');
  });

  it('"can\'t attack unless a ... is also attacking", for "<group> other than <group>"', () => {
    const a = one("Creatures you control other than legendary Knights get -1/-0 and can't attack unless a legendary Knight is also attacking.");
    const who = { filter: { types: ['creature'], not: { subtypes: ['Knight'], supertypes: ['legendary'] }, controller: 'you' } };
    expect(mods(a)).toStrictEqual([
      { layer: '7c', affected: who, modify: { k: 'addPT', power: -1, toughness: 0 } },
      { rule: { k: 'cantAttackUnless', affected: who, cond: { c: 'controls', filter: { subtypes: ['Knight'], supertypes: ['legendary'], attacking: true } } } },
    ]);
    sound(a);
    expect(one("~ can't attack unless a wobbly thing is also attacking.").conf).toBe('none');
  });

  it('combat damage by toughness, in both wordings; blocking more than one creature', () => {
    const a = one('Enchanted creature gets +0/+3 and deals combat damage with its toughness rather than its power.');
    expect(rules(a)[1]).toStrictEqual({ k: 'damageByToughness', affected: { t: 'enchanted' } });
    sound(a);
    expect(rules(one('Each creature you control assigns combat damage equal to its toughness rather than its power.'))).toStrictEqual([{ k: 'damageByToughness', affected: { filter: { types: ['creature'], controller: 'you' } } }]);
    const b = one('~ can block an additional creature each combat.');
    expect(rules(b)).toStrictEqual([{ k: 'extraBlocks', affected: { t: 'self' }, n: 1 }]);
    sound(b);
    const c = one('~ can block any number of creatures.');
    expect(rules(c)).toStrictEqual([{ k: 'extraBlocks', affected: { t: 'self' }, n: null }]);
    sound(c);
  });

  it('"blocks each combat if able" is carried out now', () => {
    expect(isAutomatic(one('~ blocks each combat if able.'))).toBe(true);
  });
});

describe('effects: a combat rule for the turn (CR 611.2)', () => {
  it('"can\'t be blocked by ... this turn", the time before or after', () => {
    const a = one("Whenever ~ attacks, ~ can't be blocked by creatures with power 3 or greater this turn.");
    expect(steps(a)).toStrictEqual([{ op: 'combatRule', what: { t: 'self' }, rule: { k: 'cantBeBlockedBy', by: { types: ['creature'], power: ['>=', 3] } }, dur: 'untilEOT' }]);
    sound(a);
    const b = one("Creatures you control get +2/+0 and gain haste until end of turn. They can't be blocked this turn except by creatures with flying or reach.", true);
    expect(steps(b)[2]).toStrictEqual({ op: 'combatRule', what: { t: 'it' }, rule: { k: 'cantBeBlockedBy', by: {}, unlessBy: [flying, { types: ['creature'], keyword: 'reach' }] }, dur: 'untilEOT' });
    sound(b, true);
    const c = one("Target creature you control can't be blocked by creatures with power greater than its power this turn.", true);
    expect(steps(c)).toMatchObject([{ op: 'combatRule', what: { t: 'target', i: 0 }, rule: { k: 'cantBeBlockedBy', by: {}, byPower: '>' }, dur: 'untilEOT' }]);
    sound(c, true);
    // No time said: it would never end. Two times said: which one? Neither is read.
    expect(one("Target creature can't be blocked by creatures with power 3 or greater.", true).conf).not.toBe('understood');
  });

  it('"blocks this turn if able", "blocks ~ this combat if able", "all opposing creatures must block"', () => {
    const a = one('When ~ enters, untap target creature. That creature blocks this turn if able.');
    expect(steps(a)[1]).toStrictEqual({ op: 'combatRule', what: { t: 'it' }, rule: { k: 'mustBlock' }, dur: 'untilEOT' });
    sound(a);
    const b = one('Whenever ~ attacks, choose up to one target creature defending player controls. It blocks ~ this combat if able.');
    expect(steps(b)).toMatchObject([{ op: 'combatRule', what: { t: 'target', i: 0, req: { min: 0, max: 1 } }, rule: { k: 'mustBlock', whom: { t: 'self' } }, dur: 'untilEOT', thisCombat: true }]);
    sound(b);
    const c = one('If you control a creature with power 5 or greater, all opposing creatures must block this turn if able.', true);
    expect(steps(c)).toMatchObject([{ op: 'if', then: { steps: [{ op: 'combatRule', what: { t: 'each', filter: { types: ['creature'], controller: 'opponent' } }, rule: { k: 'mustBlock' } }] } }]);
    sound(c, true);
    const d = one('All creatures able to block target creature this turn do so.', true);
    expect(steps(d)).toMatchObject([{ op: 'combatRule', rule: { k: 'lure' }, dur: 'untilEOT' }]);
    sound(d, true);
    // "blocks if able" with no time is not a rule for the turn.
    expect(one('Target creature blocks if able.', true).conf).not.toBe('understood');
  });

  it('a cost to attack or block for the turn is a combat cost, never a payment as the effect resolves (CR 508.1g)', () => {
    const a = one("{T}: Up to two target creatures opponents control can't attack or block this turn unless their controller pays {2} for each of those creatures.");
    expect(steps(a)).toMatchObject([{ op: 'combatRule', what: { t: 'target', i: 0, req: { min: 0, max: 2 } }, rule: { k: 'attackCost', cost: two, alsoBlock: true }, dur: 'untilEOT' }]);
    sound(a);
    const b = one("At the beginning of each combat, choose up to two target creatures. Until end of turn, those creatures can't attack or block unless their controller pays {2} for each of them.");
    expect(steps(b)).toMatchObject([{ op: 'combatRule', what: { t: 'target', i: 0 }, rule: { k: 'attackCost', cost: two, alsoBlock: true }, dur: 'untilEOT' }]);
    sound(b);
    const c = one("Target creature can't attack this turn unless its controller pays {2}.", true);
    expect(steps(c)).toMatchObject([{ op: 'combatRule', rule: { k: 'attackCost', cost: two }, dur: 'untilEOT' }]);
    sound(c, true);
    // Several creatures and no "for each": the cost could be for all of them together.
    expect(one("Up to two target creatures can't block this turn unless their controller pays {2}.", true).conf).not.toBe('understood');
  });

  it('"Target unblocked attacking creature becomes blocked" (CR 509.1h)', () => {
    const a = one('{T}: Target unblocked attacking creature becomes blocked.');
    expect(steps(a)).toMatchObject([{ op: 'becomeBlocked', what: { t: 'target', i: 0, req: { filter: { types: ['creature'], attacking: true, blocked: false }, text: 'target unblocked attacking creature' } } }]);
    sound(a);
  });
});

describe('"This damage can\'t be prevented" (CR 615.12)', () => {
  it('marks the damage of the sentence before', () => {
    const a = one("~ deals 3 damage to target creature or planeswalker an opponent controls. This damage can't be prevented.", true);
    expect(steps(a)).toMatchObject([{ op: 'damage', n: 3, unpreventable: true }]);
    sound(a, true);
    const b = one("If you control a Mountain, ~ deals 2 damage to any target. This damage can't be prevented.", true);
    expect(steps(b)).toMatchObject([{ op: 'if', then: { steps: [{ op: 'damage', unpreventable: true }] } }]);
  });

  it('is not read when it is unclear which damage is meant, or when no damage came before', () => {
    const a = one("~ deals 2 damage to each creature and each opponent. This damage can't be prevented.", true);
    expect(a.conf).toBe('none');
    expect(steps(a).filter((s) => s.op === 'damage' && s.unpreventable)).toStrictEqual([]);
    expect(one("Draw a card. This damage can't be prevented.", true).conf).toBe('none');
  });
});
