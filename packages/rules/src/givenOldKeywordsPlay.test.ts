// Frenzy, poisonous and absorb, given to a kind of creature or its own (CR 702.68, 702.70, 702.64).
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';

const kin = (kw: string, pt = '1/1') => readCard('Test Kin', 'Creature — Sliver', '{1}', 'All Sliver creatures have ' + kw + '. (Words that help.)', pt);
const other = written('Test Other', 'Creature — Sliver', '{1}', '', { pt: '2/2' });
const wall = written('Test Wall', 'Creature — Wall', '{1}', '', { pt: '0/4' });
const poison = (t: ReturnType<typeof playTable>): number => t.sc.state.players[1]!.poison;

describe('old keywords given to creatures', () => {
  it('frenzy: more power for each that nothing blocks', () => {
    const t = playTable({ battlefield: [[kin('frenzy 1'), other], [wall]] });
    fight(t, [['Test Kin', 1], ['Test Other', 1]], [['Test Wall', 'Test Other']]);
    expect([t.life(1), t.sc.find('Test Wall').damage]).toEqual([38, 2]);
    const own = playTable({ battlefield: [[readCard('Test Own', 'Creature — Elemental', '{1}', "Frenzy 2 (Whenever this creature attacks and isn't blocked, it gets +2/+0 until end of turn.)", '1/1')], []] });
    fight(own, [['Test Own', 1]]);
    expect(own.life(1)).toBe(37);
  });
  it('poisonous: counters besides the damage, once for each of two such abilities', () => {
    const t = playTable({ battlefield: [[kin('poisonous 1'), other], []] });
    fight(t, [['Test Kin', 1], ['Test Other', 1]]);
    expect([t.life(1), poison(t)]).toEqual([37, 2]);
    const three = playTable({ battlefield: [[kin('poisonous 3')], []] });
    fight(three, [['Test Kin', 1]]);
    expect(poison(three)).toBe(3);
  });
  it('absorb: that much less damage from each source', () => {
    const bolt = readCard('Test Bolt', 'Instant', '{R}', '~ deals 2 damage to any target.');
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [kin('absorb 1', '2/2'), other]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Other']));
    expect([countNamed(t, 'Test Other'), t.sc.find('Test Other').damage]).toEqual([1, 1]);
  });
  it('other words after "have" are left', () => {
    expect(readings(written('Test Odd', 'Creature — Sliver', '{1}', 'All Sliver creatures have hope 1.', { pt: '1/1' }))).toEqual(['none']);
  });
});
