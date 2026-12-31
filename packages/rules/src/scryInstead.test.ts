// What a player does instead of scrying, surveilling or exploring (CR 614.1a, 701.22, 701.25, 701.44), and having done it this turn.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { chars } from './characteristics.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const said = (text: string): string[] => (readCard('Test Card', 'Creature — Beast', '{1}', text, '2/2').extra ?? []).map(explainAbility);
const rule = (text: string, name = 'Rule') => readCard('Test ' + name, 'Enchantment', '{1}', text);
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{1}', text);
const filler = Array.from({ length: 12 }, () => readCard('Test Filler', 'Sorcery', '{1}', 'You gain 1 life.'));
const table = (rules: ReturnType<typeof rule>[], text: string, seat = 0): PlayTable => {
  const t = playTable({ hands: [[spell(text)], []], battlefield: [seat === 0 ? [readCard('Test Ox', 'Creature — Ox', '{1}', '', '1/1'), ...rules] : [readCard('Test Ox', 'Creature — Ox', '{1}', '', '1/1')], seat === 1 ? rules : []], libraries: [filler, filler] });
  t.cast(0, 'Test Spell', aimAt(['Test Ox']));
  return t;
};
/** How many cards were looked at, each time. */
const looked = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && /top|stay/.test(p.body.text) ? [p.body.from.length] : []));
const PLUS = 'If you would scry a number of cards, scry that many cards plus one instead.';
const DRAW = 'If you would scry a number of cards, draw that many cards instead.';
const MORE = 'You may look at an additional two cards each time you surveil.';
const TWICE = 'If a creature you control would explore, instead it explores, then it explores again.';
const FIRST = 'If a creature you control would explore, instead you scry 1, then that creature explores.';

it.each([PLUS, DRAW, MORE, TWICE, FIRST])('reads and says back: %s', (text) => expect(said(text)[0]?.replace(/\.$/, '') + '.').toBe(text));
it('reads what was done this turn', () => {
  expect(said("As long as you've scried or surveilled this turn, Test Card has flying.")[0]).toMatch(/you've scried or surveilled this turn/);
  expect(said("As long as you've surveilled this turn, Test Card has deathtouch.")[0]).toMatch(/you've surveilled this turn/);
});
it.each([
  'If an opponent would scry a number of cards, draw that many cards instead.',
  'If a creature you control would explore, instead you draw a card.',
  'You may look at an additional two cards each time you scry or draw.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('scrying and surveilling', () => {
  it('one more card for you, not for an opponent; twice with two', () => {
    expect(looked(table([rule(PLUS)], 'Scry 2.'))).toEqual([3]);
    expect(looked(table([rule(PLUS), rule(PLUS, 'Other')], 'Scry 2.'))).toEqual([4]);
    expect(looked(table([rule(PLUS)], 'Scry 2.', 1))).toEqual([2]);
    expect(looked(table([rule(PLUS)], 'Surveil 2.'))).toEqual([2]);
    expect(looked(table([rule(MORE)], 'Surveil 1.'))).toEqual([3]);
  });
  it('cards drawn instead, one more where it is one more, and no scry happened', () => {
    const t = table([rule(DRAW), rule("Whenever you scry, you gain 1 life.", 'Glad')], 'Scry 2.');
    expect([t.hand(0).length, looked(t).length, t.life(0)]).toEqual([2, 0, 40]);
    expect(table([rule(DRAW), rule(PLUS, 'Other')], 'Scry 2.').hand(0).length).toBe(3);
  });
  it('what was done this turn, and by whom', () => {
    const eye = readCard('Test Eye', 'Creature — Eye', '{1}', "As long as you've surveilled this turn, Test Eye has flying.", '1/1');
    const flies = (text: string, seat = 0): boolean => { const t = table([eye], text, seat); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Eye')).keywords.includes('flying'); };
    expect([flies('Surveil 1.'), flies('Scry 1.'), flies('Surveil 1.', 1)]).toEqual([true, false, false]);
  });
});

describe('exploring', () => {
  const EXPLORE = 'Target creature you control explores.';
  const counters = (t: PlayTable): number => t.sc.find('Test Ox').counters['+1/+1'] ?? 0;
  it('twice; four times with two; once under an opponent\'s', () => {
    expect(counters(table([rule(TWICE)], EXPLORE))).toBe(2);
    expect(counters(table([rule(TWICE), rule(TWICE, 'Other')], EXPLORE))).toBe(4);
    expect(counters(table([rule(TWICE)], EXPLORE, 1))).toBe(1);
  });
  it('a scry before it', () => {
    const t = table([rule(FIRST)], EXPLORE);
    expect([looked(t), counters(t)]).toEqual([[1], 1]);
    const both = table([rule(FIRST), rule(TWICE, 'Other')], EXPLORE);
    expect([looked(both), counters(both)]).toEqual([[1, 1], 2]);
  });
});
