// More amounts and small instructions: opponents counted by what is true of them, a difference, the
// starting life total, creatures blocking one, cards chosen from the graveyard; with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { fight, countersOf, countNamed, pick, playTable, readCard, readings, say, both, written } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const beast = (name: string, text = '', pt = '3/3', type = 'Creature — Beast') => readCard(name, type, '{1}', text, pt);
const read = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));
const deck = (n = 6) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare ' + i));

describe('for each opponent who ... (CR 608.2h)', () => {
  it('counts the opponents it is true of, each against you', () => {
    const counter = beast('Test Counter', 'When this creature enters, you gain 2 life for each opponent who controls fewer creatures than you.');
    // With it you control two: seat 1 has two, seat 2 one, seat 3 none.
    const t = playTable({ players: 4, battlefield: [[beast('A')], [beast('B'), beast('C')], [beast('D')], []], hands: [[counter], [], [], []] });
    t.cast(0, 'Test Counter');
    expect(t.life(0)).toBe(44);
  });
  it('cards in hand, and a Clue for each', () => {
    const sleuth = beast('Test Sleuth', 'When this creature enters, investigate once for each opponent who has more cards in hand than you.');
    const t = playTable({ players: 3, hands: [[sleuth], deck(1), []] });
    t.cast(0, 'Test Sleuth');
    expect(countNamed(t, 'Clue')).toBe(1);
  });
});

describe('the difference and the starting life total', () => {
  it('"the difference between that creature\'s power and its toughness", whichever is greater', () => {
    const jaws = readCard('Test Jaws', 'Enchantment', '{1}', "Whenever a creature you control enters, each opponent loses life equal to the difference between that creature's power and its toughness.");
    const t = playTable({ battlefield: [[jaws], []], hands: [[beast('Wide', '', '1/4'), beast('Tall', '', '5/1'), beast('Even', '', '2/2')], []] });
    for (const [name, life] of [['Wide', 37], ['Tall', 33], ['Even', 33]] as const) {
      t.cast(0, name);
      expect(t.life(1)).toBe(life);
    }
  });
  it('"at least 7 life more than your starting life total"', () => {
    const angel = beast('Test Angel', 'As long as you have at least 7 life more than your starting life total, creatures you control get +2/+2.');
    for (const [life, power] of [[46, 3], [47, 5]] as const) {
      const t = playTable({ battlefield: [[angel], []], life: [life, 40] });
      expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Angel')).power).toBe(power);
    }
  });
  it('"you gain life and draw cards equal to its power" of the creature that died', () => {
    const t = playTable({ battlefield: [[beast('Test Gift', 'When this creature dies, you gain life and draw cards equal to its power.', '3/1')], []], libraries: [deck(), []], hands: [[readCard('Test End', 'Sorcery', '{B}', 'Destroy target creature.')], []] });
    t.cast(0, 'Test End');
    expect([t.life(0), t.hand(0).length]).toStrictEqual([43, 3]);
  });
});

it('"for each creature blocking it" (CR 509.1g)', () => {
  const brawler = beast('Test Brawler', 'Whenever a Beast you control becomes blocked, put a +1/+1 counter on that Beast for each creature blocking it.', '9/9');
  const t = playTable({ battlefield: [[placed(brawler, { sick: false }), placed(beast('Test Other'), { sick: false })], [beast('B1'), beast('B2'), beast('B3')]] });
  fight(t, [['Test Brawler', 1], ['Test Other', 1]], [['B1', 'Test Brawler'], ['B2', 'Test Brawler'], ['B3', 'Test Other']]);
  expect(countersOf(t, 'Test Brawler', '+1/+1')).toBe(2);
});

it('"you may return a land card from your graveyard to the battlefield tapped": chosen as it resolves', () => {
  const digger = beast('Test Digger', 'When this creature enters, mill two cards. Then you may return a land card from your graveyard to the battlefield tapped.');
  const t = playTable({ hands: [[digger], []], libraries: [[basic('Forest', 'Top Land'), beast('Second Card')], []] });
  t.cast(0, 'Test Digger', both(say(true), pick('Top Land')));
  expect([t.sc.find('Top Land').zone, t.sc.find('Top Land').status.tapped, t.sc.find('Second Card').zone]).toStrictEqual(['battlefield', true, 'graveyard']);
});

it('"you may put up to two ... from among them into your hand" takes only what was milled', () => {
  const sifter = beast('Test Sifter', 'When this creature enters, mill four cards. You may put up to two artifact cards from among them into your hand.');
  const relic = (n: string) => readCard(n, 'Artifact', '{1}', '');
  const t = playTable({ hands: [[sifter], []], graveyards: [[relic('Old Relic')], []], libraries: [[relic('R1'), relic('R2'), relic('R3'), beast('Test Beast')], []] });
  t.cast(0, 'Test Sifter', both(say(true), (p, x) => {
    if (p.body.k !== 'chooseObjects') return undefined;
    expect(x.names(p.body.from).sort()).toStrictEqual(['R1', 'R2', 'R3']);
    return pick('R1', 'R3')(p, x);
  }));
  expect(t.names(t.hand(0)).sort()).toStrictEqual(['R1', 'R3']);
});

it('near misses stay with the players', () => {
  for (const text of [
    'When this creature has five or more charge counters on it, draw a card.',
    'When this creature enters, draw a card for each opponent who fits.',
    'When this creature enters, you gain life and draw cards equal to its charm.',
    'When this creature enters, return a land card from a graveyard to the battlefield tapped and attacking.',
  ]) expect(read(text), text).not.toStrictEqual(['understood']);
});
