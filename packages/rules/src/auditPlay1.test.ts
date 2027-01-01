// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. What "it" is after two sentences or a condition, a name beside
// a station symbol, plurals, and rules that a creature arriving later falls under too.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { singular } from './text/grammar/vocab.js';
import { aimAt, blockChoices, both, countersOf, fight, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 5 }, () => basic('Plains')));
const keywords = (t: PlayTable, name: string): readonly string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;

describe('"it" after "target ... gains ..." (CR 115.1, 701.50a)', () => {
  const regent = (words: string): CardSpec => readCard('Test Regent', 'Enchantment', '{1}', 'At the beginning of combat on your turn, ' + words);
  const begin = (card: CardSpec): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[card, being('First Elf', 'Elf', '1/1'), being('Second Elf', 'Elf', '1/1')], []], hands: [[creature('Test Ox', '{1}', 2, 2)], []] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'targets' || s.zones.stack.length > 0);
    return t;
  };
  it('one target is asked for, and that one connives', () => {
    const t = begin(regent('target Elf you control gains menace until end of turn. It connives.'));
    const body = t.sc.state.pending?.prompts[0]?.body;
    expect(body?.k === 'targets' ? body.reqs.length : null).toBe(1);
    t.settle(both(aimAt(['Second Elf']), pick('Test Ox')));
    expect([countersOf(t, 'First Elf'), countersOf(t, 'Second Elf'), keywords(t, 'Second Elf').includes('menace'), t.sc.find('Test Ox').zone]).toStrictEqual([0, 1, true, 'graveyard']);
  });
  it('two that are named are two', () => {
    const t = begin(regent('target Elf you control gains menace until end of turn. Another target Elf you control gains flying until end of turn.'));
    t.settle(aimAt(['First Elf'], ['Second Elf']));
    expect([keywords(t, 'First Elf').includes('menace'), keywords(t, 'First Elf').includes('flying'), keywords(t, 'Second Elf').includes('flying')]).toStrictEqual([true, false, true]);
  });
});

describe('a name between a station symbol and its ability (CR 722.2a)', () => {
  const ship = readCard('Test Cruiser', 'Artifact — Spacecraft', '{3}', 'Station\n4+ | Cruise Mode — Creatures you control have vigilance.\n8+ | Grand Assault Mode — Creatures you control have trample.', '4/4');
  const has = (n: number): boolean[] => {
    const t = playTable({ battlefield: [[placed(ship, { counters: { charge: n } }), creature('Test Ox', '{1}', 2, 2)], []] });
    return ['vigilance', 'trample'].map((k) => keywords(t, 'Test Ox').includes(k));
  };
  it('each line waits for its own number of counters', () => {
    expect([has(3), has(4), has(7), has(8)]).toStrictEqual([[false, false], [true, false], [true, false], [true, true]]);
  });
});

describe('"it" after a condition about counters on this permanent (CR 603.4, 608.2c)', () => {
  it('is this permanent, not the spell or the creature the event was about', () => {
    const post = readCard('Test Post', 'Artifact', '{1}', 'Whenever you cast an instant or sorcery spell, if this artifact has fewer than two charge counters on it, put a charge counter on it.');
    const note = (n: string): CardSpec => readCard(n, 'Sorcery', '{1}', 'You gain 1 life.');
    const t = playTable({ battlefield: [[post], []], hands: [[note('Note A'), note('Note B'), note('Note C')], []] });
    const seen = ['Note A', 'Note B', 'Note C'].map((n) => { t.cast(0, n); return countersOf(t, 'Test Post', 'charge'); });
    expect(seen).toStrictEqual([1, 2, 2]);
  });
  it('also where the counters are what is compared with', () => {
    const bot = being('Test Robot', 'Robot', '1/1', 'Whenever you attack, if the number of attacking creatures is greater than the number of quest counters on Test Robot, put a quest counter on it.');
    const t = playTable({ battlefield: [[bot, creature('Test Ox', '{1}', 2, 2)], []] });
    fight(t, [['Test Ox', 1]]);
    expect([countersOf(t, 'Test Robot', 'quest'), countersOf(t, 'Test Ox', 'quest')]).toStrictEqual([1, 0]);
  });
  it('"that creature" is still the one the event was about', () => {
    const altar = readCard('Test Altar', 'Artifact', '{1}', 'Whenever a creature you control enters, if this artifact has two or more charge counters on it, put a charge counter on that creature.');
    const t = playTable({ battlefield: [[placed(altar, { counters: { charge: 2 } })], []], hands: [[creature('Test Ox', '{1}', 2, 2)], []] });
    t.cast(0, 'Test Ox');
    expect([countersOf(t, 'Test Altar', 'charge'), countersOf(t, 'Test Ox', 'charge')]).toStrictEqual([2, 1]);
  });
});

