import { describe, expect, it } from 'vitest';
import { addFromAnvil, matchHeld, readAnvil, readPasted, tidyText, tidyType } from './anvil.js';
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

  it('are read past an emptied place in the export', () => {
    const holed = JSON.stringify({ stores: { 'render-storage': { state: { groups: [null, { id: 'g1', name: 'Pond' }], cards: { a: null, b: 'x', c: made({ name: 'Mud Frog' }), d: { scryfallCard: null, scryfallOverrides: null } } } } } });
    const read = readAnvil(holed);
    expect(read.cards.map((c) => c.fields.name)).toEqual(['Mud Frog']);
    expect(read.groups).toEqual([{ id: 'g1', name: 'Pond' }]);
    expect(() => readAnvil('{"stores":{}}')).toThrow('There are no cards');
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

describe("tokens that share a name", () => {
  const token = (pt: string, text: string, identity: string[]): unknown => ({
    cardName: "Ox", groupId: "g", scryfallCard: { layout: "token", type_line: "Token Creature — Ox", color_identity: [] }, scryfallOverrides: { name: "Ox", mana_cost: "", power: pt[0], toughness: pt[2], oracle_text: text, color_identity: identity },
  });
  const { cards } = readAnvil(JSON.stringify({ stores: { "render-storage": { state: { groups: [], cards: { a: token("1/1", "", ["W"]), b: token("4/4", "", ["W"]), c: token("1/1", "Haste", ["R", "W"]), d: token("2/2", "Menace", ["C"]) } } } } }));
  const mine = (name: string, pt: string, text: string, identity: string): string => card(name, { mana: "", type: "Token Creature — Ox", text })
    .replace("<tablerow>", "<token>1</token><tablerow>")
    .replace("<pt>2/2</pt>", `<pt>${pt}</pt>`).replace("<colors>W</colors>", "").replace("<coloridentity>W</coloridentity>", identity && `<coloridentity>${identity}</coloridentity>`);

  it("are told apart by colour, keyword and size, and carry their colour", () => {
    expect(cards.map((c) => c.fields.name)).toEqual(["White 11 Ox", "White 44 Ox", "Haste Red and White Ox", "Menace Ox"]);
    expect(cards[2]!.fields).toMatchObject({ colors: "WR", identity: "WR" });
    expect(cards[3]!.fields).toMatchObject({ colors: "", identity: "" });
    const out = cardBlocks(addFromAnvil(freshDoc("Test.xml", setFile()), cards, "Test").xml);
    expect(out[2]!.xml).toContain("<colors>WR</colors>");
    expect(out[2]!.xml).toContain("<coloridentity>WR</coloridentity>");
  });

  it("are recognised in a set that calls them something else, and get the colour they lack", () => {
    const doc = freshDoc("Test.xml", setFile(mine("Big Ox", "4/4", "", "W"), mine("Ox", "2/2", "Menace", ""), mine("Quick Ox", "1/1", "Haste", "")));
    expect(matchHeld(doc, cards, "Test")).toEqual([-1, 0, 2, 1]);
    const next = cardBlocks(addFromAnvil(doc, [], "Test", cards).xml);
    expect(next.map((b) => b.name)).toEqual(["Big Ox", "Ox", "Quick Ox"]);
    expect(next[2]!.xml).toContain("<colors>WR</colors>");
    expect(next[2]!.xml).toContain("<coloridentity>WR</coloridentity>");
    expect(next[1]!.xml).not.toContain("<coloridentity>");
  });
});

describe("a card pasted as JSON", () => {
  const one = JSON.stringify({ name: "Test Elder", mana_cost: "{2} {U} {W}", type_line: "Creature - Legendary Clerk ", oracle_text: "Flying\n\nDraw {G}{U}.", power: "3", toughness: "4", color_identity: [], rarity: "mythic", set: "ZZ" });

  it("is read like an exported one", () => {
    expect(readPasted(one)).toHaveLength(1);
    expect(readPasted(one)[0]!.fields).toMatchObject({ name: "Test Elder", manaCost: "2UW", typeLine: "Legendary Creature — Clerk", text: "Flying\nDraw {G}{U}.", power: "3", toughness: "4", rarity: "mythic" });
  });

  it("may be one of several, in a list or one after another", () => {
    const other = one.replace("Test Elder", "Test Younger");
    for (const pasted of [`[${one},${other}]`, `${one}\n${other}`, ` ${one},\n${other},`]) {
      expect(readPasted(pasted).map((c) => c.fields.name)).toEqual(["Test Elder", "Test Younger"]);
    }
  });

  it("is refused in words when it is not a card", () => {
    expect(() => readPasted("Test Elder")).toThrow("not card JSON");
    expect(() => readPasted('{"mana_cost":"{1}"}')).toThrow("no name");
  });
});
