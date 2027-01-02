// How permanents enter, what a resolving spell counts and how the layers order: findings put off from a review of the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, playTable, readCard, say } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, placed } from './testing/scenario.js';

const spell = (text: string, name = 'Test Spell'): CardSpec => readCard(name, 'Sorcery', '{0}', text);
const d = (t: PlayTable, id: string) => chars(t.sc.state, t.sc.lib, id);
const mine = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => d(t, id).controller === 0).map((id) => d(t, id).name).sort();

describe('"creatures you control enter as a copy of ~" (CR 614.12, 616.1)', () => {
  const essence = (name: string, n: number): CardSpec => readCard(name, 'Creature — Avatar', '{0}', 'Creatures you control enter as a copy of ' + name + '.', n + '/' + n);
  it('also of what is a creature only there', () => {
    const forge = readCard('Test Forge', 'Enchantment', '{1}', 'Noncreature artifacts you control are artifact creatures with power and toughness each equal to their mana value.');
    const t = playTable({ hands: [[readCard('Test Rock', 'Artifact', '{2}', '')], []], battlefield: [[forge, essence('Test Essence', 6)], []] });
    t.cast(0, 'Test Rock');
    expect(mine(t)).toStrictEqual(['Test Essence', 'Test Essence', 'Test Forge']);
  });
  it('of two of them the controller says which stands, whatever came first', () => {
    for (const want of ['Test Essence', 'Test Spirit']) for (const order of [[6, 3], [3, 6]]) {
      const two = order.map((n) => essence(n === 6 ? 'Test Essence' : 'Test Spirit', n));
      const t = playTable({ hands: [[creature('Test Ox', '{0}', 2, 2)], []], battlefield: [two, []] });
      t.cast(0, 'Test Ox', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => d(t, id).name === want).slice(0, 1) } : undefined));
      expect(mine(t).filter((n) => n === want)).toHaveLength(2);
    }
  });
  it('two that make the same of it are not asked about', () => {
    const t = playTable({ hands: [[creature('Test Ox', '{0}', 2, 2)], []], battlefield: [[essence('Test Essence', 6), essence('Test Essence', 6)], []] });
    t.cast(0, 'Test Ox');
    expect([mine(t).length, t.asked.filter((p) => p.body.k === 'chooseObjects').length]).toStrictEqual([3, 0]);
  });
});

it('a token without a mana cost that embalm did not make was not embalmed (CR 702.128a)', () => {
  const faces = readCard('Test Faces', 'Creature — Shapeshifter', '{2}{U}', "You may have this creature enter as a copy of any creature on the battlefield, except if this creature was embalmed, the token has no mana cost, it's white, and it's a Zombie in addition to its other types.\nEmbalm {U}", '0/0');
  const t = playTable({ hands: [[spell('Create a token that is a copy of target creature card in a graveyard, except it has no mana cost.')], []], graveyards: [[faces], []], battlefield: [[], [creature('Test Ox', '{1}{G}', 3, 3)]] });
  t.cast(0, 'Test Spell', both(aimAt(['Test Faces']), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
  const [id] = t.sc.state.zones.battlefield.filter((x) => t.sc.state.objects[x]!.kind === 'token');
  expect([d(t, id!).name, d(t, id!).colors, d(t, id!).subtypes.includes('Zombie')]).toStrictEqual(['Test Ox', ['G'], false]);
});

it('a creature that a permission makes a Vampire is one as it enters (CR 614.12)', () => {
  const ring = readCard('Test Ring', 'Artifact', '{1}', '{T}: You may cast a creature spell from your graveyard this turn. If you do, it enters with a finality counter on it and is a Vampire in addition to its other types.');
  const lord = readCard('Test Lord', 'Creature — Vampire', '{1}', 'Each other Vampire you control enters with an additional +1/+1 counter on it.', '2/2');
  const t = playTable({ battlefield: [[ring, lord], []], graveyards: [[creature('Test Ox', '{1}', 2, 2)], []] });
  t.activate(0, 'Test Ring', 0);
  t.cast(0, 'Test Ox', say(true));
  expect([d(t, t.sc.id('Test Ox')).subtypes.includes('Vampire'), countersOf(t, 'Test Ox'), countersOf(t, 'Test Ox', 'finality')]).toStrictEqual([true, 1, 1]);
});

it('a card that would enter face down is a nontoken creature that was not cast too (CR 708.2a, 614.12)', () => {
  const priest = readCard('Test Priest', 'Creature — Cleric', '{W}', "If a nontoken creature would enter and it wasn't cast, exile it instead.", '2/2');
  const t = playTable({ hands: [[spell('Manifest the top card of your library.')], []], battlefield: [[priest], []], libraries: [[basic('Forest'), basic('Swamp')], []] });
  const before = t.sc.state.zones.library[0]!.length;
  t.cast(0, 'Test Spell');
  expect([mine(t), t.sc.state.zones.exile.length, before - t.sc.state.zones.library[0]!.length]).toStrictEqual([['Test Priest'], 1, 1]);
});

it('a spell that exiled itself while it resolves is no spell to count (CR 608.2c, 400.7)', () => {
  const t = playTable({ hands: [[spell('Exile ~. You gain life equal to the number of spells you control.')], []] });
  t.cast(0, 'Test Spell');
  expect([t.life(0), t.sc.find('Test Spell').zone]).toStrictEqual([40, 'exile']);
  const u = playTable({ hands: [[spell('You gain life equal to the number of spells you control.')], []] });
  u.cast(0, 'Test Spell');
  expect(u.life(0)).toBe(41);
});

it('what is attached to creatures waits for what makes the host one (CR 613.8a)', () => {
  const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
  const types = (first: 'host' | 'blade'): boolean => {
    const t = playTable({ battlefield: [[readCard('Test Golem', 'Artifact', '{2}', ''), placed(blade, { attachedTo: 'Test Golem' })], []] });
    const make = (who: 'host' | 'blade', timestamp: number): void => void t.sc.state.effects.push({
      id: who, layer: '4', timestamp, source: null, controller: 0,
      affected: who === 'host' ? { locked: [t.sc.id('Test Golem')] } : { filter: { subtypes: ['Equipment'], attachedTo: 'yourCreature' } },
      modify: { k: 'addTypes', supertypes: [], types: ['creature'], subtypes: [] }, cda: false, duration: 'permanent', createdTurn: 1, origin: 'resolved',
    });
    make(first, 1000); make(first === 'host' ? 'blade' : 'host', 1001);
    return d(t, t.sc.id('Test Blade')).types.includes('creature');
  };
  expect([types('host'), types('blade')]).toStrictEqual([true, true]);
});
