// More wordings of the last precon cards, from invented card text: keywords shared by everyone, "a
// creature card and/or a land card" (CR 608.2d), "sacrifice it unless you pay" at a later time (CR
// 603.7, 118.12a), "when you do" said of what a delayed trigger does (CR 603.12), and tokens that
// must each attack the opponent they were made for (CR 508.1d).
import { describe, expect, it } from 'vitest';
import { both, countNamed, countersOf, fight, pick, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';
import { chars } from './characteristics.js';
import type { Action } from './actions.js';
import { defaultAnswer, waitingOn } from './engine.js';

const man = (name: string, text = '', pt = '2/2', type = 'Creature \u{2014} Bear'): CardSpec => (text === '' ? written(name, type, '{2}', '', { pt }) : readCard(name, type, '{2}', text, pt));
const perm = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const lib = [basic('Forest', 'L1'), basic('Forest', 'L2'), basic('Forest', 'L3'), basic('Forest', 'L4')];
const kws = (t: PlayTable, name: string): string[] => [...chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords].sort();
/** Plays on, everything by its default or by choose, until that step of that turn. */
const until = (t: PlayTable, step: string, choose: Chooser = () => undefined, seat = 0): void => {
  for (let i = 0; i < 400; i++) {
    const s = t.sc.state;
    if (s.turn.step === step && s.turn.active === seat && s.zones.stack.length === 0 && !s.pending) return;
    const who = waitingOn(s)[0]?.seat as number;
    const fallback = defaultAnswer(s, t.sc.lib, who) as Action;
    const prompt = fallback.t === 'answer' ? s.pending?.prompts.find((p) => p.id === fallback.prompt) : undefined;
    const answer = prompt ? choose(prompt, t) : undefined;
    if (prompt) t.asked.push(prompt);
    t.d.act(who, prompt && answer ? { t: 'answer', prompt: prompt.id, answer } : fallback);
  }
  throw new Error('never came to ' + step);
};

describe('what is not read', () => {
  it.each([
    'At the beginning of each upkeep, creatures you control gain flying until end of turn if a creature you control has trample.',
    'At the beginning of each upkeep, creatures you control gain flying until end of turn if a creature you control has flying. The same is true for gladness.',
    'When this enchantment enters, put a creature card and/or a land card from your library onto the battlefield.',
  ])('%s', (text) => { expect(() => perm('Test Reader', text)).toThrow(); });
});

describe('keywords shared by all', () => {
  it('those that one of them has, protection and landwalk of the same kinds, until end of turn', () => {
    const t = playTable({ libraries: [lib, lib.map((c) => ({ ...c }))], battlefield: [[perm('Test Accord', 'At the beginning of each upkeep, creatures you control gain flying until end of turn if a creature you control has flying. The same is true for landwalk, protection, and vigilance.'),
      man('Bird', 'Flying'), man('Knight', 'Protection from red'), man('Snake', 'Forestwalk\nTrample')], [man('Theirs', 'Vigilance')]] });
    until(t, 'draw', undefined, 1);
    expect([kws(t, 'Bird'), kws(t, 'Snake'), kws(t, 'Theirs')]).toStrictEqual([['flying', 'forestwalk', 'protection'], ['flying', 'forestwalk', 'protection', 'trample'], ['vigilance']]);
    until(t, 'main2', undefined, 1);
    expectInvariants(t.sc.state, t.sc.lib);
  });
});

describe('a creature card and/or a land card', () => {
  const gate = readCard('Test Gate', 'Sorcery', '{1}', 'You may put a creature card and/or a land card from your hand onto the battlefield.');
  const run = (choose: Chooser): PlayTable => {
    const t = playTable({ hands: [[gate, man('Beast'), man('Other'), basic('Forest', 'Wood')], []] });
    t.cast(0, 'Test Gate', both(say(true), choose));
    return t;
  };
  it('up to one of each', () => {
    const taking = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)).slice(0, 1) } : undefined);
    const got = (t: PlayTable): number[] => ['Beast', 'Other', 'Wood'].map((n) => countNamed(t, n));
    expect([got(run(taking('Beast', 'Wood'))), got(run(taking('Wood'))), got(run(taking('Other'))), got(run(taking()))]).toStrictEqual([[1, 0, 1], [0, 0, 1], [0, 1, 0], [0, 0, 0]]);
  });
});

