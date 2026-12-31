// Rules of one line each, read and played: damage by toughness for some creatures, flash with a price, counts of a
// target player's permanents, a swap of two that share a type, what a permanent eats as it enters, a cost to attack,
// ward for life, damage that stays, and what opponents cannot make a player sacrifice.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { aimAt, countNamed, countersOf, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const rule = (text: string, name = 'Test Rule') => readCard(name, 'Enchantment', '{1}', text);
const lands = (n: number, tag = 'Land') => Array.from({ length: n }, (_, i) => basic('Forest', 'Test ' + tag + ' ' + i));
const owner = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).controller;

describe('reading', () => {
  it.each([
    'Test Rule can\'t attack unless you pay {1} for each +1/+1 counter on it.',
    'Creatures you control can\'t attack unless you pay {2}.',
    'As Test Rule enters, you may sacrifice any number of lands. It enters with a flying counter on it.',
    'Spells and abilities you control can\'t cause you to sacrifice permanents.',
    'Damage isn\'t removed from players during cleanup steps.',
    'You may cast Test Rule as though it had flash. If you cast it any time a sorcery couldn\'t have been cast, you lose the game.',
  ])('is not read: %s', (text) => expect(readings(written('Test Rule', 'Creature — Bear', '{1}', text, { pt: '1/1' })).every((c) => c === 'understood')).toBe(false));
  it('is said back', () => {
    const says = (text: string) => readCard('Test Rule', 'Creature — Bear', '{1}', text, '1/1').extra.map((a) => explainAbility(a).replace(/\.$/, ''));
    expect(says('As Test Rule enters, you may sacrifice any number of lands. It enters with three times that many +1/+1 counters on it.')).toStrictEqual(['As ~ enters, you may sacrifice any number of lands. ~ enters with 3 times that many +1/+1 counters on it']);
    expect(says('Test Rule enters with X +1/+1 counters on it, where X is the damage dealt to your opponents this turn.')[0]).toContain('the damage dealt to your opponents this turn');
    expect(says("Spells and abilities your opponents control can't cause you to sacrifice permanents.")).toStrictEqual(["Spells and abilities your opponents control can't cause you to sacrifice permanents"]);
  });
});

it('toughness for power, of those with more toughness than power (CR 510.1a)', () => {
  const t = playTable({ battlefield: [[rule('Each creature you control with toughness greater than its power assigns combat damage equal to its toughness rather than its power.'), creature('Test Turtle', '{G}', 1, 4), creature('Test Shark', '{G}', 3, 1)], []] });
  fight(t, [['Test Turtle', 1], ['Test Shark', 1]]);
  expect(t.life(1)).toBe(40 - 4 - 3);
});

describe('flash with a price (CR 601.3b, 603.7)', () => {
  const late = () => written('Test Armor', 'Enchantment', '{1}', "You may cast Test Armor as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.");
  const toNextTurn = (t: PlayTable): void => { const turn = t.sc.state.turn.number; t.d.passAll(() => t.sc.state.turn.number > turn); };
  it('stays when it was cast at sorcery speed', () => {
    const t = playTable({ hands: [[late()], []], libraries: [lands(3), lands(3, 'Page')] });
    t.cast(0, 'Test Armor');
    toNextTurn(t);
    expect(countNamed(t, 'Test Armor')).toBe(1);
  });
  it('is sacrificed at the cleanup step otherwise', () => {
    const t = playTable({ hands: [[], [late()]], libraries: [lands(3), lands(3, 'Page')] });
    t.d.pass(0);
    t.cast(1, 'Test Armor');
    const there = countNamed(t, 'Test Armor');
    toNextTurn(t);
    expect([there, countNamed(t, 'Test Armor')]).toStrictEqual([1, 0]);
  });
});

it("for each of a target player's permanents", () => {
  const spell = readCard('Test Census', 'Instant', '{W}', 'You gain 2 life for each creature target player controls.');
  const t = playTable({ hands: [[spell], []], battlefield: [[creature('Test A', '{G}', 1, 1)], [creature('Test B', '{G}', 1, 1), creature('Test C', '{G}', 1, 1), ...lands(1)]] });
  t.cast(0, 'Test Census', aimAt([1]));
  expect(t.life(0)).toBe(44);
});

