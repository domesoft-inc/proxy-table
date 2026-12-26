// Played: a card whose name holds the word for a kind of creature counts those creatures, not itself.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readings, written } from './testing/play.js';

it('"for each Whelp you control" on a card named Whelp Tender counts the Whelps', () => {
  const tender = written('Whelp Tender', 'Creature — Human', '{1}', 'Whelp Tender gets +1/+1 for each Whelp you control.', { pt: '1/1' });
  expect(readings(tender)).toStrictEqual(['understood']);
  const whelp = (name: string) => written(name, 'Creature — Whelp', '{1}', '', { pt: '1/1' });
  const t = playTable({ battlefield: [[tender, whelp('Test One'), whelp('Test Two')], [whelp('Their One')]] });
  const d = chars(t.sc.state, t.sc.lib, t.sc.id('Whelp Tender'));
  expect([d.power, d.toughness]).toStrictEqual([3, 3]);
});
