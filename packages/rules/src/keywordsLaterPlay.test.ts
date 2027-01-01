// Keywords of the preconstructed decks, from invented card text: escalate (CR 702.120), devour (CR
// 702.82), dredge (CR 702.52), impending (CR 702.176), harmonize (CR 702.180) and flanking (CR 702.25).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import type { GameState } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { both, countersOf, countNamed, fight, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';

const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const bear = (name: string, pt = '2/2', text = ''): CardSpec => readCard(name, 'Creature — Bear', '{1}', text, pt);
const way = (re: RegExp): Chooser => (p) => (p.title !== 'choosing how to cast a spell' || p.body.k !== 'modes' ? undefined : { k: 'modes', modes: [p.body.texts.findIndex((o) => re.test(o))] });
const modes = (...chosen: number[]): Chooser => (p) => (p.title === 'choosing modes' ? { k: 'modes', modes: chosen } : undefined);
const take = (title: RegExp, ...names: string[]): Chooser => (p, t) => (title.test(p.title) && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)) } : undefined);
const automatic = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood');
const derived = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const asked = (t: PlayTable, title: string): Prompt[] => t.asked.filter((p) => p.title === title);
const endOf = (turn: number) => (s: GameState): boolean => s.turn.number > turn && !s.pending;

describe('the lines are read, and said again as they are printed', () => {
  it.each(['Escalate {G}', 'Escalate—Tap an untapped creature you control', 'Devour 2', 'Dredge 3', 'Impending 4—{2}{W}{W}', 'Harmonize {X}{R}{R}', 'Flanking'])('%s', (text) => {
    expect(automatic(text)).toBe(true);
    expect(explainAbility(compileText(text)[0]!)).toBe(text);
  });
  it.each(['Devour land 3', 'Devour', 'Dredge', 'Impending {2}{W}{W}', 'Harmonize'])('left by hand: %s', (text) => expect(automatic(text)).toBe(false));
});

describe('escalate (CR 702.120)', () => {
  const LIST = '\nChoose one or more —\n• You gain 3 life.\n• Draw a card.\n• Create a 1/1 green Elf creature token.';
  const table = (cost: string, pool: string, more: CardSpec[] = []) =>
    playTable({ pools: [pool, ''], hands: [[readCard('Test Verdict', 'Sorcery', '{1}', 'Escalate' + cost + LIST)], []], battlefield: [more, []], libraries: [deck(), deck()] });
  it('each mode beyond the first is paid for', () => {
    const t = table(' {G}', 'RGG');
    t.cast(0, 'Test Verdict', modes(0, 1, 2));
    expect([t.life(0), t.hand(0).length, countNamed(t, 'Elf'), t.sc.state.players[0]!.pool.length]).toStrictEqual([43, 1, 1, 0]);
  });
  it('one mode costs nothing more', () => {
    const t = table(' {G}', 'RGG');
    t.cast(0, 'Test Verdict', modes(1));
    expect([t.hand(0).length, t.sc.state.players[0]!.pool.length]).toStrictEqual([1, 2]);
  });
  it('a cost that taps creatures takes a different one for each', () => {
    const t = table('—Tap an untapped creature you control.', 'R', [bear('Bear A'), bear('Bear B'), bear('Bear C')]);
    t.cast(0, 'Test Verdict', modes(0, 1, 2));
    expect([t.life(0), ['Bear A', 'Bear B', 'Bear C'].filter((n) => t.sc.find(n).status.tapped).length]).toStrictEqual([43, 2]);
  });
});

describe('devour (CR 702.82)', () => {
  const wurm = () => readCard('Test Glutton', 'Creature — Dragon', '{2}', 'Devour 2\nWhen this creature enters, you gain life equal to its power.', '1/1');
  it('puts N counters for each creature sacrificed, before anything sees it enter', () => {
    const t = playTable({ hands: [[wurm()], []], battlefield: [[bear('Bear A'), bear('Bear B'), bear('Bear C')], [bear('Their Bear')]] });
    t.cast(0, 'Test Glutton', take(/devour/, 'Bear A', 'Bear B'));
    const question = asked(t, 'choosing creatures to devour');
    expect(question.map((p) => (p.body.k === 'chooseObjects' ? t.names(p.body.from).length : 0))).toStrictEqual([3]);
    expect([countersOf(t, 'Test Glutton'), t.life(0), t.sc.find('Bear A').zone, t.sc.find('Bear C').zone]).toStrictEqual([4, 45, 'graveyard', 'battlefield']);
  });
  it('nothing has to be sacrificed, and with nothing there nobody is asked', () => {
    const t = playTable({ hands: [[wurm()], []], battlefield: [[bear('Bear A')], []] });
    t.cast(0, 'Test Glutton');
    expect([countersOf(t, 'Test Glutton'), t.sc.find('Bear A').zone]).toStrictEqual([0, 'battlefield']);
    const alone = playTable({ hands: [[wurm()], []] });
    alone.cast(0, 'Test Glutton');
    expect(asked(alone, 'choosing creatures to devour')).toHaveLength(0);
  });
});