describe('protection from Ring-bearers (CR 701.54, 702.16f)', () => {
  it('a creature with it is not blocked by one, and is by any other creature', () => {
    const lord = readCard('Test Lord', 'Enchantment', '{1}', 'Wraiths you control have protection from Ring-bearers.');
    const t = playTable({ battlefield: [[lord, being('Test Wraith', 'Wraith', '2/2')], [creature('Test Bearer', '{1}', 3, 3), creature('Test Ox', '{1}', 3, 3)]] });
    t.sc.find('Test Bearer').designations = ['ringBearer'];
    expect(blockChoices(t, [['Test Wraith', 1]])).toStrictEqual({ 'Test Ox': ['Test Wraith'] });
  });
  it('a Ring-bearer is no creature type: the word means the creature that was chosen as one', () => {
    const t = playTable({ battlefield: [[readCard('Test Warden', 'Enchantment', '{1}', 'Ring-bearers you control have trample.'), creature('Test Bearer', '{1}', 3, 3), creature('Test Ox', '{1}', 3, 3)], []] });
    t.sc.find('Test Bearer').designations = ['ringBearer'];
    expect(['Test Bearer', 'Test Ox'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).keywords.includes('trample'))).toStrictEqual([true, false]);
  });
});

describe('plurals of creature types (CR 205.3m)', () => {
  it.each([['Hero', 'Heroes'], ['Army', 'Armies'], ['Phoenix', 'Phoenixes'], ['Octopus', 'Octopuses'], ['Walrus', 'Walruses'], ['Pony', 'Ponies']])('"%s": %s', (one, many) => {
    const lord = readCard('Test Lord', 'Enchantment', '{1}', 'Other ' + many + ' you control have trample.');
    const t = playTable({ battlefield: [[lord, being('Test One', one, '2/2'), being('Test Ox', 'Ox', '2/2')], []] });
    expect([keywords(t, 'Test One').includes('trample'), keywords(t, 'Test Ox').includes('trample')]).toStrictEqual([true, false]);
  });
  it('words that only look alike keep their own singular', () => {
    expect(['Horses', 'Mice', 'Tortoises', 'Zombies', 'Faeries', 'Allies', 'Oozes', 'Giraffes', 'Foxes', 'Leeches', 'Rhinos', 'Elves', 'Gates', 'Walrus', "Urza's", 'Mongooses', 'Cartouches'].map((w) => singular(w).w))
      .toStrictEqual(['horse', 'mouse', 'tortoise', 'zombie', 'faerie', 'ally', 'ooze', 'giraffe', 'fox', 'leech', 'rhino', 'elf', 'gate', 'walrus', "urza's", 'mongoose', 'cartouche']);
  });
  it('"face-down" is no creature type either, but how a permanent is (CR 708.2)', () => {
    expect(readings(written('Test Veil', 'Enchantment', '{1}', 'Face-down creatures you control get +0/+1.'))).toStrictEqual(['understood']);
    expect(JSON.stringify(written('Test Veil', 'Enchantment', '{1}', 'Face-down creatures you control get +0/+1.').extra)).not.toContain('subtypes');
  });
});

describe('a rule for the turn over a described group (CR 611.2c)', () => {
  const late = (text: string, more: CardSpec[], theirs: CardSpec[] = [], aim?: number): PlayTable => {
    const t = playTable({ battlefield: [more, theirs], hands: [[readCard('Test Order', 'Sorcery', '{1}', text), readCard('Late Wall', 'Creature — Wall', '{1}', 'Haste\nDefender', '2/2'), readCard('Late Ox', 'Creature — Ox', '{1}', 'Haste', '2/2')], []] });
    t.cast(0, 'Test Order', aim === undefined ? undefined : aimAt([aim]));
    return t;
  };
  it('a creature that comes later in the turn attacks despite defender', () => {
    const t = late("Creatures you control with defender can attack this turn as though they didn't have defender.", []);
    t.cast(0, 'Late Wall');
    fight(t, [['Late Wall', 1]]);
    expect(t.life(1)).toBe(38);
  });
  it('one the words do not mean can block', () => {
    const t = late("Creatures without flying can't block this turn.", [creature('Test Ox', '{1}', 2, 2)], [creature('Test Bear', '{1}', 2, 2), readCard('Test Bird', 'Creature — Bird', '{1}', 'Flying', '1/1')]);
    expect(blockChoices(t, [['Test Ox', 1]])).toStrictEqual({ 'Test Bird': ['Test Ox'] });
  });
  it('one that comes later cannot be blocked', () => {
    const t = late("Creatures you control can't be blocked this turn.", [], [creature('Test Bear', '{1}', 2, 2)]);
    t.cast(0, 'Late Ox');
    expect(blockChoices(t, [['Late Ox', 1]])).toStrictEqual({});
  });
  it("only the creatures of the player who was targeted", () => {
    const t = late("Creatures target player controls can't attack this turn.", [], [], 1);
    t.cast(0, 'Late Ox');
    fight(t, [['Late Ox', 1]]);
    expect(t.life(1)).toBe(38);
    const mine = late("Creatures target player controls can't attack this turn.", [], [], 0);
    mine.cast(0, 'Late Ox');
    fight(mine, []);
    const asked = mine.asked.filter((p) => p.body.k === 'attackers').length;
    expect([mine.life(1), asked]).toStrictEqual([40, 0]);
  });
  it('a creature named by itself is the only one', () => {
    const t = playTable({ battlefield: [[creature('Test Ox', '{1}', 2, 2)], [creature('Test Bear', '{1}', 2, 2), creature('Test Cub', '{1}', 1, 1)]], hands: [[readCard('Test Order', 'Sorcery', '{1}', "Target creature can't block this turn.")], []] });
    t.cast(0, 'Test Order', aimAt(['Test Bear']));
    expect(blockChoices(t, [['Test Ox', 1]])).toStrictEqual({ 'Test Cub': ['Test Ox'] });
  });
});
