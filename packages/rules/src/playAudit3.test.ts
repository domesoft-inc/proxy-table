// Readings that played as if right and were not, found by playing the cards of the precons one by one,
// each with an invented card of the same wording: a Class whose ability had triggered before it left, a
// copy of a spell that was kicked or had an X, what a card is as it enters, and questions that did not
// say how much they were about.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const thing = (name: string, text = ''): CardSpec => readCard(name, 'Artifact', '{1}', text);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const xIs = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);
const times = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
/** Both players pass once: the top of the stack resolves, and what it triggered waits. */
const resolveOne = (t: PlayTable): void => { t.d.pass(0); t.d.pass(1); };
const wreck = spell('Test Wreck', 'Destroy target permanent.');

describe('an ability of a Class at its level (CR 717.2a, 603.4, 113.7a)', () => {
  const works = readCard('Test Works', 'Enchantment — Class', '{1}', '(Gain the next level as a sorcery to add its ability.)\nWhenever you gain life, draw a card.\n{1}: Level 2\nWhenever one or more cards leave your graveyard, this Class deals 2 damage to each opponent.\n{1}: Level 3\nSpells you cast from anywhere other than your hand cost {2} less to cast.');
  const dig = readCard('Test Dig', 'Sorcery', '{1}', 'Exile all creature cards from your graveyard.');
  const table = (level2: boolean): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[works], []], graveyards: [[ox(), ox('Test Elk')], []], hands: [[dig, wreck], []] });
    if (level2) t.activate(0, 'Test Works', 0 + chars(t.sc.state, t.sc.lib, t.sc.id('Test Works')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    return t;
  };
  it('that has triggered does what it says also when the Class has left since', () => {
    const t = table(true);
    t.put(0, 'Test Dig');
    resolveOne(t);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    t.cast(0, 'Test Wreck', aimAt(['Test Works']));
    expect([board(t), lives(t)]).toStrictEqual([[], [40, 38]]);
  });
  it('triggers once for the cards that leave together, and not below its level', () => {
    const at = (level2: boolean): number[] => { const t = table(level2); t.cast(0, 'Test Dig'); return lives(t); };
    expect([at(true), at(false)]).toStrictEqual([[40, 38], [40, 40]]);
  });
});

describe('a copy of a permanent spell has the choices made for it: how often it was kicked, and X (CR 707.10, 107.3m, 702.33d)', () => {
  const twin = spell('Test Twin', 'Copy target creature spell you control.');
  /** The spell cast this way, and copied: the token enters first. */
  const copied = (card: CardSpec, choose: Chooser, after: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[], [ox('Their Ox', 2, 9)]], hands: [[card, twin], []] });
    const id = t.put(0, card.card.name, choose);
    t.put(0, 'Test Twin', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    resolveOne(t);
    resolveOne(t);
    t.settle(after);
    return t;
  };
  const each = (t: PlayTable, kind = '+1/+1'): number[] => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] !== 'Their Ox').map((id) => t.sc.state.objects[id]!.counters[kind] ?? 0);
  it('multikicked: the token enters with the counters and has as many targets', () => {
    const acrobat = being('Test Acrobat', 'Human', '2/2', 'Multikicker {2}\nTest Acrobat enters with a +1/+1 counter on it for each time it was kicked.\nWhen Test Acrobat enters, it deals damage equal to its power to each of up to X targets, where X is the number of times it was kicked.');
    const t = copied(acrobat, times(2), aimAt(['Their Ox', 1]));
    expect([each(t), t.life(1), t.sc.find('Their Ox').damage]).toStrictEqual([[2, 2], 32, 8]);
    const plain = copied(acrobat, times(0), aimAt(['Their Ox', 1]));
    expect([each(plain), plain.life(1)]).toStrictEqual([[0, 0], 40]);
  });
  it('X in the cost: for the counters it enters with and for what triggers', () => {
    const hydra = being('Test Hydra', 'Hydra', '1/1', 'Test Hydra enters with X +1/+1 counters on it.\nWhen Test Hydra enters, you gain X life.', '{X}{G}');
    const t = copied(hydra, xIs(3));
    expect([each(t), t.life(0)]).toStrictEqual([[3, 3], 46]);
  });
  it('squad: the token makes its own copies', () => {
    expect(each(copied(being('Test Mate', 'Soldier', '1/1', 'Squad {1}'), times(2)))).toHaveLength(6);
  });
  it('no mana was spent on the copy, and it did not escape (CR 702.138b)', () => {
    expect(each(copied(being('Test Prism', 'Golem', '1/1', 'Sunburst', '{W}{U}'), () => undefined)).sort()).toStrictEqual([0, 2]);
    const ghost = being('Test Ghost', 'Spirit', '1/1', 'Escape—{G}, Exile a card from your graveyard.\nTest Ghost escapes with a +1/+1 counter on it.');
    const t = playTable({ libraries: lands(2), graveyards: [[ghost, basic('Forest')], []], hands: [[twin], []] });
    const id = t.put(0, 'Test Ghost');
    t.cast(0, 'Test Twin', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    expect(each(t).sort()).toStrictEqual([0, 1]);
  });
});

