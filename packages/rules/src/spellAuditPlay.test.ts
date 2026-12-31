// Wordings of spells and activated abilities played again beside their neighbours: what is done to each of several
// cards, a kicked spell's own targets, a payment asked of the right player, a name that is another word of the rules.
import { describe, expect, it } from 'vitest';
import type { Card } from '@proxytable/shared';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Chooser } from './testing/play.js';
import { aimAt, blockChoices, both, countNamed, fight, playTable, readCard, say, written } from './testing/play.js';
import { compileCard } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { artifact, basic, creature } from './testing/scenario.js';

const bear = (name: string, cost = '{G}') => creature(name, cost, 2, 2);

describe('several cards from one graveyard, each of them', () => {
  it('two are returned, both have haste, both are sacrificed at the end step', () => {
    const pull = readCard('Test Haul', 'Sorcery', '{R}', 'Put up to two target creature cards from a single graveyard onto the battlefield under your control. They gain haste until end of turn. Sacrifice them at the beginning of the next end step.');
    const t = playTable({ hands: [[pull]], graveyards: [[], [bear('Test Elk'), bear('Test Yak')]] });
    t.cast(0, 'Test Haul', aimAt(['Test Elk', 'Test Yak']));
    for (const n of ['Test Elk', 'Test Yak']) {
      expect([t.sc.find(n).zone, t.sc.find(n).controller]).toStrictEqual(['battlefield', 0]);
      expect(chars(t.sc.state, t.sc.lib, t.sc.id(n)).abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'haste')).toBe(true);
    }
    fight(t, []);
    t.d.run((s) => s.turn.active === 1);
    expect(t.names(t.sc.state.zones.graveyard[1] ?? []).sort()).toStrictEqual(['Test Elk', 'Test Yak']);
  });
  it('an artifact and a land card are both 5/5 creatures', () => {
    const relive = readCard('Test Revival', 'Sorcery', '{G}', 'Return up to one target artifact card, up to one target land card, and up to one target non-Aura enchantment card from your graveyard to the battlefield. They are 5/5 Elemental creatures in addition to their other types.');
    const t = playTable({ hands: [[relive]], graveyards: [[artifact('Test Rod', '{1}'), basic('Forest', 'Test Wood')]] });
    t.cast(0, 'Test Revival', aimAt(['Test Rod'], ['Test Wood'], []));
    for (const n of ['Test Rod', 'Test Wood']) {
      const c = chars(t.sc.state, t.sc.lib, t.sc.id(n));
      expect([c.types.includes('creature'), c.power, c.toughness]).toStrictEqual([true, 5, 5]);
    }
  });
  it.each([[true, 0, 2], [false, 1, 1]])('kicked %s: only what is told is aimed at; %i left, %i tokens', (kicked, left, tokens) => {
    const waste = readCard('Test Cleaner', 'Instant', '{B}', "Kicker {3}{B}\nExile up to two target cards from a single graveyard. If this spell was kicked, instead exile target player's graveyard. Create a 2/2 black Rogue creature token for each creature card exiled this way.");
    const t = playTable({ hands: [[waste]], graveyards: [[], [bear('Test Elk'), basic('Forest', 'Test Wood'), bear('Test Yak')]] });
    const aims: number[] = [];
    t.cast(0, 'Test Cleaner', (p, x) => {
      if (p.body.k === 'targets') { aims.push(p.body.reqs.length); return aimAt(kicked ? [1] : ['Test Elk', 'Test Wood'])(p, x); }
      return say(kicked)(p, x);
    });
    expect(aims).toStrictEqual([1]);
    expect([t.sc.state.zones.graveyard[1]?.length, countNamed(t, 'Rogue')]).toStrictEqual([left, tokens]);
  });
});

