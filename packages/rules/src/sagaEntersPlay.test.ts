// A Saga that is put onto the battlefield with a lore counter has that one and its own (CR 122.6, 715.3a).
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, playTable, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

describe('a Saga entering with counters (CR 122.6, 715.3a)', () => {
  const lore = (how: string): number => {
    const lands = () => Array.from({ length: 5 }, () => basic('Plains'));
    const saga = readCard('Test Saga', 'Enchantment — Saga', '{0}', '(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI, II, III — You gain 3 life.');
    const raise = readCard('Test Raise', 'Instant', '{0}', 'Return target enchantment card from your graveyard to the battlefield' + how + '.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[raise, readCard('Test Drop', 'Instant', '{0}', 'Discard a card.'), saga], []] });
    t.cast(0, 'Test Drop', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Saga')] } : undefined));
    t.cast(0, 'Test Raise', aimAt(['Test Saga']));
    return countersOf(t, 'Test Saga', 'lore');
  };
  it('put there with one, it has two; put there without, it has its own', () => {
    expect([lore(' with a lore counter on it'), lore('')]).toStrictEqual([2, 1]);
  });
});
