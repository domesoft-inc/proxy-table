// What a permanent gives to the spells its controller casts, from invented card text: affinity (CR
// 702.41a), replicate (CR 702.56a), evoke (CR 702.74a), sunburst for the next one (CR 702.44a); and a
// trigger for a spell by what it targets (CR 115.1, 603.2).
import { describe, expect, it } from 'vitest';
import { playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';

const lib = [basic('Forest', 'Spare 1'), basic('Forest', 'Spare 2')];
const perm = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const beast = (name: string, type = 'Creature \u{2014} Elemental', cost = '{6}'): CardSpec => written(name, type, cost, '', { pt: '2/2' });
const count = (t: PlayTable, name: string): number => t.names(t.sc.state.zones.battlefield).filter((n) => n === name).length;

describe('what is read', () => {
  it.each([
    'Enchantment spells you cast have affinity for Auras.',
    'Artifact spells you cast have replicate {2}{U}.',
    'Elemental permanent spells you cast from your hand gain evoke {4} as you cast them.',
    'Whenever you cast an Aura spell that targets a modified permanent you control, draw a card.',
  ])('%s', (text) => { expect(() => perm('Test Reader', text)).not.toThrow(); });
  it.each([
    'Enchantment spells you cast have affinity for gladness.',
    'Artifact spells your opponents cast have replicate {2}.',
    'Whenever you cast a spell that targets only a creature you control, draw a card.',
  ])('not: %s', (text) => { expect(() => perm('Test Reader', text)).toThrow(); });
});

describe('affinity', () => {
  it('makes such a spell cheaper by one for each', () => {
    const relic = (n: string): CardSpec => written(n, 'Artifact', '{1}', '');
    const cast = (pool: string, artifacts: string[]): boolean => {
      const t = playTable({ pools: [pool, ''], battlefield: [[perm('Test Forge', 'Creature spells you cast have affinity for artifacts.'), ...artifacts.map(relic)], []], hands: [[beast('Test Ember', 'Creature', '{4}')], []] });
      try { t.cast(0, 'Test Ember'); } catch { return false; }
      return count(t, 'Test Ember') === 1;
    };
    expect([cast('CC', ['A1', 'A2']), cast('CC', ['A1']), cast('CCC', ['A1'])]).toStrictEqual([true, false, true]);
  });
});

describe('replicate', () => {
  const master = perm('Test Master', 'Artifact spells you cast have replicate {1}.');
  const twice: Chooser = (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined);
  it('copies the spell for each time it was paid, and each copy becomes a token (CR 707.10f)', () => {
    const t = playTable({ battlefield: [[master], []], hands: [[written('Test Gear', 'Artifact', '{1}', '')], []] });
    t.cast(0, 'Test Gear', twice);
    expect(count(t, 'Test Gear')).toBe(3);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('is asked of no other spell, and of nobody else', () => {
    const t = playTable({ battlefield: [[], [master]], hands: [[written('Test Gear', 'Artifact', '{1}', '')], []] });
    t.cast(0, 'Test Gear', twice);
    expect([count(t, 'Test Gear'), t.asked.some((p) => p.body.k === 'chooseNumber')]).toStrictEqual([1, false]);
  });
});

describe('evoke', () => {
  const giver = perm('Test Tide', 'Elemental permanent spells you cast from your hand gain evoke {1} as you cast them.');
  const table = (pool: string, mine: CardSpec[], card: CardSpec): PlayTable => playTable({ pools: [pool, ''], battlefield: [mine, []], hands: [[card], []], libraries: [lib, []] });
  it('casts an Elemental for the evoke cost; it is sacrificed when it enters', () => {
    const t = table('C', [giver], beast('Test Ember'));
    t.cast(0, 'Test Ember');
    expect([count(t, 'Test Ember'), t.names(t.sc.state.zones.graveyard[0]!)]).toStrictEqual([0, ['Test Ember']]);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('cast for its mana cost it stays', () => {
    const t = table('CCCCCC', [giver], beast('Test Ember'));
    t.cast(0, 'Test Ember', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    expect(count(t, 'Test Ember')).toBe(1);
  });
  it('not another creature, and not without the giver', () => {
    expect(() => table('C', [giver], beast('Test Ox', 'Creature \u{2014} Ox')).cast(0, 'Test Ox')).toThrow();
    expect(() => table('C', [], beast('Test Ember')).cast(0, 'Test Ember')).toThrow();
  });
});

describe('sunburst for the next artifact spell', () => {
  const array = readCard('Test Array', 'Artifact', '{1}', '{T}: Add one mana of any color. When you next cast an artifact spell this turn, that spell gains sunburst.');
  const enter = (card: CardSpec): Record<string, number> => {
    const t = playTable({ pools: ['WU', ''], battlefield: [[array], []], hands: [[card], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Array'), ability: 0, choice: 4 });
    t.cast(0, card.card.name);
    return Object.fromEntries(Object.entries(t.sc.state.objects[t.sc.id(card.card.name)]!.counters).filter(([, n]) => n > 0));
  };
  it('charge counters on an artifact, +1/+1 counters on an artifact creature: one for each color spent', () => {
    expect(enter(written('Test Gear', 'Artifact', '{3}', ''))).toStrictEqual({ charge: 3 });
    expect(enter(written('Test Golem', 'Artifact Creature \u{2014} Golem', '{3}', '', { pt: '1/1' }))).toStrictEqual({ '+1/+1': 3 });
  });
});

describe('a spell by what it targets', () => {
  const sage = perm('Test Sage', 'Whenever you cast an instant spell that targets a modified creature you control, draw a card.');
  const boost = readCard('Test Boost', 'Instant', '{1}', 'Target creature gets +1/+1 until end of turn.');
  const drawn = (counters: number, whose: 0 | 1): number => {
    const ox = beast('Test Ox', 'Creature \u{2014} Ox', '{1}');
    const t = playTable({ battlefield: [[sage, ...(whose === 0 ? [ox] : [])], whose === 1 ? [ox] : []], hands: [[boost], []], libraries: [lib, []] });
    if (counters > 0) t.sc.state.objects[t.sc.id('Test Ox')]!.counters = { '+1/+1': counters };
    t.cast(0, 'Test Boost');
    return t.hand(0).length;
  };
  it('draws for a modified creature of yours only', () => { expect([drawn(1, 0), drawn(0, 0), drawn(1, 1)]).toStrictEqual([1, 0, 0]); });
});