describe('what a card is as it enters counts what the battlefield makes of it (CR 614.12)', () => {
  const tribe = readCard('Test Banner', 'Enchantment', '{1}', 'Each creature you control is a Hero in addition to its other types.');
  const rally = spell('Test Rally', 'Return target creature card from your graveyard to the battlefield. If a Hero enters this way, it enters with two additional +1/+1 counters on it.');
  const lord = being('Test Lord', 'Hero', '1/1', 'Each other Hero you control enters with an additional +1/+1 counter on it.');
  const back = (card: CardSpec, mine: CardSpec[], theirs: CardSpec[] = []): number => {
    const t = playTable({ libraries: lands(2), battlefield: [mine, theirs], graveyards: [[card], []], hands: [[rally], []] });
    t.cast(0, 'Test Rally', aimAt([card.card.name]));
    return countersOf(t, card.card.name);
  };
  it('"if a Hero enters this way": printed, or by an effect that is there, once', () => {
    const hero = being('Test Knight', 'Human Hero', '2/2');
    expect([back(hero, []), back(hero, [tribe]), back(ox(), [tribe]), back(ox(), []), back(ox(), [], [tribe])]).toStrictEqual([2, 2, 2, 0, 0]);
  });
  const cast = (mine: CardSpec[], theirs: CardSpec[] = []): number => {
    const t = playTable({ libraries: lands(2), battlefield: [mine, theirs], hands: [[ox()], []] });
    t.cast(0, 'Test Ox');
    return countersOf(t, 'Test Ox');
  };
  it('"each other Hero you control enters with an additional counter" likewise', () => {
    expect([cast([lord, tribe]), cast([lord]), cast([lord], [tribe])]).toStrictEqual([1, 0, 0]);
  });
  it('and of a token', () => {
    const made = (mine: CardSpec[]): number => {
      const t = playTable({ libraries: lands(2), battlefield: [mine, []], hands: [[spell('Test Call', 'Create a 1/1 white Soldier creature token.')], []] });
      t.cast(0, 'Test Call');
      return countersOf(t, 'Soldier');
    };
    expect([made([lord, tribe]), made([lord])]).toStrictEqual([1, 0]);
  });
});

describe('questions say how much they are about (CR 608.2d)', () => {
  const texts = (t: PlayTable, k: 'yesNo' | 'chooseType'): string[] => t.asked.flatMap((p) => (p.body.k === k && 'text' in p.body ? [String(p.body.text)] : []));
  it('"put that number of counters on target creature": the number, not that of the target\'s counters', () => {
    const keeper = being('Test Keeper', 'Human Cleric', '1/5', 'Whenever another permanent you control is put into a graveyard from the battlefield, if it had one or more counters on it, you may put that number of +1/+1 counters on target creature.');
    const t = playTable({ libraries: lands(2), battlefield: [[keeper, placed(thing('Test Rock'), { counters: { charge: 3, page: 1 } }), ox()], []], hands: [[wreck], []] });
    let aimed = 0;
    t.cast(0, 'Test Wreck', both(say(true), (p, x) => (p.body.k === 'targets' ? aimAt([aimed++ === 0 ? 'Test Rock' : 'Test Ox'])(p, x) : undefined)));
    expect([texts(t, 'yesNo'), countersOf(t, 'Test Ox')]).toStrictEqual([['You may: put four +1/+1 counters on target creature (Test Ox)'], 4]);
  });
  const shape = (n: number): string[] => {
    const illusion = being('Test Phantom', 'Illusion', '6/6', 'When this creature enters, you may draw a card for each other creature you control that shares a creature type with it. If you do, discard a card.');
    const t = playTable({ libraries: lands(2), battlefield: [Array.from({ length: n }, (_, i) => being('Test Shade ' + i, 'Illusion', '1/1')), []], hands: [[illusion], []] });
    t.cast(0, 'Test Phantom', say(false));
    return texts(t, 'yesNo');
  };
  it('how many cards, also when it is one or none', () => {
    expect([shape(2), shape(1), shape(0)]).toStrictEqual([['You may: draw two cards. If you do: discard a card.'], ['You may: draw a card. If you do: discard a card.'], ['You may: draw zero cards. If you do: discard a card.']]);
  });
  it('a number that a hidden hand gives is not said: others see the question', () => {
    const seer = being('Test Seer', 'Wizard', '1/1', 'When this creature enters, you may draw a card for each creature card in your hand.');
    const t = playTable({ libraries: lands(2), hands: [[seer, ox()], []] });
    t.cast(0, 'Test Seer', say(false));
    expect(texts(t, 'yesNo')).toStrictEqual(['You may: draw a card for each creature in your hand']);
  });
  it('"your choice of a +1/+1 counter or two charge counters": how many of each', () => {
    const pilot = thing('Test Beacon', 'At the beginning of combat on your turn, put your choice of a +1/+1 counter or two charge counters on up to one other target artifact.');
    const t = playTable({ libraries: lands(2), battlefield: [[pilot, thing('Test Rock')], []] });
    advance(t, (s) => s.turn.step === 'declareAttackers' || s.turn.step === 'main2', both(aimAt(['Test Rock']), (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'charge' } : undefined)));
    expect([texts(t, 'chooseType'), countersOf(t, 'Test Rock', 'charge'), countersOf(t, 'Test Rock')]).toStrictEqual([['Choose the kind of counter: a +1/+1 counter or two charge counters.'], 2, 0]);
  });
  it('"up to two artifact cards from among them": as the card says it', () => {
    const hub = thing('Test Depot', 'When this artifact enters, mill five cards. You may put up to two artifact cards from among them into your hand.');
    const t = playTable({ libraries: [[thing('Rock A'), thing('Rock B'), thing('Rock C'), ox('Ox A'), ox('Ox B')], []], hands: [[hub], []] });
    t.cast(0, 'Test Depot', both(say(true), pick('Rock A', 'Rock C')));
    expect([texts(t, 'yesNo'), t.names(t.hand(0))]).toStrictEqual([['You may: put up to two artifact cards milled this way into your hand'], ['Rock A', 'Rock C']]);
  });
});
