// Static abilities, replacement effects and combat restrictions played a second time against the rules they come
// from: what other effects do to a permanent is not copied with it, a rule about other attacking creatures asks
// whom each of them attacks, and an exception said of one kind only is no condition on the others.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { aimAt, blockChoices, countersOf, fight, pick, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const bear = (name = 'Test Bear', cost = '{1}{G}') => creature(name, cost, 2, 2, { subtypes: ['Bear'] });
const see = (t: PlayTable, id: string) => chars(t.sc.state, t.sc.lib, id);
const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
/** Who may block the creature called name, of all the players who are attacked. */
const blockers = (t: PlayTable, attacks: [string, number][], name: string): string[] => {
  const got = new Set<string>();
  fight(t, attacks);
  for (const p of t.asked) if (p.body.k === 'blockers') for (const o of p.body.options) if (names(t, o.canBlock).includes(name)) got.add(names(t, [o.id])[0] as string);
  return [...got].sort();
};
const names = (t: PlayTable, ids: readonly string[]): string[] => ids.map((id) => t.sc.state.objects[id] ? t.names([id])[0] as string : '');
const says = (type: string, text: string, pt?: string): string[] => readCard('Test Notion', type, '{1}', text, pt).extra.map((a) => explainAbility(a).replace(/\.$/, ''));

describe('entering as a copy that keeps something of its own card (CR 707.2, 707.9b)', () => {
  const mimic = (words: string, pt: string, more = '') => readCard('Test Mimic', 'Creature — Shapeshifter', '{U}', 'You may have Test Mimic enter as a copy of a creature you control, except ' + words + more, pt);
  const banner = readCard('Test Banner', 'Enchantment', '{W}', 'Creatures you control get +1/+1 and have flying.');
  const enter = (card: ReturnType<typeof mimic>) => {
    const t = playTable({ battlefield: [[bear(), banner], []], hands: [[card, readCard('Test Naught', 'Instant', '{W}', 'Destroy target enchantment.')], []] });
    const there = new Set(t.sc.state.zones.battlefield);
    t.cast(0, 'Test Mimic', pick('Test Bear'));
    return { t, id: t.sc.state.zones.battlefield.find((x) => !there.has(x)) as string };
  };
  it('counts a bonus from elsewhere once', () => {
    const { t, id } = enter(mimic("its power and toughness are equal to Test Mimic's power and toughness.", '7/5'));
    expect([see(t, id).power, see(t, id).toughness]).toStrictEqual([8, 6]);
  });
  it('loses what another permanent gave it when that is gone, and keeps its own', () => {
    const { t, id } = enter(mimic("it has Test Mimic's other abilities.", '0/0', '\nVigilance'));
    expect([...see(t, id).keywords].sort()).toStrictEqual(['flying', 'vigilance']);
    t.cast(0, 'Test Naught', aimAt(['Test Banner']));
    expect(see(t, id).keywords).toStrictEqual(['vigilance']);
  });
});

describe('attackers and the player each of them attacks (CR 508.5a, 509.1b)', () => {
  const guide = readCard('Test Guide', 'Creature — Dryad', '{G}', "Each creature you control can't be blocked as long as defending player controls an artifact land.", '1/1');
  const forge = readCard('Test Forge', 'Artifact Land', '', '{T}: Add {R}.');
  const table = () => playTable({ players: 3, pools: ['', '', ''], battlefield: [[guide, bear('A'), bear('B')], [forge, bear('Wall One')], [bear('Wall Two')]] });
  it('holds of the creature that attacks the one with the land, while the one that says it stays home', () => {
    expect(blockers(table(), [['A', 1], ['B', 2]], 'A')).toStrictEqual([]);
    expect(blockers(table(), [['A', 1], ['B', 2]], 'B')).toStrictEqual(['Wall Two']);
  });
  it('does not follow the player whom the one that says it attacks', () => {
    expect(blockers(table(), [['Test Guide', 1], ['B', 2]], 'B')).toStrictEqual(['Wall Two']);
    expect(blockers(table(), [['Test Guide', 1], ['B', 2]], 'Test Guide')).toStrictEqual([]);
  });
  it('asks each player before the attack: more creatures than the one attacked', () => {
    const goon = readCard('Test Goon', 'Creature — Goblin', '{R}', "This creature can't attack unless you control more creatures than defending player.", '6/6');
    const run = (seat: number): boolean => refused(() => fight(playTable({ players: 3, pools: ['', '', ''], battlefield: [[goon, bear('A')], [bear('C'), bear('D')], [bear('E')]] }), [['Test Goon', seat]]));
    expect([run(1), run(2)]).toStrictEqual([true, false]);
  });
  it('a player already attacked is not attacked again in the next combat of the turn', () => {
    const razer = readCard('Test Razer', 'Creature — Orc', '{R}', "Whenever this creature deals combat damage to a player, untap each creature you control. After this phase, there is an additional combat phase.\nThis creature can't attack a player it has already attacked this turn.", '4/4');
    const t = playTable({ players: 3, pools: ['', '', ''], battlefield: [[razer], [], []] });
    // It hits, and the combat that follows asks again who attacks whom: not that player, but the other one.
    expect(() => fight(t, [['Test Razer', 1]])).toThrow('cannot attack there');
    expect(t.life(1)).toBe(36);
    fight(t, [['Test Razer', 2]]);
    expect([t.life(1), t.life(2)]).toStrictEqual([36, 36]);
  });
  it('Walls, and creatures with flying: a Wall needs none', () => {
    const riders = readCard('Test Riders', 'Creature — Elf', '{G}', "This creature can't be blocked except by Walls and/or creatures with flying.", '3/3');
    const them = [creature('Test Rampart', '{W}', 0, 4, { subtypes: ['Wall'] }), creature('Test Kite', '{W}', 1, 1, { keywords: ['flying'] }), bear()];
    expect(blockers(playTable({ battlefield: [[riders], them] }), [['Test Riders', 1]], 'Test Riders')).toStrictEqual(['Test Kite', 'Test Rampart']);
  });
});

