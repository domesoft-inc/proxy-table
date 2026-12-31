// "At end of combat, ..." of a permanent (CR 511.2), "attacked or blocked this combat" (CR 508.1, 509.1), and what is
// said of the creatures blocking or blocked by a permanent.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { countersOf, fight, playTable, readCard } from './testing/play.js';

const says = (text: string): string => compileText(text, { isSpell: false }).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf)).join(' / ');
const being = (name: string, text = '', pt = '2/2') => readCard('Test ' + name, 'Creature — Beast', '{1}', text, pt);

it.each([
  ['Creatures blocking or blocked by ~ have lifelink.', 'Creatures blocking or blocked by ~ have lifelink.'],
  ['Creatures blocking ~ get -1/-1.', 'Creatures blocking ~ get -1/-1.'],
])('reads %s', (text, said) => expect(says(text)).toBe(said));
it('reads the head and the condition on a card', () => {
  const card = being('Horse', 'At end of combat, if ~ attacked or blocked this combat, remove a +1/+0 counter from it.');
  expect(card.extra?.map((a) => explainAbility(a))).toEqual(['At the end of combat, if ~ attacked or blocked this combat, remove a +1/+0 counter from ~.']);
});
it('leaves those that blocked something that has no name here', () =>
  expect(compileText('Creatures blocking or blocked by it have lifelink.', { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('at end of combat', () => {
  const horse = being('Horse', 'At end of combat, if ~ attacked or blocked this combat, put a -0/-1 counter on ~.', '1/6');
  it('it counts an attack, a block, and neither', () => {
    const t = playTable({ battlefield: [[horse, being('Ox')], []] });
    fight(t, [['Test Horse', 1]]);
    expect(countersOf(t, 'Test Horse', '-0/-1')).toBe(1);
    const u = playTable({ battlefield: [[being('Ox')], [horse]] });
    fight(u, [['Test Ox', 1]], [['Test Horse', 'Test Ox']]);
    expect(countersOf(u, 'Test Horse', '-0/-1')).toBe(1);
    const v = playTable({ battlefield: [[horse, being('Ox')], []] });
    fight(v, [['Test Ox', 1]]);
    expect(countersOf(v, 'Test Horse', '-0/-1')).toBe(0);
  });
  it('destroys all that fought it, on either side, and nothing else', () => {
    const frost = being('Frost', 'At end of combat, destroy all creatures blocking or blocked by ~.', '0/9');
    const t = playTable({ battlefield: [[being('Ox', '', '1/9'), being('Yak', '', '1/9')], [frost]] });
    fight(t, [['Test Ox', 1], ['Test Yak', 1]], [['Test Frost', 'Test Ox']]);
    expect(['Test Ox', 'Test Yak', 'Test Frost'].map((n) => t.sc.find(n).zone)).toEqual(['graveyard', 'battlefield', 'battlefield']);
  });
  it('the creatures that fight it have lifelink while they do', () => {
    const t = playTable({ battlefield: [[being('Alms', 'Creatures blocking or blocked by ~ have lifelink.', '6/6')], [being('Ox', '', '3/3'), being('Yak')]] });
    fight(t, [['Test Alms', 1]], [['Test Ox', 'Test Alms']]);
    expect([t.life(0), t.life(1)]).toEqual([40, 43]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Yak')).keywords).toEqual([]);
  });
});
