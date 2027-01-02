// Filters and amounts that speak of another object (grammar/filterMore.ts, grammar/others.ts,
// settleMore.ts): what is read, what it is read as, and what is left to the players because the
// engine could not judge it where it stands.
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { isAutomatic } from '../effects/automatic.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { withoutSpans } from './testing.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const irs = compileText(text, { isSpell });
  expect(irs, text).toHaveLength(1);
  return irs[0] as AbilityIR;
};
const manual = (ir: AbilityIR): string[] => [...JSON.stringify(ir).matchAll(/"op":"manual","text":"([^"]*)"/g)].map((m) => m[1] as string);

describe('read, and read back from their own explanation', () => {
  it.each<[string, boolean]>([
    ['Creatures you control that are equipped have double strike.', false],
    ['Whenever a creature with a bounty counter on it dies, draw a card.', false],
    ['Whenever a creature you control with a +1/+1 counter on it or haste deals combat damage to a player, you gain 2 life.', false],
    ['Whenever you cast a multicolored spell, you gain 1 life.', false],
    ['Whenever you cast a spell with 3 or more colors, you gain 1 life.', false],
    ['Whenever ~ becomes blocked, destroy each creature blocking or blocked by ~.', false],
    ["{1}: Destroy each creature with power greater than ~'s power.", false],
    ["Creatures that are equipped can't block.", false],
    ['Destroy each creature with no counters on it.', true],
    ['Destroy each creature with 2 or more +1/+1 counters on it.', true],
    ['Exile target damaged creature.', true],
    ['Whenever ~ deals combat damage to a player, ~ deals that much damage to each other opponent.', false],
    ['Whenever you attack, create a Food token for each player being attacked.', false],
  ])('%s', (text, isSpell) => {
    const ir = one(text, isSpell);
    expect(ir.conf, ir.why).toBe('understood');
    expect(isAutomatic(ir), text).toBe(true);
    const english = explainAbility(ir);
    expect(withoutSpans(compileText(english, { isSpell })), english).toStrictEqual(withoutSpans([ir]));
  });
});

describe('what "it" and "the difference" are is settled from the ability around them', () => {
  it('"with greater power than its own" on the source\'s own block is the source', () => {
    const ir = one('Whenever ~ blocks a creature with greater power than its own, ~ gets +2/+2 until end of turn.');
    expect(ir.kind === 'triggered' && ir.when.opposing?.powerVs).toStrictEqual({ cmp: '>', of: { t: 'self' } });
  });

  it('on another creature\'s block nobody says whose: unread', () => {
    expect(one('Whenever a creature you control blocks a creature with greater power than its own, draw a card.').kind).toBe('unread');
  });

  it('"toughness less than his power" is the source\'s power; "its power" is the blocker\'s own (CR 208)', () => {
    const his = one('Whenever ~ becomes blocked by a creature with toughness less than his power, draw a card.');
    expect(his.kind === 'triggered' && his.when.opposing?.powerVs).toStrictEqual({ cmp: '<', of: { t: 'self' }, stat: 'toughness', ofStat: 'power' });
    const its = one('Whenever ~ becomes blocked by a creature with toughness less than its power, draw a card.');
    expect(its.kind === 'triggered' && its.when.opposing).toStrictEqual({ types: ['creature'], trait: { own: { stat: 'toughness', cmp: '<', than: 'power' } } });
    expect(manual(one('Destroy target creature with power greater than its toughness.', true))).toHaveLength(0);
  });

  it('"the difference" is the greater number less the smaller; without a comparison before it, by hand', () => {
    const ir = one('Whenever ~ becomes blocked by a creature with toughness less than his power, put a number of +1/+1 counters on him equal to the difference.');
    expect(ir.kind === 'triggered' && ir.effect.steps[0]).toMatchObject({ op: 'counters', n: { minus: [{ stat: 'power', of: { t: 'self' } }, { stat: 'toughness', of: { t: 'it' } }] } });
    expect(isAutomatic(one('Whenever ~ attacks, put a number of +1/+1 counters on ~ equal to the difference.'))).toBe(false);
  });

  it('"the sacrificed creature" needs the one sacrifice it speaks of', () => {
    expect(isAutomatic(one("Sacrifice a creature: Draw cards equal to the sacrificed creature's power."))).toBe(true);
    expect(isAutomatic(one("You may sacrifice a creature. If you do, draw cards equal to the sacrificed creature's power.", true))).toBe(true);
    expect(isAutomatic(one("{T}: Draw cards equal to the sacrificed creature's power."))).toBe(false);
    expect(isAutomatic(one("Sacrifice two creatures: Draw cards equal to the sacrificed creature's power."))).toBe(false);
  });
});

