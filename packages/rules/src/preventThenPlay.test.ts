// What follows damage that is prevented (CR 615.5) and damage dealt to another creature instead
// (CR 614.9), played from invented card text.
import { describe as suite, expect, it } from 'vitest';
import { aimAt, both, countNamed, countersOf, fight, playTable, readings, written } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const deck = (tag: string, n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const libraries = [deck('A'), deck('B')];
const ink = written('Test Ink Wall', 'Instant', '{3}', 'Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a 2/1 white and black Inkling creature token with flying.');
const pair = written('Test Pair of Guards', 'Creature \u{2014} Human', '{2}{W}', 'Flash\nWhen ~ enters, choose target creature you control. If damage would be dealt to that creature this turn, prevent that damage and put that many +1/+1 counters on it.'.replace('~', 'Test Pair of Guards'), { pt: '1/1' });
const hero = written('Test Last Stand', 'Instant', '{1}{W}', 'Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead. When that creature dies this turn, put its counters on up to one target creature you control and draw a card.');
const zap = written('Test Zap', 'Instant', '{R}', 'Test Zap deals 3 damage to any target.');
const quake = written('Test Quake', 'Sorcery', '{R}', 'Test Quake deals 2 damage to each creature and each player.');

suite('what follows prevented damage', () => {
  it('is read whole; the same words of another kind of shield are not', () => {
    for (const c of [ink, pair, hero]) expect(new Set(readings(c))).toStrictEqual(new Set(['understood']));
    expect(readings(written('Test Odd', 'Instant', '{1}', 'Prevent the next 3 damage that would be dealt to you this turn. For each 1 damage prevented this way, create a 2/1 white Inkling creature token.'))).not.toContain('understood');
    expect(readings(written('Test Odd', 'Instant', '{1}', 'If damage would be dealt to that creature this turn, prevent half that damage and put that many +1/+1 counters on it.'))).not.toContain('understood');
  });

  it('a token for each 1 combat damage, and none for other damage, which is dealt', () => {
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[ink], [zap]], battlefield: [[], [creature('Test Big', '{4}', 4, 4), creature('Test Small', '{1}', 1, 1)]], libraries });
    t.d.pass(1);
    t.cast(0, 'Test Ink Wall');
    t.cast(1, 'Test Zap', aimAt([0]));
    expect([t.life(0), countNamed(t, 'Inkling')]).toStrictEqual([37, 0]);
    fight(t, [['Test Big', 0], ['Test Small', 0]]);
    expect([t.life(0), countNamed(t, 'Inkling')]).toStrictEqual([37, 5]);
  });

  it('counters on the creature chosen, this turn only', () => {
    const t = playTable({ hands: [[pair], [zap]], battlefield: [[creature('Test Ward', '{1}', 2, 2)], []], libraries });
    t.cast(0, 'Test Pair of Guards', aimAt(['Test Ward']));
    t.d.pass(0);
    t.cast(1, 'Test Zap', aimAt(['Test Ward']));
    expect([t.sc.find('Test Ward').damage, countersOf(t, 'Test Ward')]).toStrictEqual([0, 3]);
  });
});

suite('damage dealt to one creature instead', () => {
  it('all of it, to the player and to each other creature; its counters go on as it dies', () => {
    const t = playTable({
      hands: [[hero, quake], [zap]], libraries,
      battlefield: [[{ ...creature('Test Martyr', '{4}', 2, 7) }, creature('Test Friend', '{1}', 1, 1)], [creature('Test Foe', '{1}', 3, 3)]],
    });
    const id = t.sc.id('Test Martyr');
    (t.sc.state.objects[id] as { counters: Record<string, number> }).counters = { '+1/+1': 1 };
    const cards = t.hand(0).length;
    t.cast(0, 'Test Last Stand', aimAt(['Test Martyr']));
    t.cast(0, 'Test Quake', both(aimAt(['Test Friend'])));
    // Two each for the player, the friend and itself: six on an eight-toughness creature.
    expect([t.life(0), t.life(1), t.sc.find('Test Martyr').damage, t.sc.find('Test Friend').damage, t.sc.find('Test Foe').damage]).toStrictEqual([40, 38, 6, 0, 2]);
    t.d.pass(0);
    t.cast(1, 'Test Zap', (prompt, u) => aimAt([prompt.seat === 1 ? 0 : 'Test Friend'])(prompt, u));
    expect([t.life(0), t.sc.find('Test Martyr').zone]).toStrictEqual([40, 'graveyard']);
    expect(countersOf(t, 'Test Friend')).toBe(1);
    expect(t.hand(0).length).toBe(cards - 2 + 1);
  });
});
