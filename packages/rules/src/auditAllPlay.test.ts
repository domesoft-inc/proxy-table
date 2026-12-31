// Faults found by playing every card the reader calls automatic: a wording read whole that did the
// wrong thing, nothing, or asked the players. One play for each shape, with invented cards; every
// play also says that nobody was asked to carry anything out by hand.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { playTable, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', '2/2');
const spell = (name: string, text: string, type = 'Sorcery'): CardSpec => readCard(name, type, '{G}', text);
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name, { zone: 'battlefield' }));

describe('creature types that end in s (CR 205.3m)', () => {
  it('"Astartes" and "Custodes" are no plurals', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Banner', 'Artifact', '{2}', 'Astartes you control get +1/+1.'),
      readCard('Test Marine', 'Creature — Astartes', '{W}', '', '1/1'),
    ], []], hands: [[spell('Test Muster', 'Create two 2/2 white Astartes Warrior creature tokens with vigilance.')], []] });
    t.cast(0, 'Test Muster');
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.kind === 'token');
    expect(made.map((d) => [d.subtypes, d.power])).toEqual([[['Astartes', 'Warrior'], 3], [['Astartes', 'Warrior'], 3]]);
    expect(of(t, 'Test Marine').power).toBe(2);
    expect(byHand(t)).toBe(0);
  });
});
