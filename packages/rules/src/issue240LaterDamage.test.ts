// Damage and counters that wait for a later step and are about "any target" chosen now (CR 115.4, 601.2c, 603.7c).
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { creature, type CardSpec } from './testing/scenario.js';

const instant = (text: string, name = 'Test Fuse'): CardSpec => readCard(name, 'Instant', '{1}', text);
const LATER = 'Test Fuse deals 3 damage to any target at the beginning of the next end step.';
const ox = creature('Test Ox', '{1}', 2, 5);
const toEnd = (t: PlayTable): void => { advance(t, (s) => s.turn.step === 'end' && s.turn.priority !== null); t.settle(); };

describe('"~ deals 3 damage to any target at the beginning of the next end step"', () => {
  it('a player is dealt it then, and not before', () => {
    const t = playTable({ hands: [[instant(LATER)], []] });
    t.cast(0, 'Test Fuse', aimAt([1]));
    expect(t.life(1)).toBe(40);
    toEnd(t);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 37]);
  });
  it('a creature as well, and its controller none of it', () => {
    const t = playTable({ hands: [[instant(LATER)], []], battlefield: [[], [ox]] });
    t.cast(0, 'Test Fuse', aimAt(['Test Ox']));
    toEnd(t);
    expect([t.sc.find('Test Ox').damage, t.life(1)]).toStrictEqual([3, 40]);
  });
  it('a creature that has left by then is nobody: no one is dealt damage', () => {
    const t = playTable({ hands: [[instant(LATER), instant("Return target creature to its owner's hand.", 'Test Gust')], []], battlefield: [[], [ox]] });
    t.cast(0, 'Test Fuse', aimAt(['Test Ox']));
    t.cast(0, 'Test Gust', aimAt(['Test Ox']));
    toEnd(t);
    expect([t.sc.find('Test Ox').zone, t.life(0), t.life(1)]).toStrictEqual(['hand', 40, 40]);
  });
  it('two of them on different players each keep their own', () => {
    const t = playTable({ players: 3, hands: [[instant(LATER), instant(LATER.replaceAll('Fuse', 'Wick'), 'Test Wick')], [], []] });
    t.cast(0, 'Test Fuse', aimAt([1]));
    t.cast(0, 'Test Wick', aimAt([2]));
    toEnd(t);
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 37, 37]);
  });
  it('the source is the one that said so, whatever the target is', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{1}', '{0}: Test Imp deals damage equal to its power to any target at the beginning of the next end step.', '4/4');
    const t = playTable({ battlefield: [[imp], [ox]] });
    t.activate(0, 'Test Imp', 0, aimAt([1]));
    toEnd(t);
    expect(t.life(1)).toBe(36);
    const u = playTable({ battlefield: [[imp], [ox]] });
    u.activate(0, 'Test Imp', 0, aimAt(['Test Ox']));
    toEnd(u);
    expect(u.sc.find('Test Ox').damage).toBe(4);
  });
  it('what is done now and what waits, in one sentence with an "if"', () => {
    const t = playTable({ hands: [[instant('If you control a creature, Test Fuse deals 3 damage to any target at the beginning of the next end step.')], []], battlefield: [[ox], []] });
    t.cast(0, 'Test Fuse', aimAt([1]));
    toEnd(t);
    expect(t.life(1)).toBe(37);
  });
  it.each(['target creature or player', 'target player or planeswalker', 'target opponent or planeswalker'])('"%s" likewise', (whom) => {
    const t = playTable({ hands: [[instant('Test Fuse deals 3 damage to ' + whom + ' at the beginning of the next end step.')], []] });
    t.cast(0, 'Test Fuse', aimAt([1]));
    toEnd(t);
    expect(t.life(1)).toBe(37);
  });
  it('several at once stay with the players', () => {
    expect(readings(written('Test Fuse', 'Instant', '{1}', 'Test Fuse deals 3 damage to each of up to two targets at the beginning of the next end step.'))).not.toContain('understood');
  });
});
