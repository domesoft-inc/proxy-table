// "Target creature that dealt damage this turn", "... to you", "each creature dealt damage this turn" (CR 120.3, 608.2h).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, countNamed, playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const zap = (name: string) => readCard(name, 'Creature — Ox', '{1}', '{0}: ~ deals 1 damage to any target.', '3/3');
const field = [[zap('Test Mine'), written('Test Calf', 'Creature — Ox', '{1}', '', { pt: '1/4' })], [zap('Test Theirs'), zap('Test Idle')]];
const card = (text: string) => readCard('Test Spell', 'Instant', '{W}', text);
const targets = (t: PlayTable): string[] => {
  const seen: string[] = [];
  t.cast(0, 'Test Spell', (p) => { if (p.body.k === 'targets') seen.push(...p.body.legal.flat().flatMap((x) => ('obj' in x ? t.names([x.obj]) : ['a player']))); return undefined; });
  return seen.sort();
};
/** Mine strikes a creature, theirs strikes me. */
const after = (text: string): PlayTable => {
  const t = playTable({ hands: [[card(text)], []], battlefield: field, turn: { active: 0 } });
  t.activate(0, 'Test Mine', 0, aimAt(['Test Calf']));
  t.sc.state.turn.priority = 1;
  t.activate(1, 'Test Theirs', 0, aimAt([0]));
  t.sc.state.turn.priority = 0;
  return t;
};

describe('what dealt damage this turn', () => {
  it('to anything, a player or a creature', () => {
    expect(targets(after('Destroy target creature that dealt damage this turn.'))).toEqual(['Test Mine', 'Test Theirs']);
  });
  it('to you: the spell\'s controller', () => {
    expect(targets(after('Exile target creature that dealt damage to you this turn.'))).toEqual(['Test Theirs']);
  });
  it('each of them, and each creature dealt damage', () => {
    const back = after("Return each creature that dealt damage this turn to its owner's hand.");
    back.cast(0, 'Test Spell');
    expect(['Test Mine', 'Test Theirs', 'Test Idle', 'Test Calf'].map((n) => countNamed(back, n))).toEqual([0, 0, 1, 1]);
    const burn = after('~ deals 3 damage to each creature dealt damage this turn.');
    burn.cast(0, 'Test Spell');
    expect(['Test Mine', 'Test Theirs', 'Test Idle', 'Test Calf'].map((n) => countNamed(burn, n))).toEqual([1, 1, 1, 0]);
  });
  it('as something to sacrifice', () => {
    const text = 'As an additional cost to cast this spell, sacrifice a creature that dealt damage this turn.\nYou gain 3 life.';
    const can = (t: PlayTable): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');
    expect(can(playTable({ hands: [[card(text)], []], battlefield: field }))).toBe(false);
    const t = after(text);
    expect(can(t)).toBe(true);
    t.cast(0, 'Test Spell');
    expect([countNamed(t, 'Test Mine'), countNamed(t, 'Test Calf')]).toEqual([0, 1]);
  });
  it('is not read in a static ability\'s own description', () => {
    expect(readings(written('Test Odd', 'Enchantment', '{W}', 'Creatures you control that dealt damage this turn get +1/+1.'))).not.toEqual(['understood']);
  });
});
