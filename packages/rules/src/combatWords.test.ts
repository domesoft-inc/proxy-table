// Combat and what is said of it: who must block, tapped blockers, costs by counters, no spells during combat, and the
// most common color.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { basic, placed } from './testing/scenario.js';
import { blockChoices, fight, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const understood = (text: string): boolean => compileText(text, { isSpell: false }).every((a) => a.conf === 'understood');
const being = (name: string, text = '', pt = '2/2', kind = 'Beast', cost = '{1}') => readCard('Test ' + name, 'Creature — ' + kind, cost, text, pt);
const said = (text: string): string[] => (readCard('Test Card', 'Creature — Beast', '{1}', text, '2/2').extra ?? []).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));
const size = (t: PlayTable, name: string): (number | null)[] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };

it.each([
  ['All creatures with flying able to block ~ do so.', ['All creatures with flying able to block ~ do so.']],
  ['As long as there are seven or more cards in your graveyard, all creatures able to block ~ do so.', ['All creatures able to block ~ do so as long as there are 7 or more cards in your graveyard.']],
  ['Tapped creatures you control can block as though they were untapped.', ['Tapped creatures you control can block as though they were untapped.']],
  ["~ can't attack unless you pay {1} for each +1/+1 counter on it.", ["~ can't attack unless its controller pays {X}, where X is the number of +1/+1 counters on it."]],
  ["During combat, players can't cast instant spells or activate abilities that aren't mana abilities.", ["Players can't cast instant spells during combat or activate abilities during combat unless they're mana abilities."]],
  ["Creatures with flying can't attack you or block creatures you control.", ["Creatures with flying can't attack you.", "Creatures you control can't be blocked by creatures with flying."]],
  ['~ gets -2/-2 as long as red is the most common color among all permanents or is tied for most common.', ['~ gets -2/-2 as long as red is the most common color among permanents or is tied for most common.']],
])('reads %s', (text, want) => expect(said(text)).toEqual(want));

it.each([
  "~ can't attack unless you pay {2} for each +1/+1 counter on it.",
  '~ gets -2/-2 as long as red is the most common color among all cards in graveyards or is tied for most common.',
  'Whenever ~ attacks, if red is the most common color among all permanents or is tied for most common, draw a card.',
])('leaves %s', (text) => expect(understood(text)).toBe(false));

describe('blocks', () => {
  it('only the creatures named must block it', () => {
    const t = playTable({ battlefield: [[being('Priest', 'All Walls able to block ~ do so.', '1/1')], [being('Rampart', '', '0/4', 'Wall'), being('Ox')]] });
    expect(() => fight(t, [['Test Priest', 1]], [])).toThrow();
    const u = playTable({ battlefield: [[being('Priest', 'All Walls able to block ~ do so.', '1/1')], [being('Rampart', '', '0/4', 'Wall'), being('Ox')]] });
    fight(u, [['Test Priest', 1]], [['Test Rampart', 'Test Priest']]);
    expect(u.life(1)).toBe(40);
  });
  it('tapped creatures block for the one who has the card, not for others', () => {
    const lord = being('Lord', 'Tapped creatures you control can block as though they were untapped.');
    for (const mine of [true, false]) {
      const t = playTable({ battlefield: [[being('Runner'), ...(mine ? [] : [lord])], [placed(being('Ox'), { tapped: true }), ...(mine ? [lord] : [])]] });
      expect(blockChoices(t, [['Test Runner', 1]])['Test Ox'] ?? null).toEqual(mine ? ['Test Runner'] : null);
    }
  });
});

it('a cost to attack grows with its counters', () => {
  const growth = being('Marauder', "~ can't attack unless you pay {1} for each +1/+1 counter on it.", '0/0');
  const lands = [basic('Plains', 'Soil 1'), basic('Plains', 'Soil 2')];
  const costs = (n: number, land = lands): unknown => {
    const t = playTable({ pools: ['', ''], battlefield: [[placed(growth, { counters: { '+1/+1': n } }), ...land], []] });
    t.d.run((x) => x.pending?.prompts[0]?.body.k === 'attackers');
    const b = t.sc.state.pending?.prompts[0]?.body as { options: { id: string; costs?: ({ mana?: { n?: number }[] } | null)[] }[] };
    return b.options.map((o) => o.costs?.[0]?.mana?.[0]?.n ?? 0);
  };
  expect([costs(1), costs(2)]).toEqual([[1], [2]]);
});

it('no spells and no abilities but those of mana during combat, and all of them outside it', () => {
  const still = readCard('Test Still', 'Enchantment', '{W}', "During combat, players can't cast spells or activate abilities that aren't mana abilities.");
  const snap = readCard('Test Snap', 'Instant', '{U}', 'You gain 1 life.');
  const lamp = readCard('Test Lamp', 'Artifact', '{1}', '{1}: You gain 1 life.');
  const t = playTable({ hands: [[snap], []], battlefield: [[still, lamp, basic('Forest')], []], turn: { step: 'beginCombat' } });
  expect(() => t.cast(0, 'Test Snap')).toThrow();
  expect(() => t.activate(0, 'Test Lamp', 0)).toThrow();
  t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null });
  const u = playTable({ hands: [[snap], []], battlefield: [[still, lamp], []] });
  u.cast(0, 'Test Snap');
  u.activate(0, 'Test Lamp', 0);
  expect(u.life(0)).toBe(42);
});

it('the most common color, alone or tied, and never of nothing', () => {
  const djinn = being('Djinn', '~ gets -2/-2 as long as red is the most common color among all permanents or is tied for most common.', '5/5', 'Beast', '{U}');
  const red = (n: number) => being('Ember ' + n, '', '1/1', 'Beast', '{R}');
  const sizes = [[], [red(1)], [red(1), red(2)]].map((more) => size(playTable({ battlefield: [[djinn], more] }), 'Test Djinn'));
  expect(sizes).toEqual([[5, 5], [3, 3], [3, 3]]);
  expect(size(playTable({ battlefield: [[djinn, being('Wave', '', '1/1', 'Beast', '{U}')], [red(1)]] }), 'Test Djinn')).toEqual([5, 5]);
});
