import { describe, expect, it } from 'vitest';
import { playTable, read, written } from './testing/play.js';

const gains = written('Gains', 'Sorcery', '{B}', 'Exile Gains. Each player discards their hand, then returns up to three cards from their graveyard to their hand.');
const rock = written('Rock', 'Artifact', '{1}', '');
const wood2 = written('Wood', 'Artifact', '{3}', '');
const old = written('Old', 'Artifact', '{2}', '');

describe('each player empties a hand and takes cards back', () => {
  it('asks each player and exiles the spell', () => {
    const t = playTable({ hands: [[gains], [rock]], graveyards: [[old], []] });
    t.cast(0, 'Gains', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([t.sc.find('Old').zone, t.sc.find('Rock').zone, t.sc.find('Gains').zone]).toEqual(['hand', 'hand', 'exile']);
  });
});

describe('a spell that puts itself away before its last instruction', () => {
  it.each([
    ['Exile Test Rite. You gain 3 life.', 43, 1],
    ['You gain 3 life. Exile Test Rite. You gain 5 life. Draw a card.', 48, 2],
  ])('%s: the rest still happens', (text, life, hand) => {
    const t = playTable({ hands: [[written('Test Rite', 'Sorcery', '{B}', text), rock], []], libraries: [[old], []] });
    t.cast(0, 'Test Rite');
    expect([t.life(0), t.hand(0).length, t.sc.find('Test Rite').zone]).toStrictEqual([life, hand, 'exile']);
  });

  const wood = written('Wood', 'Artifact', '{3}', '');
  it("back in the hand first: it is among the cards discarded from", () => {
    const t = playTable({ hands: [[written('Test Rite', 'Sorcery', '{B}', "You gain 3 life. Return Test Rite to its owner's hand, then discard a card at random.")], []] });
    t.cast(0, 'Test Rite', (p) => { expect(p.body.k).not.toBe('resolveByHand'); return undefined; });
    expect([t.life(0), t.hand(0).length, t.sc.find('Test Rite').zone]).toStrictEqual([43, 0, 'graveyard']);
  });

  it.each([
    ["Return Test Rite to its owner's hand. You gain 3 life. Draw a card.", 'hand', 3],
    ["Shuffle Test Rite into its owner's library. You gain 3 life. Draw a card.", null, 1],
    ["Put Test Rite on the bottom of its owner's library. You gain 3 life. Draw a card.", 'library', 1],
    ["Put Test Rite on top of its owner's library. You gain 3 life. Draw a card.", 'hand', 1],
  ])('%s', (text, zone, hand) => {
    const t = playTable({ hands: [[read(written('Test Rite', 'Sorcery', '{B}', text)), rock], []], libraries: [[old, wood], []] });
    t.cast(0, 'Test Rite');
    const at = t.sc.find('Test Rite').zone;
    if (zone !== null) expect(at).toBe(zone); else expect(['library', 'hand']).toContain(at);
    expect([t.life(0), t.hand(0).length, t.sc.state.zones.stack.length]).toStrictEqual([43, zone === 'hand' && hand === 3 ? 3 : 2, 0]);
  });

  it('asks something after it has gone, and is still what its controller sees on the stack', () => {
    const t = playTable({ hands: [[read(written('Test Rite', 'Sorcery', '{B}', "Exile Test Rite. Discard a card. Test Rite deals 2 damage to target player.")), rock, old], []] });
    let seen: unknown;
    t.cast(0, 'Test Rite', (p) => {
      if (p.body.k === 'targets') return { k: 'targets', chosen: [[{ player: 1 }]] };
      if (p.body.k === 'chooseObjects') seen = [t.names(t.sc.state.zones.exile), t.sc.state.zones.stack.length];
      return undefined;
    });
    expect(seen).toStrictEqual([['Test Rite'], 1]);
    expect([t.life(1), t.hand(0).length, t.sc.state.zones.stack.length]).toStrictEqual([38, 1, 0]);
  });

  it('nobody hears a spell copied or cast by it', () => {
    const ear = read(written('Test Ear', 'Creature \u{2014} Bird', '{U}', 'Whenever you cast or copy an instant or sorcery spell, you gain 1 life.', { pt: '1/1' }));
    const t = playTable({ hands: [[read(written('Test Rite', 'Sorcery', '{B}', 'Exile Test Rite. Draw a card.'))], []], libraries: [[old], []], battlefield: [[ear], []] });
    t.cast(0, 'Test Rite');
    expect([t.life(0), t.hand(0).length]).toStrictEqual([41, 1]);
  });
});

describe('a permanent that is gone before its ability is done', () => {
  it.each([
    ['{1}: Exile Test Idol. You gain 3 life. Draw a card.', 'exile'],
    ['{1}: Sacrifice Test Idol. You gain 3 life. Draw a card.', 'graveyard'],
    ["{1}: Return Test Idol to its owner's hand. You gain 3 life. Draw a card.", 'hand'],
    ["{1}: Shuffle Test Idol into its owner's library. You gain 3 life. Draw a card.", null],
    ["{1}: Put Test Idol on the bottom of its owner's library. You gain 3 life. Draw a card.", 'library'],
    ['{1}: Sacrifice Test Idol. It deals 2 damage to each opponent. You gain 3 life. Draw a card.', 'graveyard'],
  ])('%s', (text, zone) => {
    const t = playTable({ battlefield: [[read(written('Test Idol', 'Artifact', '{1}', text))], []], libraries: [[old, wood2, wood2], []] });
    t.activate(0, 'Test Idol', 0);
    if (zone !== null) expect(t.sc.find('Test Idol').zone).toBe(zone);
    expect(t.life(0)).toBe(43);
    expect(t.hand(0).length).toBe(zone === 'hand' ? 2 : 1);
    expect(t.life(1)).toBe(text.includes('deals') ? 38 : 40);
  });

  it.each([
    ['{1}: Exile Test Idol, then return Test Idol to the battlefield tapped. You gain 3 life.', 'battlefield', {}],
    ['{1}: Sacrifice Test Idol. Return Test Idol to the battlefield tapped. You gain 3 life.', 'battlefield', {}],
    ['{1}: Exile Test Idol. Put two fuse counters on Test Idol. You gain 3 life.', 'exile', { fuse: 2 }],
  ])('its card is found where the ability put it: %s', (text, zone, counters) => {
    const t = playTable({ battlefield: [[read(written('Test Idol', 'Artifact', '{1}', text))], []] });
    t.activate(0, 'Test Idol', 0);
    const o = t.sc.find('Test Idol');
    expect([o.zone, o.status.tapped, o.counters, t.life(0)]).toStrictEqual([zone, zone === 'battlefield', counters, 43]);
  });
});
