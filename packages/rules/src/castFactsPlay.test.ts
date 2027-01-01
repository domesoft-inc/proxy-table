// What a spell does more for how it was cast, in the words that ask it afterwards or of "it" (CR 608.2c, 702.33d).
import { describe, expect, it } from 'vitest';
import { playTable, readCard } from './testing/play.js';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const elk = creature('Test Elk', '{1}', 2, 2);
const ox = creature('Test Ox', '{1}', 1, 1);
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const kicked = (text: string, yes: boolean, more: Parameters<typeof playTable>[0] = {}): PlayTable => {
  const t = playTable({ hands: [[readCard('Test Spell', 'Sorcery', '{G}', 'Kicker {1}\n' + text)], []], battlefield: [[elk, ox], []], libraries: [[basic('Forest'), elk, basic('Forest'), basic('Forest')], [ox, ox]], ...more });
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' && p.body.text !== undefined ? { k: 'yesNo', yes } : undefined));
  expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
  return t;
};

describe('what a kicked spell does more', () => {
  it('"they get" is the same creatures', () => {
    const text = 'Creatures you control get +1/+1 until end of turn. If this spell was kicked, they get +2/+2 until end of turn.';
    const run = (yes: boolean) => power(kicked(text, yes, { libraries: [[], []] }), 'Test Ox');
    expect([run(true), run(false)]).toEqual([4, 2]);
  });
  it('amass so many instead', () => {
    const text = 'Amass Orcs 1. If this spell was kicked, amass Orcs 3 instead.';
    const army = (yes: boolean) => { const t = kicked(text, yes); return Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && o.kind === 'token').map((o) => o.counters['+1/+1']); };
    expect([army(true), army(false)]).toEqual([[3], [1]]);
  });
  it('whenever a creature you control dies this turn, only when kicked', () => {
    const text = 'Creatures you control get +1/+1 until end of turn. If this spell was kicked, whenever a creature you control dies this turn, draw a card.';
    const run = (yes: boolean) => kicked(text, yes).sc.state.delayed.length;
    expect([run(true), run(false)]).toEqual([1, 0]);
  });
  it('"search for two instead of one"', () => {
    const text = 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle. If this spell was kicked, search your library for two basic land cards instead of one.';
    const card = readCard('Test Trek', 'Sorcery', '{G}', 'Kicker {1}\n' + text);
    const run = (yes: boolean) => {
      const t = playTable({ hands: [[card], []], libraries: [[basic('Forest'), elk, basic('Forest'), basic('Forest')], []] });
      t.cast(0, 'Test Trek', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
      expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
      return t.hand(0).length;
    };
    expect([run(true), run(false)]).toEqual([2, 1]);
  });
});

describe('"deals damage equal to twice its power" (CR 608.2h)', () => {
  it('its power is that of the creature dealing it, twice only when kicked', () => {
    const card = readCard('Test Kick', 'Sorcery', '{G}', 'Kicker {1}\nTarget creature you control deals damage equal to its power to target creature an opponent controls. If this spell was kicked, the creature you control deals twice that much damage instead.');
    const run = (yes: boolean) => {
      const t = playTable({ hands: [[card], []], battlefield: [[elk], [creature('Test Wall', '{1}', 0, 9)]] });
      t.cast(0, 'Test Kick', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
      return t.sc.find('Test Wall').damage;
    };
    expect([run(true), run(false)]).toEqual([4, 2]);
  });
});

describe('cast during the main phase (CR 601.2, addendum)', () => {
  it('a counter on each, and more for all of them', () => {
    const card = readCard('Test Rally', 'Instant', '{W}', 'Creatures you control get +1/+1 until end of turn.\nAddendum \u2014 If you cast this spell during your main phase, put a +1/+1 counter on each of those creatures and they gain vigilance until end of turn.');
    const t = playTable({ hands: [[card], []], battlefield: [[elk, ox], []] });
    t.cast(0, 'Test Rally');
    expect(['Test Elk', 'Test Ox'].map((n) => [power(t, n), t.sc.find(n).counters['+1/+1']])).toEqual([[4, 1], [3, 1]]);
  });
});