describe('"unless that creature\'s controller pays"', () => {
  const doll = readCard('Test Doll', 'Creature — Skeleton', '{B}', "{2}{B}{B}: Exile this card and target creature unless that creature's controller pays {2}. Activate only if this card is in your graveyard.", '1/1');
  it.each([true, false])('the controller of the target is asked; pays %s', (pays) => {
    const t = playTable({ graveyards: [[doll]], battlefield: [[], [bear('Test Elk')]] });
    const asked: number[] = [];
    const answer: Chooser = (p) => (p.body.k === 'yesNo' ? (asked.push(p.seat), { k: 'yesNo', yes: pays }) : undefined);
    t.activate(0, 'Test Doll', 0, both(aimAt(['Test Elk']), answer));
    expect(asked).toStrictEqual([1]);
    expect([t.sc.find('Test Doll').zone, t.sc.find('Test Elk').zone]).toStrictEqual(pays ? ['graveyard', 'battlefield'] : ['exile', 'exile']);
  });
});

describe('"... target creature ... unless its controller pays": whoever controls that creature is asked', () => {
  const does = (text: string) => readCard('Test Portal', 'Sorcery', '{B}', text);
  it.each([
    ["Return target creature to its owner's hand unless its controller pays {1}.", 'hand'],
    ['Destroy target creature unless its controller pays {2}.', 'graveyard'],
    ['Exile target creature unless its controller pays 2 life.', 'exile'],
  ])('%s', (text, zone) => {
    for (const pays of [true, false]) {
      const t = playTable({ hands: [[does(text)]], battlefield: [[], [bear('Test Elk')]] });
      const asked: number[] = [];
      t.cast(0, 'Test Portal', both(aimAt(['Test Elk']), (p) => (p.body.k === 'yesNo' ? (asked.push(p.seat), { k: 'yesNo', yes: pays }) : undefined)));
      expect([asked, t.sc.find('Test Elk').zone]).toStrictEqual([[1], pays ? 'battlefield' : zone]);
    }
  });
  it('of two creatures, the one that sentence aims at', () => {
    const t = playTable({ players: 3, hands: [[does("Return target creature to its owner's hand. Then return another target creature to its owner's hand unless its controller pays {1}.")]], battlefield: [[], [bear('Test Elk')], [bear('Test Yak')]] });
    const asked: number[] = [];
    t.cast(0, 'Test Portal', both(aimAt(['Test Elk'], ['Test Yak']), (p) => (p.body.k === 'yesNo' ? (asked.push(p.seat), { k: 'yesNo', yes: true }) : undefined)));
    expect([asked, t.sc.find('Test Elk').zone, t.sc.find('Test Yak').zone]).toStrictEqual([[2], 'hand', 'battlefield']);
  });
  it('in words', () => {
    for (const text of ['Tap target creature unless its controller pays {1}.', 'Tap target creature unless its controller pays 2 life.']) expect(explainAbility(does(text).extra[0]!)).toBe(text);
  });
});

it('toxic 1 for one with toxic already is added to it (CR 702.164b)', () => {
  const nurse = readCard('Test Nurse', 'Creature — Phyrexian', '{G}', 'Toxic 2\n{G}: Each other creature you control with toxic gains toxic 1 until end of turn. Activate only once each turn.', '1/1');
  const rat = readCard('Test Rat', 'Creature — Rat', '{G}', 'Toxic 1', '1/1');
  const t = playTable({ battlefield: [[nurse, rat, bear('Test Elk')]] });
  t.activate(0, 'Test Nurse', 1);
  fight(t, [['Test Rat', 1], ['Test Elk', 1]]);
  expect(t.sc.state.players[1]?.poison).toBe(2);
});

describe('a process done again (CR 608.2c)', () => {
  it('each round is a choice of its own among your own creatures', () => {
    const round = readCard('Test Round', 'Sorcery', '{X}{W}', "Exile any number of creatures you control, then return them to the battlefield under their owner's control. Then repeat this process X more times.");
    const herald = readCard('Test Herald', 'Creature — Elf', '{G}', 'When this creature enters, you gain 1 life.', '1/1');
    const t = playTable({ hands: [[round]], battlefield: [[herald], [bear('Test Yak')]] });
    const offered: string[][] = [];
    t.cast(0, 'Test Round', (p, x) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'chooseObjects' ? (offered.push(x.names(p.body.from)), { k: 'chooseObjects', objs: p.body.from }) : undefined));
    expect([offered, t.life(0)]).toStrictEqual([[['Test Herald'], ['Test Herald'], ['Test Herald']], 43]);
  });
  it('one that could go on for ever is stopped and handed to the players', () => {
    const kindle = readCard('Test Kindle', 'Sorcery', '{W}', "Discard a card at random. If you do, Test Kindle deals damage equal to that card's mana value to each creature. You may repeat this process any number of times.");
    expect(explainAbility(kindle.extra[0]!)).toMatch(/you may repeat this process/);
    const t = playTable({ hands: [[kindle]] });
    t.cast(0, 'Test Kindle', say(true));
    expect(t.asked.at(-1)?.body.k).toBe('resolveByHand');
    expect(t.asked.length).toBeLessThan(110);
  });
});