it('two permanents that share a card type change hands (CR 701.12, 205.2a)', () => {
  const swap = readCard('Test Swap', 'Sorcery', '{U}', 'Exchange control of two target permanents that share a card type.');
  const t = playTable({ hands: [[swap], []], battlefield: [[creature('Test A', '{G}', 1, 1)], [creature('Test B', '{G}', 1, 1), ...lands(1)]] });
  t.cast(0, 'Test Swap', aimAt(['Test A', 'Test B']));
  expect([owner(t, 'Test A'), owner(t, 'Test B')]).toStrictEqual([1, 0]);
});

it('what it enters with for what was sacrificed (CR 614.12)', () => {
  const hog = readCard('Test Hog', 'Creature — Boar', '{G}', 'As Test Hog enters, you may sacrifice any number of lands. It enters with three times that many +1/+1 counters on it.', '1/1');
  const t = playTable({ hands: [[hog], []], battlefield: [[...lands(3), creature('Test A', '{G}', 1, 1)], []] });
  let offered = 0;
  t.cast(0, 'Test Hog', (p) => {
    if (p.body.k !== 'chooseObjects') return undefined;
    offered = p.body.from.length;
    return { k: 'chooseObjects', objs: p.body.from.slice(0, 2) };
  });
  expect([offered, countersOf(t, 'Test Hog'), t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([3, 6, 2]);
});

it('a creature its controller must pay for to attack with (CR 508.1g)', () => {
  const golem = readCard('Test Golem', 'Creature — Golem', '{1}', "Test Golem can't attack or block unless you pay {2}.", '4/4');
  const cost = (): string[] => {
    const t = playTable({ battlefield: [[golem, creature('Test Elf', '{G}', 1, 1)], []], pools: ['CC', ''] });
    t.d.run((x) => x.pending?.prompts[0]?.body.k === 'attackers');
    const b = t.sc.state.pending?.prompts[0]?.body as { options: { id: string; costs?: ({ mana?: { n?: number }[] } | null)[] }[] };
    return b.options.map((o) => t.names([o.id])[0] + ' ' + (o.costs?.[0]?.mana?.[0]?.n ?? 0));
  };
  expect(cost()).toStrictEqual(['Test Golem 2', 'Test Elf 0']);
});

it('ward for life as much as its power (CR 702.21a)', () => {
  const beast = readCard('Test Beast', 'Creature — Beast', '{G}', "Ward—Pay life equal to Test Beast's power.", '5/6');
  const bolt = () => readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
  const play = (pay: boolean) => {
    const t = playTable({ hands: [[bolt()], []], battlefield: [[], [beast]] });
    t.cast(0, 'Test Bolt', (p, u) => aimAt(['Test Beast'])(p, u) ?? (p.body.k === 'yesNo' ? { k: 'yesNo', yes: pay } : undefined));
    return [t.life(0), t.sc.find('Test Beast').damage];
  };
  expect([play(true), play(false)]).toStrictEqual([[35, 3], [40, 0]]);
});

it('damage that is not removed (CR 514.2)', () => {
  const t = playTable({
    battlefield: [[rule("Damage isn't removed from creatures your opponents control during cleanup steps.")], [creature('Test A', '{G}', 1, 5)]],
    hands: [[readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.')], []], libraries: [lands(3), lands(3, 'Page')],
  });
  t.cast(0, 'Test Bolt', aimAt(['Test A']));
  const turn = t.sc.state.turn.number;
  t.d.passAll(() => t.sc.state.turn.number > turn);
  expect(t.sc.find('Test A').damage).toBe(3);
});

it('opponents cannot make you sacrifice, but you can (CR 101.2)', () => {
  const edict = (name: string) => readCard(name, 'Instant', '{B}', 'Each player sacrifices a creature.');
  const t = playTable({
    battlefield: [[creature('Test A', '{G}', 1, 1)], [rule("Spells and abilities your opponents control can't cause you to sacrifice permanents."), creature('Test B', '{G}', 1, 1)]],
    hands: [[edict('Test Edict')], [edict('Test Purge')]],
  });
  t.cast(0, 'Test Edict');
  const after = [countNamed(t, 'Test A'), countNamed(t, 'Test B')];
  t.d.pass(0);
  t.cast(1, 'Test Purge');
  expect([after, countNamed(t, 'Test B')]).toStrictEqual([[0, 1], 0]);
});
