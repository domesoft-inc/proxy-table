// "Permanent card" is a card that is no instant and no sorcery (CR 110.4a), wherever it is; and
// "non-Human" says what a thing is not, at the start of a sentence too.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, isSpell = true) => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0]!;
};
const NOT_SPELLS = { not: { types: ['instant', 'sorcery'] } };

describe('"permanent card"', () => {
  it('in a graveyard: a target that is no instant and no sorcery', () => {
    const a = one('Return target permanent card from your graveyard to your hand.');
    expect(a).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'returnToHand', what: { t: 'target', req: { filter: { ...NOT_SPELLS, zone: 'graveyard' } } } }] } });
    expect(JSON.stringify(a)).not.toContain('"zone":"battlefield"');
  });

  it('with a subtype, a supertype, or "nonland" before it', () => {
    expect(one('Return target Dragon permanent card from your graveyard to the battlefield.')).toMatchObject({ effect: { steps: [{ op: 'move', what: { req: { filter: { subtypes: ['Dragon'], ...NOT_SPELLS } } } }] } });
    expect(one('Return all legendary permanent cards from your graveyard to the battlefield.')).toMatchObject({ effect: { steps: [{ op: 'move', what: { t: 'each', filter: { supertypes: ['legendary'], ...NOT_SPELLS, zone: 'graveyard' } } }] } });
    expect(one('Return target nonland permanent card from your graveyard to your hand.')).toMatchObject({ effect: { steps: [{ what: { req: { filter: { not: { types: ['land', 'instant', 'sorcery'] } } } } }] } });
  });

  it('from your hand', () => {
    const a = one('You may put a permanent card from your hand onto the battlefield.');
    expect(JSON.stringify(a)).toContain('"filter":{"not":{"types":["instant","sorcery"]},"zone":"hand"}');
  });

  it('the explanation says "permanent card"', () => {
    expect(explainAbility(one('Return all legendary permanent cards from your graveyard to the battlefield.'))).toBe('Return each legendary permanent card in your graveyard to the battlefield.');
    expect(explainAbility(one('You may put a permanent card from your hand onto the battlefield.'))).toContain('a permanent card from your hand');
  });

  it('"permanent spell" is a spell that is no instant and no sorcery (CR 110.4b), and is explained so', () => {
    const a = one('Permanent spells you cast cost {1} less to cast.', false);
    expect(a).toMatchObject({ kind: 'static', conf: 'understood', mods: [{ rule: { k: 'costChange', spells: NOT_SPELLS } }] });
    expect(explainAbility(a)).toBe('Noninstant nonsorcery spells you cast cost {1} less to cast.');
    expect(one('Whenever you cast a permanent spell, draw a card.', false)).toMatchObject({ kind: 'triggered', when: { ev: 'cast', filter: NOT_SPELLS } });
    expect(JSON.stringify(one('Whenever you cast a spell, draw a card.', false))).not.toContain('"not"');
  });

  it('"permanent" said of one alternative only is not read: one filter cannot keep it to that one', () => {
    for (const text of ['Counter target Goblin permanent spell or Arcane spell.', 'Counter target Arcane spell or Goblin permanent spell.', 'Counter target creature permanent spell or instant spell.']) {
      expect(one(text).kind, text).toBe('unread');
    }
    // Said once after both, it is said of both.
    expect(one('Counter target Goblin or Arcane permanent spell.')).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'counter', what: { req: { filter: { subtypes: ['Goblin', 'Arcane'], ...NOT_SPELLS, zone: 'stack' } } } }] } });
    expect(one('Counter target Goblin spell or Arcane spell.')).toMatchObject({ conf: 'understood' });
  });

  it('"permanent" alone is still a thing on the battlefield', () => {
    expect(one('Destroy target nonland permanent.')).toMatchObject({ effect: { steps: [{ what: { req: { filter: { not: { types: ['land'] }, zone: 'battlefield' } } } }] } });
  });
});

describe('"non-Human"', () => {
  it('is what the creatures are not, also as the first word of a sentence', () => {
    const a = one('Non-Human creatures you control get +1/+1.', false);
    expect(a).toMatchObject({ kind: 'static', mods: [{ affected: { filter: { types: ['creature'], not: { subtypes: ['Human'] }, controller: 'you' } } }] });
    expect(JSON.stringify(a)).not.toContain('"Non-Human"');
    expect(one('Destroy all non-Human creatures.')).toMatchObject({ effect: { steps: [{ what: { filter: { not: { subtypes: ['Human'] } } } }] } });
  });
});
