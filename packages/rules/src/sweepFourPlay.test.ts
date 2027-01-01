// Rarely printed instructions, each in a game: played only during the next turn, two untap steps, what follows mana, what a permanent becomes, damage passed on (CR 205.1a, 502.3, 603.12, 605.1a, 611.2a, 614.9).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, creature, placed } from './testing/scenario.js';

const spell = (text: string, name = 'Test Spell') => readCard(name, 'Instant', '{1}', text);
const thing = (text: string, type = 'Creature — Scout', pt: string | undefined = '2/2') => readCard('Test Thing', type, '{1}', text, pt);
const now = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const nextTurn = (t: PlayTable): void => { const n = t.sc.state.turn.number; t.d.run((s) => s.turn.number > n && s.turn.step === 'main1' && s.turn.priority === s.turn.active, 600); };

describe('read', () => {
  it.each([
    'Exile the top card of your library. During your next turn, you may play that card.',
    "Tap target creature. It doesn't untap during its controller's next two untap steps.",
    'Target player chooses a card in their hand and discards the rest.',
    '~ deals damage to target creature equal to the number of creatures you control in excess of the number of creatures target opponent controls.',
    '~ deals X plus 1 damage divided as you choose among any number of targets.',
    'Target opponent sacrifices a creature of their choice for each creature put into your graveyard from the battlefield this turn.',
    'The next X damage that would be dealt to target creature, planeswalker, or player this turn is dealt to another target creature, planeswalker, or player instead.',
    'The next 2 damage that a source of your choice would deal to you and/or permanents you control this turn is dealt to any target instead.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Instant', text.includes('X') ? '{X}{R}' : '{1}', text.replaceAll('~', 'Test Spell')))).toEqual(['understood']));
  it.each([
    '{T}: Add {C}. When you do, mill two cards.',
    '{1}: If this creature is a Warrior, it becomes a Spirit Avatar with base power and toughness 8/8, flying, and first strike.',
    '{1}: If Test Thing is a Scout, it becomes a Halfling Rogue and gains "Whenever Test Thing deals combat damage to a player, draw a card."',
    '{0}: This permanent becomes an enchantment.',
    "{U}: Until end of turn, target artifact creature becomes blue and isn't an artifact.",
    "{0}: Until end of turn, this permanent becomes a 4/4 Spirit artifact creature that's no longer an Equipment.",
    "{1}: Test Thing deals 1 damage to target creature that's blocking it.",
    '{2}{R}: This creature deals 1 damage to target creature token, player, or planeswalker.',
    'Remove all +1/+1 counters from this creature: For each five counters removed this way, take an extra turn after this one.',
  ])('%s', (text) => expect(readings(thing(text))).toEqual(['understood']));
  it('not where the words leave something open', () => {
    expect(readings(written('Test Spell', 'Instant', '{1}', 'Test Spell deals damage to target creature equal to the number of creatures in excess of the number of creatures target opponent controls.'))).not.toEqual(['understood']);
    expect(written('Test Thing', 'Creature', '{1}', '{1}: It becomes a Halfling Rogue and gains "Whenever a moon rises, sing."', { pt: '1/1' }).extra.every((a) => a.conf === 'understood')).toBe(false);
  });
});

it('a card for the next turn only: not now, not in the turns of others', () => {
  const t = playedWhole({ hands: [[spell('Exile the top card of your library. During your next turn, you may play that card.')], []], libraries: [[readCard('Test Later', 'Instant', '{0}', 'You gain 3 life.'), ...Array.from({ length: 5 }, () => basic('Plains'))], Array.from({ length: 5 }, () => basic('Plains'))] });
  t.cast(0, 'Test Spell');
  expect(t.sc.find('Test Later').zone).toBe('exile');
  expect(() => t.cast(0, 'Test Later')).toThrow();
  nextTurn(t);
  t.d.pass(1);
  expect(() => t.cast(0, 'Test Later')).toThrow();
  nextTurn(t);
  t.cast(0, 'Test Later');
  expect(t.life(0)).toBe(43);
});

it('a creature stays tapped through two of its untap steps', () => {
  const lib = Array.from({ length: 9 }, () => basic('Plains'));
  const t = playedWhole({ battlefield: [[], [creature('Test Ogre', '{1}', 3, 3)]], hands: [[spell("Tap target creature. It doesn't untap during its controller's next two untap steps.")], []], libraries: [lib, lib] });
  t.cast(0, 'Test Spell', aimAt(['Test Ogre']));
  const seen: boolean[] = [];
  for (let i = 0; i < 3; i++) { nextTurn(t); seen.push(t.sc.find('Test Ogre').status.tapped); nextTurn(t); }
  expect(seen).toEqual([true, true, false]);
});

