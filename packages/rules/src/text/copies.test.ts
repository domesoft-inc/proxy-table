// Readings of copies, storm and cascade (grammar/copies.ts; CR 707.9, 707.10, 702.40, 702.85): what
// is read, what stays with the players because some of its words were not, and that the reader's
// own words (explain.ts) read back to the same thing.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects.js';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0] as AbilityIR;
};
const bare = (a: AbilityIR): string => JSON.stringify(a, (k, v: unknown) => (k === 'span' || k === 'text' || k === 'texts' ? undefined : v));
const steps = (a: AbilityIR): unknown[] => (a.kind === 'spell' || a.kind === 'triggered' || a.kind === 'activated' ? a.effect.steps : []);

describe('copying a spell (CR 707.10)', () => {
  it('"Copy target instant or sorcery spell. You may choose new targets for the copy."', () => {
    const a = one('Copy target instant or sorcery spell. You may choose new targets for the copy.', true);
    expect(steps(a)).toMatchObject([{ op: 'copySpell', what: { t: 'target', i: 0, req: { filter: { zone: 'stack', types: ['instant', 'sorcery'] } } }, newTargets: true }]);
    expect(steps(a)).toHaveLength(1);
    expect(isAutomatic(a)).toBe(true);
  });

  it('without the sentence about targets the copy keeps them', () => {
    const [s] = steps(one('Whenever you cast an instant spell, copy that spell.'));
    expect(s).toStrictEqual({ op: 'copySpell', what: { t: 'it' } });
  });

  it.each([
    ['Whenever you cast an instant or sorcery spell, copy that spell. You may choose new targets for the copy.', { op: 'copySpell', what: { t: 'it' }, newTargets: true }],
    ['Whenever you cast an instant or sorcery spell, copy it twice. You may choose new targets for the copies.', { op: 'copySpell', what: { t: 'it' }, n: 2, newTargets: true }],
    ['When you cast this spell, copy it for each spell cast before it this turn. You may choose new targets for the copies.', { op: 'copySpell', what: { t: 'it' }, n: { bound: 'castBefore' }, newTargets: true }],
  ])('%s', (text, step) => {
    const a = one(text);
    expect(steps(a)).toStrictEqual([step]);
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('"you may copy it" and "you may pay {1}. If you do, copy that spell": the sentence about targets belongs to the copy inside', () => {
    expect(steps(one('Whenever you cast an instant or sorcery spell, you may copy it. You may choose new targets for the copy.')))
      .toMatchObject([{ op: 'may', body: { steps: [{ op: 'copySpell', newTargets: true }] } }]);
    const paid = one('Whenever you cast an instant or sorcery spell, you may pay {1}. If you do, copy that spell. You may choose new targets for the copy.');
    expect(steps(paid)).toMatchObject([{ op: 'pay', then: { steps: [{ op: 'copySpell', what: { t: 'it' }, newTargets: true }] } }]);
    expect(steps(paid)).toHaveLength(1);
  });

  it('a copy another player may make: theirs to decide, to control and to aim', () => {
    const a = one('~ deals 2 damage to target player. Then that player may pay {2}. If the player does, they may copy this spell and may choose a new target for that copy. Otherwise, ~ deals 2 damage to that player.', true);
    expect(steps(a)).toMatchObject([
      { op: 'damage' },
      { op: 'pay', who: 'thatPlayer', then: { steps: [{ op: 'copySpell', what: { t: 'self' }, by: 'thatPlayer', optional: true, newTargets: true }] }, otherwise: { steps: [{ op: 'damage', n: 2 }] } },
    ]);
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it.each([
    // The sentence about targets with nothing copied before it is not an instruction of its own.
    ['Draw a card. You may choose new targets for the copy.', true],
    // An exception on a copied spell, a copy of an ability, a copy with a named target: not read.
    ["Copy target creature spell you control, except it isn't legendary.", true],
    ['Whenever you cast an instant spell, copy it for each creature you control.', false],
    ['Copy target instant spell for each spell cast before it this turn.', true],
    ['Whenever an opponent casts a spell, copy that spell. The copy targets that player.', false],
  ])('stays with the players: %s', (text, isSpell) => {
    const got = compileText(text, { isSpell });
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((a) => a.conf === 'understood' && isAutomatic(a)), JSON.stringify(got.map((a) => a.conf))).toBe(false);
  });
});

describe('storm and cascade (CR 702.40, 702.85)', () => {
  it('"Storm" and "Cascade" are keywords the engine carries out, with or without their reminder text', () => {
    for (const text of ['Storm', 'Storm (When you cast this spell, copy it for each spell cast before it this turn.)', 'Cascade', 'Cascade (When you cast this spell, exile cards from the top of your library until you exile a nonland card that costs less.)']) {
      const a = one(text);
      expect([a.kind, a.conf, isAutomatic(a)], text).toStrictEqual(['keyword', 'understood', true]);
    }
  });

  it('"Legendary spells you cast have cascade": a trigger for each such spell', () => {
    const a = one('Legendary spells you cast have cascade.');
    expect(a).toMatchObject({ kind: 'triggered', when: { ev: 'cast', whose: 'your', filter: { supertypes: ['legendary'] } }, effect: { steps: [{ op: 'cascade', of: { t: 'it' } }] } });
    expect(one('Spells you cast have cascade.')).toMatchObject({ kind: 'triggered', when: { ev: 'cast', whose: 'your' } });
    expect(isAutomatic(a)).toBe(true);
  });

  it('"as you cast spells from your hand this turn, they gain cascade": for the turn', () => {
    const a = one('Whenever ~ attacks, as you cast spells from your hand this turn, they gain cascade.');
    expect(steps(a)).toStrictEqual([{ op: 'delayed', when: { ev: 'cast', whose: 'your', from: ['hand'], fromWhose: 'your' }, body: { steps: [{ op: 'cascade', of: { t: 'it' } }] }, dur: 'untilEOT' }]);
  });

  it.each([
    // Cascade is an ability of spells: permanents that "gain" it get nothing the rules give a meaning.
    'Legendary creatures you control gain cascade as long as ~ is on the battlefield.',
    "Spells your opponents cast have cascade.",
    'Spells you cast have cascade and storm.',
  ])('stays with the players: %s', (text) => {
    const got = compileText(text);
    expect(got.every((a) => a.conf === 'understood' && isAutomatic(a)), JSON.stringify(got)).toBe(false);
  });
});

describe('a token that is a copy, with exceptions (CR 707.9)', () => {
  const spec = (text: string, isSpell = true): unknown => {
    const [s] = steps(one(text, isSpell)) as { op: string; n: unknown; spec: { copyOf: unknown; except?: unknown } }[];
    expect(s?.op).toBe('token');
    return { n: s?.n, except: s?.spec.except };
  };

  it.each([
    ["Create a token that's a copy of target creature, except it isn't legendary.", { n: 1, except: { mods: [{ k: 'removeTypes', supertypes: ['legendary'], types: [], subtypes: [] }] } }],
    ['Create two tokens that are copies of target creature, except they are not legendary.', { n: 2, except: { mods: [{ k: 'removeTypes', supertypes: ['legendary'], types: [], subtypes: [] }] } }],
    ["Create a token that's a copy of target creature you control, except it's a 1/1.", { n: 1, except: { mods: [{ k: 'setPT', power: 1, toughness: 1 }] } }],
    ["Create a token copy of target creature, except it's a Spirit in addition to its other types.", { n: 1, except: { mods: [{ k: 'addTypes', supertypes: [], types: [], subtypes: ['Spirit'] }] } }],
    ["Create a token that's a copy of target creature, except it isn't legendary and it's an artifact in addition to its other types.", { n: 1, except: { mods: [{ k: 'removeTypes', supertypes: ['legendary'], types: [], subtypes: [] }, { k: 'addTypes', supertypes: [], types: ['artifact'], subtypes: [] }] } }],
    ["Create a token that's a copy of target creature.", { n: 1, except: undefined }],
  ])('%s', (text, want) => {
    expect(spec(text)).toStrictEqual(want);
    expect(isAutomatic(one(text, true))).toBe(true);
  });

  it('"except it has haste"', () => {
    const a = one("Create a token that's a copy of target creature, except it has haste.", true);
    expect(steps(a)).toMatchObject([{ op: 'token', spec: { except: { mods: [{ k: 'addAbilities', abilities: [{ kind: 'keyword', kw: 'haste' }] }] } } }]);
  });

  it.each([
    // What the token is after "loses all creature types" is not said (is it still a creature?).
    'Create a token copy of target creature except it is a food artifact and loses all creature types.',
    "Create a token that's a copy of target creature, except it's a 1/1 and it dances.",
    "Create a token that's a copy of target creature, except its name is Test Double.",
    "Create a token that's a copy of target creature, except it's an X/X.",
  ])('an exception that is not read leaves the whole instruction to the players: %s', (text) => {
    const a = one(text, true);
    expect(a.conf).not.toBe('understood');
    expect(JSON.stringify(a)).not.toContain('"copyOf"');
  });
});

describe("the reader's own words read back to the same thing", () => {
  it.each([
    ['Copy target instant or sorcery spell. You may choose new targets for the copy.', true],
    ['Whenever you cast an instant or sorcery spell, copy that spell.', false],
    ['Whenever you cast an instant or sorcery spell, copy that spell twice. You may choose new targets for the copy.', false],
    ["Create a token that's a copy of target creature, except it isn't legendary.", true],
    ["Create a token that's a copy of target creature you control, except it's a 1/1.", true],
    ["Create a token that's a copy of target creature, except it's a Spirit in addition to its other types.", true],
    ["Create a token that's a copy of target creature, except it has haste and it's an artifact in addition to its other types.", true],
    ['Create three tokens that are copies of target creature, except they are not legendary.', true],
  ])('%s', (text, isSpell) => {
    const a = one(text, isSpell);
    expect(a.conf).toBe('understood');
    const again = one(explainAbility(a), isSpell);
    expect(bare(again)).toBe(bare(a));
  });
});
