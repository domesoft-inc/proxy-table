// "Choose target creature you control and target creature you don't control. If ..., the creature you control gets ...
// Then those creatures fight each other" and its other wordings (CR 601.2c, 608.2c, 701.14a).
import { describe, expect, it } from 'vitest';
import { playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import { creature } from './testing/scenario.js';

const elk = creature('Test Elk', '{1}', 2, 2);
const bear = creature('Test Bear', '{1}', 3, 3);
const CHOOSE = "Choose target creature you control and target creature you don't control.";
/** Each target asked for is the only creature on that side. */
const run = (text: string, cost = '{G}', theirs = bear) => {
  const card = readCard('Test Brawl', 'Sorcery', cost, text);
  const t = playTable({ hands: [[card], []], battlefield: [[elk], [theirs]] });
  t.cast(0, 'Test Brawl');
  expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
  return t;
};

describe('two creatures chosen, one of them made stronger, then they fight', () => {
  it('the bonus is for the one its caster controls, before the fight', () => {
    const t = run(CHOOSE + ' If you control a creature with power 2 or less, the creature you control gets +2/+2 until end of turn. Then those creatures fight each other.');
    expect([t.sc.find('Test Bear').zone, t.sc.find('Test Elk').zone, t.sc.find('Test Elk').damage]).toEqual(['graveyard', 'battlefield', 3]);
  });
  it('no bonus when the condition does not hold', () => {
    const t = run(CHOOSE + ' If you control an artifact, the creature you control gets +2/+2 until end of turn. Then those creatures fight each other.');
    expect([t.sc.find('Test Bear').damage, t.sc.find('Test Elk').zone]).toEqual([2, 'graveyard']);
  });
  it('a counter put on it', () => {
    const t = run(CHOOSE + ' Put a +1/+1 counter on the creature you control if you control a creature with power 2 or less. Then those creatures fight each other.');
    expect([t.sc.find('Test Bear').zone, t.sc.find('Test Elk').zone]).toEqual(['graveyard', 'graveyard']);
  });
  it('the exile is for the creature of the opponent, not for the other', () => {
    const text = 'Target creature you control fights target creature an opponent controls. If the creature an opponent controls would die this turn, exile it instead.';
    const t = run(text);
    expect([t.sc.find('Test Bear').damage, t.sc.find('Test Elk').zone]).toEqual([2, 'graveyard']);
    const both = run(text, '{G}', creature('Test Cub', '{1}', 2, 2));
    expect([both.sc.find('Test Cub').zone, both.sc.find('Test Elk').zone]).toEqual(['exile', 'graveyard']);
  });
  it('words about neither of the two chosen are not read', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{G}', CHOOSE + ' If you control an artifact, the other creature gets +2/+2 until end of turn. Then those creatures fight each other.'))).toContain('none');
  });
});
