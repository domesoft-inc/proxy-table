// "It" after a condition about what an Aura or Equipment is attached to (CR 608.2c): read only where the sentence settles whom it means.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { countNamed, playedWhole, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

const STEP = "At the beginning of enchanted creature's controller's end step, if enchanted creature didn't attack this turn, ";
const aura = (text: string) => written('Goad', 'Enchantment — Aura', '{0}', 'Enchant creature\n' + text);

it('"destroy it" could be the creature or the Aura: left to the players', () => {
  for (const text of [STEP + 'destroy it.', STEP + 'sacrifice it.', STEP + 'put a +1/+1 counter on it.', 'When Goad enters, if enchanted creature is red, exile it.']) {
    expect(readings(aura(text))[1]).not.toBe('understood');
  }
});

it('a sentence that names the creature, or can only mean it, is read', () => {
  for (const text of [STEP + 'destroy enchanted creature.', STEP + 'destroy that creature.', 'At the beginning of each upkeep, if enchanted creature is untapped, tap it.', 'When enchanted creature is dealt damage, destroy it.']) {
    expect(readings(aura(text))[1]).toBe('understood');
  }
});

it('the creature that is named goes, and the Aura with it', () => {
  const goad = readCard('Goad', 'Enchantment — Aura', '{0}', 'Enchant creature\n' + STEP + 'destroy that creature.');
  const t = playedWhole({ hands: [[goad], []], battlefield: [[creature('Ox', '{0}', 2, 2)], []] });
  t.cast(0, 'Goad');
  for (let i = 0; i < 40 && t.sc.state.turn.active === 0; i++) { if (t.sc.state.turn.priority === null) t.settle(); else t.d.pass(t.sc.state.turn.priority); }
  expect([countNamed(t, 'Ox'), countNamed(t, 'Goad')]).toEqual([0, 0]);
});

it('"when this Aura enters, if enchanted creature has flying, that creature gains hexproof" is of the creature', () => {
  const mantle = readCard('Sky Mantle', 'Enchantment — Aura', '{0}', 'Enchant creature\nWhen this Aura enters, if enchanted creature has flying, that creature gains hexproof until end of turn.');
  const t = playedWhole({ hands: [[mantle], []], battlefield: [[creature('Kite', '{0}', 2, 2, { keywords: ['flying'] })], []] });
  t.cast(0, 'Sky Mantle');
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Kite')).keywords).toContain('hexproof');
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Sky Mantle')).keywords).not.toContain('hexproof');
});
