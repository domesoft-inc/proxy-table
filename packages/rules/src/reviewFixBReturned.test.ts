// An ability that exiles its own source and returns it: "~" in what comes after is the returned card, also when a choice is made as it enters (CR 400.7j, 614.12).
import { describe, expect, it } from 'vitest';
import { countersOf, playTable, readCard } from './testing/play.js';

describe('~ after an ability returned its own source', () => {
  it.each([['', false], ['As ~ enters, choose a color.\n', true]])('%#: with a choice as it enters: %s', (first, asks) => {
    const fox = readCard('Test Fox', 'Creature — Fox', '{1}', first + '{1}: Exile ~. Return ~ to the battlefield under your control. Put a +1/+1 counter on ~.', '2/2');
    const t = playTable({ battlefield: [[fox], []] });
    t.activate(0, 'Test Fox', first === '' ? 0 : 1);
    expect([t.asked.some((p) => p.body.k === 'modes' || p.body.k.startsWith('choose')), t.asked.some((p) => p.body.k === 'resolveByHand')]).toStrictEqual([asks, false]);
    expect([t.sc.find('Test Fox').zone, countersOf(t, 'Test Fox')]).toStrictEqual(['battlefield', 1]);
  });
});
