// Rarely printed instructions, each in a game: a payment asked for each permanent, damage prevented by what deals it, halves of X, a cost of two of one creature type, the creature chosen by the kicker (CR 118.12a, 205.3m, 601.2c, 609.7, 615.7).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const spell = (text: string, name = 'Test Spell', cost = '{0}') => readCard(name, 'Instant', cost, text);
const thing = (text: string, type = 'Creature — Scout', pt: string | undefined = '2/2', name = 'Test Thing') => readCard(name, type, '{0}', text, pt);
const bolt = (n: number, name = 'Test Bolt') => spell(name + ' deals ' + n + ' damage to any target.', name);
const at = (t: PlayTable, n: string) => t.sc.find(n).zone;

describe('read', () => {
  it.each([
    'For each land, destroy that land unless any player pays 1 life.',
    "For each Spirit, return it to its owner's hand unless that player pays {3}.",
    "Return all creatures blocking or blocked by target creature to their owner's hand.",
    'Each time target permanent would deal damage to a permanent or player this turn, it deals double that damage to that permanent or player instead.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Instant', '{1}', text))).toEqual(['understood']));
  it.each([
    '{2}: Prevent the next 1 damage that would be dealt by this creature this turn.',
    '{4}{W}: Prevent all damage that would be dealt to this creature by target creature this turn.',
    '{X}, {T}: This creature deals half X damage, rounded down, to any target, and half X damage, rounded up, to you.',
    'Tap two untapped creatures you control that share a creature type: You gain 1 life.',
  ])('%s', (text) => expect(readings(thing(text))).toEqual(['understood']));
});

it('each land is paid for on its own, by anybody', () => {
  const t = playedWhole({ hands: [[spell('For each land, destroy that land unless any player pays 1 life.')], []], battlefield: [[basic('Plains'), basic('Island')], [basic('Swamp')]] });
  let asked = 0;
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: asked++ === 0 } : undefined));
  expect(['Plains', 'Island', 'Swamp'].filter((n) => at(t, n) === 'battlefield')).toHaveLength(1);
  expect(t.life(0) + t.life(1)).toBe(79);
});

it('a shield of 1 against what ~ itself deals, and only that', () => {
  const t = playedWhole({ battlefield: [[thing('{0}: Prevent the next 1 damage that would be dealt by this creature this turn.\n{0}: This creature deals 3 damage to any target.')], []], hands: [[bolt(3)], []] });
  t.activate(0, 'Test Thing', 0);
  t.cast(0, 'Test Bolt', aimAt([1]));
  expect(t.life(1)).toBe(37);
  t.activate(0, 'Test Thing', 1, aimAt([1]));
  expect(t.life(1)).toBe(35);
  t.activate(0, 'Test Thing', 1, aimAt([1]));
  expect(t.life(1)).toBe(32);
});

it('all damage to ~ by one creature, and no other damage', () => {
  const ping = (name: string) => thing('{0}: ' + name + ' deals 1 damage to any target.', 'Creature — Ogre', '3/3', name);
  const t = playedWhole({ battlefield: [[thing('{0}: Prevent all damage that would be dealt to this creature by target creature this turn.', 'Creature — Wall', '0/9'), ping('Test Ogre'), ping('Test Giant')], []] });
  t.activate(0, 'Test Thing', 0, aimAt(['Test Ogre']));
  t.activate(0, 'Test Ogre', 0, aimAt(['Test Thing']));
  expect(t.sc.find('Test Thing').damage).toBe(0);
  t.activate(0, 'Test Giant', 0, aimAt(['Test Thing']));
  expect(t.sc.find('Test Thing').damage).toBe(1);
  t.activate(0, 'Test Ogre', 0, aimAt([1]));
  expect(t.life(1)).toBe(39);
});

it('five in halves: two to the target, three to you', () => {
  const t = playedWhole({ battlefield: [[thing('{X}, {T}: This creature deals half X damage, rounded down, to any target, and half X damage, rounded up, to you.')], []], pools: ['CCCCC', ''] });
  t.activate(0, 'Test Thing', 0, (p, table) => (p.body.k === 'x' ? { k: 'x', x: 5 } : aimAt([1])(p, table)));
  expect([t.life(0), t.life(1)]).toEqual([37, 38]);
});

it('two creatures of one type pay, a changeling is of any, two strangers do not', () => {
  const plain = (name: string, kind: string, text = '') => readCard(name, 'Creature — ' + kind, '{1}', text, '2/2');
  const well = readCard('Test Well', 'Artifact', '{1}', 'Tap two untapped creatures you control that share a creature type: You gain 1 life.');
  for (const [pair, life] of [[[plain('Test A', 'Elf Scout'), plain('Test B', 'Elf Druid')], 41], [[plain('Test A', 'Elf'), plain('Test B', 'Shapeshifter', 'Changeling')], 41], [[plain('Test A', 'Elf'), plain('Test B', 'Goblin')], 40]] as const) {
    const t = playedWhole({ battlefield: [[well, ...pair], []] });
    if (life === 41) t.activate(0, 'Test Well', 0); else expect(() => t.activate(0, 'Test Well', 0)).toThrow();
    expect(t.life(0)).toBe(life);
  }
});

it('double damage from the target for the turn', () => {
  const t = playedWhole({ battlefield: [[thing('{0}: This creature deals 2 damage to any target.')], []], hands: [[spell('Each time target permanent would deal damage to a permanent or player this turn, it deals double that damage to that permanent or player instead.')], []] });
  t.cast(0, 'Test Spell', aimAt(['Test Thing']));
  t.activate(0, 'Test Thing', 0, aimAt([1]));
  t.activate(0, 'Test Thing', 0, aimAt([1]));
  expect(t.life(1)).toBe(32);
});

it('the small creature, or any when kicked', () => {
  const text = 'Kicker {3}\nChoose target creature with mana value 3 or less. If this spell was kicked, instead choose target creature. Exile the chosen creature, then its controller gains life equal to its mana value.';
  const game = (pool: string) => playedWhole({ battlefield: [[], [creature('Test Cub', '{2}', 2, 2), creature('Test Giant', '{5}', 5, 5)]], hands: [[spell(text)], []], pools: [pool, ''] });
  const plain = game('');
  plain.cast(0, 'Test Spell', aimAt(['Test Cub']));
  expect([at(plain, 'Test Cub'), plain.life(1)]).toEqual(['exile', 42]);
  const kicked = game('CCC');
  kicked.cast(0, 'Test Spell', (p, t) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt(['Test Giant'])(p, t)));
  expect([at(kicked, 'Test Giant'), kicked.life(1)]).toEqual(['exile', 45]);
});
