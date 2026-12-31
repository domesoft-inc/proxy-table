import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { basic, creature } from './testing/scenario.js';
import { aimAt, both, playTable, written } from './testing/play.js';

// "Choose one. If ..., choose both / two / any number / one or more instead" in the header of a modal spell (CR 700.2, 601.2b).

const reads = (type: string, text: string): boolean => written('Test Words', type, '{1}', text).extra?.every(isAutomatic) ?? false;
const MODES = '\n• Draw a card.\n• You gain 3 life.\n• Each opponent loses 1 life.';
const forests = (n: number) => Array.from({ length: n }, () => basic('Forest'));

describe('reading them', () => {
  it.each([
    ['Instant', 'Choose one. If you control a Wizard as you cast this spell, you may choose two instead.' + MODES],
    ['Sorcery', 'Choose one. If there are eight or more permanent cards in your graveyard as you cast this spell, choose one or more instead.' + MODES],
    ['Sorcery', 'Each opponent sacrifices a creature they control with the greatest power.'],
    ['Sorcery', 'Target player gains X life, where X is the greatest power among creatures they control.'],
  ])('%s: %s', (type, text) => { expect(reads(type, text)).toBe(true); });

  it.each([
    ['Sorcery', 'Choose one. If you control a Wizard as you cast this spell, choose four instead.' + MODES],
    ['Sorcery', 'Choose one. If the moon is full, choose both instead.\n• Draw a card.\n• You gain 3 life.'],
    // Not of a triggered ability: how few may be chosen is not settled there.
    ['Creature', 'When this creature enters, choose one. If you control a Wizard, choose both instead.\n• Draw a card.\n• You gain 3 life.'],
  ])('leaves by hand %s: %s', (type, text) => { expect(reads(type, text)).toBe(false); });
});

describe('playing them', () => {
  const Lesson = written('Test Lesson', 'Sorcery', '{1}', 'Choose one. If you control a Wizard as you cast this spell, choose two instead.' + MODES);
  const Mage = written('Test Mage', 'Creature — Wizard', '{1}', '', { pt: '1/1' });

  it.each([[false, 1, 1], [true, 2, 2]] as const)('with a Wizard: %s, from %i to %i modes', (wizard, min, max) => {
    const t = playTable({ hands: [[Lesson]], libraries: [forests(3)], battlefield: [wizard ? [Mage] : []] });
    const life = t.life(0);
    const seen: number[] = [];
    t.cast(0, 'Test Lesson', (p) => {
      if (p.title !== 'choosing modes' || p.body.k !== 'modes') return undefined;
      seen.push(p.body.min, p.body.max);
      expect(p.default).toMatchObject({ k: 'modes', modes: wizard ? [0, 1] : [0] });
      return { k: 'modes', modes: wizard ? [0, 1] : [1] };
    });
    expect(seen).toStrictEqual([min, max]);
    expect([t.life(0) - life, t.hand(0).length]).toStrictEqual([3, wizard ? 1 : 0]);
  });

  it('a player gains life for what that player controls', () => {
    const Balm = written('Test Balm', 'Sorcery', '{1}', 'Target player gains X life, where X is the greatest power among creatures they control.');
    const t = playTable({ hands: [[Balm]], battlefield: [[creature('Test Giant', '{1}', 7, 7)], [creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 3, 3)]] });
    const life = t.life(1);
    t.cast(0, 'Test Balm', both(aimAt([1]), () => undefined));
    expect(t.life(1) - life).toBe(3);
  });
});
