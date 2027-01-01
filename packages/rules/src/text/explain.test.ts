import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { EXAMPLES } from './examples.js';
import { explainAbility } from './explain.js';
import { TEMPLATES } from './templates/table.js';
import { withoutSpans } from './testing.js';

const MORE = [
  'Vigilance, ward {1}', 'Protection from creatures', 'Enchant land you control',
  '{T}: Add {B}, {R}, or {G}.', '{T}: Add two mana of any one color.',
  '~ enters tapped with a charge counter on it.', 'Creatures your opponents control enter tapped.',
  "Enchanted creature can't attack or block.", '~ attacks each combat if able.', "~ doesn't untap during your untap step.",
  "~ can't be blocked by creatures with power 2 or less.", "~ has flying as long as it's your turn.",
  'Creature spells you cast cost {1} less to cast.', 'Noninstant nonsorcery spells you cast cost {1} less to cast.', 'You have no maximum hand size.',
  'Whenever an opponent casts a creature spell, you gain 1 life.', "At the beginning of each opponent's upkeep, scry 1.",
  'At the beginning of combat on your turn, put a +1/+1 counter on target creature you control.',
  'Whenever you gain life, put a +1/+1 counter on ~.', 'Whenever ~ blocks, it gets +0/+3 until end of turn.',
  'When ~ enters, create a 1/1 white Spirit creature token with flying for each creature you control.',
  'When ~ enters, create a tapped Treasure token.', 'When ~ enters, investigate.',
  "When ~ enters, target player loses life equal to ~'s power.",
  'When ~ dies, put two +1/+1 counters on target creature you control.',
  '{2}, {T}, Discard a card: Draw two cards.', '{1}, Pay 2 life: ~ gains indestructible until end of turn.',
  '{T}, Tap an untapped Elf you control: Untap target land.', 'Remove a +1/+1 counter from ~: Scry 1.',
  '{2}{U}: Return ~ to its owner\'s hand.',
  // Trigger wordings (trigger.ts).
  'Whenever a spell or ability an opponent controls targets a permanent you control, you gain 1 life.',
  'Whenever ~ becomes the target of a spell or ability an opponent controls, draw a card.',
  'Whenever ~ becomes blocked by a creature, tap that creature and put a stun counter on it.', 'Whenever ~ blocks a creature with flying, you gain 1 life.',
  'Whenever ~ blocks alone, you gain 1 life.', 'Whenever ~ blocks a creature, that creature gets -1/-1 until end of turn.',
  "Whenever ~ blocks a creature, tap that creature. If it's a commander or legendary creature, its controller discards a card.", 'Whenever another creature untaps, you gain 1 life.',
  'Whenever you mill a creature card with power 4 or greater, draw a card.', 'Whenever an opponent mills a land card, you gain 1 life.',
  'Whenever a creature dealt combat damage by ~ this turn dies, you gain 2 life.',
];

