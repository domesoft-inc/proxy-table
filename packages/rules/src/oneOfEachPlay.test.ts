// "If you control an artifact and an enchantment", "defending player controls no black permanents", and what follows
// them: played with invented cards (CR 608.2c, 115.1).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { fight, playTable, readCard, type Chooser } from './testing/play.js';

const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const charm = readCard('Test Charm', 'Enchantment', '{1}', '');
const bear = (name: string, cost = '{1}{G}'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', cost, '', '2/2');

it('both of two targets get what comes on top, only with one of each', () => {
  const young = readCard('Test Young', 'Instant', '{W}', 'Up to two target creatures each get +2/+2 until end of turn. If you control an artifact and an enchantment, those creatures also gain lifelink until end of turn.');
  for (const [mine, linked] of [[[relic, charm], true], [[relic, relic], false], [[charm], false]] as const) {
    const t = playTable({ hands: [[young], []], battlefield: [[...mine, bear('Test Bear'), bear('Test Cub')], []] });
    t.cast(0, 'Test Young', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear') }, { obj: t.sc.id('Test Cub') }]] } : undefined));
    for (const name of ['Test Bear', 'Test Cub']) {
      const d = chars(t.sc.state, t.sc.lib, t.sc.id(name));
      expect([d.power, d.keywords.includes('lifelink')]).toEqual([4, linked]);
    }
  }
});

it('the player who was the target loses the more life', () => {
  const shrine = readCard('Test Shrine', 'Creature — Spirit', '{G}', 'Whenever this creature attacks, if you control a green or white permanent, target player loses 1 life. If you control a green permanent and a white permanent, that player loses 3 life instead.', '1/1');
  const third: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 2 }]] } : undefined);
  for (const [more, life] of [[[], 39], [[bear('Test Lamb', '{W}')], 37]] as const) {
    const t = playTable({ players: 3, battlefield: [[shrine, ...more], [], []] });
    fight(t, [['Test Shrine', 1]], [], third);
    expect([t.life(0), t.life(1), t.life(2)]).toEqual([40, 39, life]);
  }
});

it('"for each {E} paid this way"', () => {
  const spike = readCard('Test Spike', 'Instant', '{U}', 'Choose target spell. You get {E}{E}, then you may pay any amount of {E}. Counter that spell unless its controller pays {1} for each {E} paid this way.');
  expect(spike.extra.map((a) => explainAbility(a)).join('')).toContain('pays {1} for each {E} paid this way');
  const song = readCard('Test Song', 'Instant', '{G}', 'You gain 3 life.');
  const life = (pool: string, paid: number): number => {
    const t = playTable({ hands: [[song], [spike]], pools: ['G' + pool, 'U'] });
    t.put(0, 'Test Song');
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Spike', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: paid } : p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Song') }]] } : undefined));
    return t.life(0);
  };
  expect([life('CC', 2), life('C', 2), life('C', 1)]).toEqual([43, 40, 43]);
});

it('none of a color among what the defending player controls', () => {
  const force = readCard('Test Force', 'Creature — Elemental', '{G}', 'Whenever this creature attacks, if defending player controls no black permanents, you gain 5 life.', '4/4');
  for (const [theirs, life] of [[[], 45], [[bear('Test Rat', '{B}')], 40]] as const) {
    const t = playTable({ players: 3, battlefield: [[force], [...theirs], [bear('Test Bat', '{B}')]] });
    fight(t, [['Test Force', 1]]);
    expect(t.life(0)).toBe(life);
  }
});
