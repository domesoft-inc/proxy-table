// Wordings the engine carries out and the reader now hands it: "another target" (CR 115.3), an
// ability that works from the command zone (CR 113.6), and mana for spells or abilities "of the
// chosen type" (CR 106.6).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects/automatic.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, isSpell = false) => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0]!;
};
const targets = (text: string, isSpell = true): unknown[] => [...JSON.stringify(one(text, isSpell)).matchAll(/"req":(\{.*?"text":"[^"]*"(?:,"apart":true)?\})/g)].map((m) => JSON.parse(m[1] as string));

describe('"another target" after an earlier target (CR 115.3)', () => {
  it('is a requirement apart from the ones before it, not "other than this card"', () => {
    const [a, b] = targets('Target creature you control fights another target creature.');
    expect(a).not.toHaveProperty('apart');
    expect(b).toMatchObject({ apart: true, filter: { types: ['creature'] }, text: 'another target creature' });
    expect((b as { filter: object }).filter).not.toHaveProperty('other');
    expect(isAutomatic(one('Target creature you control fights another target creature.', true))).toBe(true);
  });

  it('also across two sentences, and for "up to one other target"', () => {
    expect(targets('Target creature gets +2/+2 until end of turn. Another target creature gets -2/-2 until end of turn.')[1]).toMatchObject({ apart: true });
    expect(targets('Tap target creature. Untap up to one other target creature.')[1]).toMatchObject({ apart: true, min: 0, max: 1 });
  });

  it('with no target before it, "another" is other than the card itself', () => {
    const [only] = targets('When ~ enters, destroy another target creature.', false);
    expect(only).toMatchObject({ filter: { other: true } });
    expect(only).not.toHaveProperty('apart');
  });

  it('the explanation reads back to the same', () => {
    const a = one('Target creature you control fights another target creature.', true);
    expect(explainAbility(a)).toBe('Target creature you control fights another target creature.');
  });
});

describe('an ability that works from the command zone (CR 113.6, 903)', () => {
  it('a static ability: zone command, also the battlefield, and no condition left to check', () => {
    const a = one('As long as ~ is in the command zone or on the battlefield, other Dragon spells you cast cost {1} less to cast.');
    expect(a).toMatchObject({ kind: 'static', conf: 'understood', zone: 'command', alsoIn: ['battlefield'], mods: [{ rule: { k: 'costChange', spells: { subtypes: ['Dragon'], other: true } } }] });
    expect(a).not.toHaveProperty('cond');
    expect(explainAbility(a)).toBe('As long as ~ is in the command zone or on the battlefield, other Dragon spells you cast cost {1} less to cast.');
  });

  it('under an ability word, and on a triggered ability', () => {
    expect(one('Eminence — As long as ~ is in the command zone or on the battlefield, creatures you control get +1/+0.')).toMatchObject({ kind: 'static', zone: 'command', alsoIn: ['battlefield'], conf: 'understood' });
    const t = one('Eminence — Whenever you cast a Dragon spell, if ~ is in the command zone or on the battlefield, you gain 1 life.');
    expect(t).toMatchObject({ kind: 'triggered', conf: 'understood', zone: 'command', alsoIn: ['battlefield'], when: { ev: 'cast' }, effect: { steps: [{ op: 'gainLife', n: 1 }] } });
    expect(t).not.toHaveProperty('ifCond');
    expect(compileText(explainAbility(t)).map((x) => ({ ...x, span: null }))).toStrictEqual([{ ...t, span: null }]);
  });

  it('without the words the ability works on the battlefield only; with more words than these it is not read', () => {
    expect(one('Other Dragon spells you cast cost {1} less to cast.')).not.toHaveProperty('zone');
    expect(one('As long as ~ is in the command zone or in your hand, other Dragon spells you cast cost {1} less to cast.').conf).toBe('none');
    const more = one('Whenever you cast a Dragon spell, if ~ is in the command zone or on the battlefield and the moon is full, you gain 1 life.');
    expect([more.conf, isAutomatic(more)]).toStrictEqual(['none', false]);
    expect(more).not.toHaveProperty('zone');
  });
});

describe('mana for a spell or an ability "of the chosen type" (CR 106.6)', () => {
  const WORDS = 'Spend this mana only to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type.';
  it('one description for the spells and for the sources of the abilities', () => {
    const a = one('{T}: Add one mana of any color. ' + WORDS);
    expect(a).toMatchObject({ kind: 'activated', mana: true, effect: { steps: [{ op: 'addMana', choices: 'anyColor', restriction: { k: 'spellsOrAbilities', filter: { types: ['creature'], chosenType: true } } }] } });
    expect(JSON.stringify(a)).not.toContain('anyAbility');
    expect(JSON.stringify(a)).not.toContain('"manual"');
  });

  it('two different descriptions are two purposes; with no type chosen on the card the line still stays with the players', () => {
    const a = one('{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type or activate an ability of an artifact source of the chosen type.');
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['partial', false]);
  });
});
