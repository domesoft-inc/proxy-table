// Small families of wordings of the preconstructed decks, from invented card text: costs that mill,
// discard a hand or put a counter (CR 118, 602.1), attacking despite defender (CR 702.3b), what is
// counted of the players a condition holds for (CR 608.2c), "sacrifices the rest" (CR 701.21a), and
// cards put back on top of a library (CR 401.4).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { GameState } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { both, countersOf, countNamed, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';

const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const bear = (name: string, pt = '2/2', text = ''): CardSpec => readCard(name, 'Creature — Bear', '{1}', text, pt);
const relic = (text: string, name = 'Test Relic'): CardSpec => readCard(name, 'Artifact', '{2}', text);
const sorcery = (text: string, name = 'Test Edict'): CardSpec => readCard(name, 'Sorcery', '{1}', text);
const take = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' && p.body.from.some((id) => names.includes(t.names([id])[0] as string)) ? { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)) } : undefined);
const automatic = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood');
const derived = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const endOf = (turn: number) => (s: GameState): boolean => s.turn.number > turn && !s.pending;
const nextTurn = (t: PlayTable): void => { advance(t, endOf(t.sc.state.turn.number)); };

describe('the lines are read, and what is close to them and means something else is not', () => {
  it.each([
    '{T}, Mill a card: Add {G}.',
    '{2}, {T}, Discard your hand: Draw a card.',
    '{1}, Put a page counter on ~: Draw a card.',
    'Creatures you control with defender can attack as though they didn\'t have defender.',
    'At the beginning of each opponent\'s end step, if that player controls more creatures than you, draw a card.',
    'At the beginning of your upkeep, investigate once for each opponent who has more cards in hand than you.',
    'At the beginning of your end step, if there is no monarch, target opponent becomes the monarch.',
    'As long as you have at least 7 life more than your starting life total, creatures you control get +2/+2.',
    'At the beginning of each opponent\'s end step, that player chooses up to two creatures they control, then sacrifices the rest.',
    'At the beginning of each end step, if a player lost 4 or more life this turn, draw a card.',
    'Protection from white and from blue',
  ])('%s', (text) => expect(automatic(text)).toBe(true));
  it.each([
    'When ~ dies, if that player controls more creatures than you, draw a card.',
    'Whenever a creature enters, if that player controls more creatures than you, draw a card.',
    'As long as that player controls more creatures than you, creatures you control get +1/+1.',
    '{T}, Mill a creature card: Add {G}.',
    'At the beginning of your upkeep, investigate once for each opponent who has more cards in exile than you.',
    'As long as you have at least 7 life more than an opponent\'s starting life total, creatures you control get +2/+2.',
    'At the beginning of your upkeep, if you control the artifact with the greatest mana value or tied for the greatest power, draw a card.',
    'At the beginning of each opponent\'s end step, that player chooses up to two creatures you control, then sacrifices the rest.',
  ])('left by hand: %s', (text) => expect(automatic(text)).toBe(false));
  it('a count of players is said again as it is printed', () => {
    const text = 'At the beginning of your end step, put a soul counter on ~ for each player who lost life this turn.';
    expect(explainAbility(compileText(text)[0]!)).toBe(text);
  });
});