describe('dredge (CR 702.52)', () => {
  const moss = () => readCard('Test Moss', 'Sorcery', '{1}{G}', 'You gain 1 life.\nDredge 3');
  const study = () => readCard('Test Study', 'Sorcery', '{1}', 'Draw two cards.');
  const table = (cards: number) => playTable({ hands: [[study()], []], graveyards: [[moss()], []], libraries: [deck(cards), deck()] });
  it('the card comes back and three are milled in place of one draw', () => {
    const t = table(10);
    t.cast(0, 'Test Study', take(/dredging/, 'Test Moss'));
    // The first draw is replaced; the second is a draw, with nothing left to dredge.
    expect([t.sc.find('Test Moss').zone, t.hand(0).length, t.sc.state.zones.library[0]!.length, t.sc.state.zones.graveyard[0]!.length]).toStrictEqual(['hand', 2, 6, 4]);
    expect(asked(t, 'drawing a card or dredging instead')).toHaveLength(1);
  });
  it('the player may just draw', () => {
    const t = table(10);
    t.cast(0, 'Test Study');
    expect([t.sc.find('Test Moss').zone, t.hand(0).length]).toStrictEqual(['graveyard', 2]);
  });
  it('not with fewer cards in the library than it mills (CR 702.52b)', () => {
    const t = table(2);
    t.cast(0, 'Test Study', take(/dredging/, 'Test Moss'));
    expect([asked(t, 'drawing a card or dredging instead').length, t.hand(0).length]).toStrictEqual([0, 2]);
  });
});

describe('impending (CR 702.176)', () => {
  const lord = () => readCard('Test Overlord', 'Enchantment Creature — Avatar Horror', '{4}{W}', 'Impending 2—{W}\nWhenever this permanent enters or attacks, you gain 1 life.', '5/5');
  const watcher = () => readCard('Test Watcher', 'Enchantment', '{1}', 'Whenever a creature you control enters, draw a card.');
  it('cast for that cost it is no creature until its last time counter is gone', () => {
    const t = playTable({ pools: ['W', ''], hands: [[lord()], []], battlefield: [[watcher()], []], libraries: [deck(20), deck(20)] });
    t.cast(0, 'Test Overlord', way(/impending/));
    const turn = t.sc.state.turn.number;
    expect([derived(t, 'Test Overlord').types, countersOf(t, 'Test Overlord', 'time'), t.life(0), t.hand(0).length]).toStrictEqual([['enchantment'], 2, 41, 0]);
    advance(t, endOf(turn));
    expect([countersOf(t, 'Test Overlord', 'time'), derived(t, 'Test Overlord').types.includes('creature')]).toStrictEqual([1, false]);
    // Only at the end of its controller's own turns.
    advance(t, mainOf(0, turn));
    expect(countersOf(t, 'Test Overlord', 'time')).toBe(1);
    advance(t, endOf(t.sc.state.turn.number));
    expect([countersOf(t, 'Test Overlord', 'time'), derived(t, 'Test Overlord').types.includes('creature'), derived(t, 'Test Overlord').power]).toStrictEqual([0, true, 5]);
  });
  it('cast for its mana cost it is a creature at once', () => {
    const t = playTable({ hands: [[lord()], []], battlefield: [[watcher()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Overlord', way(/^Pay its mana cost/));
    expect([derived(t, 'Test Overlord').types.includes('creature'), countersOf(t, 'Test Overlord', 'time'), t.hand(0).length]).toStrictEqual([true, 0, 1]);
  });
});

describe('harmonize (CR 702.180)', () => {
  const song = () => readCard('Test Song', 'Sorcery', '{G}', 'You gain 3 life.\nHarmonize {5}{G}');
  it('from the graveyard, less the power of one creature tapped, and then exiled', () => {
    const t = playTable({ pools: ['GG', ''], graveyards: [[song()], []], battlefield: [[bear('Big Bear', '4/4'), bear('Small Bear', '1/1')], []] });
    t.cast(0, 'Test Song');
    // Proposed: the one creature with which it can be paid.
    expect([t.life(0), t.sc.find('Test Song').zone, t.sc.find('Big Bear').status.tapped, t.sc.find('Small Bear').status.tapped, t.sc.state.players[0]!.pool.length]).toStrictEqual([43, 'exile', true, false, 0]);
  });
  it('power pays for generic mana only', () => {
    const t = playTable({ pools: ['GG', ''], graveyards: [[song()], []], battlefield: [[bear('Huge Bear', '9/9')], []] });
    t.cast(0, 'Test Song');
    expect([t.life(0), t.sc.state.players[0]!.pool.length]).toStrictEqual([43, 1]);
  });
  it('not offered when no creature is strong enough, and from the hand nothing is tapped', () => {
    const weak = playTable({ pools: ['GG', ''], graveyards: [[song()], []], battlefield: [[bear('Bear A'), bear('Bear B')], []] });
    expect(playableActions(weak.sc.state, weak.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(false);
    const hand = playTable({ pools: ['G', ''], hands: [[song()], []], battlefield: [[bear('Bear A')], []] });
    hand.cast(0, 'Test Song');
    expect([hand.life(0), hand.sc.find('Test Song').zone, hand.asked.some((p) => /harmonize/.test(p.title))]).toStrictEqual([43, 'graveyard', false]);
  });
});

describe('flanking (CR 702.25)', () => {
  it('each blocker without flanking gets -1/-1', () => {
    const t = playTable({ battlefield: [[bear('Test Rider', '1/4', 'Flanking')], [bear('Bear A'), bear('Other Rider', '2/2', 'Flanking')]] });
    fight(t, [['Test Rider', 1]], [['Bear A', 'Test Rider'], ['Other Rider', 'Test Rider']], both());
    // 1 and 2 damage: one from the weakened blocker, two from the rider.
    expect([t.sc.find('Test Rider').damage, t.sc.state.turn.step]).toStrictEqual([3, 'main2']);
  });
});
