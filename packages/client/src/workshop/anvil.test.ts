import { describe, expect, it } from 'vitest';
import { addFromAnvil, readAnvil, tidyText, tidyType } from './anvil.js';
import { freshDoc } from './doc.js';
import { cardBlocks, checkBlock } from './setFile.js';
import { card, setFile } from './testKit.js';

const made = (over: Record<string, unknown>, more: Record<string, unknown> = {}): unknown => ({
  cardName: over.name, groupId: 'g1', scryfallCard: { name: 'New Creature', layout: 'normal', mana_cost: '{1}', type_line: 'Creature — Human', oracle_text: '', rarity: 'rare', power: '1', toughness: '1' }, scryfallOverrides: over, ...more,
});

const manifest = JSON.stringify({ stores: { 'render-storage': { state: {
  groups: [{ id: 'g1', name: 'Pond' }],
  cards: {
    a: made({ name: 'Mud Frog', mana_cost: '{2} {G} {U}', type_line: 'Creature - Legendary Frog ', oracle_text: 'Reach\n\n**Splash —** Whenever Mud\nFrog attacks, draw a\n\ncard.', power: '3', toughness: '4', loyalty: '5' }),
    b: made({ name: 'Puddle', type_line: 'Token Creature — Frog', layout: 'token', mana_cost: '' }),
    c: made({ name: 'Alpha Ox', mana_cost: '{5}' }),
    d: made({ name: 'Old Name' }, { nickname: 'Nick' }),
  },
} } } });

describe('Card Anvil’s cards', () => {
  const { groups, cards } = readAnvil(manifest);

  it('are read with what the player typed over the card it started from', () => {
    expect(groups).toEqual([{ id: 'g1', name: 'Pond' }]);
    expect(cards.map((c) => c.fields.name)).toEqual(['Mud Frog', 'Puddle', 'Alpha Ox', 'Nick']);
    expect(cards[0]!.fields).toMatchObject({ manaCost: '2GU', typeLine: 'Legendary Creature — Frog', text: 'Reach\nSplash — Whenever Mud Frog attacks, draw a card.', power: '3', toughness: '4', loyalty: '', rarity: 'rare' });
    expect(cards[0]!.check).toBe(true);
    expect(cards[2]!.check).toBe(false);
    expect(cards[1]!.fields).toMatchObject({ token: true, manaCost: '' });
  });

  it('are added after the set’s cards, numbered on from the highest, and replace only when asked', () => {
    const doc = freshDoc('Test.xml', setFile(card('Alpha Ox').replace('num="1"', 'num="007"')));
    const next = addFromAnvil(doc, [cards[0]!, cards[2]!], 'Test');
    const blocks = cardBlocks(next.xml);
    expect(blocks.map((b) => b.name)).toEqual(['Alpha Ox', 'Mud Frog']);
    expect(blocks[0]!.xml).toContain('<manacost>5</manacost>');
    expect(blocks[0]!.xml).toContain('num="007"');
    expect(blocks[1]!.xml).toContain('<set rarity="rare" num="008">Test</set>');
    expect(blocks[1]!.xml).toContain('<cmc>4</cmc>');
    expect(blocks[1]!.xml).toContain('<colors>UG</colors>');
    expect(blocks[1]!.xml).toContain('<tablerow>2</tablerow>');
    for (const b of blocks) expect(checkBlock(b.xml)).toBeNull();
  });
});

describe('tidying what was typed', () => {
  it('joins a line that cannot have ended, across a blank line too', () => {
    expect(tidyText('Search your library for a\n\nDragon card.')).toBe('Search your library for a Dragon card.');
  });

  it('keeps the lines that are lines', () => {
    expect(tidyText('Flying\nVigilance\n{T}: Draw.\n• One\n• Two')).toBe('Flying\nVigilance\n{T}: Draw.\n• One\n• Two');
    expect(tidyType('Enchantment Creature — Legendary Divine')).toBe('Legendary Enchantment Creature — Divine');
  });
});
