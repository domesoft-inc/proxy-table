// Readings played because their compiled form alone does not show which card or amount is meant: "that creature" of an
// Equipment's fight (CR 509.3), "all other Nightmare tokens" after one is made (CR 608.2h), "that many" and "that much".
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, countersOf, fight, playTable, readCard, readings } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const bear = (name: string, pt = '2/2', text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{1}', text, pt);

describe('at the table', () => {
  it.each([[0], [1]])('an Equipment\'s "that creature" is the one across, attacking or blocking (%s)', (holder) => {
    const stake = readCard('Test Stake', 'Artifact — Equipment', '{1}', 'Whenever equipped creature blocks or becomes blocked by a Bear, destroy that creature.\nEquip {1}');
    expect(readings(stake)).not.toContain('none');
    const sides = [[bear('Test Attacker', '0/9')], [bear('Test Blocker', '0/9')]];
    const bearer = holder === 0 ? 'Test Attacker' : 'Test Blocker';
    const t = playTable({ battlefield: sides.map((cards, i) => (i === holder ? [...cards, placed(stake, { attachedTo: bearer })] : cards)) });
    fight(t, [['Test Attacker', 1]], [['Test Blocker', 'Test Attacker']]);
    expect([t.sc.find('Test Attacker').zone, t.sc.find('Test Blocker').zone]).toStrictEqual(holder === 0 ? ['battlefield', 'graveyard'] : ['graveyard', 'battlefield']);
  });
  it('all other Nightmare tokens: the one just made stays', () => {
    const maker = readCard('Test Maker', 'Creature — Demon', '{1}', "{0}: Exile target creature card from a graveyard. Create a token that's a copy of it, except it's a Nightmare in addition to its other types. Then exile all other Nightmare tokens you control.", '2/2');
    const t = playTable({ battlefield: [[maker], []], graveyards: [[bear('Test One'), bear('Test Two')], []] });
    t.activate(0, 'Test Maker', 0, aimAt(['Test One']));
    expect(countNamed(t, 'Test One')).toBe(1);
    t.activate(0, 'Test Maker', 0, aimAt(['Test Two']));
    expect([countNamed(t, 'Test One'), countNamed(t, 'Test Two')]).toStrictEqual([0, 1]);
  });
  it('"with one or more counters on it dies, exile that many": the counters it had', () => {
    const urchin = bear('Test Urchin', '3/4', 'Whenever a creature you control with one or more counters on it dies, exile that many cards from the top of your library. Until your next end step, you may play those cards.');
    const end = readCard('Test End', 'Instant', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[end]], battlefield: [[urchin, placed(bear('Test Cub'), { counters: { '+1/+1': 2, charge: 1 } })], []], libraries: [[1, 2, 3, 4, 5].map(() => basic('Forest')), []] });
    t.cast(0, 'Test End', aimAt(['Test Cub']));
    expect(t.sc.state.zones.exile.length).toBe(3);
  });
  it('"mana value equal to the number of doom counters, deals that much damage"', () => {
    const doom = readCard('Test Gloom', 'Enchantment', '{2}', 'Whenever you cast a spell with mana value equal to the number of doom counters on Test Gloom, Test Gloom deals that much damage to any target. Then put a doom counter on Test Gloom.');
    const t = playTable({ hands: [[bear('Test Cub')], []], battlefield: [[placed(doom, { counters: { doom: 1 } })], []] });
    const before = t.life(1);
    t.cast(0, 'Test Cub', aimAt([1]));
    expect([before - t.life(1), countersOf(t, 'Test Gloom', 'doom')]).toStrictEqual([1, 2]);
  });
});
