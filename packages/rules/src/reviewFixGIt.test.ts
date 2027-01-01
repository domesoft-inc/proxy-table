// Who "it" is once another instruction has given the word something else to mean (text/grammar/insteadDo.ts, keywordDeeds.ts, laterPlayed.ts), and "that many" beside "twice that many".
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, playedWhole, readCard } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ox = creature('Test Ox', '{1}', 2, 2);
const bolt = readCard('Test Bolt', 'Instant', '{R}', '~ deals 3 damage to any target.');
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));

describe('in the place of damage', () => {
  const hurt = (text: string): number[] => {
    const t = playedWhole({ battlefield: [[readCard('Test Elf', 'Creature — Elf', '{G}', text, '1/9')], []], hands: [[bolt], []], libraries: [deck, deck] });
    t.cast(0, 'Test Bolt', aimAt(['Test Elf']));
    return [countersOf(t, 'Test Elf'), countersOf(t, 'Bear')];
  };
  it.each([
    ['If damage would be dealt to ~, create a 1/1 green Bear creature token and put that many +1/+1 counters on it instead.', [0, 3]],
    ['If damage would be dealt to ~, put that many +1/+1 counters on it and create a 1/1 green Bear creature token instead.', [3, 0]],
    ['If damage would be dealt to ~, create a 1/1 green Bear creature token and put that many +1/+1 counters on ~ instead.', [3, 0]],
  ])('%s', (text, counters) => {
    expect(hurt(text)).toStrictEqual(counters);
  });
  it.each([
    ['prevent that damage and you draw that many cards and gain twice that many life.', [3, 26, 0]],
    ['prevent that damage and you draw twice that many cards and mill that many cards.', [6, 20, 3]],
    ['prevent that damage and you mill twice that many cards.', [0, 20, 6]],
  ])('each amount is its own: %s', (text, after) => {
    const t = playedWhole({ battlefield: [[readCard('Test Rule', 'Enchantment', '{1}', 'If a source would deal damage to you, ' + text)], []], hands: [[bolt], []], libraries: [deck, deck], life: [20, 20] });
    t.cast(0, 'Test Bolt', aimAt([0]));
    // (The spell itself goes to the graveyard too.)
    expect([t.hand(0).length, t.life(0), t.sc.state.zones.graveyard[0]!.length - 1]).toStrictEqual(after);
  });
});

describe('"it" of an instruction', () => {
  it('the enchantment just taken becomes an Aura, not the spell', () => {
    const t = playedWhole({ battlefield: [[], [readCard('Test Veil', 'Enchantment', '{1}', ''), ox]], hands: [[readCard('Test Rite', 'Instant', '{U}', 'Gain control of target enchantment. It becomes an Aura with enchant creature. Attach it to target creature.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Rite', aimAt(['Test Veil'], ['Test Ox']));
    expect([of(t, 'Test Veil').controller, of(t, 'Test Veil').subtypes]).toStrictEqual([0, ['Aura']]);
  });
  it('~ becomes one as it enters', () => {
    const form = readCard('Test Form', 'Enchantment', '{1}', 'When this enchantment enters, it becomes an Aura with enchant creature. Manifest the top card of your library and attach this enchantment to it.\nEnchanted creature has flying.');
    const t = playedWhole({ hands: [[form], []], libraries: [deck, deck] });
    t.cast(0, 'Test Form');
    expect([of(t, 'Test Form').subtypes, t.sc.find('Test Form').attachedTo !== null]).toStrictEqual([['Aura'], true]);
  });
  it('all but one counter is removed from the creature spoken of', () => {
    const t = playedWhole({ battlefield: [[placed(ox, { counters: { '+1/+1': 3 } })], []], hands: [[readCard('Test Rite', 'Instant', '{U}', 'Put two +1/+1 counters on target creature, then remove all but one +1/+1 counter from it.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Rite', aimAt(['Test Ox']));
    expect(countersOf(t, 'Test Ox')).toBe(1);
  });
  it('or from ~, where nothing else was spoken of', () => {
    const lily = readCard('Test Lily', 'Creature — Elf', '{G}', '{0}: Tap ~. Remove all but one +1/+1 counter from it.\n{0}: Remove all but one +1/+1 counter from ~.', '1/1');
    for (const i of [0, 1]) {
      const t = playedWhole({ battlefield: [[placed(lily, { counters: { '+1/+1': 3 } })], []], libraries: [deck, deck] });
      t.activate(0, 'Test Lily', i);
      expect(countersOf(t, 'Test Lily')).toBe(1);
    }
  });
});
