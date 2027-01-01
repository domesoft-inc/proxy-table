// Searching only the top cards of a library, or not at all by a spell of one's own (CR 701.23, 101.2, 614.1a); more counters for a player (CR 122.1, 616.1).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const TOP = 'If an opponent would search a library, that player searches the top four cards of that library instead.';
const NOT = "Spells and abilities your opponents control can't cause their controller to search their library.";
const MORE = 'If you would get one or more counters, you get that many plus one of each of those kinds of counters instead.';
const said = (text: string): string[] => (readCard('Test Card', 'Enchantment', '{1}', text).extra ?? []).map(explainAbility);
const rule = (text: string, name = 'Rule') => readCard('Test ' + name, 'Enchantment', '{1}', text);
const spell = (text: string, name = 'Spell') => readCard('Test ' + name, 'Sorcery', '{1}', text);
const land = (n: string) => readCard('Test ' + n, 'Land', '', '');
const blank = (n: number) => Array.from({ length: n }, (_, i) => spell('You gain 1 life.', 'Blank ' + i));

it('reads and says them back', () => {
  expect(said(TOP)).toEqual([TOP.replace('top four', 'top 4')]);
  expect(said(NOT)).toEqual([NOT]);
  expect(said(MORE)[0]?.replace(/\.$/, '') + '.').toBe(MORE);
});
it.each([
  'If a player would search a library, that player searches the top four cards of that library instead.',
  "Spells and abilities your opponents control can't cause you to search your library.",
  'If an opponent would get one or more counters, they get that many plus one of each of those kinds of counters instead.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('searching', () => {
  const FETCH = 'Search your library for a land card, reveal it, put it into your hand, then shuffle.';
  // A library is given from its top card down.
  const library = [...blank(3), land('Near'), ...blank(3), land('Far')];
  const search = (rules: ReturnType<typeof rule>[], holder: number, text = FETCH): PlayTable => {
    const t = playTable({ hands: [[spell(text)], []], battlefield: [holder === 0 ? rules : [], holder === 1 ? rules : []], libraries: [library, library] });
    t.cast(0, 'Test Spell');
    return t;
  };
  const offered = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.from.length] : []));
  it('an opponent finds only what is in the top four cards; you find everything', () => {
    expect(offered(search([rule(TOP)], 1))).toEqual([1]);
    expect(offered(search([rule(TOP)], 0))).toEqual([2]);
    expect(offered(search([], 1))).toEqual([2]);
  });
  it('the cards further down are not shown to the searcher', () => {
    const shown = (rules: ReturnType<typeof rule>[]): number => {
      const t = playTable({ hands: [[spell(FETCH)], []], battlefield: [[], rules], libraries: [library, library] });
      return Math.max(...t.cast(0, 'Test Spell').flatMap((e) => (e.e.k === 'reveal' ? [e.e.objs.length] : [0])));
    };
    expect([shown([rule(TOP)]), shown([])]).toEqual([4, 8]);
  });
  it('"each player searches" keeps to it for each', () => {
    const t = search([rule(TOP)], 1, 'Each player searches their library for a land card, reveals it, puts it into their hand, then shuffles.');
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [[p.seat, p.body.from.length]] : []))).toEqual([[0, 1], [1, 2]]);
  });
  it('no search of their own library by their own spell; yours still may', () => {
    expect(offered(search([rule(NOT)], 1))).toEqual([]);
    expect(offered(search([rule(NOT)], 0))).toEqual([2]);
  });
});

describe('counters a player gets', () => {
  const get = (rules: ReturnType<typeof rule>[], text: string, kind: string, holder = 0): number => {
    const t = playTable({ hands: [[spell(text)], []], battlefield: [holder === 0 ? rules : [], holder === 1 ? rules : []] });
    t.cast(0, 'Test Spell');
    const p = t.sc.state.players[kind === 'poison' ? 1 : 0]!;
    return kind === 'poison' ? p.poison : p.counters[kind] ?? 0;
  };
  it('one more, for you alone', () => {
    expect(get([rule(MORE)], 'You get two experience counters.', 'experience')).toBe(3);
    expect(get([rule(MORE)], 'You get two experience counters.', 'experience', 1)).toBe(2);
    expect(get([rule(MORE), rule(MORE, 'Other')], 'You get two experience counters.', 'experience')).toBe(4);
  });
  it('with a doubling, in the order the player would take: most experience, least poison', () => {
    const twice = rule('If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.', 'Twice');
    expect(get([rule(MORE), twice], 'You get an experience counter.', 'experience')).toBe(4);
    const t = playTable({ hands: [[spell('Each opponent gets a poison counter.')], []], battlefield: [[twice], [rule(MORE)]] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.players[1]!.poison).toBe(3);
  });
});
