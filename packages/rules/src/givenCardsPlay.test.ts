// Keywords given to cards in every hand, to cards wherever but on the battlefield, to spells by the mana spent or their colors, and to Equipment (CR 611.3a, 702).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { countNamed, pick, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const has = (text: string) => readCard('Test Giver', 'Enchantment', '{1}', text);
const SLIVERS = "Each Sliver card in each player's hand has slivercycling {3}.";
const MAD = "Each Vampire creature card you own that isn't on the battlefield has madness. The madness cost is equal to its mana cost.";
const SPLIT = 'Each spell you cast has split second if mana from an artifact was spent to cast it.';
const THREE = "Each spell you cast that's exactly three colors has replicate {3}.";
const LIVING = 'Each Equipment you control has living weapon.';
const ox = creature('Test Ox', '{1}', 2, 2);

describe('keywords given to cards and spells', () => {
  it.each([SLIVERS, MAD, SPLIT, THREE, LIVING, "Cards in each player's hand have cycling {2}."])('%s', (text) => expect(readings(written('Test Giver', 'Enchantment', '{1}', text))).toEqual(['understood']));
  it('a card in the hand of another player is cycled for one of its kind', () => {
    const sliver = written('Test Sliver', 'Creature — Sliver', '{9}', '', { pt: '1/1' });
    const t = playedWhole({ battlefield: [[], [has(SLIVERS)]], hands: [[sliver], []], libraries: [[ox, written('Test Other Sliver', 'Creature — Sliver', '{9}', '', { pt: '1/1' }), ox], []], pools: ['CCC', ''] });
    t.activate(0, 'Test Sliver', 1, pick('Test Other Sliver'));
    expect(t.sc.find('Test Other Sliver').zone).toBe('hand');
    expect(t.sc.find('Test Sliver').zone).toBe('graveyard');
  });
  it('a discarded one may be cast for its mana cost from exile', () => {
    const bat = written('Test Bat', 'Creature — Vampire', '{B}', '', { pt: '2/1' });
    const t = playedWhole({ battlefield: [[has(MAD), basic('Swamp'), readCard('Test Pit', 'Artifact', '{1}', 'Discard a card: You gain 1 life.')], []], hands: [[bat], []] });
    t.activate(0, 'Test Pit', 0, say(true));
    expect(t.sc.find('Test Bat').zone).toBe('battlefield');
  });
  it('split second only with mana from an artifact', () => {
    for (const [source, split] of [[readCard('Test Stone', 'Artifact', '{1}', '{T}: Add {G}.'), true], [basic('Forest'), false]] as const) {
      const t = playedWhole({ pools: ['', ''], battlefield: [[has(SPLIT), source], []], hands: [[creature('Test Elk', '{G}', 2, 2)], []] });
      const id = t.put(0, 'Test Elk');
      expect(chars(t.sc.state, t.sc.lib, id).keywords.includes('splitSecond')).toBe(split);
    }
  });
  it('a spell of three colors is replicated', () => {
    const t = playedWhole({ pools: ['RGBCCC', ''], battlefield: [[has(THREE)], []], hands: [[readCard('Test Bolt', 'Sorcery', '{R}{G}{B}', 'You gain 3 life.')], []] });
    t.cast(0, 'Test Bolt', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.life(0)).toBe(46);
  });
  it('an Equipment that enters brings its Germ', () => {
    const t = playedWhole({ pools: ['C', ''], battlefield: [[has(LIVING)], []], hands: [[readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {2}')], []] });
    t.cast(0, 'Test Blade');
    expect(countNamed(t, 'Phyrexian Germ') + countNamed(t, 'Germ')).toBe(1);
    expect(t.sc.find('Test Blade').attachedTo).not.toBeNull();
  });
});
