// "Whenever one or more creatures you control attack, add that much mana in any combination of {R} and/or {G}", "add twice
// that much {G}": as much mana as the event was of (CR 106.4, 603.2c).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { fight, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever one or more creatures you control attack, add that much mana in any combination of {R} and/or {G}.', 'Whenever one or more creatures you control attack, add that much mana in any combination of {R} and/or {G}.'],
    ['Whenever this creature deals combat damage to a player, add twice that much {G}.', 'Whenever ~ deals combat damage to a player, add twice that much {G}.'],
    // No number to be "that much": of an activated ability, of an event that has none.
    ['{T}: Add that much {G}.', 'by hand'],
    ['Whenever this creature attacks, add that much {G}.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const bears = () => ['Test Bear', 'Test Ox', 'Test Elk'].map((n) => readCard(n, 'Creature — Beast', '{1}', '', '2/2'));
  /** The mana added in a combat, as it was added, and the by-hand prompts asked for. */
  const made = (text: string, attackers: string[], choose: Chooser = () => undefined) => {
    const t = playTable({ hands: [[], []], battlefield: [[readCard('Test Lord', 'Creature — Elf', '{1}', text, '3/3'), ...bears()], []] });
    const added = fight(t, attackers.map((n) => [n, 1]), [], choose).flatMap((e) => (e.e.k === 'mana' ? [[e.e.seat, ...e.e.added]] : []));
    return [added, t.asked.filter((p) => p.body.k === 'resolveByHand').length];
  };
  it('as much as creatures attacked, and twice that', () => {
    const text = 'Whenever one or more creatures you control attack, add twice that much {G}.';
    expect([made(text, ['Test Bear']), made(text, ['Test Lord', 'Test Bear', 'Test Ox'])]).toEqual([[[[0, 'G', 'G']], 0], [[[0, 'G', 'G', 'G', 'G', 'G', 'G']], 0]]);
  });
  it('each mana a choice of its own', () => {
    const text = 'Whenever one or more creatures you control attack, add that much mana in any combination of {R} and/or {G}.';
    const [added, byHand] = made(text, ['Test Lord', 'Test Bear', 'Test Ox']);
    expect([(added as string[][])[0]?.length, (added as string[][])[0]?.slice(1).every((m) => m === 'R' || m === 'G'), byHand]).toEqual([4, true, 0]);
  });
  it('as much as damage was dealt', () => {
    expect(made('Whenever this creature deals combat damage to a player, add that much {G}.', ['Test Lord', 'Test Bear'])).toEqual([[[0, 'G', 'G', 'G']], 0]);
  });
});
