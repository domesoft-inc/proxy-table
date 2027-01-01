// "Attacks and isn't blocked" (CR 509.3g), a count said before the instruction, cards revealed "this way" (CR 608.2c),
// and assimilate of a card exiled or just found (CR 701.72b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countNamed, countersOf, fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const wall = creature('Test Wall', '{1}', 0, 9);
const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 1, 1);

describe('"attacks and isn\'t blocked"', () => {
  const jewel = readCard('Test Jewel', 'Artifact', '{6}', "Whenever one or more creatures an opponent controls attack you and aren't blocked, that player draws three cards and gains control of ~. Untap it.");
  const play = (blocks: [string, string][], players = 2, at: 0 | 1 | 2 = 1) => {
    const t = playTable({ players, battlefield: [[ant, bee], [jewel, wall]], libraries: [deck, deck, deck].slice(0, players) });
    t.sc.find('Test Jewel').status.tapped = true;
    fight(t, [['Test Ant', at], ['Test Bee', at]], blocks);
    return [t.hand(0).length, chars(t.sc.state, t.sc.lib, t.sc.id('Test Jewel')).controller, t.sc.find('Test Jewel').status.tapped];
  };
  it('once for all of them, and as long as one is not blocked', () => {
    expect([play([]), play([['Test Wall', 'Test Ant']])]).toStrictEqual([[3, 0, false], [3, 0, false]]);
  });
  it('not when another player is attacked', () => {
    expect(play([], 3, 2)).toStrictEqual([0, 1, true]);
  });
  it('one creature by itself: blocked, and not blocked', () => {
    const card = readCard('Test Runner', 'Creature — Cat', '{1}{G}', "Whenever ~ attacks and isn't blocked, draw a card.", '2/2');
    const run = (blocks: [string, string][]) => { const t = playTable({ battlefield: [[card], [wall]], libraries: [deck, deck] }); fight(t, [['Test Runner', 1]], blocks); return t.hand(0).length; };
    expect([run([]), run([['Test Wall', 'Test Runner']])]).toStrictEqual([1, 0]);
  });
});

describe('a count said first', () => {
  it('"For each permanent exiled this way, its controller draws a card"', () => {
    const frogs = readCard('Test Frogs', 'Artifact', '{2}', 'When ~ enters, for each opponent, exile up to one target permanent that player controls. For each permanent exiled this way, its controller draws a card.');
    const t = playTable({ players: 3, battlefield: [[], [ant], [bee]], hands: [[frogs], [], []], libraries: [deck, deck, deck] });
    t.cast(0, 'Test Frogs', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.reqs.map((_r, i) => (i === 0 ? [{ obj: x.sc.id('Test Ant') }] : [])) } : undefined));
    expect([t.hand(0).length, t.hand(1).length, t.hand(2).length]).toStrictEqual([0, 1, 0]);
  });
  it('"For each nonland card revealed this way": of every player', () => {
    const envoy = readCard('Test Envoy', 'Creature — Human', '{1}{G}', 'When ~ enters, each player reveals the top card of their library, then draws a card. For each nonland card revealed this way, put a +1/+1 counter on ~.', '1/1');
    const play = (...top: (typeof ant)[]) => {
      const t = playTable({ hands: [[envoy], []], libraries: top.map((c) => [c, ...deck]) });
      t.cast(0, 'Test Envoy');
      return [countersOf(t, 'Test Envoy'), t.hand(0).length, t.hand(1).length];
    };
    expect([play(ant, bee), play(ant, basic('Island')), play(basic('Swamp'), basic('Island'))]).toStrictEqual([[2, 1, 1], [1, 1, 1], [0, 1, 1]]);
  });
  it('of "that creature", which is each of them, it is done once for each and no count', () => {
    for (const s of ['Whenever ~ attacks, for each creature you control, put a +1/+1 counter on that creature.', 'Whenever ~ attacks, for each creature you control, its controller draws a card.']) {
      expect(readings(written('Test Odd', 'Creature — Cat', '{W}', s, { pt: '1/1' })), s).toContain('understood');
      expect(JSON.stringify(written('Test Odd', 'Creature — Cat', '{W}', s, { pt: '1/1' }).extra), s).toContain('"op":"eachOne"');
    }
  });
});

describe('assimilate', () => {
  it('a creature card exiled with the source', () => {
    const drone = readCard('Test Drone', 'Artifact Creature — Borg', '{3}', "When ~ enters, exile target opponent's graveyard.\nWhenever ~ attacks, assimilate a creature card exiled with it.", '2/2');
    const t = playTable({ hands: [[drone], []], graveyards: [[], [ant, basic('Island')]], libraries: [deck, deck] });
    t.cast(0, 'Test Drone', aimAt([1]));
    t.sc.find('Test Drone').controlSinceTurn = 0;
    fight(t, [['Test Drone', 1]]);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ant'));
    expect([d.controller, d.power, d.subtypes, d.types.includes('artifact'), t.sc.find('Island').zone]).toStrictEqual([0, 2, ['Borg'], true, 'exile']);
  });
  it('the card found, and the others go to the bottom', () => {
    const queen = readCard('Test Queen', 'Artifact Creature — Borg', '{3}', 'When ~ enters, target opponent exiles cards from the top of their library until they exile a creature card. Assimilate that card. They put the rest on the bottom in a random order.', '2/2');
    const t = playTable({ hands: [[queen], []], libraries: [deck, [basic('Island'), basic('Swamp'), ant, basic('Plains')]] });
    t.cast(0, 'Test Queen', aimAt([1]));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Ant')).controller, countersOf(t, 'Test Ant'), t.sc.state.zones.library[1]?.length, t.sc.state.zones.exile.length]).toStrictEqual([0, 1, 3, 0]);
  });
});

describe('"Until end of turn, whenever a creature deals combat damage to you, destroy that creature"', () => {
  it('means the creature that dealt it, each time', () => {
    const vow = readCard('Test Vow', 'Instant', '{W}', 'Until end of turn, whenever a creature deals combat damage to you, destroy that creature and create a 2/1 red Warrior creature token with haste.');
    const t = playTable({ battlefield: [[ant, bee, creature('Test Cow', '{G}', 1, 1)], []], hands: [[], [vow]], libraries: [deck, deck] });
    t.d.pass(0);
    t.cast(1, 'Test Vow');
    const none: Chooser = () => undefined;
    fight(t, [['Test Ant', 1], ['Test Bee', 1]], [], both(none));
    expect([t.sc.find('Test Ant').zone, t.sc.find('Test Bee').zone, t.sc.find('Test Cow').zone, countNamed(t, 'Warrior')]).toStrictEqual(['graveyard', 'graveyard', 'battlefield', 2]);
  });
});