describe('left to the players where the engine could not judge them', () => {
  it.each([
    // A size is judged from copiable values, with nothing to compare with (statics.ts); that such creatures can't block is known (goadedStaticPlay.test.ts).
    "Creatures with power greater than ~'s power get -1/-1.",
    // (Of ~ itself it is known: endOfCombat.test.ts.)
    'Creatures blocking or blocked by equipped creature have first strike.',
    // A replacement's description is judged by a matcher that does not know these fields.
    'Damaged creatures enter tapped.',
  ])('%s is unread', (text) => {
    expect(compileText(text).every((ir) => !isAutomatic(ir)), text).toBe(true);
  });

  it('"each other opponent" without an event that names a player', () => {
    expect(manual(one('~ deals 2 damage to each other opponent.', true))).toStrictEqual(['~ deals 2 damage to each other opponent.']);
    expect(manual(one('When ~ enters, each other opponent loses 1 life.'))).toHaveLength(1);
  });

  it('"one of them" of what an event was about is chosen, and nothing where there is no such event', () => {
    expect(isAutomatic(one('Whenever one or more creatures you control die, return one of them to your hand.'))).toBe(true);
    expect(manual(one('Whenever a creature you control dies, return one of them to your hand.'))).toHaveLength(1);
  });

  it('what another creature was in combat with, once it has left the battlefield (CR 506.4); of the source the turn log knows', () => {
    expect(isAutomatic(one('When ~ dies, destroy all creatures blocking or blocked by it.'))).toBe(true);
    expect(manual(one('Whenever another creature dies, destroy all creatures blocking or blocked by it.'))).toHaveLength(1);
  });

  it('what only a permanent has, asked of a card in a graveyard: the words put a counter on it, they do not look for one', () => {
    expect(manual(one('Exile target creature card from a graveyard with a memory counter on it.', true))).toHaveLength(1);
  });

  it('an amount about "that creature" for each of several creatures is not one amount', () => {
    // (Counters by each one's own number are read as such: StepIR counters own.)
    expect(one("At the beginning of your upkeep, put a number of +1/+1 counters on each other creature you control equal to that creature's toughness.")).toMatchObject({ effect: { steps: [{ op: 'counters', n: 0, own: 'toughness' }] } });
    expect(manual(one('Whenever ~ attacks, creatures you control gain trample and get +X/+X until end of turn, where X is its power.'))).toHaveLength(1);
    expect(isAutomatic(one('Whenever ~ attacks, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.'))).toBe(true);
  });

  it('protection from a quality the rules module could not judge', () => {
    expect(one('Protection from creatures that are enchanted').kind).toBe('unread');
    expect(one('Protection from multicolored things').kind).toBe('unread');
    expect(isAutomatic(one('Protection from multicolored'))).toBe(true);
    expect(isAutomatic(one('Protection from creatures with +1/+1 counters on them'))).toBe(true);
  });

  it('a list of trigger events: what the source was in combat with is known as it left, not of an exile', () => {
    expect(compileText('Whenever ~ attacks or dies, destroy all creatures blocking or blocked by it.').map(isAutomatic)).toStrictEqual([true, true]);
    expect(compileText('Whenever ~ dies or is put into exile, destroy all creatures blocking or blocked by it.').some(isAutomatic)).toBe(false);
  });

  it('a static amount the engine could not work out from copiable values', () => {
    expect(compileText('Enchanted creature gets +X/+X, where X is the greatest power among creatures you control.').every((ir) => !isAutomatic(ir))).toBe(true);
    expect(isAutomatic(one('Enchanted creature gets +X/+X, where X is the greatest power among creature cards in your graveyard.'))).toBe(true);
  });
});
