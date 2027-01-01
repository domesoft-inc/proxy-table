// Wordings of one card each that say what the reader knows in other words: played once (CR 107.1b, 115.1, 614.1a, 615.5).
import { expect, it } from 'vitest';
import { aimAt, countNamed, countersOf, fight, playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);

it('as many tokens as they have fewer lands, and none when they have more', () => {
  const trolls = readCard('Wake', 'Sorcery', '{0}', 'Choose target opponent. If they control fewer lands than you, create a number of 4/4 green Troll Warrior creature tokens with trample equal to the difference.');
  const made = (mine: number, theirs: number): number => {
    const lands = (n: number) => Array.from({ length: n }, () => basic('Forest'));
    const t = playedWhole({ hands: [[trolls], []], battlefield: [lands(mine), lands(theirs)] });
    t.cast(0, 'Wake');
    return countNamed(t, 'Troll Warrior');
  };
  expect([made(3, 1), made(1, 3)]).toEqual([2, 0]);
});

it('a card of the graveyard goes for each damage prevented', () => {
  const coil = readCard('Coil', 'Artifact', '{0}', 'If damage would be dealt to you, prevent that damage. Exile a card from your graveyard for each 1 damage prevented this way.');
  const t = playedWhole({ battlefield: [[ox], [coil]], graveyards: [[], [basic('Forest'), basic('Island'), basic('Swamp')]] });
  fight(t, [['Ox', 1]]);
  expect([t.life(1), t.sc.state.zones.graveyard[1]?.length]).toEqual([40, 1]);
});

it('two more damage by a red spell or a red planeswalker', () => {
  const glove = readCard('Glove', 'Artifact', '{0}', 'If a red instant or sorcery spell you control or a red planeswalker you control would deal damage to a permanent or player, it deals that much damage plus 2 to that permanent or player instead.');
  const bolt = (name: string, cost: string) => readCard(name, 'Instant', cost, name + ' deals 1 damage to any target.');
  const t = playedWhole({ hands: [[bolt('Ember', '{R}'), bolt('Chill', '{U}')], []], battlefield: [[glove], []] });
  t.cast(0, 'Ember', aimAt([1]));
  t.cast(0, 'Chill', aimAt([1]));
  expect(t.life(1)).toBe(36);
});

it('a counter on it and one on another attacker, which cannot be blocked', () => {
  const prime = readCard('Prime', 'Creature — Beast', '{0}', 'Whenever this creature attacks, put a +1/+1 counter on it and a +1/+1 counter on up to one other target attacking creature. That creature can\'t be blocked this turn.', '1/1');
  const t = playedWhole({ battlefield: [[prime, ox], []] });
  fight(t, [['Prime', 1], ['Ox', 1]], [], aimAt(['Ox']));
  expect([countersOf(t, 'Prime'), countersOf(t, 'Ox'), t.life(1)]).toEqual([1, 1, 35]);
});

it('a Clue for each nonland card revealed, then a card for everybody', () => {
  const seeker = readCard('Seeker', 'Creature — Human', '{0}', 'Whenever this creature attacks, each player reveals the top card of their library. For each nonland card revealed this way, you investigate. Then each player draws a card.', '1/1');
  const t = playedWhole({ battlefield: [[seeker], []], libraries: [[ox], [basic('Forest')]] });
  fight(t, [['Seeker', 1]]);
  expect([countNamed(t, 'Clue'), t.names(t.hand(0)), t.names(t.hand(1))]).toEqual([1, ['Ox'], ['Forest']]);
});

it('an artifact, an enchantment or anything legendary, and nothing else', () => {
  const rob = readCard('Rob', 'Sorcery', '{0}', 'Return target artifact, enchantment, or legendary card from your graveyard to your hand.');
  const t = playedWhole({ hands: [[rob], []], graveyards: [[ox, readCard('King', 'Legendary Creature — Human', '{2}', '', '2/2'), readCard('Relic', 'Artifact', '{2}', '')], []] });
  let offered: string[] = [];
  t.cast(0, 'Rob', (p, table) => { if (p.body.k === 'targets') offered = table.names(p.body.legal.flat().flatMap((c) => ('obj' in c ? [c.obj] : []))); return aimAt(['King'])(p, table); });
  expect(t.names(t.hand(0))).toEqual(['King']);
  expect(offered.sort()).toEqual(['King', 'Relic']);
});
