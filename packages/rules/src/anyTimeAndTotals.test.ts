// Loyalty abilities any time an instant could be cast (CR 606.3); power and toughness together, toughness against an amount
// and power against a target's (CR 208.1, 608.2h).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { chars } from './characteristics.js';
import { objectsIn } from './state.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const said = (text: string, type = 'Sorcery'): string[] => (readCard('Test Card', type, '{1}', text).extra ?? []).map(explainAbility);
const being = (name: string, pt: string) => readCard('Test ' + name, 'Creature — Beast', '{1}', '', pt);
const spell = (text: string, type = 'Sorcery', name = 'Spell') => readCard('Test ' + name, type, '{1}', text);
const there = (t: PlayTable, seat: number): string[] => t.names(objectsIn(t.sc.state, 'battlefield').filter((o) => o.controller === seat).map((o) => o.id)).sort();

it('reads them and says them back', () => {
  expect(said('Destroy target creature with total power and toughness 5 or less.')).toEqual(['Destroy target creature with total power and toughness 5 or less.']);
  expect(said("Destroy all creatures with power greater than target creature's power.")).toEqual(['Choose target creature. Destroy each creature with power greater than its power.']);
  expect(said("Return to their owners' hands all creatures with toughness less than or equal to the number of Islands you control.")).toEqual(["Return each creature with toughness less than or equal to the number of Islands you control to its owner's hand."]);
});
it.each([
  'Destroy target creature with total power 5 or less.',
  'You may activate loyalty abilities of planeswalkers you control any time you could cast an instant.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: true }).every((a) => a.conf === 'understood')).toBe(false));

describe('loyalty abilities', () => {
  const walker = (text: string) => readCard('Test Walker', 'Legendary Planeswalker — Walker', '{1}', text + '\n+1: You gain 1 life.');
  const at = (t: PlayTable): number => chars(t.sc.state, t.sc.lib, t.sc.id('Test Walker')).abilities.findIndex((a) => a.ir.kind === 'activated');
  const theirs = (text: string): PlayTable => {
    const t = playTable({ battlefield: [[walker(text)], []], turn: { active: 1 } });
    t.sc.find('Test Walker').counters.loyalty = 3;
    t.d.run((x) => x.turn.priority === 0);
    return t;
  };
  it("on an opponent's turn, once", () => {
    const t = theirs("You may activate loyalty abilities of Test Walker on any player's turn any time you could cast an instant.");
    t.activate(0, 'Test Walker', at(t));
    expect(t.life(0)).toBe(41);
    t.d.run((x) => x.turn.priority === 0);
    expect(() => t.activate(0, 'Test Walker', at(t))).toThrow(/already activated/);
  });
  it('not one that entered on an earlier turn, where it asks for this one', () => {
    const t = theirs('As long as Test Walker entered this turn, you may activate her loyalty abilities any time you could cast an instant.');
    expect(() => t.activate(0, 'Test Walker', at(t))).toThrow();
  });
});

it('power and toughness together', () => {
  const kill = spell('Destroy target creature with total power and toughness 5 or less.');
  const t = playTable({ hands: [[kill], []], battlefield: [[], [being('Ox', '3/2'), being('Elk', '1/5')]] });
  expect(() => playTable({ hands: [[kill], []], battlefield: [[], [being('Elk', '1/5')]] }).cast(0, 'Test Spell', aimAt(['Test Elk']))).toThrow();
  t.cast(0, 'Test Spell', aimAt(['Test Ox']));
  expect(there(t, 1)).toEqual(['Test Elk']);
});
it("more power than the target's: the target itself stays", () => {
  const t = playTable({ hands: [[spell("Destroy all creatures with power greater than target creature's power.")], []], battlefield: [[being('Ox', '3/2'), being('Hen', '1/1')], [being('Elk', '2/5'), being('Bear', '3/3')]] });
  t.cast(0, 'Test Spell', aimAt(['Test Elk']));
  expect([there(t, 0), there(t, 1)]).toEqual([['Test Hen'], ['Test Elk']]);
});
it('toughness against the Islands', () => {
  const island = readCard('Test Isle', 'Land — Island', '', '');
  const t = playTable({ hands: [[spell("Return to their owners' hands all creatures with toughness less than or equal to the number of Islands you control.")], []], battlefield: [[island, island], [being('Elk', '1/2'), being('Bear', '1/3')]] });
  t.cast(0, 'Test Spell');
  expect(there(t, 1)).toEqual(['Test Bear']);
});
