// "Roll a d20. When you do, put X +1/+1 counters on each of up to two target creatures, where X is the result": a reflexive
// ability that knows what was rolled, its targets chosen after the roll (CR 603.12, 706.2).
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import type { PlayTable } from './testing/play.js';
import { countersOf, fight, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever this creature deals combat damage to a player, roll a d20. When you do, put X +1/+1 counters on each of up to two target creatures, where X is the result.', 'Whenever ~ deals combat damage to a player, roll a d20. When you do, put that many +1/+1 counters on up to two target creatures.'],
    ['Whenever this creature attacks, roll a d20. When you do, target creature gets +X/+0 until end of turn, where X is the result.', 'Whenever ~ attacks, roll a d20. When you do, target creature gets +X/+0 until end of turn, where X is the result.'],
    // Several dice have no one result; nothing was rolled.
    ['Whenever this creature attacks, roll two d6. When you do, target creature gets +X/+0 until end of turn, where X is the result.', 'by hand'],
    ['Whenever this creature attacks, scry 1. When you do, target creature gets +X/+0 until end of turn, where X is the result.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const rolled = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
  const board = (text: string) => playTable({ hands: [[], []], battlefield: [[readCard('Test Wyrm', 'Creature — Dragon', '{1}', text, '3/3'), ...['Test Bear', 'Test Ox', 'Test Elk'].map((n) => readCard(n, 'Creature — Beast', '{1}', '', '2/9'))], []] });
  const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
  it('as many counters on each as were rolled', () => {
    const t = board('Whenever this creature deals combat damage to a player, roll a d20. When you do, put X +1/+1 counters on each of up to two target creatures, where X is the result.');
    const n = rolled(fight(t, [['Test Wyrm', 1]], [], (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[t.sc.id('Test Bear'), t.sc.id('Test Ox')].map((obj) => ({ obj }))] } : undefined)));
    expect(n).toHaveLength(1);
    expect([['Test Bear', 'Test Ox', 'Test Elk', 'Test Wyrm'].map((c) => countersOf(t, c)), byHand(t)]).toEqual([[n[0], n[0], 0, 0], 0]);
  });
  it('as many targets offered as were rolled', () => {
    const t = board('Whenever this creature deals combat damage to a player, roll a d4. When you do, this creature deals 1 damage to each of up to X target creatures, where X is the result.');
    const offered: number[] = [];
    const n = rolled(fight(t, [['Test Wyrm', 1]], [], (p) => { if (p.body.k === 'targets') offered.push(p.body.reqs[0]?.max ?? -1); return undefined; }));
    expect([n.length, offered, byHand(t)]).toEqual([1, n, 0]);
  });
  it('cards from a graveyard up to the result in all, and never more', () => {
    const wyrm = readCard('Test Wyrm', 'Creature — Dragon', '{1}', 'Whenever this creature deals combat damage to a player, roll a d4. When you do, put any number of target creature cards with total mana value X or less from graveyards onto the battlefield under your control, where X is the result.', '3/3');
    const dead = Array.from({ length: 5 }, (_, i) => readCard('Test Dead ' + i, 'Creature — Zombie', '{1}', '', '1/1'));
    const t = playTable({ hands: [[], []], battlefield: [[wyrm], []], graveyards: [[], dead] });
    let caps: unknown;
    const n = rolled(fight(t, [['Test Wyrm', 1]], [], (p) => {
      if (p.body.k !== 'targets') return undefined;
      caps = p.body.reqs[0]?.atMost?.n;
      return { k: 'targets', chosen: [(p.body.legal[0] ?? []).slice(0, Number(caps))] };
    }));
    expect([caps, t.names(t.sc.state.zones.battlefield).filter((x) => x.startsWith('Test Dead')).length, byHand(t)]).toEqual([n[0], n[0], 0]);
  });
});
