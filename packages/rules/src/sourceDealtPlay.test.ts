// "A source you controlled dealt 5 or more damage this turn": one source, all it dealt in the turn added up (CR 120.7, 608.2i).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const ox = creature('Test Ox', '{W}', 2, 4);
const table = (mine: CardSpec[], theirs: CardSpec[], hand: CardSpec[]): PlayTable =>
  playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main2', priority: 0 } });

describe('one source dealt so much this turn', () => {
  const host = written('Test Host', 'Enchantment', '{1}', 'At the beginning of your end step, if a source you controlled dealt 5 or more damage this turn, you gain 1 life.');
  const pinger = (name: string, n: number): CardSpec => written(name, 'Enchantment', '{1}', '{0}: ~ deals ' + n + ' damage to target opponent.');
  const bolt = written('Test Bolt', 'Instant', '{0}', '~ deals 5 damage to target creature.');
  const toEnd = (t: PlayTable): void => { for (let i = 0; i < 20 && t.sc.state.turn.step !== 'end'; i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); } t.settle(both(say(true))); };
  const ends = (acts: (t: PlayTable) => void): number => {
    const t = table([host, pinger('Test Two', 2), pinger('Test Three', 3), pinger('Test Drei', 3)], [ox, pinger('Test Theirs', 5)], [bolt]);
    acts(t); toEnd(t);
    return t.sc.state.players[0]!.life;
  };
  const ping = (t: PlayTable, name: string): void => { t.activate(0, name, 0, aimAt([1])); t.settle(aimAt([1])); };
  it('two then three of one source', () => {
    expect(readings(host)).toEqual(['understood']);
    expect(explainAbility(host.extra[0]!)).toMatch(/if a source you controlled dealt 5 or more damage this turn/);
    const before = ends(() => undefined);
    // Three of each of two sources are six, but five of neither.
    expect(ends((t) => { ping(t, 'Test Three'); ping(t, 'Test Drei'); })).toBe(before);
    expect(ends((t) => { ping(t, 'Test Two'); ping(t, 'Test Two'); })).toBe(before);
    expect(ends((t) => { ping(t, 'Test Two'); ping(t, 'Test Two'); ping(t, 'Test Two'); })).toBe(before + 1);
    // A spell that is gone since, and damage to a creature.
    expect(ends((t) => { t.cast(0, 'Test Bolt', aimAt(['Test Ox'])); t.settle(aimAt(['Test Ox'])); })).toBe(before + 1);
  });
});
