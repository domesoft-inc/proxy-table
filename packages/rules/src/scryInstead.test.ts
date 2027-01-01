// What a player does instead of scrying, surveilling or exploring (CR 614.1a, 701.22, 701.25, 701.44), and having done it this turn.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { chars } from './characteristics.js';
import { aimAt, both, playTable, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const said = (text: string): string[] => (readCard('Test Card', 'Creature — Beast', '{1}', text, '2/2').extra ?? []).map(explainAbility);
const rule = (text: string, name = 'Rule') => readCard('Test ' + name, 'Enchantment', '{1}', text);
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{1}', text);
const filler = Array.from({ length: 12 }, () => readCard('Test Filler', 'Sorcery', '{1}', 'You gain 1 life.'));
const table = (rules: ReturnType<typeof rule>[], text: string, seat = 0, choose?: Chooser): PlayTable => {
  const t = playTable({ hands: [[spell(text)], []], battlefield: [seat === 0 ? [readCard('Test Ox', 'Creature — Ox', '{1}', '', '1/1'), ...rules] : [readCard('Test Ox', 'Creature — Ox', '{1}', '', '1/1')], seat === 1 ? rules : []], libraries: [filler, filler] });
  t.cast(0, 'Test Spell', choose ? both(aimAt(['Test Ox']), choose) : aimAt(['Test Ox']));
  return t;
};
/** How many cards were looked at, each time. */
const looked = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && /top|stay/.test(p.body.text) ? [p.body.from.length] : []));
/** Takes the effect of this permanent whenever asked which applies, and keeps each question. */
const first = (name: string, asked: { seat: number; options: string[] }[] = []): Chooser => (p) => {
  if (p.body.k !== 'replacement') return undefined;
  asked.push({ seat: p.seat, options: [...p.body.options] });
  return { k: 'replacement', choice: p.body.options.findIndex((o) => o.startsWith(name)) };
};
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
  });
  it('with both, that player says which applies first (CR 616.1)', () => {
    const asked: { seat: number; options: string[] }[] = [];
    const drawn = (name: string, seat = 0, text = 'Scry 2.'): number => table([rule(DRAW), rule(PLUS, 'Other')], text, seat, first(name, asked)).hand(seat).length;
    expect([drawn('Test Rule'), drawn('Test Other')]).toEqual([2, 3]);
    expect(asked[0]).toEqual({ seat: 0, options: ['Test Rule: draw that many cards instead (scry 2)', 'Test Other: that many plus 1 instead (scry 2)'] });
    expect([drawn('Test Other', 1, 'Each opponent scries 1.'), asked.at(-1)?.seat]).toEqual([2, 1]);
    expect(asked).toHaveLength(3);
    // Two alike come to the same: nobody is asked.
    expect([table([rule(DRAW), rule(DRAW, 'Other')], 'Scry 2.', 0, first('Test Rule', asked)).hand(0).length, asked.length]).toEqual([2, 3]);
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
    expect(looked(table([rule(FIRST), rule(FIRST, 'Other')], EXPLORE))).toEqual([1, 1]);
  });
  it('with both, its controller says which applies first, and each exploring is asked about by itself (CR 616.1f)', () => {
    const order = (name: string) => {
      const asked: { seat: number; options: string[] }[] = [];
      const t = table([rule(FIRST), rule(TWICE, 'Other')], EXPLORE, 0, first(name, asked));
      return [looked(t), counters(t), asked];
    };
    const options = ['Test Rule: scry 1, then it explores', 'Test Other: it explores, then it explores again'];
    expect(order('Test Rule')).toEqual([[1], 2, [{ seat: 0, options }]]);
    expect(order('Test Other')).toEqual([[1, 1], 2, [{ seat: 0, options }]]);
  });
});
