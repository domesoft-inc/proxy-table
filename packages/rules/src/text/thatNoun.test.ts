// "That creature", "that land": bound by what the words can mean, not by what was touched last
// (CR 608.2c; settleThat.ts).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects/automatic.js';
import type { AbilityIR, StepIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { settleThat } from './settleThat.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0]!;
};
const steps = (a: AbilityIR): StepIR[] => (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? a.effect.steps : []);

describe('"that <noun>" after an instruction about something the noun does not fit', () => {
  const DRAIN = "Target creature you control gets +1/+1 until end of turn. Destroy target artifact. You gain life equal to that creature's power.";

  it('is the earlier target the noun fits', () => {
    const a = one(DRAIN, true);
    expect(a.conf).toBe('understood');
    expect(steps(a)[2]).toMatchObject({ op: 'gainLife', n: { stat: 'power', of: { t: 'target', i: 0 } } });
  });

  it('the explanation names it by its noun, and reads back to the same ability', () => {
    const a = one(DRAIN, true);
    expect(explainAbility(a)).toContain("that creature's power");
    expect(compileText(explainAbility(a), { isSpell: true }).map((x) => ({ ...x, span: null }))).toStrictEqual([{ ...a, span: null }]);
  });

  it('is the object of the trigger event when that is what the noun fits', () => {
    const a = one('Whenever a land you control enters, ~ deals 1 damage to any target. If that land is a Swamp, ~ deals 2 damage instead.');
    expect(a.conf).toBe('understood');
    expect(steps(a)[0]).toMatchObject({ op: 'if', cond: { c: 'is', what: { t: 'it' }, filter: { subtypes: ['Swamp'] } } });
    const b = one('When a nonblack creature enters, sacrifice ~. If you do, destroy that creature.');
    expect(JSON.stringify(b)).toContain('{"op":"destroy","what":{"t":"bound","name":"it"}}');
  });

  it('stays "it" when the noun fits what the instruction before acted on', () => {
    const a = one("Destroy target creature. You gain life equal to that creature's toughness.", true);
    expect(steps(a)[1]).toStrictEqual({ op: 'gainLife', who: 'you', n: { stat: 'toughness', of: { t: 'it' } } });
    const b = one('Whenever a creature attacks you, that creature gets -1/-0 until end of turn.');
    expect(steps(b)[0]).toMatchObject({ op: 'pump', what: { t: 'it' } });
  });

  it('with two things it could be, or none that can be named, the line is not understood', () => {
    const two = one("Target creature gets +1/+1 until end of turn. Target creature gains flying until end of turn. Destroy target artifact. You gain life equal to that creature's power.", true);
    expect([two.conf, isAutomatic(two)]).toStrictEqual(['none', false]);
    expect(two.why).toContain('which creature "that creature" means');
    const event = one('Whenever a creature you control enters, ~ deals 1 damage to any target. If that creature is a Bear, ~ deals 2 damage instead.');
    expect([event.conf, isAutomatic(event)]).toStrictEqual(['none', false]);
    const token = one('At the beginning of your upkeep, create a 1/1 red Goblin creature token. Put a +1/+1 counter on target creature. Sacrifice that token at the beginning of the next end step.');
    expect(token.conf).toBe('none');
  });

  it('a thing that "becomes a creature" is that creature from then on (CR 205.1b)', () => {
    const a = one('Target creature gets +1/+1 until end of turn. Target artifact becomes a 2/2 Golem artifact creature until end of turn. Destroy that creature.', true);
    expect(a.conf).toBe('understood');
    expect(steps(a)[2]).toStrictEqual({ op: 'destroy', what: { t: 'it' } });
    // What it is no longer cannot be told from the words: the earlier creature is not taken for it.
    const b = one('Target creature gets +1/+1 until end of turn. Target artifact creature becomes a 0/1 Wall until end of turn. Destroy that artifact.', true);
    expect(JSON.stringify(steps(b)[2] ?? null)).not.toContain('"i":0');
  });

  it('after a card type is taken from a thing, "that <noun>" about it is not decided: the line goes to the players', () => {
    // No wording read today takes a card type away, so the instruction is built here.
    const made = steps(one('Target artifact creature becomes a 0/1 Wall until end of turn.', true))[0] as Extract<StepIR, { op: 'become' }>;
    const loses = { ...made, mods: [...made.mods, { ...made.mods[0]!, modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }] };
    const body = (noun: string, first: unknown) => ({ kind: 'spell', effect: { steps: [first, { op: 'destroy', what: { t: 'it', noun } }] } }) as never;
    expect(settleThat(body('creature', loses)).unclear).toContain('creature');
    expect(settleThat(body('artifact', loses)).unclear).not.toBeNull();
    expect(settleThat(body('artifact', made)).unclear).toBeNull();
    // The same when the words are "it becomes ..." about a target named before.
    const pump = steps(one('Target artifact creature gets +1/+1 until end of turn.', true))[0];
    const three = (second: unknown) => ({ kind: 'spell', effect: { steps: [pump, second, { op: 'destroy', what: { t: 'it', noun: 'creature' } }] } }) as never;
    expect(settleThat(three({ ...loses, what: { t: 'it' } })).unclear).toContain('creature');
    expect(settleThat(three({ ...made, what: { t: 'it' } })).unclear).toBeNull();
  });

  it('"that creature deals damage ... instead" is the creature, not the card (grammar/instead.ts)', () => {
    const a = one('~ deals 1 damage to target creature. If you control a Forest, that creature deals 2 damage to each opponent instead.', true);
    expect(a.conf).toBe('understood');
    expect(steps(a)[0]).toMatchObject({ op: 'if', then: { steps: [{ op: 'damage', n: 2, from: { t: 'target', i: 0 } }] }, otherwise: { steps: [{ op: 'damage', n: 1 }] } });
    const it2 = one('~ deals 1 damage to target creature. If you control a Forest, it deals 2 damage to each opponent instead.', true);
    expect(JSON.stringify(steps(it2))).not.toContain('"from"');
  });

  it('no finished ability carries the noun', () => {
    for (const text of [DRAIN, 'Creatures you control have "Whenever this creature attacks, destroy target artifact. You gain life equal to that artifact\'s mana value."', "Whenever you cast a creature spell, you gain life equal to that spell's mana value."]) {
      expect(JSON.stringify(compileText(text, { isSpell: text === DRAIN }))).not.toContain('"noun"');
    }
  });
});