describe('what happens instead', () => {
  it('doubles the damage of a spell with an odd mana value as of a permanent, and of no even one', () => {
    const hunter = readCard('Test Hunter', 'Creature — Beast', '{3}{B}{R}', 'If a source you control with an odd mana value would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.', '3/5');
    const bolt = (name: string, cost: string) => readCard(name, 'Instant', cost, name + ' deals 2 damage to any target.');
    const t = playTable({ battlefield: [[hunter], []], hands: [[bolt('Test Odd', '{R}'), bolt('Test Even', '{1}{R}')], []] });
    t.cast(0, 'Test Odd', aimAt([1]));
    expect(t.life(1)).toBe(36);
    t.cast(0, 'Test Even', aimAt([1]));
    expect(t.life(1)).toBe(34);
  });
  it('a life total raised to seven is then held at seven, by damage and not by a loss of life (CR 119.5, 120.3a)', () => {
    const wurm = readCard('Test Elder', 'Creature — Wurm', '{G}', 'When this creature enters, if your life total is less than 7, your life total becomes 7.\nAs long as you have 7 or more life, damage that would reduce your life total to less than 7 reduces it to 7 instead.', '7/7');
    const t = playTable({ hands: [[wurm, readCard('Test Pain', 'Instant', '{R}', 'Test Pain deals 9 damage to any target.'), readCard('Test Drain', 'Instant', '{B}', 'Target player loses 2 life.'), readCard('Test Last', 'Instant', '{B}', 'Test Last deals 1 damage to any target.')], []], life: [3, 40] });
    t.cast(0, 'Test Elder');
    expect(t.life(0)).toBe(7);
    t.cast(0, 'Test Pain', aimAt([0]));
    expect(t.life(0)).toBe(7);
    t.cast(0, 'Test Drain', aimAt([0]));
    expect(t.life(0)).toBe(5);
    t.cast(0, 'Test Last', aimAt([0]));
    expect(t.life(0)).toBe(4);
  });
  it('counters that come with a creature are as many as the other one has just then', () => {
    const thrinax = readCard('Test Host', 'Creature — Lizard', '{G}', 'Each other creature you control enters with an additional X +1/+1 counters on it, where X is the number of +1/+1 counters on this creature.', '2/2');
    const t = playTable({ battlefield: [[placed(thrinax, { counters: { '+1/+1': 3 } })], []], hands: [[bear()], []] });
    t.cast(0, 'Test Bear');
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Host')]).toStrictEqual([3, 3]);
  });
  it('a trap is cheap by what attacks', () => {
    const trap = readCard('Test Snare', 'Instant', '{6}{U}', "If three or more creatures are attacking, you may pay {U} rather than pay this spell's mana cost.\nDraw a card.");
    const run = (n: number): boolean => {
      const t = playTable({ battlefield: [['A', 'B', 'C'].map((x) => bear(x)), [bear(), basic('Island', 'Test Isle')]], hands: [[], [trap]], pools: ['', ''], libraries: [[], [basic('Island')]] });
      blockChoices(t, ['A', 'B', 'C'].slice(0, n).map((x): [string, number] => [x, 1]));
      t.settle();
      t.d.pass(0);
      return !refused(() => t.put(1, 'Test Snare'));
    };
    expect([run(2), run(3)]).toStrictEqual([false, true]);
  });
});

describe('the explanation says what the rule is', () => {
  it.each([
    ['Creature — Wurm', 'When this creature enters, if your life total is less than 7, your life total becomes 7.', 'When ~ enters, if you have less than 7 life, your life total becomes 7'],
    ['Enchantment', 'If you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead.', 'Damage that would reduce your life total to less than 1 reduces it to 1 instead as long as you control a creature'],
    ['Enchantment', "Creatures without flying or islandwalk can't attack.", "Creatures without flying or islandwalk can't attack"],
    ['Enchantment', "Each player can't cast more than one noncreature spell each turn.", "Players can't cast more than 1 noncreature spell each turn"],
    ['Creature — Spider', 'This creature can block an additional seven creatures each combat.', '~ can block an additional seven creatures each combat'],
    ['Creature — Goblin', "This creature can't block creatures with power greater than this creature's power.", "~ can't block creatures with power greater than ~'s power"],
    ['Creature — Goblin', "This creature can't block unless you control more creatures than attacking player.", "~ can't block unless you control more creatures than attacking player"],
    ['Enchantment', 'You may activate abilities of creatures you control as though those creatures had haste.', 'You may activate abilities of creatures you control as though those creatures had haste'],
    ['Creature — Rogue', "Spells you cast but don't own cost {1} less to cast.", "Spells you don't own you cast cost {1} less to cast"],
    ['Creature — Hyena', 'This spell costs {1} less to cast for each opponent who was dealt damage this turn.', '~ costs X less to cast, where X is the number of opponents who were dealt damage this turn'],
  ])('%s: %s', (type, text, out) => expect(says(type, text, type.startsWith('Creature') ? '2/2' : undefined)).toStrictEqual([out]));
});
