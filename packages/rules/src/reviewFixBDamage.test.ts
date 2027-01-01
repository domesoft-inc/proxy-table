// What prevention is followed by (CR 615.5): a gain of life for each effect of its own, none where a player can't gain life, and no rad counters for who can't get counters.
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const balm = (name: string, n: number) => readCard(name, 'Instant', '{0}', 'Prevent the next ' + n + ' damage that would be dealt to you this turn. You gain life equal to the damage prevented this way.');
const zap = readCard('Test Zap', 'Instant', '{0}', 'Test Zap deals 3 damage to target player.');
const herb = readCard('Test Herb', 'Enchantment', '{1}', 'If you would gain life, you gain that much life plus 1 instead.');
const staff = readCard('Test Staff', 'Artifact', '{1}', 'Whenever you gain life, put a charge counter on ~.');
const drought = readCard('Test Drought', 'Enchantment', '{1}', "Players can't gain life.");
const angel = (name: string) => readCard(name, 'Creature — Angel', '{W}', 'If noncombat damage would be dealt to you, prevent that damage. You gain life equal to the damage prevented this way.', '1/1');
const calm = readCard('Test Calm', 'Enchantment', '{1}', "Players can't get counters.");
const shell = readCard('Test Shell', 'Creature — Mutant', '{2}', '~ enters with three +1/+1 counters on it.\nIf damage would be dealt to ~ while it has a +1/+1 counter on it, prevent that damage, remove that many +1/+1 counters from it, then give each player a rad counter for each +1/+1 counter removed this way.', '1/1');
const hit = readCard('Test Hit', 'Instant', '{0}', 'Test Hit deals 2 damage to target creature.');

describe('life gained for prevented damage', () => {
  it('is one gain for each shield (CR 615.5): a trigger for each, and "plus 1" for each', () => {
    const t = playTable({ hands: [[balm('Test Balm', 1), balm('Test Salve', 2), zap], []], battlefield: [[herb, staff], []] });
    t.cast(0, 'Test Balm');
    t.cast(0, 'Test Salve');
    t.cast(0, 'Test Zap', aimAt([0]));
    expect([t.life(0), t.sc.find('Test Staff').counters.charge]).toStrictEqual([45, 2]);
  });
  it('is one gain for one shield', () => {
    const t = playTable({ hands: [[balm('Test Balm', 3), zap], []], battlefield: [[herb, staff], []] });
    t.cast(0, 'Test Balm');
    t.cast(0, 'Test Zap', aimAt([0]));
    expect([t.life(0), t.sc.find('Test Staff').counters.charge]).toStrictEqual([44, 1]);
  });
  it('is nothing where players cannot gain life, and the damage is prevented all the same (CR 119.7)', () => {
    const shield = playTable({ hands: [[balm('Test Balm', 3), zap], []], battlefield: [[drought], []] });
    shield.cast(0, 'Test Balm');
    shield.cast(0, 'Test Zap', aimAt([0]));
    const static_ = playTable({ hands: [[zap], []], battlefield: [[drought, angel('Test Angel')], []] });
    static_.cast(0, 'Test Zap', aimAt([0]));
    expect([shield.life(0), static_.life(0)]).toStrictEqual([40, 40]);
  });
});

it.each([[true, [0, 0]], [false, [2, 2]]])('rad counters for what came off, with "players can\'t get counters": %s', (held, rads) => {
  const t = playTable({ hands: [[shell, hit], []], battlefield: [[creature('Test Ox', '{1}', 1, 1)], held ? [calm] : []] });
  t.cast(0, 'Test Shell');
  t.cast(0, 'Test Hit', aimAt(['Test Shell']));
  expect([t.sc.find('Test Shell').counters['+1/+1'], t.sc.find('Test Shell').damage, t.sc.state.players.map((p) => p.counters.rad ?? 0)]).toStrictEqual([1, 0, rads]);
});