it('"instead" on its own line: only what the other side deals is prevented', () => {
  const winds = readCard('Test Winds', 'Instant', '{G}', 'Prevent all combat damage that would be dealt this turn.\nFerocious — If you control a creature with power 4 or greater, instead prevent all combat damage that would be dealt this turn by creatures your opponents control.');
  for (const n of [2, 4]) {
    const t = playTable({ hands: [[winds]], battlefield: [[creature('Test Elk', '{G}', n, 4)], [creature('Test Yak', '{G}', 1, 9)]] });
    t.cast(0, 'Test Winds');
    fight(t, [['Test Elk', 1]], [['Test Yak', 'Test Elk']]);
    expect([t.sc.find('Test Elk').damage, t.sc.find('Test Yak').damage]).toStrictEqual([0, n === 4 ? 4 : 0]);
  }
});

describe('a card whose name is another word of the rules (CR 201.5)', () => {
  it('an Aura named Fear gives fear', () => {
    const fear = readCard('Fear', 'Enchantment — Aura', '{B}', 'Enchant creature\nEnchanted creature has fear.');
    const t = playTable({ hands: [[fear]], battlefield: [[bear('Test Elk')], [bear('Test Wall'), artifact('Test Golem', '{1}'), creature('Test Shade', '{B}', 1, 1)]] });
    t.cast(0, 'Fear', aimAt(['Test Elk']));
    expect(Object.values(blockChoices(t, [['Test Elk', 1]]))).toStrictEqual([['Test Elk']]);
  });
  it('an instant named Sacrifice asks for a creature, and stays itself', () => {
    const rite = readCard('Sacrifice', 'Instant', '{B}', "As an additional cost to cast this spell, sacrifice a creature.\nAdd an amount of {B} equal to the sacrificed creature's mana value.");
    const t = playTable({ pools: ['B', ''], hands: [[rite]], battlefield: [[creature('Test Giant', '{4}', 4, 4)]] });
    t.cast(0, 'Sacrifice');
    expect([t.sc.find('Test Giant').zone, t.sc.state.players[0]?.pool.length]).toStrictEqual(['graveyard', 4]);
  });
  it.each([
    ['Test Ring', 'Enchantment — Aura', 'Enchant permanent\nEnchanted permanent is a Moon Ring.', false],   // another card, not creature types
    ['Test Hex', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature is a Demon Spirit.', true],
  ])('%s', (name, type, text, want) => expect(written(name, type, '{1}', text).extra.every(isAutomatic)).toBe(want));
  it('the second of two names is a name too: "creatures named Mine Ember and Gate Ember" on Tower Ember', () => {
    const text = '{T}: You gain 1 life. If you control creatures named Mine Ember and Gate Ember, you gain 3 life instead.';
    const tower = { ...creature('Tower Ember', '{1}', 1, 1) };
    tower.extra = compileCard({ ...tower.card, text, cmc: 0, printings: [] } as unknown as Card, null, { names: ['Tower Ember', 'Mine Ember', 'Gate Ember'] }).faces[0]!.abilities;
    for (const [others, life] of [[['Mine Ember', 'Gate Ember'], 43], [['Mine Ember', 'Mine Ember'], 41]] as const) {
      const t = playTable({ battlefield: [[tower, ...others.map((n) => creature(n, '{1}', 1, 1))]] });
      t.activate(0, 'Tower Ember', 0);
      expect(t.life(0)).toBe(life);
    }
  });
});
