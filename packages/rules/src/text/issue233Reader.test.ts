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

describe('mana spent on a spell, and on the source (CR 601.2h)', () => {
  const gain = (to: string) => `Whenever you cast a spell, you gain 1 life for each {R} spent to cast ${to}.`;
  it('"spent to cast ~" in an ability about another spell is not that spell', () => {
    expect(conf(gain('Test Words'), 'Enchantment')).not.toBe('understood');
    expect(conf(gain('this enchantment'), 'Enchantment')).not.toBe('understood');
    expect(conf('Whenever you cast a spell, if {R} was spent to cast Test Words, draw a card.', 'Enchantment')).not.toBe('understood');
  });
  it('"it" and "that spell" are, and the card itself as it is cast', () => {
    for (const to of ['it', 'that spell']) expect(JSON.stringify(steps(gain(to), 'Enchantment')), to).toContain('"of":"spell"');
    for (const to of ['it', 'this spell', 'Test Words']) expect(JSON.stringify(steps(`When you cast this spell, you gain 1 life for each {R} spent to cast ${to}.`, 'Creature — Ox')), to).toContain('"of":"spell"');
    expect(JSON.stringify(steps('When Test Words enters, you gain 1 life for each {R} spent to cast Test Words.', 'Creature — Ox'))).toContain('"of":"source"');
  });
});

describe('the kind of counter that was put this way', () => {
  const tap = (put: string, asked: string) => conf(`Put a ${put} counter on target creature. Tap each creature that had a ${asked} counter put on it this way.`);
  it('only the kind that was put', () => {
    expect(tap('+1/+1', '+1/+1')).toBe('understood');
    expect(tap('charge', 'charge')).toBe('understood');
    expect(tap('charge', '+1/+1')).not.toBe('understood');
  });
  it('and it is said so', () => { again('Put a +1/+1 counter on each creature you control. Tap each creature that had a +1/+1 counter put on it this way.'); });
});

describe('"if you haven\'t added mana with this ability this turn"', () => {
  const words = "if you haven't added mana with this ability this turn";
  it('only of the ability the engine keeps count of', () => {
    expect(conf(`Whenever you tap a creature for mana, ${words}, add {G}.`, 'Enchantment')).toBe('understood');
    expect(conf(`{T}: Add {G}. Activate only ${words}.`, 'Creature — Ox')).not.toBe('understood');
    expect(conf(`{2}: Draw a card. Activate only ${words}.`, 'Creature — Ox')).not.toBe('understood');
    expect(conf(`At the beginning of your upkeep, you gain 1 life ${words}.`, 'Enchantment')).not.toBe('understood');
    expect(conf(`As long as ${words.slice(3)}, Test Words gets +1/+1.`, 'Creature — Ox')).not.toBe('understood');
  });
});

describe('the X of an ability that is handed out is its own (CR 107.3)', () => {
  it('whatever the card costs', () => {
    const words = 'When Test Words enters, Test Words gains "{X}: Target creature can\'t block this turn unless its controller pays {X}."';
    for (const cost of ['{2}{G}', '{X}{G}']) expect(conf(words, 'Creature — Ox', cost), cost).toBe('understood');
  });
  it('an X of the ability itself still needs one', () => {
    const words = "When Test Words enters, target creature can't block this turn unless its controller pays {X}.";
    expect(conf(words, 'Creature — Ox', '{2}{G}')).not.toBe('understood');
    expect(conf(words, 'Creature — Ox', '{X}{G}')).toBe('understood');
  });
});

describe('a creature type of your choice but one (CR 205.3m)', () => {
  it('said by the engine and read again', () => {
    again('Choose a creature type other than Wall. Target creature becomes that type until end of turn.');
    again('Target creature becomes the creature type of your choice other than Wall until end of turn.');
    expect(JSON.stringify(steps('Target creature becomes the creature type of your choice until end of turn.'))).not.toContain('"other"');
    expect(conf('Target creature becomes the creature type of your choice other than blue until end of turn.')).not.toBe('understood');
  });
});

describe('rows of a roll with something added (CR 706.2, 706.3)', () => {
  const table = (...rows: string[]) => conf(['Roll a d20 and add the number of cards in your hand.', ...rows].join('\n'));
  it('a row without an end overlaps every row above its start', () => {
    expect(table('1+ | Draw a card.', '21+ | You gain 2 life.')).not.toBe('understood');
    expect(table('21+ | You gain 2 life.', '1+ | Draw a card.')).not.toBe('understood');
    expect(table('1—20 | Draw a card.', '21+ | You gain 2 life.')).toBe('understood');
    expect(table('1—14 | Draw a card.', '15+ | You gain 2 life.')).toBe('understood');
  });
});

describe('said as the card says it, and read again', () => {
  it.each([
    ['Each player mills three cards. You gain 1 life for each creature card put into your graveyard this way.'],
    ['Each player draws two cards. You gain 1 life for each card you drew this way.'],
    ['Choose two target creatures. Destroy one of them at random and put two +1/+1 counters on the other.'],
  ])('%s', (text) => {
    const a = one(text);
    expect(a.conf).toBe('understood');
    expect(explainAbility(a)).toMatch(/into your graveyard this way|you drew this way|on the other/);
  });
  it('"into their graveyard" of each of several is left by hand', () => {
    expect(conf('Each player mills three cards. Each player loses 1 life for each creature card put into their graveyard this way.')).not.toBe('understood');
    expect(conf('Target player mills three cards, then loses 1 life for each creature card put into their graveyard this way.')).toBe('understood');
  });
  it('"players you attacked this combat" is not "players being attacked"', () => {
    const a = one('When Test Words attacks, you gain life equal to the number of players you attacked this combat.', 'Creature — Ox');
    expect(explainAbility(a)).toContain('you attacked this combat');
  });
});