describe('costs', () => {
  it('mana from an ability that mills as its cost: it uses the stack, being no mana ability (CR 605.1a)', () => {
    const t = playTable({ battlefield: [[relic('{T}, Mill a card: Add {G}.')], []], libraries: [deck(3), deck()] });
    const had = t.sc.state.players[0]!.pool.length;
    t.activate(0, 'Test Relic', 0);
    expect([t.sc.state.players[0]!.pool.length - had, t.sc.state.zones.library[0]!.length, t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([1, 2, 1]);
  });
  it('is not offered with nothing left to mill (CR 118.3)', () => {
    const t = playTable({ battlefield: [[relic('{T}, Mill a card: You gain 1 life.')], []], libraries: [[], deck()] });
    expect(playableActions(t.sc.state, t.sc.lib, 0).some((a) => a.obj === t.sc.id('Test Relic'))).toBe(false);
  });
  it('the whole hand is discarded, however many cards it holds', () => {
    const t = playTable({ hands: [[bear('Bear A'), bear('Bear B'), bear('Bear C')], []], battlefield: [[relic('{T}, Discard your hand: You gain 5 life.')], []] });
    t.activate(0, 'Test Relic', 0);
    expect([t.life(0), t.hand(0).length, t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([45, 0, 3]);
    const empty = playTable({ battlefield: [[relic('{T}, Discard your hand: You gain 5 life.')], []] });
    empty.activate(0, 'Test Relic', 0);
    expect(empty.life(0)).toBe(45);
  });
  it('a counter is put on the source as the cost', () => {
    const t = playTable({ battlefield: [[relic('{T}, Put a page counter on ~: You gain 1 life.')], []] });
    t.activate(0, 'Test Relic', 0);
    expect([t.life(0), countersOf(t, 'Test Relic', 'page')]).toStrictEqual([41, 1]);
  });
});

describe('defender (CR 702.3b)', () => {
  const wall = () => bear('Test Wall', '1/4', 'Defender');
  const canAttack = (t: PlayTable): boolean => {
    advance(t, (s) => (s.pending?.prompts ?? []).some((p) => p.body.k === 'attackers') || s.turn.step === 'main2');
    return (t.sc.state.pending?.prompts ?? []).some((p) => p.body.k === 'attackers');
  };
  it('attacks as though it had none while the permission is there', () => {
    expect(canAttack(playTable({ battlefield: [[wall()], []] }))).toBe(false);
    expect(canAttack(playTable({ battlefield: [[wall(), relic('Creatures you control can attack as though they didn\'t have defender.')], []] }))).toBe(true);
  });
});

describe('players a condition holds for', () => {
  it('only opponents with more creatures are counted', () => {
    const t = playTable({ battlefield: [[bear('Bear A')], [bear('Bear B'), bear('Bear C')]], hands: [[sorcery('Create a 1/1 white Soldier creature token for each opponent who controls more creatures than you.')], []] });
    t.cast(0, 'Test Edict');
    expect(countNamed(t, 'Soldier')).toBe(1);
    const even = playTable({ battlefield: [[bear('Bear A')], [bear('Bear B')]], hands: [[sorcery('Create a 1/1 white Soldier creature token for each opponent who controls more creatures than you.')], []] });
    even.cast(0, 'Test Edict');
    expect(countNamed(even, 'Soldier')).toBe(0);
  });
  it('"that player" of a step is the one whose turn it is', () => {
    const table = (mine: CardSpec[]) => playTable({ battlefield: [[relic('At the beginning of each opponent\'s end step, if that player controls more creatures than you, you gain 3 life.'), ...mine], [bear('Bear B')]], libraries: [deck(), deck()] });
    const t = table([]);
    nextTurn(t);
    expect(t.life(0)).toBe(40);
    nextTurn(t);
    expect(t.life(0)).toBe(43);
    const even = table([bear('Bear A')]);
    nextTurn(even); nextTurn(even);
    expect(even.life(0)).toBe(40);
  });
  it('"that player" of what an opponent\'s permanent does is who controls it (CR 603.4)', () => {
    const table = (mine: CardSpec[]) => playTable({ battlefield: [[relic('Whenever a creature an opponent controls enters, if that player controls more creatures than you, you gain 3 life.'), ...mine], []],
      hands: [[readCard('Test Gift', 'Sorcery', '{W}', 'Each opponent creates a 1/1 white Soldier creature token.')], []] });
    const t = table([]);
    t.cast(0, 'Test Gift');
    expect(t.life(0)).toBe(43);
    const even = table([bear('Bear A')]);
    even.cast(0, 'Test Gift');
    expect(even.life(0)).toBe(40);
  });
  it('for each opponent, you create: they are all yours', () => {
    const t = playTable({ hands: [[sorcery('For each opponent, you create a 1/1 white Soldier creature token.')], []] });
    t.cast(0, 'Test Edict');
    expect([countNamed(t, 'Soldier'), t.sc.find('Soldier').controller]).toStrictEqual([1, 0]);
  });
  it('life over the starting total is measured against the table\'s setting (CR 103.4)', () => {
    const t = playTable({ battlefield: [[relic('As long as you have at least 7 life more than your starting life total, creatures you control get +2/+2.'), bear('Bear A')], []], hands: [[sorcery('You gain 6 life.', 'Test Balm'), sorcery('You gain 1 life.', 'Test Salve')], []] });
    t.cast(0, 'Test Balm');
    expect(derived(t, 'Bear A').power).toBe(2);
    t.cast(0, 'Test Salve');
    expect(derived(t, 'Bear A').power).toBe(4);
  });
  it('the greatest, or tied for it', () => {
    const line = 'You gain 2 life if you control the creature with the greatest power or tied for the greatest power.';
    const gains = (mine: CardSpec[], theirs: CardSpec[]): number => {
      const t = playTable({ battlefield: [mine, theirs], hands: [[sorcery(line)], []] });
      t.cast(0, 'Test Edict');
      return t.life(0) - 40;
    };
    expect([gains([bear('A')], [bear('B')]), gains([bear('A')], [bear('B', '3/3')]), gains([], []), gains([bear('A')], [])]).toStrictEqual([2, 0, 0, 2]);
  });
});

describe('sacrificing the rest (CR 701.21a)', () => {
  it('each player keeps what they chose', () => {
    const t = playTable({ battlefield: [[bear('Bear A'), bear('Bear B'), bear('Bear C')], [bear('Bear D')]], hands: [[sorcery('Each player chooses a creature they control, then sacrifices the rest.')], []] });
    t.cast(0, 'Test Edict', take('Bear B'));
    expect(['Bear A', 'Bear B', 'Bear C', 'Bear D'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'battlefield', 'graveyard', 'battlefield']);
  });
  it('up to two: none may be kept', () => {
    const t = playTable({ battlefield: [[], [bear('Bear A'), bear('Bear B')]], hands: [[sorcery('Target opponent chooses up to two creatures they control, then sacrifices the rest.')], []] });
    t.cast(0, 'Test Edict', (p) => (p.body.k === 'chooseObjects' && p.seat === 1 ? { k: 'chooseObjects', objs: [] } : undefined));
    expect(['Bear A', 'Bear B'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('hands and libraries', () => {
  it('each player discards every card of their own hand', () => {
    const t = playTable({ hands: [[sorcery('Each player discards their hand, then draws two cards.'), bear('Bear A')], [bear('Bear B'), bear('Bear C'), bear('Bear D')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Edict');
    expect([t.hand(0).length, t.hand(1).length, t.sc.state.zones.graveyard[1]!.length]).toStrictEqual([2, 2, 3]);
  });
  it('cards go back on top, the last chosen uppermost (CR 401.4)', () => {
    const t = playTable({ hands: [[sorcery('Draw a card, then put two cards from your hand on top of your library in any order.'), bear('Bear A'), bear('Bear B')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Edict', take('Bear A', 'Bear B'));
    const lib = t.sc.state.zones.library[0]!;
    expect([t.hand(0).length, lib.length]).toStrictEqual([1, 13]);
    // The end of the list is the top of the library: the second one chosen is drawn first.
    expect(t.names(lib.slice(-2))).toStrictEqual(['Bear A', 'Bear B']);
  });
  it('"if you do" asks whether a card was discarded', () => {
    const t = playTable({ hands: [[sorcery('Discard a card. If you do, draw two cards.')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Edict');
    expect(t.hand(0).length).toBe(0);
    const some = playTable({ hands: [[sorcery('Discard a card. If you do, draw two cards.'), bear('Bear A')], []], libraries: [deck(), deck()] });
    some.cast(0, 'Test Edict');
    expect(some.hand(0).length).toBe(2);
  });
});
