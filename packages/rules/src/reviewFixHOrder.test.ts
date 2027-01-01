// What an instruction does at once, and what it does first (CR 608.2c, 603.2c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, playedWhole, readCard, say, type Chooser } from './testing/play.js';
import { basic, creature, token } from './testing/scenario.js';

const spell = (text: string, type = 'Sorcery') => readCard('Test Spell', type, '{0}', text);
const being = (name: string, text: string, pt: string, type = 'Creature — Test') => readCard(name, type, '{1}', text, pt);
const deck = () => Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const ant = creature('Ant', '{1}', 1, 1);

describe('"Starting with you, each player may put a permanent card ..." (CR 101.4)', () => {
  const words = 'Starting with you, each player may put a permanent card from their hand onto the battlefield.';
  const run = (text: string, caster: 0 | 1 = 0) => {
    const hands = [[creature('Ox', '{1}', 2, 2)], [creature('Elk', '{1}', 2, 2)]];
    (hands[caster] as unknown[]).push(readCard('Test Spell', 'Instant', '{0}', text));
    const t = playedWhole({ hands, libraries: [deck(), deck()] });
    if (caster === 1) t.d.pass(0);
    const seen: unknown[] = [];
    const choose: Chooser = (p, x) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      seen.push([p.seat, x.names(x.sc.state.zones.battlefield)]);
      return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) };
    };
    t.cast(caster, 'Test Spell', choose);
    return { seen, field: t.names(t.sc.state.zones.battlefield).sort() };
  };
  it('the next player sees what the one before has put there', () => { expect(run(words).seen).toStrictEqual([[0, []], [1, ['Ox']]]); });
  it('whoever cast it begins', () => { expect(run(words, 1).seen).toStrictEqual([[1, []], [0, ['Elk']]]); });
  it('goes round until no one does', () => { expect(run(words + ' Repeat this process until no one puts a card onto the battlefield.').field).toStrictEqual(['Elk', 'Ox']); });
  it('goes on after a round in which the last player put nothing', () => {
    const t = playedWhole({ hands: [[spell(words + ' Repeat this process until no one puts a card onto the battlefield.'), ant, ant, ant], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.sc.state.zones.battlefield.length, t.hand(0).length]).toStrictEqual([3, 0]);
  });
});

it('exiling the battlefield, graveyards and hands is one thing that happens (CR 603.2c)', () => {
  const well = readCard('Well', 'Enchantment', '{1}', 'Whenever one or more cards are put into exile, you gain 1 life.');
  const t = playedWhole({ battlefield: [[well, ant], [ant]], graveyards: [[ant], [ant]], libraries: [deck(), deck()],
    hands: [[spell('Exile all artifacts, creatures, and lands from the battlefield, all cards from all graveyards, and all cards from all hands.'), ant], [ant]] });
  const moved = t.cast(0, 'Test Spell').flatMap(({ e }) => (e.k === 'zone' && e.to === 'exile' ? [e.batch] : []));
  expect([moved.length, new Set(moved).size]).toStrictEqual([6, 1]);
  expect([t.life(0), t.names(t.sc.state.zones.battlefield), t.hand(1)]).toStrictEqual([41, ['Well'], []]);
});

it.each([true, false])('the name of what was exiled holds for hand and graveyard, one in hand or not (%s)', (held) => {
  const words = 'Exile target creature an opponent controls with mana value 2 or less and all other creatures that player controls with the same name as that creature. Then that player reveals their hand and exiles all cards with that name from their hand and graveyard.';
  const t = playedWhole({ battlefield: [[], [ant]], graveyards: [[], [ant]], hands: [[spell(words)], held ? [ant, basic('Forest')] : [basic('Forest')]] });
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.battlefield[0] as string }]] } : undefined));
  expect([t.names(t.sc.state.zones.exile), t.names(t.hand(1))]).toStrictEqual([held ? ['Ant', 'Ant', 'Ant'] : ['Ant', 'Ant'], ['Forest']]);
});

describe('"Destroy target nonblack creature. ... You gain control of all Equipment that were attached to it."', () => {
  const words = "Destroy target nonblack creature. It can't be regenerated. You gain control of all Equipment that were attached to it.";
  it.each([["Creatures you control have indestructible.\n", 'battlefield'], ['', 'graveyard']])('destroys first (%j)', (guard, zone) => {
    const t = playedWhole({ battlefield: [[], [ant, readCard('Sword', 'Artifact — Equipment', '{1}', guard + 'Equip {1}'), readCard('Spare', 'Artifact — Equipment', '{1}', 'Equip {1}')]], hands: [[spell(words)], []] });
    t.sc.find('Sword').attachedTo = { obj: t.sc.id('Ant') };
    t.cast(0, 'Test Spell', aimAt(['Ant']));
    const whose = (name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).controller;
    expect([t.sc.find('Ant').zone, whose('Sword'), whose('Spare')]).toStrictEqual([zone, 0, 1]);
  });
  it('takes the Equipment of a token', () => {
    const t = playedWhole({ battlefield: [[], [token('Cub', 1, 1), readCard('Sword', 'Artifact — Equipment', '{1}', 'Equip {1}')]], hands: [[spell(words)], []] });
    t.sc.find('Sword').attachedTo = { obj: t.sc.id('Cub') };
    t.cast(0, 'Test Spell', aimAt(['Cub']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Sword')).controller).toBe(0);
  });
});

describe('"Return target creature to its owner\'s hand. You may have Shapeshifters you control become copies of that creature"', () => {
  const words = "Return target creature to its owner's hand. You may have Shapeshifters you control become copies of that creature until end of turn.";
  const shifter = being('Shifter', '', '1/1', 'Creature — Shapeshifter');
  const watcher = being('Watcher', 'Whenever another creature leaves the battlefield, you gain 1 life.', '3/4');
  it('the copies were not there to see it leave', () => {
    const t = playedWhole({ battlefield: [[shifter], [watcher]], hands: [[spell(words)], []] });
    const id = t.sc.id('Shifter');
    t.cast(0, 'Test Spell', both(aimAt(['Watcher']), say(true)));
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.power, d.toughness, t.life(0), t.hand(1).length]).toStrictEqual(['Watcher', 3, 4, 40, 1]);
  });
  it('a token that is nothing any more is copied as it was (CR 608.2h)', () => {
    const t = playedWhole({ battlefield: [[shifter], [token('Cub', 5, 6)]], hands: [[spell(words)], []] });
    const id = t.sc.id('Shifter');
    t.cast(0, 'Test Spell', both(aimAt(['Cub']), say(true)));
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.power, d.toughness]).toStrictEqual(['Cub', 5, 6]);
  });
  it('stays as it is where you decline', () => {
    const t = playedWhole({ battlefield: [[shifter], [watcher]], hands: [[spell(words)], []] });
    t.cast(0, 'Test Spell', both(aimAt(['Watcher']), say(false)));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Shifter')).name).toBe('Shifter');
  });
});
