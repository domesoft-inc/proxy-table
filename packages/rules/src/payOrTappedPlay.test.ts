// "As ~ enters, you may pay N life. If you don't, it enters tapped" (CR 614.1c, 614.12, 119.4), from
// invented card text to what happens at the table.
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { playTable, readings, written } from './testing/play.js';

const shrine = () => written('Toll Shrine', 'Land', '', 'As this land enters, you may pay 2 life. If you don\'t, it enters tapped.\n{T}: Add {W}.');
const pay = (yes: boolean): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);
const play = (t: PlayTable, choose: Chooser) => {
  t.d.act(0, { t: 'playLand', obj: t.sc.id('Toll Shrine') } as never);
  t.settle(choose);
};
const tapped = (t: PlayTable) => t.sc.find('Toll Shrine').status.tapped;

describe('pay life or enter tapped', () => {
  it('reads both lines', () => expect(readings(shrine())).toStrictEqual(['understood', 'understood']));

  it('paying: untapped and 2 life gone', () => {
    const t = playTable({ hands: [[shrine()], []] });
    const before = t.life(0);
    play(t, pay(true));
    expect(tapped(t)).toBe(false);
    expect(t.life(0)).toBe(before - 2);
  });

  it('not paying: tapped', () => {
    const t = playTable({ hands: [[shrine()], []] });
    const before = t.life(0);
    play(t, pay(false));
    expect(tapped(t)).toBe(true);
    expect(t.life(0)).toBe(before);
  });

  it('too little life: nothing is asked and it is tapped', () => {
    const t = playTable({ hands: [[shrine()], []], life: [1, 40] });
    play(t, pay(true));
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);
    expect(tapped(t)).toBe(true);
  });
});
