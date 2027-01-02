// New targets for a copy of a spell that divides an amount (CR 707.10c, 601.2d), and a copy that is to target one thing where the spell wants "another target" (CR 707.10d, 115.3).
import { describe, expect, it } from 'vitest';
import { targetsAt } from './copies.js';
import { findObject } from './state.js';
import { aimAt, both, playTable, readCard, type Chooser } from './testing/play.js';
import { creature } from './testing/scenario.js';

const copyIt = readCard('Test Echo', 'Instant', '{0}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');
const split = readCard('Test Split', 'Instant', '{0}', 'Test Split deals 3 damage divided as you choose among one or two target creatures.');
const NEW_TARGETS = 'choosing new targets for a copy';
const ids = (...names: string[]): Chooser => (p, t) => (p.title === NEW_TARGETS ? { k: 'targets', chosen: [names.map((n) => ({ obj: t.sc.id(n) }))] } : undefined);

describe('a copy of a spell that divides 1 and 2 damage between the only two creatures', () => {
  const run = (amounts: number[], choose: Chooser) => {
    const t = playTable({ hands: [[split, copyIt], []], battlefield: [[], [creature('Test Ox', '{1}', 1, 9), creature('Test Elk', '{1}', 1, 9)]] });
    t.put(0, 'Test Split', both(aimAt(['Test Ox', 'Test Elk']), (p) => (p.body.k === 'divide' ? { k: 'divide', amounts } : undefined)));
    t.cast(0, 'Test Echo', both(choose, (p, x) => (p.body.k === 'targets' && p.title !== NEW_TARGETS ? { k: 'targets', chosen: [[{ obj: x.sc.id('Test Split') }]] } : undefined)));
    return [t.asked.some((p) => p.title === NEW_TARGETS), t.sc.find('Test Ox').damage, t.sc.find('Test Elk').damage];
  };
  it('may give each the share of the other', () => { expect(run([1, 2], ids('Test Elk', 'Test Ox'))).toStrictEqual([true, 3, 3]); });
  it('keeps them when its controller says so', () => { expect(run([1, 2], ids('Test Ox', 'Test Elk'))).toStrictEqual([true, 2, 4]); });
});
it('is not asked about where the shares are the same', () => {
  const two = readCard('Test Pair', 'Instant', '{0}', 'Test Pair deals 2 damage divided as you choose among one or two target creatures.');
  const t = playTable({ hands: [[two, copyIt], []], battlefield: [[], [creature('Test Ox', '{1}', 1, 9), creature('Test Elk', '{1}', 1, 9)]] });
  t.put(0, 'Test Pair', aimAt(['Test Ox', 'Test Elk']));
  t.cast(0, 'Test Echo', aimAt(['Test Pair']));
  expect([t.asked.some((p) => p.title === NEW_TARGETS), t.sc.find('Test Ox').damage, t.sc.find('Test Elk').damage]).toStrictEqual([false, 2, 2]);
});

describe('a copy that is to target one creature alone', () => {
  it.each([['another target creature', false], ['target creature', true]])('of a spell with "Target creature ... %s ..."', (second, may) => {
    const spell = readCard('Test Both', 'Instant', '{0}', 'Target creature gets +2/+2 until end of turn. ' + second.charAt(0).toUpperCase() + second.slice(1) + ' gets -1/-1 until end of turn.');
    const t = playTable({ hands: [[spell], []], battlefield: [[], ['Test Ox', 'Test Elk', 'Test Hen'].map((n) => creature(n, '{1}', 3, 3))] });
    const on = t.put(0, 'Test Both', aimAt(['Test Ox'], ['Test Elk']));
    const at = { obj: t.sc.id('Test Hen') };
    expect(targetsAt(t.sc.state, t.sc.lib, findObject(t.sc.state, on)!, 0, at)).toStrictEqual(may ? [[at], [at]] : null);
  });
});
