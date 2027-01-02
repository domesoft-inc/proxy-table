// "That many" inside one of the things to choose from (CR 608.2c, 700.2): the number is that mode's own.
import { describe, expect, it } from 'vitest';
import { both, countersOf, option, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const spell = (text: string): CardSpec => readCard('Test Choice', 'Sorcery', '{0}', text);
const hurt = (name: string, n: number) => placed(creature('Test ' + name, '{1}', 6, 6), { counters: { '-1/-1': n } });
const at = (name: string): Chooser => (p, t) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map(() => [{ obj: t.sc.id(name) }]) } : undefined);

describe('"that many" in a mode', () => {
  const words = 'Choose one—\nTarget creature gains persist until end of turn.\nRemove all -1/-1 counters from target creature. Put that many +1/+1 counters on that creature.';
  const table = (text: string): PlayTable => playTable({ battlefield: [[hurt('Ox', 2), hurt('Elk', 3)], []], libraries: [lands(), lands()], hands: [[spell(text), basic('Plains'), basic('Plains'), basic('Plains')], []] });
  it('as many as that mode took off, of its own target', () => {
    const t = table(words);
    t.cast(0, 'Test Choice', both(option(1), at('Test Elk')));
    expect([countersOf(t, 'Test Elk', '-1/-1'), countersOf(t, 'Test Elk'), countersOf(t, 'Test Ox', '-1/-1'), countersOf(t, 'Test Ox')]).toStrictEqual([0, 3, 2, 0]);
  });
  it('the other mode is as it was', () => {
    const t = table(words);
    t.cast(0, 'Test Choice', both(option(0), at('Test Elk')));
    expect([countersOf(t, 'Test Elk', '-1/-1'), countersOf(t, 'Test Elk')]).toStrictEqual([3, 0]);
  });
  it('both chosen: each counts only its own', () => {
    const t = playTable({ battlefield: [[hurt('Ox', 2), hurt('Elk', 3), basic('Plains')], [basic('Island')]], libraries: [lands(), lands()], hands: [[spell('Choose one or both —\n• Remove all -1/-1 counters from target creature. Put that many +1/+1 counters on that creature.\n• Destroy all lands. You gain that much life.'), basic('Plains')], []] });
    t.cast(0, 'Test Choice', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined), at('Test Elk')));
    expect([countersOf(t, 'Test Elk'), t.life(0)]).toStrictEqual([3, 42]);
  });
  it('a number of one mode is never that of another', () => {
    expect(() => spell('Choose one or both —\n• Remove all -1/-1 counters from target creature.\n• Draw that many cards.')).toThrow();
  });
});
