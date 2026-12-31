// More of "this way" (CR 608.2h), read from invented card text and played: creatures you controlled
// that were destroyed, tokens for whoever controlled each thing exiled, card types among cards
// discarded, opponents who really drew, counters put on creatures; and each creature that convoked a
// spell conniving in its turn (CR 701.50a, 702.51c).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, countersOf, pick, playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Sorcery', cost, text);
const read = (text: string): string[] => readings(written('Test Words', 'Sorcery', '{1}', text));

describe('amounts and counts of what was done this way', () => {
  it('counts only what you controlled as it was destroyed, and no tokens where it says so', () => {
    const t = playTable({
      hands: [[spell('Test Herd', 'Create a 1/1 green Saproling creature token.'), spell('Test Feud', 'Destroy all creatures. Create a 3/2 red and white Spirit creature token for each nontoken creature you controlled that was destroyed this way.')], []],
      battlefield: [[creature('Test Elf', '{1}', 1, 1), creature('Test Orc', '{1}', 2, 2)], [creature('Test Bat', '{1}', 1, 1)]],
    });
    t.cast(0, 'Test Herd');
    t.cast(0, 'Test Feud');
    expect([countNamed(t, 'Spirit'), countNamed(t, 'Saproling'), t.sc.find('Test Bat').zone]).toStrictEqual([2, 0, 'graveyard']);
  });
  it('gives each player as many tokens as creatures of theirs were exiled', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Curse', 'Exile all creatures. For each creature exiled this way, its controller creates a 2/2 green Boar creature token.')], [], []],
      battlefield: [[creature('Test Elf', '{1}', 1, 1)], [creature('Test Bat', '{1}', 1, 1), creature('Test Orc', '{1}', 2, 2)], []],
    });
    t.cast(0, 'Test Curse');
    const boars = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Boar').map((id) => t.sc.state.objects[id]?.controller);
    expect(boars.sort()).toStrictEqual([0, 1, 1]);
  });
  it('counts each card type among the cards discarded once', () => {
    const t = playTable({ hands: [[spell('Test Vision', 'Discard three cards, then create a 1/1 white Spirit creature token with flying for each card type among cards discarded this way.'),
      creature('Test Elf', '{1}', 1, 1), creature('Test Orc', '{1}', 2, 2), basic('Plains')], []] });
    t.cast(0, 'Test Vision');
    expect(countNamed(t, 'Spirit')).toBe(2);
  });
  it('counts the opponents who really drew, not those who could not', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Deal', 'Each opponent draws a card, then you draw a card for each opponent who drew a card this way.'), spell('Test Deal Two', 'Each opponent draws a card, then you draw a card for each opponent who drew a card this way.')], [], []],
      battlefield: [[readCard('Test Rule', 'Enchantment', '{1}', "Each opponent can't draw more than one card each turn.")], [], []],
      libraries: [0, 1, 2].map(() => [basic('Plains'), basic('Plains'), basic('Plains'), basic('Plains')]),
    });
    t.cast(0, 'Test Deal');
    expect([0, 1, 2].map((s) => t.hand(s).length)).toStrictEqual([3, 1, 1]);
    t.cast(0, 'Test Deal Two');
    expect([0, 1, 2].map((s) => t.hand(s).length)).toStrictEqual([2, 1, 1]);
  });
  it('looks at how many counters were put on creatures', () => {
    const text = 'Put a +1/+1 counter on each creature you control. If you put two or more +1/+1 counters on creatures this way, draw a card.';
    const drawn = (n: number): number => {
      const t = playTable({ hands: [[spell('Test Speech', text)], []], battlefield: [['A', 'B', 'C'].slice(0, n).map((x) => creature('Test Elf ' + x, '{1}', 1, 1)), []], libraries: [[basic('Plains')], []] });
      t.cast(0, 'Test Speech');
      return t.hand(0).length;
    };
    expect([1, 2, 3].map(drawn)).toStrictEqual([0, 1, 1]);
  });
  it('is left by hand where nothing did it', () => {
    expect(read('Draw a card for each opponent who drew a card this way.')).not.toContain('understood');
    expect(read('Create a 3/2 red Spirit creature token for each nontoken creature you controlled that was destroyed this way.')).not.toContain('understood');
  });
});

describe('each creature that convoked this spell connives', () => {
  it('draws, discards and grows once for each of them, and no other creature does', () => {
    const t = playTable({
      hands: [[readCard('Test Scheme', 'Instant', '{2}{B}', 'Convoke\nDestroy target creature. Each creature that convoked this spell connives.'), creature('Test Ogre', '{5}', 4, 4), basic('Swamp')], []],
      battlefield: [[creature('Test Elf', '{1}', 1, 1), creature('Test Orc', '{1}', 2, 2), creature('Test Rat', '{1}', 1, 1)], [creature('Test Bat', '{1}', 1, 1)]],
      libraries: [[basic('Plains'), basic('Island'), basic('Forest')], []], pools: ['B', ''],
    });
    t.cast(0, 'Test Scheme', both(aimAt(['Test Bat']), (p, on) => (p.body.k !== 'chooseObjects' ? undefined
      : p.body.text.startsWith('Convoke') ? pick('Test Elf', 'Test Orc')(p, on) : pick(t.names(t.hand(0)).includes('Test Ogre') ? 'Test Ogre' : 'Swamp')(p, on))));
    expect([t.sc.find('Test Bat').zone, countersOf(t, 'Test Elf') + countersOf(t, 'Test Orc'), countersOf(t, 'Test Rat')]).toStrictEqual(['graveyard', 1, 0]);
    expect(t.names(t.sc.state.zones.library[0] ?? [])).toStrictEqual(['Forest']);
  });
  it('is read of creatures you control only', () => {
    expect(read('Each creature you control connives.')).toContain('understood');
    expect(read('Each creature your opponents control connives.')).not.toContain('understood');
  });
});
