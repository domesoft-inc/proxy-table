// Sizes by the card the permanent exiled, also as it entered; creatures that must be blocked by some creature or by several
// (CR 509.1c, 607.2a, 613.4b-c, 614.12).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, blockChoices, pick, playedWhole, readCard, say } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';

const whale = creature('Whale', '{7}', 7, 5);
const size = (t: PlayTable, name: string): [number | null, number | null] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };

describe('sizes by the exiled card', () => {
  it('its power, or its power and toughness', () => {
    const grower = readCard('Grower', 'Creature — Beast', '{0}', "When Grower enters, you may exile target nontoken creature.\nGrower gets +X/+Y, where X is the exiled creature card's power and Y is its toughness.", '1/1');
    const t = playedWhole({ hands: [[grower], []], battlefield: [[], [whale]] });
    t.cast(0, 'Grower', both(say(true), aimAt(['Whale'])));
    expect(size(t, 'Grower')).toEqual([8, 6]);
  });
  it('exiled as it enters: both by mana value', () => {
    const lore = readCard('Lore', 'Creature — Spirit', '{0}', "As Lore enters, exile a creature card from your graveyard.\nLore's power and toughness are each equal to the exiled card's mana value.", '*/*');
    const t = playedWhole({ hands: [[lore], []], graveyards: [[whale], []] });
    t.cast(0, 'Lore', pick('Whale'));
    expect(size(t, 'Lore')).toEqual([7, 7]);
  });
});

describe('blocked by some creature, or by several, if able', () => {
  const ox = creature('Ox', '{0}', 2, 2);
  /** Whether these blocks are allowed. */
  const allowed = (text: string, theirs: ReturnType<typeof creature>[], blocks: string[]): boolean => {
    const bait = readCard('Bait', 'Creature — Elf', '{0}', text, '3/3');
    const t = playedWhole({ battlefield: [[bait], theirs] });
    blockChoices(t, [['Bait', 1]]);
    const prompt = t.sc.state.pending!.prompts[0]!;
    try {
      t.d.act(1, { t: 'answer', prompt: prompt.id, answer: { k: 'blockers', blocks: blocks.map((name) => ({ id: t.sc.id(name), attackers: [t.sc.id('Bait')] })) } });
      return true;
    } catch { return false; }
  };
  const elk = creature('Elk', '{0}', 2, 2, { subtypes: ['Elk'] });
  it('by one of a kind', () => {
    const text = 'Bait must be blocked by an Elk if able.';
    expect([allowed(text, [ox, elk], ['Ox']), allowed(text, [ox, elk], ['Elk']), allowed(text, [ox, elk], ['Ox', 'Elk']), allowed(text, [ox], [])]).toEqual([false, true, true, true]);
  });
  it('by two or more', () => {
    const text = 'Bait must be blocked if able, and Bait must be blocked by two or more creatures if able.';
    expect([allowed(text, [ox, elk], ['Ox']), allowed(text, [ox, elk], ['Ox', 'Elk']), allowed(text, [ox], []), allowed(text, [ox], ['Ox'])]).toEqual([false, true, false, true]);
  });
});
