// "Landwalk of the chosen type" (CR 702.14a): of a land type chosen as something entered, or by the ability that gives it.
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, blockChoices, both, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ogre = creature('Test Ogre', '{R}', 2, 2);
const wall = creature('Test Wall', '{W}', 0, 4);
const type = (t: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: t } : undefined);
const CLOAK = 'Enchant creature\nAs this Aura enters, choose a land type.\nEnchanted creature has landwalk of the chosen type.';

describe('landwalk of the chosen type', () => {
  it.each([
    ['Enchantment — Aura', CLOAK],
    ['Creature — Scout', 'As Test Trail enters, choose a basic land type at random. Test Trail has landwalk of the chosen type.'],
    ['Creature — Scout', '{2}{R}, {T}: Choose a land type. Target creature you control gains snow landwalk of the chosen type until end of turn.'],
    ['Creature — Slug', '{5}: At the beginning of your next upkeep, choose a basic land type. This creature gains landwalk of the chosen type until the end of that turn.'],
  ])('%s: %s', (t, text) => expect(readings(written('Test Trail', t, '{1}', text, t.startsWith('Creature') ? { pt: '1/1' } : {})).every((c) => c === 'understood')).toBe(true));
  it('with nothing chosen it is not read', () => expect(readings(written('Test Trail', 'Creature — Scout', '{1}', 'Test Trail has landwalk of the chosen type.', { pt: '1/1' }))).not.toContain('understood'));
  it.each([['Forest', []], ['Island', ['Test Ogre']]])('chosen as an Aura enters: %s', (chosen, blocks) => {
    const t = playedWhole({ battlefield: [[ogre], [wall, basic('Forest')]], hands: [[readCard('Test Trail', 'Enchantment — Aura', '{U}', CLOAK)], []] });
    t.cast(0, 'Test Trail', both(aimAt(['Test Ogre']), type(chosen)));
    expect(blockChoices(t, [['Test Ogre', 1]])['Test Wall'] ?? []).toEqual(blocks);
  });
  it.each([['Forest', []], ['Swamp', ['Test Slug']]])('given at the next upkeep for that turn: %s', (chosen, blocks) => {
    const slug = readCard('Test Slug', 'Creature — Slug', '{1}', '{5}: At the beginning of your next upkeep, choose a basic land type. This creature gains landwalk of the chosen type until the end of that turn.', '1/1');
    const t = playedWhole({ battlefield: [[slug], [wall, basic('Forest')]], libraries: [[ogre, ogre, ogre], [ogre, ogre, ogre]] });
    t.activate(0, 'Test Slug', 0);
    advance(t, mainOf(0, t.sc.state.turn.number), type(chosen));
    expect(blockChoices(t, [['Test Slug', 1]])['Test Wall'] ?? []).toEqual(blocks);
  });
});