describe('put onto the battlefield until the end of the turn', () => {
  const ship = perm('Test Hold', 'Whenever a land you control enters, you may put a creature card from your hand onto the battlefield. That creature gains haste. At the beginning of the next end step, put it on the bottom of your library. When you do, draw a card.');
  const run = (yes: boolean): PlayTable => {
    const t = playTable({ battlefield: [[ship], []], hands: [[basic('Forest', 'Wood'), man('Beast')], []], libraries: [lib, []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Wood') } as Action);
    t.settle(both(say(yes), pick('Beast')));
    return t;
  };
  it('the creature gains haste, goes to the bottom, and then a card is drawn', () => {
    const t = run(true);
    expect([countNamed(t, 'Beast'), kws(t, 'Beast')]).toStrictEqual([1, ['haste']]);
    until(t, 'upkeep', undefined, 1);
    expect([countNamed(t, 'Beast'), countNamed(t, 'Wood'), t.names(t.sc.state.zones.library[0] ?? [])[0], t.names(t.hand(0))]).toStrictEqual([0, 1, 'Beast', ['L1']]);
  });
  it('with nothing put there, the land that entered stays and nothing is drawn', () => {
    const t = run(false);
    expect(kws(t, 'Wood')).toStrictEqual([]);
    until(t, 'upkeep', undefined, 1);
    expect([countNamed(t, 'Wood'), t.hand(0).length]).toStrictEqual([1, 1]);
  });
});

describe('sacrifice it unless you pay, later', () => {
  const twin = perm('Test Mirror', 'Whenever you sacrifice a nontoken creature, create a token that\'s a copy of it. The token gains haste until end of turn. At the beginning of your next end step, sacrifice it unless you pay {W}{U}.');
  const run = (pay: boolean): PlayTable => {
    const t = playTable({ battlefield: [[twin, man('Beast'), readCard('Test Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 1 life.'), basic('Plains', 'P1'), basic('Island', 'I1')], []], libraries: [lib, []] });
    t.activate(0, 'Test Altar', 0, pick('Beast'));
    const token = t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Beast') as string;
    expect([countNamed(t, 'Beast'), chars(t.sc.state, t.sc.lib, token).keywords]).toStrictEqual([1, ['haste']]);
    until(t, 'upkeep', say(pay), 1);
    return t;
  };
  it('is asked at the end step, and the token goes when it is not paid', () => { expect([countNamed(run(true), 'Beast'), countNamed(run(false), 'Beast')]).toStrictEqual([1, 0]); });
});

describe('tokens for each opponent', () => {
  it('must each attack the opponent they were made for', () => {
    const t = playTable({ players: 3, hands: [[readCard('Test Flock', 'Sorcery', '{1}', 'For each opponent, create two 3/3 blue and red Elemental creature tokens with flying that attack that opponent this turn if able. They gain haste until end of turn.')], [], []] });
    t.cast(0, 'Test Flock');
    const tokens = t.sc.state.zones.battlefield;
    expect([tokens.length, new Set(tokens.map((id) => chars(t.sc.state, t.sc.lib, id).keywords.includes('haste')))]).toStrictEqual([4, new Set([true])]);
    until(t, 'main2');
    expect([t.life(1), t.life(2)]).toStrictEqual([34, 34]);
  });
});

describe('what several players chose', () => {
  it('is all of it, not only what the last one chose', () => {
    const t = playTable({ battlefield: [[man('Mine')], [man('Theirs')]], hands: [[readCard('Test Vote', 'Sorcery', '{1}', 'Each player chooses a creature they control. Destroy those creatures.')], []] });
    t.cast(0, 'Test Vote');
    expect([countNamed(t, 'Mine'), countNamed(t, 'Theirs')]).toStrictEqual([0, 0]);
  });
});

describe('two trigger events in a quoted ability', () => {
  it('is one ability of the equipped creature', () => {
    const robe = readCard('Test Robe', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature is a Wizard in addition to its other types and has "Whenever you cast a noncreature spell and whenever you draw your third card each turn, put a +1/+1 counter on this creature."\nEquip {1}');
    const t = playTable({ battlefield: [[robe, man('Bear')], []], hands: [[readCard('Test Gift', 'Sorcery', '{1}', 'Draw three cards.')], []], libraries: [lib, []] });
    const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Robe')).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Robe', equip, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    t.cast(0, 'Test Gift');
    expect(countersOf(t, 'Bear')).toBe(2);
    expect(() => { fight(t, []); }).not.toThrow();
  });
});
