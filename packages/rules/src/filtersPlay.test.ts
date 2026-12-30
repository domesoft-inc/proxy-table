// Package P08, played: filters that look past the object itself (what is attached, counters,
// damage, colours, combat, comparisons with another object), amounts worked out from two objects,
// and "each other". Invented cards written as text, compiled, and carried out by engine.apply
// (CR 122.1, 120.3, 105.2, 301.5, 506.2, 509.1g, 608.2h, 613.8).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, both, fight, pick, playTable, readings, say, written, type PlayTable, readCard } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ogre = readCard('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
const wall = readCard('Test Wall', 'Creature — Wall', '{2}{W}', 'Defender', '0/6');
const racer = readCard('Test Racer', 'Creature — Elemental', '{1}{R}', 'Haste', '1/1');
const relic = readCard('Test Relic', 'Artifact', '{3}', '');
const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
const charm = readCard('Test Charm', 'Enchantment — Aura', '{W}', 'Enchant creature');
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const d = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const count = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;

describe('what is attached: "that are equipped", "that are enchanted" (CR 301.5, 303.4)', () => {
  it('only the creature with an Equipment on it has the ability; an Aura is not an Equipment', () => {
    const drill = readCard('Test Drill', 'Enchantment', '{1}{W}', 'Creatures you control that are equipped have double strike.');
    const t = playTable({ battlefield: [[drill, bear, cub, ogre, placed(blade, { attachedTo: 'Test Bear' }), placed(charm, { attachedTo: 'Test Cub' })], []] });
    expect(d(t, 'Test Bear').keywords).toContain('doubleStrike');
    expect(d(t, 'Test Cub').keywords).not.toContain('doubleStrike');
    expect(d(t, 'Test Ogre').keywords).not.toContain('doubleStrike');
  });

  it('"destroy all creatures that are enchanted" takes the one with the Aura', () => {
    const purge = readCard('Test Purge', 'Sorcery', '{2}{B}', 'Destroy all creatures that are enchanted.');
    const t = playTable({ hands: [[purge], []], battlefield: [[bear, cub, placed(blade, { attachedTo: 'Test Bear' }), placed(charm, { attachedTo: 'Test Cub' })], []] });
    t.cast(0, 'Test Purge');
    expect([zone(t, 'Test Bear'), zone(t, 'Test Cub')]).toStrictEqual(['battlefield', 'graveyard']);
  });
});

