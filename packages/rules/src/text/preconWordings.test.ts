// Wordings of the preconstructed decks that are parts of many lines: commanders and owners in a
// description (CR 903.3, 108.3), facts of the turn (CR 603.4), other costs with their condition
// first (CR 118.9), whole graveyards, and abilities that trigger again (CR 603.2d). Invented cards
// only. What is not read whole stays unread.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects.js';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { withoutSpans } from './testing.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const abs = compileText(text, { isSpell });
  expect(abs, text).toHaveLength(1);
  return abs[0] as AbilityIR;
};
/** Understood, carried out by the engine, and explained in words that read back to the same thing. */
const sound = (text: string, isSpell = false): AbilityIR => {
  const a = one(text, isSpell);
  expect([a.conf, isAutomatic(a)], text).toStrictEqual(['understood', true]);
  expect(withoutSpans(compileText(explainAbility(a), { isSpell })), explainAbility(a)).toStrictEqual(withoutSpans([a]));
  return a;
};

describe('descriptions', () => {
  it.each([
    ['Commander creatures you control get +2/+2.', { types: ['creature'], controller: 'you', commander: true }],
    ['Noncommander creatures you control get +1/+1.', { types: ['creature'], controller: 'you', commander: false }],
    ['Creatures you own get +1/+1.', { types: ['creature'], owner: 'you' }],
    ["Creatures you control that aren't enchanted get +1/+1.", { types: ['creature'], controller: 'you', not: { attached: 'enchanted' } }],
  ])('%s', (text, filter) => {
    expect(sound(text)).toMatchObject({ kind: 'static', mods: [{ affected: { filter } }] });
  });
  it('"target commander" is one on the battlefield; "permanent you own" is by its owner', () => {
    expect(sound('{T}: Tap target commander.')).toMatchObject({ effect: { steps: [{ what: { req: { filter: { commander: true, zone: 'battlefield' } } } }] } });
    expect(sound('{T}: Untap target permanent you own.')).toMatchObject({ effect: { steps: [{ what: { req: { filter: { owner: 'you', zone: 'battlefield' } } } }] } });
  });
  it('a card you own somewhere else is not a permanent you own', () => {
    expect(one('{T}: Tap target creature card you own.').conf).toBe('none');
  });
});

describe('facts of this turn', () => {
  it.each([
    ['At the beginning of your end step, if a card left your graveyard this turn, draw a card.', { c: 'happened', what: 'cardLeftGraveyard', who: 'you' }],
    ['At the beginning of your end step, if you put a counter on a creature this turn, draw a card.', { c: 'happened', what: 'counterOnCreature', who: 'you' }],
  ])('%s', (text, ifCond) => { expect(sound(text)).toMatchObject({ kind: 'triggered', ifCond }); });
  it('the opponents you attacked, as an amount', () => {
    expect(sound('Whenever ~ attacks, you gain X life, where X is the number of opponents you attacked this turn.')).toMatchObject({ effect: { steps: [{ n: { happened: 'playersAttacked', who: 'you' } }] } });
  });
  it('a creature card that left your graveyard is one; a counter removed is not kept', () => {
    expect(one('At the beginning of your end step, if a creature card left your graveyard this turn, draw a card.').conf).toBe('understood');
    expect(one('At the beginning of your end step, if a counter was removed from ~ this turn, draw a card.').conf).toBe('none');
  });
});

describe('another cost, and flash on a condition', () => {
  it.each([
    ["If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost.", { cost: { parts: [{ k: 'life', n: 4 }] }, cond: { c: 'controls', filter: { subtypes: ['Swamp'] } } }],
    ['If you control a commander, you may cast this spell without paying its mana cost.', { cost: { parts: [] }, cond: { c: 'controls', filter: { commander: true } } }],
  ])('%s', (text, r) => { expect(sound(text)).toMatchObject({ kind: 'static', mods: [{ rule: { k: 'altCost', ...r } }] }); });
  it('a condition or a cost not understood is not guessed', () => {
    expect(one("If the moon is full, you may pay 4 life rather than pay this spell's mana cost.").kind).toBe('unread');
    expect(one("If you control a Swamp, you may sing a song rather than pay this spell's mana cost.").kind).toBe('unread');
  });
  it('"as long as ..., you may cast spells as though they had flash"', () => {
    expect(sound('As long as ~ is tapped, you may cast spells as though they had flash.')).toMatchObject({ mods: [{ rule: { k: 'flashFor' } }], cond: { c: 'is' } });
    expect(sound('As long as an opponent has cast a spell this turn, you may cast spells as though they had flash.')).toMatchObject({ cond: { c: 'happened', what: 'spell', who: 'opponent' } });
  });
  it('mana for one kind of spell and the abilities of its sources', () => {
    expect(sound('{T}: Add one mana of any color. Spend this mana only to cast an Elf spell or to activate an ability of an Elf source.')).toMatchObject({ effect: { steps: [{ restriction: { k: 'spellsOrAbilities', filter: { subtypes: ['Elf'] } } }] } });
    expect(one('{T}: Add one mana of any color. Spend this mana only to cast an Elf spell or to activate an ability of a Goblin source.')).toMatchObject({ conf: 'understood', effect: { steps: [{ restriction: { k: 'oneOf', of: [{ k: 'spells', filter: { subtypes: ['Elf'] } }, { k: 'abilities', filter: { subtypes: ['Goblin'] } }] } }] } });
  });
});

describe('instructions', () => {
  it('whole graveyards', () => {
    expect(sound('Exile all graveyards.', true)).toMatchObject({ effect: { steps: [{ op: 'exile', what: { t: 'each', filter: { zone: 'graveyard' } } }] } });
    expect(sound("Exile each opponent's graveyard.", true)).toMatchObject({ effect: { steps: [{ what: { filter: { controller: 'opponent', zone: 'graveyard' } } }] } });
  });
  it('"its controller investigates"', () => {
    expect(one('Destroy target creature. Its controller investigates.', true)).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'destroy' }, { op: 'token', under: 'controllerOfIt', spec: { predefined: 'Clue' } }] } });
  });
});

describe('abilities that trigger an additional time (CR 603.2d)', () => {
  it.each([
    ['a land', 'entering', { ev: 'enters', what: { types: ['land'] } }],
    ['an artifact or creature', 'entering', { ev: 'enters', what: { types: ['artifact', 'creature'] } }],
    ['a creature you control', 'attacking', { ev: 'attacks', what: { types: ['creature'], controller: 'you' } }],
    ['a creature', 'dying', { ev: 'dies', what: { types: ['creature'] } }],
  ])('%s %s', (what, verb, cause) => {
    expect(sound('If ' + what + ' ' + verb + ' causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.')).toMatchObject({ kind: 'replacement', rep: { event: 'triggerFires', match: { cause } } });
  });
  it('another cause is not read', () => {
    expect(one('If a creature blocking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.').kind).toBe('unread');
  });
});