it('what follows the mana is an ability of its own', () => {
  const t = playedWhole({ battlefield: [[thing('{T}: Add {C}. When you do, Test Thing deals 1 damage to each opponent.')], []] });
  t.d.act(0, { t: 'activate', obj: t.sc.id('Test Thing'), ability: 0 } as never);
  // The mana is there at once; the damage waits on the stack.
  expect([t.life(1), t.sc.state.zones.stack.length]).toEqual([40, 1]);
  t.settle();
  expect(t.life(1)).toBe(39);
});

it('what a permanent becomes', () => {
  const t = playedWhole({ battlefield: [[thing('{1}: If Test Thing is a Scout, it becomes a Halfling Rogue and gains "{1}: You gain 1 life."\n{1}: If Test Thing is a Rogue, it becomes a Spirit with base power and toughness 8/8, flying, and first strike.')], []] });
  t.activate(0, 'Test Thing', 1);
  expect(now(t, 'Test Thing')).toMatchObject({ power: 2, subtypes: ['Scout'] });
  t.activate(0, 'Test Thing', 0);
  expect(now(t, 'Test Thing').subtypes).toEqual(['Halfling', 'Rogue']);
  t.activate(0, 'Test Thing', 2);
  expect(t.life(0)).toBe(41);
  t.activate(0, 'Test Thing', 1);
  expect(now(t, 'Test Thing')).toMatchObject({ power: 8, toughness: 8, subtypes: ['Spirit'] });
  const u = playedWhole({ battlefield: [[thing('{0}: This permanent becomes an enchantment.')], []] });
  u.activate(0, 'Test Thing', 0);
  expect(now(u, 'Test Thing')).toMatchObject({ types: ['enchantment'], subtypes: [] });
});

it('an excess, a share and a sacrifice', () => {
  const t = playedWhole({
    battlefield: [[creature('Test A', '{1}', 1, 1), creature('Test B', '{1}', 1, 1), creature('Test C', '{1}', 1, 1)], [creature('Test Ogre', '{1}', 3, 9)]],
    hands: [[spell('Test Spell deals damage to target creature equal to the number of creatures you control in excess of the number of creatures target opponent controls.'), spell('Destroy target creature.', 'Test Doom'),
      spell('Target opponent sacrifices a creature of their choice for each creature put into your graveyard from the battlefield this turn.', 'Test Justice')], []],
  });
  t.cast(0, 'Test Spell', aimAt(['Test Ogre'], [1]));
  expect(t.sc.find('Test Ogre').damage).toBe(2);
  t.cast(0, 'Test Doom', aimAt(['Test A']));
  t.cast(0, 'Test Justice');
  expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
});

it('all cards but one', () => {
  const t = playedWhole({ hands: [[spell('Target player chooses a card in their hand and discards the rest.')], ['A', 'B', 'C'].map((x) => creature('Test ' + x, '{1}', 1, 1))] });
  t.cast(0, 'Test Spell', both(aimAt([1]), pick('Test A', 'Test B')));
  expect(t.names(t.sc.state.zones.hand[1]!)).toEqual(['Test C']);
});

it('an extra turn for each five counters', () => {
  const t = playedWhole({ battlefield: [[placed(thing('Remove all +1/+1 counters from this creature: For each five counters removed this way, take an extra turn after this one.'), { counters: { '+1/+1': 9 } })], []], libraries: [Array.from({ length: 9 }, () => basic('Plains')), Array.from({ length: 9 }, () => basic('Plains'))] });
  t.activate(0, 'Test Thing', 0);
  expect([countersOf(t, 'Test Thing'), t.sc.state.turn.extraTurns.length]).toEqual([0, 1]);
});

it('damage of a source passed on, from the player or a creature', () => {
  const t = playedWhole({
    battlefield: [[creature('Test Cub', '{1}', 1, 3)], [readCard('Test Gun', 'Artifact', '{1}', '{1}: Test Gun deals 2 damage to any target.')]],
    hands: [[spell('The next 3 damage that a source of your choice would deal to you and/or creatures you control this turn is dealt to any target instead.')], []],
  });
  t.cast(0, 'Test Spell', both(aimAt([1]), pick('Test Gun')));
  t.d.pass(0);
  t.activate(1, 'Test Gun', 0, aimAt(['Test Cub']));
  t.d.pass(0);
  t.activate(1, 'Test Gun', 0, aimAt([0]));
  expect([t.sc.find('Test Cub').damage, t.life(0), t.life(1)]).toEqual([0, 39, 37]);
});