describe('counters on it (CR 122.1)', () => {
  it('"a creature with a bounty counter on it dies": the counter is seen as the creature last was', () => {
    const hunter = readCard('Test Hunter', 'Enchantment', '{1}{B}', 'Whenever a creature with a bounty counter on it dies, exile it and you draw a card.');
    const t = playTable({
      hands: [[bolt, again(bolt, 'Test Bolt Two')], []], libraries: [[basic('Forest'), basic('Island')], []],
      battlefield: [[hunter], [placed(bear, { counters: { bounty: 1 } }), cub]],
    });
    t.cast(0, 'Test Bolt', aimAt(['Test Cub']));
    expect(t.hand(0)).toHaveLength(1);
    expect(zone(t, 'Test Cub')).toBe('graveyard');
    t.cast(0, 'Test Bolt Two', aimAt(['Test Bear']));
    expect(t.hand(0)).toHaveLength(1);
    expect(t.names(t.hand(0))).toStrictEqual(['Forest']);
    expect(zone(t, 'Test Bear')).toBe('exile');
  });

  it('"with no counters on them" and "with two or more +1/+1 counters on it"', () => {
    const sweep = readCard('Test Sweep', 'Sorcery', '{2}{B}', 'Destroy all creatures with no counters on them.');
    const prune = readCard('Test Prune', 'Sorcery', '{2}{B}', 'Destroy all creatures with two or more +1/+1 counters on them.');
    const table = (): PlayTable => playTable({
      hands: [[sweep, prune], []],
      battlefield: [[bear, placed(cub, { counters: { '+1/+1': 1 } })], [placed(ogre, { counters: { '+1/+1': 2 } }), placed(wall, { counters: { shield: 3 } })]],
    });
    const a = table();
    a.cast(0, 'Test Sweep');
    expect(['Test Bear', 'Test Cub', 'Test Ogre', 'Test Wall'].map((n) => zone(a, n))).toStrictEqual(['graveyard', 'battlefield', 'battlefield', 'battlefield']);
    const b = table();
    b.cast(0, 'Test Prune');
    expect(['Test Bear', 'Test Cub', 'Test Ogre', 'Test Wall'].map((n) => zone(b, n))).toStrictEqual(['battlefield', 'battlefield', 'graveyard', 'battlefield']);
  });

  it('"with a +1/+1 counter on it or haste": either is enough', () => {
    const jarl = readCard('Test Jarl', 'Enchantment', '{2}{R}', 'Whenever a creature you control with a +1/+1 counter on it or haste deals combat damage to a player, you gain 2 life.');
    const t = playTable({ battlefield: [[jarl, placed(bear, { counters: { '+1/+1': 1 } }), cub, racer], []] });
    fight(t, [['Test Bear', 1], ['Test Cub', 1], ['Test Racer', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([44, 35]);
  });

  it('a cost: "sacrifice a creature with a +1/+1 counter on it" takes only such a creature', () => {
    const altar = readCard('Test Altar', 'Artifact', '{2}', 'Sacrifice a creature with a +1/+1 counter on it: You gain 3 life.');
    const t = playTable({ battlefield: [[altar, bear, placed(cub, { counters: { '+1/+1': 1 } }), placed(again(cub, 'Test Pup'), { counters: { '+1/+1': 1 } })], []] });
    // The other creature has no counter: it is never offered.
    const offered: string[][] = [];
    t.activate(0, 'Test Altar', 0, (p, table) => { if (p.body.k === 'chooseObjects') offered.push(table.names(p.body.from)); return undefined; });
    expect(offered).toStrictEqual([['Test Cub', 'Test Pup']]);
    expect([zone(t, 'Test Bear'), zone(t, 'Test Cub'), t.life(0)]).toStrictEqual(['battlefield', 'graveyard', 43]);
  });

  it('"for each counter it had", "if that creature had a counter on it": every kind together, as it last was (CR 608.2h)', () => {
    const broker = readCard('Test Broker', 'Enchantment', '{1}{B}', 'Whenever a creature dies, you gain 1 life. If that creature had a counter on it, its controller loses 1 life for each counter it had.');
    const t = playTable({
      hands: [[bolt, again(bolt, 'Test Bolt Two')], []],
      battlefield: [[broker], [placed(bear, { counters: { bounty: 2, '+1/+1': 1 } }), cub]],
    });
    t.cast(0, 'Test Bolt', aimAt(['Test Bear']));
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 37]);
    t.cast(0, 'Test Bolt Two', aimAt(['Test Cub']));
    expect([t.life(0), t.life(1)]).toStrictEqual([42, 37]);
    expect(byHand(t)).toBe(0);
  });
});

describe('damaged, and coming back with a counter (CR 120.3, 122.6)', () => {
  const exit = readCard('Test Exit', 'Instant', '{W}', "Exile target damaged creature you control, then return it to the battlefield under its owner's control with a +1/+1 counter on it.");

  it('only the damaged creature is a legal target; it comes back new, with the counter', () => {
    const t = playTable({ hands: [[exit], []], battlefield: [[placed(ogre, { damage: 2 }), bear], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Exit'), face: 'front' });
    const body = t.sc.state.pending?.prompts.find((p) => p.body.k === 'targets')?.body;
    expect(body?.k === 'targets' ? body.legal[0]?.map((x) => ('obj' in x ? t.names([x.obj])[0] : 'player')) : null).toStrictEqual(['Test Ogre']);
    t.settle(aimAt(['Test Ogre']));
    const back = t.sc.find('Test Ogre');
    expect([back.zone, back.damage, back.counters['+1/+1']]).toStrictEqual(['battlefield', 0, 1]);
    expect(d(t, 'Test Ogre').power).toBe(5);
  });

  it('without a damaged creature there is nothing to target', () => {
    const t = playTable({ hands: [[exit], []], battlefield: [[ogre, bear], []] });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Exit'), face: 'front' })).toBeTypeOf('string');
  });
});

describe('how many colours (CR 105.2)', () => {
  it('"a multicolored spell" and "a spell with three or more colors"', () => {
    const prism = readCard('Test Prism', 'Enchantment', '{2}', 'Whenever you cast a multicolored spell, you gain 2 life.\nWhenever you cast a spell with three or more different colors, each opponent loses 5 life.');
    const one = readCard('Test Mono', 'Sorcery', '{G}', 'You gain 1 life.');
    const two = readCard('Test Duo', 'Sorcery', '{R}{G}', 'You gain 1 life.');
    const three = readCard('Test Trio', 'Sorcery', '{W}{U}{B}', 'You gain 1 life.');
    const t = playTable({ hands: [[one, two, three], []], battlefield: [[prism], []] });
    t.cast(0, 'Test Mono');
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 40]);
    t.cast(0, 'Test Duo');
    expect([t.life(0), t.life(1)]).toStrictEqual([44, 40]);
    t.cast(0, 'Test Trio');
    expect([t.life(0), t.life(1)]).toStrictEqual([47, 35]);
  });
});

describe('in combat with (CR 509.1g)', () => {
  it('"each creature blocking or blocked by ~": the blocker, and nothing else', () => {
    const brute = readCard('Test Brute', 'Creature — Ogre', '{2}{R}', 'Whenever Test Brute becomes blocked, destroy all creatures blocking or blocked by Test Brute.', '3/3');
    const t = playTable({ battlefield: [[brute, cub], [bear, wall]] });
    fight(t, [['Test Brute', 1], ['Test Cub', 1]], [['Test Bear', 'Test Brute'], ['Test Wall', 'Test Cub']]);
    expect(['Test Bear', 'Test Wall', 'Test Brute', 'Test Cub'].map((n) => zone(t, n))).toStrictEqual(['graveyard', 'battlefield', 'battlefield', 'battlefield']);
  });

  it('"target creature blocking or blocked by ~": outside combat nothing is', () => {
    const feint = readCard('Test Feint', 'Creature — Human', '{1}{W}', '{1}{W}: Target creature blocking or blocked by Test Feint gets -2/-0 until end of turn.', '2/2');
    const t = playTable({ battlefield: [[feint], [bear]] });
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Feint'), ability: 0 })).toBeTypeOf('string');
  });
});

describe('compared with another object (CR 208, 608.2h)', () => {
  const underdog = readCard('Test Underdog', 'Creature — Human', '{1}{W}', 'Whenever Test Underdog blocks a creature with greater power than its own, Test Underdog gets +2/+2 until end of turn.', '2/2');

  it('"blocks a creature with greater power than its own": it grows, and trades with the 4/4', () => {
    const t = playTable({ battlefield: [[ogre], [underdog]] });
    fight(t, [['Test Ogre', 1]], [['Test Underdog', 'Test Ogre']]);
    expect([zone(t, 'Test Ogre'), zone(t, 'Test Underdog')]).toStrictEqual(['graveyard', 'graveyard']);
  });

  it('a creature of the same power is not greater: nothing triggers', () => {
    const t = playTable({ battlefield: [[bear], [underdog]] });
    const events = fight(t, [['Test Bear', 1]], [['Test Underdog', 'Test Bear']]);
    expect(events.filter((e) => e.e.k === 'trigger')).toHaveLength(0);
  });

  it('"blocked by a creature with toughness less than his power ... counters equal to the difference"', () => {
    const reaper = readCard('Test Reaper', 'Creature — Human', '{3}{B}', 'Whenever Test Reaper becomes blocked by a creature with toughness less than his power, put a number of +1/+1 counters on him equal to the difference.', '5/5');
    const a = playTable({ battlefield: [[reaper], [cub]] });
    fight(a, [['Test Reaper', 1]], [['Test Cub', 'Test Reaper']]);
    expect(a.sc.find('Test Reaper').counters['+1/+1']).toBe(4);
    const b = playTable({ battlefield: [[reaper], [wall]] });
    fight(b, [['Test Reaper', 1]], [['Test Wall', 'Test Reaper']]);
    expect(b.sc.find('Test Reaper').counters['+1/+1'] ?? 0).toBe(0);
  });

  it.each([[true, 1], [false, 0]])('"if you control a creature with higher toughness than it": with the Wall %s', (withWall, drawn) => {
    const wing = readCard('Test Wing', 'Creature — Human', '{2}{G}', 'Whenever Test Wing attacks, if you control a creature with higher toughness than it, draw a card.', '3/3');
    const t = playTable({ libraries: [[basic('Forest')], []], battlefield: [[wing, bear, ...(withWall ? [wall] : [])], []] });
    fight(t, [['Test Wing', 1]]);
    expect(t.hand(0)).toHaveLength(drawn);
  });

  it('"destroy all creatures with power greater than ~\'s power"', () => {
    const chair = readCard('Test Chairman', 'Creature — Human', '{1}{B}', "{1}, Sacrifice another creature: Destroy all creatures with power greater than Test Chairman's power.", '2/2');
    const t = playTable({ battlefield: [[chair, cub, wall], [ogre, bear, placed(again(bear, 'Test Big Bear'), { counters: { '+1/+1': 1 } })]] });
    t.activate(0, 'Test Chairman', 0, pick('Test Cub'));
    expect(['Test Cub', 'Test Wall', 'Test Ogre', 'Test Bear', 'Test Big Bear', 'Test Chairman'].map((n) => zone(t, n)))
      .toStrictEqual(['graveyard', 'battlefield', 'graveyard', 'battlefield', 'graveyard', 'battlefield']);
  });
});

describe('"other than target creature", "each other creature" (CR 115.1, 608.2c)', () => {
  it('"N damage to target creature and M damage to each other creature"', () => {
    const rage = readCard('Test Rage', 'Sorcery', '{3}{R}{R}', 'Test Rage deals 5 damage to target creature and 2 damage to each other creature.');
    const t = playTable({ hands: [[rage], []], battlefield: [[wall, ogre], [again(wall, 'Test Rampart'), bear]] });
    t.cast(0, 'Test Rage', aimAt(['Test Wall']));
    expect([t.sc.find('Test Wall').damage, t.sc.find('Test Ogre').damage, t.sc.find('Test Rampart').damage, zone(t, 'Test Bear')]).toStrictEqual([5, 2, 2, 'graveyard']);
  });

  it('"prevent all combat damage that would be dealt by creatures other than target creature", and "it" is that creature', () => {
    const screen = readCard('Test Screen', 'Instant', '{1}{G}', 'Prevent all combat damage that would be dealt by creatures other than target creature this turn.\nIt gains trample until end of turn.');
    const t = playTable({ hands: [[screen], []], battlefield: [[ogre, bear], []] });
    t.cast(0, 'Test Screen', aimAt(['Test Ogre']));
    expect(d(t, 'Test Ogre').keywords).toContain('trample');
    expect(d(t, 'Test Bear').keywords).not.toContain('trample');
    fight(t, [['Test Ogre', 1], ['Test Bear', 1]]);
    expect(t.life(1)).toBe(36);
  });

  it('"destroy all creatures other than target creature"', () => {
    const spare = readCard('Test Spare', 'Sorcery', '{3}{W}{W}', 'Destroy all creatures other than target creature.');
    const t = playTable({ hands: [[spare], []], battlefield: [[ogre, bear], [cub]] });
    t.cast(0, 'Test Spare', aimAt(['Test Cub']));
    expect(['Test Ogre', 'Test Bear', 'Test Cub'].map((n) => zone(t, n))).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
  });
});

describe('players (CR 506.2, 102.2)', () => {
  it('"for each player being attacked": two players attacked by three creatures is two', () => {
    const cook = readCard('Test Cook', 'Enchantment', '{1}{W}', 'Whenever you attack, you create a Food token for each player being attacked.');
    const t = playTable({ players: 3, battlefield: [[cook, bear, cub, ogre], [], []] });
    fight(t, [['Test Bear', 1], ['Test Cub', 2], ['Test Ogre', 2]]);
    expect(count(t, 'Food')).toBe(2);
  });

  it('"that much damage to each other opponent": the opponents the damage was not dealt to', () => {
    const wyrm = readCard('Test Wyrm', 'Creature — Dragon', '{4}{R}', 'Whenever Test Wyrm deals combat damage to a player, Test Wyrm deals that much damage to each other opponent.', '3/3');
    const t = playTable({ players: 4, battlefield: [[wyrm], [], [], []] });
    fight(t, [['Test Wyrm', 2]]);
    expect([0, 1, 2, 3].map((s) => t.life(s))).toStrictEqual([40, 37, 37, 37]);
  });
});

describe('amounts (CR 107.1, 608.2h)', () => {
  it('"plus 1" and "minus 1"', () => {
    const well = readCard('Test Well', 'Artifact', '{2}', '{T}: You gain life equal to the number of charge counters on Test Well plus 1.');
    const tithe = readCard('Test Tithe', 'Sorcery', '{B}', 'Each opponent loses life equal to the number of creatures you control minus 1.');
    const t = playTable({ hands: [[tithe], []], battlefield: [[placed(well, { counters: { charge: 2 } }), bear, cub, ogre], []] });
    t.activate(0, 'Test Well', 0);
    expect(t.life(0)).toBe(43);
    t.cast(0, 'Test Tithe');
    expect(t.life(1)).toBe(38);
  });

  it('a static amount: "the greatest power among creature cards in your graveyard"', () => {
    const blessing = readCard('Test Blessing', 'Enchantment — Aura', '{1}{W}', 'Enchant creature\nEnchanted creature gets +X/+X, where X is the greatest power among creature cards in your graveyard.');
    const t = playTable({ battlefield: [[bear, placed(blessing, { attachedTo: 'Test Bear' })], []], graveyards: [[ogre, cub, relic], [again(ogre, 'Test Giant')]] });
    expect([d(t, 'Test Bear').power, d(t, 'Test Bear').toughness]).toStrictEqual([6, 6]);
    const none = playTable({ battlefield: [[bear, placed(blessing, { attachedTo: 'Test Bear' })], []] });
    expect([d(none, 'Test Bear').power, d(none, 'Test Bear').toughness]).toStrictEqual([2, 2]);
  });

  it('"the sacrificed artifact\'s mana value" after "you may sacrifice ... If you do"', () => {
    const dunker = readCard('Test Dunker', 'Creature — Human', '{2}{R}', "Whenever Test Dunker attacks, you may sacrifice an artifact. If you do, Test Dunker gains flying and gets +X/+0 until end of turn, where X is the sacrificed artifact's mana value.", '2/2');
    const t = playTable({ battlefield: [[dunker, relic], [bear]] });
    fight(t, [['Test Dunker', 1]], [], say(true));
    expect([zone(t, 'Test Relic'), t.life(1)]).toStrictEqual(['graveyard', 35]);
    const no = playTable({ battlefield: [[dunker, relic], []] });
    fight(no, [['Test Dunker', 1]], [], say(false));
    expect([zone(no, 'Test Relic'), no.life(1)]).toStrictEqual(['battlefield', 38]);
  });

  it('"the sacrificed creature\'s power" of a cost, as the creature last was', () => {
    const pyre = readCard('Test Pyre', 'Artifact', '{2}', "{1}, Sacrifice a creature: Each opponent loses life equal to the sacrificed creature's power.");
    const t = playTable({ battlefield: [[pyre, placed(ogre, { counters: { '+1/+1': 2 } })], []] });
    t.activate(0, 'Test Pyre', 0);
    expect([zone(t, 'Test Ogre'), t.life(1)]).toStrictEqual(['graveyard', 34]);
  });
});

describe('what just left the battlefield is spoken of as it last was (CR 608.2h)', () => {
  const strong = placed(bear, { counters: { '+1/+1': 3 } });

  it('"destroy target creature. You gain life equal to its power": the power it had, counters included', () => {
    const reap = readCard('Test Reap', 'Sorcery', '{2}{B}', 'Destroy target creature. You gain life equal to its power.');
    const t = playTable({ hands: [[reap], []], battlefield: [[], [strong]] });
    t.cast(0, 'Test Reap', aimAt(['Test Bear']));
    expect([zone(t, 'Test Bear'), t.life(0)]).toStrictEqual(['graveyard', 45]);
  });

  it('a card that was already in the graveyard is the card it is: its printed power', () => {
    const dirge = readCard('Test Dirge', 'Sorcery', '{1}{B}', 'Exile target creature card from a graveyard. You gain life equal to its power.');
    const t = playTable({ hands: [[bolt, dirge], []], battlefield: [[], [placed(cub, { counters: { '+1/+1': 1 } })]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Cub']));
    t.cast(0, 'Test Dirge', aimAt(['Test Cub']));
    expect([zone(t, 'Test Cub'), t.life(0)]).toStrictEqual(['exile', 41]);
  });

  it('"when ~ leaves the battlefield, ... for each +1/+1 counter on it"', () => {
    const husk = readCard('Test Husk', 'Creature — Horror', '{2}{B}', 'When Test Husk leaves the battlefield, you gain 1 life for each +1/+1 counter on it.', '1/1');
    const t = playTable({ hands: [[bolt], []], battlefield: [[placed(husk, { counters: { '+1/+1': 2 } })], []] });
    t.cast(0, 'Test Bolt', aimAt(['Test Husk']));
    expect([zone(t, 'Test Husk'), t.life(0)]).toStrictEqual(['graveyard', 42]);
  });
});

describe('"gains ... and gets +X/+X" (CR 608.2h, 611.2c)', () => {
  it('"target creature gains haste and gets +X/+X, where X is that creature\'s power": the target\'s own power', () => {
    const surge = readCard('Test Surge', 'Instant', '{1}{R}', "Target creature gains haste and gets +X/+X until end of turn, where X is that creature's power.");
    const t = playTable({ hands: [[surge], []], battlefield: [[ogre, bear], []] });
    t.cast(0, 'Test Surge', aimAt(['Test Ogre']));
    expect([d(t, 'Test Ogre').power, d(t, 'Test Ogre').toughness, d(t, 'Test Ogre').keywords.includes('haste'), d(t, 'Test Bear').power]).toStrictEqual([8, 8, true, 2]);
    expect(byHand(t)).toBe(0);
  });

  it('"creatures you control gain trample and get +X/+X, where X is the number of creatures you control"', () => {
    const rally = readCard('Test Rally', 'Sorcery', '{2}{G}', 'Creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.');
    const t = playTable({ hands: [[rally], []], battlefield: [[ogre, bear], [cub]] });
    t.cast(0, 'Test Rally');
    expect([d(t, 'Test Ogre').power, d(t, 'Test Bear').toughness, d(t, 'Test Bear').keywords.includes('trample'), d(t, 'Test Cub').power]).toStrictEqual([6, 4, true, 1]);
  });
});

describe('a mana ability counts every counter (CR 605.3b)', () => {
  it('"{T}: Add {U} for each counter on ~"', () => {
    const font = readCard('Test Font', 'Artifact', '{2}', '{T}: Add {U} for each counter on Test Font.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(font, { counters: { charge: 2, wish: 1 } })], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Font'), ability: 0, choice: null });
    expect(t.sc.state.players[0]?.pool.filter((m) => m.type === 'U')).toHaveLength(3);
  });
});

describe('with the results of an effect ("this way", CR 608.2c)', () => {
  it('"destroy all creatures with no counters on them. You gain 1 life for each creature destroyed this way"', () => {
    const cull = readCard('Test Cull', 'Sorcery', '{3}{B}', 'Destroy all creatures with no counters on them. You gain 1 life for each creature destroyed this way.');
    const t = playTable({ hands: [[cull], []], battlefield: [[bear, placed(cub, { counters: { '+1/+1': 1 } })], [ogre, wall]] });
    t.cast(0, 'Test Cull');
    expect([zone(t, 'Test Bear'), zone(t, 'Test Cub'), zone(t, 'Test Ogre'), zone(t, 'Test Wall'), t.life(0)]).toStrictEqual(['graveyard', 'battlefield', 'graveyard', 'graveyard', 43]);
    expect(byHand(t)).toBe(0);
  });
});

describe('"one of them" (CR 608.2d, 603.2c)', () => {
  it('of the land cards milled together, the controller picks one', () => {
    const king = readCard('Test King', 'Enchantment', '{2}{B}', 'Whenever you mill one or more land cards, put one of them onto the battlefield tapped.');
    const dig = readCard('Test Dig', 'Sorcery', '{1}{B}', 'Mill three cards.');
    const t = playTable({ hands: [[dig], []], libraries: [[basic('Forest'), bear, basic('Island'), basic('Swamp')], []], battlefield: [[king], []] });
    let offered: string[] = [];
    t.cast(0, 'Test Dig', both((p, table) => { if (p.body.k === 'chooseObjects') offered = table.names(p.body.from).sort(); return undefined; }, pick('Island')));
    expect(offered).toStrictEqual(['Forest', 'Island']);
    expect([zone(t, 'Island'), t.sc.find('Island').status.tapped, zone(t, 'Forest'), zone(t, 'Test Bear'), zone(t, 'Swamp')]).toStrictEqual(['battlefield', true, 'graveyard', 'graveyard', 'library']);
  });
});

describe('a filter on power in an earlier layer sees the final power (CR 613.8)', () => {
  it('"creatures you control with power 3 or greater have trample" counts +1/+1 counters and other changes', () => {
    const stomp = readCard('Test Stomp', 'Enchantment', '{2}{G}', 'Creatures you control with power 3 or greater have trample.');
    const anthem = readCard('Test Anthem', 'Enchantment', '{1}{W}{W}', 'Creatures you control get +1/+1.');
    const t = playTable({ battlefield: [[stomp, bear, placed(cub, { counters: { '+1/+1': 2 } })], []] });
    expect(d(t, 'Test Bear').keywords).not.toContain('trample');
    expect(d(t, 'Test Cub').keywords).toContain('trample');
    const u = playTable({ battlefield: [[stomp, anthem, bear, cub], []] });
    expect(d(u, 'Test Bear').keywords).toContain('trample');
    expect(d(u, 'Test Cub').keywords).not.toContain('trample');
  });
});

describe('a filter on power in the layer that changes power (CR 613.8, the roadmap\'s "power 4 or greater get +1/+1")', () => {
  it('waits for the effect that changes what it applies to (CR 613.8a-b), whichever came first', () => {
    const elite = readCard('Test Elite', 'Enchantment', '{2}{G}', 'Creatures you control with power 3 or greater get +1/+1.');
    const anthem = readCard('Test Anthem', 'Enchantment', '{1}{W}{W}', 'Creatures you control get +1/+1.');
    const t = playTable({ battlefield: [[elite, anthem, bear, ogre], []] });
    // The Ogre is 4/4 and gets +1/+1 twice. The Bear is 3/3 with the anthem, which makes it one of
    // the creatures with power 3 or greater: the anthem applies first, although it came later.
    expect([d(t, 'Test Ogre').power, d(t, 'Test Ogre').toughness]).toStrictEqual([6, 6]);
    expect([d(t, 'Test Bear').power, d(t, 'Test Bear').partial]).toStrictEqual([4, false]);
    const alone = playTable({ battlefield: [[elite, bear, ogre], []] });
    expect([d(alone, 'Test Bear').power, d(alone, 'Test Bear').partial, d(alone, 'Test Ogre').power]).toStrictEqual([2, false, 5]);
  });
});

describe('a static ability a permanent is given (CR 613.1f, 613.7a)', () => {
  it('"creatures you control have \"Other creatures you control get +1/+1.\"": each of them pumps the others', () => {
    const drill = written('Test Sergeant', 'Enchantment', '{1}{W}', 'Creatures you control have "Other creatures you control get +1/+1."');
    expect(readings(drill)).toStrictEqual(['understood']);
    expect(drill.extra.every(isAutomatic)).toBe(true);
    const t = playTable({ battlefield: [[drill, bear, cub], []] });
    // Two creatures: each gets +1/+1 from the other one's ability, none from its own.
    expect([d(t, 'Test Bear').power, d(t, 'Test Bear').toughness, d(t, 'Test Bear').partial]).toStrictEqual([3, 3, false]);
  });

  it('one that would change types is not applied, and the permanent says "check this"', () => {
    const odd = written('Test Wardrobe', 'Enchantment', '{1}{U}', 'Creatures you control have "Other creatures you control are Wizards in addition to their other types."');
    expect(readings(odd)).toStrictEqual(['understood']);
    expect(odd.extra.every(isAutomatic)).toBe(false);
    const t = playTable({ battlefield: [[odd, bear, cub], []] });
    expect([d(t, 'Test Bear').subtypes.includes('Wizard'), d(t, 'Test Bear').partial]).toStrictEqual([false, true]);
  });
});