describe('explain: IR back to English, and back again', () => {
  const lines = [...EXAMPLES.map((e) => ({ text: e.text, spell: e.spell ?? false })), ...MORE.map((text) => ({ text, spell: false }))];
  it.each(lines.map((l) => [l.text, l] as const))('%s', (_t, l) => {
    const irs = compileText(l.text, { isSpell: l.spell });
    for (const ir of irs) {
      // (A line left to the players whole is explained as that, which is no card text.)
      if (ir.kind === 'unread' || ir.conf === 'none') continue;
      const english = explainAbility(ir);
      expect(withoutSpans(compileText(english, { isSpell: l.spell })), english).toStrictEqual(withoutSpans([ir]));
    }
  });

  // "During your turn" is read only after a rule about players, life totals or what cannot be done
  // to an object (CR 101.2); a combat rule or a skipped step keeps "as long as it's your turn".
  it.each<[string, string]>([
    ["~ can't block as long as it's your turn.", "~ can't block as long as it's your turn."],
    ["As long as it's your turn, ~ can't block.", "~ can't block as long as it's your turn."],
    ["~ can't attack or block as long as it's your turn.", "~ can't attack and can't block as long as it's your turn."],
    ["Creatures you control can't be blocked as long as it's your turn.", "Creatures you control can't be blocked as long as it's your turn."],
    ["~ can't be blocked by Walls as long as it's your turn.", "~ can't be blocked by Walls as long as it's your turn."],
    ["~ attacks each combat if able as long as it's your turn.", "~ attacks each combat if able as long as it's your turn."],
    ["~ can block any number of creatures as long as it's your turn.", "~ can block any number of creatures as long as it's your turn."],
    ["~ assigns combat damage equal to its toughness rather than its power as long as it's your turn.", "~ assigns combat damage equal to its toughness rather than its power as long as it's your turn."],
    ["Creatures can't attack you unless their controller pays {2} for each of those creatures as long as it's your turn.", "Creatures can't attack you unless their controller pays {2} for each of those creatures as long as it's your turn."],
    ["~ doesn't untap during your untap step as long as it's your turn.", "~ doesn't untap during your untap step as long as it's your turn."],
    ["Skip your draw step as long as it's your turn.", "Skip your draw step as long as it's your turn."],
    ["Your opponents can't cast spells during your turn.", "Your opponents can't cast spells during your turn."],
    ["Your opponents can't cast spells as long as it's your turn.", "Your opponents can't cast spells during your turn."],
    ["Your life total can't change during your turn.", "Your life total can't change during your turn."],
    ["~ can't be sacrificed during your turn.", "~ can't be sacrificed during your turn."],
  ])('a rule that holds on your turn reads back from its explanation: %s', (text, english) => {
    const irs = compileText(text);
    expect(irs).toHaveLength(1);
    const ir = irs[0]!;
    expect(ir).toMatchObject({ kind: 'static', conf: 'understood', cond: { c: 'yourTurn' } });
    expect(explainAbility(ir)).toBe(english);
    expect(withoutSpans(compileText(english)), english).toStrictEqual(withoutSpans([ir]));
  });

  it('round-trips every template example', () => {
    for (const t of TEMPLATES) for (const [text] of t.examples) {
      for (const ir of compileText(text)) expect(withoutSpans(compileText(explainAbility(ir))), t.id).toStrictEqual(withoutSpans([ir]));
    }
  });

  it.each<[string, string]>([
    ['Flying, haste', 'Flying'],
    ['Ward—Pay 2 life.', 'Ward—Pay 2 life'],
    ['When ~ enters the battlefield, draw two cards.', 'When ~ enters, draw two cards.'],
    ['Whenever ~ attacks, target creature gets +1/+1 and gains trample until end of turn.', 'Whenever ~ attacks, target creature gets +1/+1 and gains trample until end of turn.'],
    ['{T}: Add {G} or {W}.', '{T}: Add {G} or {W}.'],
    ['Other Soldiers you control get +1/+1.', 'Other Soldiers you control get +1/+1.'],
    // What a spell is not stays said (only a card or a permanent is called a "permanent card").
    ['Noninstant nonsorcery spells you cast cost {1} less to cast.', 'Noninstant nonsorcery spells you cast cost {1} less to cast.'],
    ['~ deals 1 damage to target creature. If you control a Forest, that creature deals 2 damage to each opponent instead.', '~ deals 1 damage to target creature. If you control a Forest, that creature deals 2 damage to each opponent instead.'],
  ])('writes %s canonically', (text, english) => {
    expect(explainAbility(compileText(text)[0] as never)).toBe(english);
  });

  it('a target as the source of the damage "instead" is the source again when the explanation is read', () => {
    for (const target of ['target artifact creature', 'target permanent', 'target artifact or creature', 'target creature']) {
      const ir = compileText('~ deals 1 damage to ' + target + '. If you control a Forest, that permanent deals 2 damage to each opponent instead.', { isSpell: true });
      expect(JSON.stringify(ir), target).toContain('"from":{"t":"target"');
      expect(withoutSpans(compileText(explainAbility(ir[0] as never), { isSpell: true })), target).toStrictEqual(withoutSpans(ir));
    }
  });
});

describe('small words of the explanation', () => {
  it('"an indestructible counter", "Mercenaries", "exile them" of several tokens', () => {
    const says = (text: string, spell = false): string => compileText(text, { isSpell: spell }).map(explainAbility).join(' ');
    expect(says('Whenever you gain life, put an indestructible counter on target creature.')).toContain('an indestructible counter');
    expect(says("Creatures you control but don't own are Mercenaries in addition to their other types.")).toContain('are Mercenaries');
    expect(says('Create two 3/1 red Elemental creature tokens with haste. Exile them at the beginning of the next end step.', true)).toContain('Exile them at the beginning');
  });
  it('kinds side by side that are more than a type, "loses all creature types", and {X} in a target', () => {
    const says = (text: string, spell = false): string => compileText(text, { isSpell: spell }).map(explainAbility).join(' ');
    expect(says('You may cast colorless spells and artifact spells as though they had flash.')).toContain('colorless spells and artifact spells as though they had flash');
    expect(says('Search your library for up to two basic land cards and/or Gate cards, put them onto the battlefield tapped, then shuffle.', true)).toContain('up to 2 basic land or Gate cards');
    expect(says('{T}: Target creature loses all creature types until end of turn.')).toContain('loses all creature types until end of turn');
    expect(says('Counter target spell with {X} in its mana cost.', true)).toContain('with {X} in its mana cost');
    expect(says('You may cast this spell as though it had flash if you pay {2} more to cast it.')).toContain('as though it had flash if you pay {2} more to cast it');
    expect(says('Whenever this enchantment enters, until end of turn, this enchantment becomes a legendary 6/6 God creature with menace.')).toContain('legendary');
  });
});
