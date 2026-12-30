// Readings that played as if right and were not, found by playing the cards of the precons one by one,
// each with an invented card of the same wording: "twice X" counters, an instruction about "it" that also
// struck whoever controls it, a number asked of a card that was never found, permanents that leave together
// under "exile it instead", and questions that nobody could answer or that had one answer.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const byHand = (t: PlayTable): boolean => t.asked.some((p) => p.body.k === 'resolveByHand');
const texts = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' || p.body.k === 'yesNo' ? [p.body.text] : []));
const xIs = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);

describe('"enters with twice X +1/+1 counters on it" (CR 107.3m, 614.1c)', () => {
  const enters = (words: string, x: number): number | null => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Fractal', 'Fractal', '0/0', 'Test Fractal enters with ' + words + ' +1/+1 counters on it.', '{X}{G}')], []] });
    t.cast(0, 'Test Fractal', xIs(x));
    return board(t).length === 0 ? null : countersOf(t, 'Test Fractal');
  };
  it('has twice the X the spell was cast with, and none for X = 0', () => {
    expect([enters('twice X', 2), enters('twice X', 3), enters('twice X', 0)]).toStrictEqual([4, 6, null]);
  });
  it('X alone is as it was', () => {
    expect([enters('X', 2), enters('X', 0)]).toStrictEqual([2, null]);
  });
  it('a copy of the spell has the same X (CR 707.10)', () => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Fractal', 'Fractal', '0/0', 'Test Fractal enters with twice X +1/+1 counters on it.', '{X}{G}'), spell('Test Twin', 'Copy target permanent spell you control.')], []] });
    t.put(0, 'Test Fractal', xIs(2));
    t.cast(0, 'Test Twin');
    expect(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.counters)).toStrictEqual([{ '+1/+1': 4 }, { '+1/+1': 4 }]);
  });
});
