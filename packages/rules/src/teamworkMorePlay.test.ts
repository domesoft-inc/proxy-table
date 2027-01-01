// Teamwork (CR 702.194): an optional additional cost, paid by tapping creatures with enough power together.
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const REMINDER = ' (As an additional cost to cast this spell, you may tap any number of creatures you control with total power 3 or more.)';
const blast = readCard('Test Blast', 'Instant', '{R}', 'Teamwork 3' + REMINDER + "\nTest Blast deals 2 damage to target creature. If this spell was cast using teamwork, it also deals 3 damage to that creature's controller.");
const elk = creature('Test Elk', '{1}', 2, 2);
const ox = creature('Test Ox', '{1}', 1, 1);
const wall = creature('Test Wall', '{1}', 0, 6);

const tapped = (t: PlayTable, name: string): boolean | undefined => t.sc.state.objects[t.sc.id(name)]?.status.tapped;

describe('teamwork (CR 702.194)', () => {
  const run = (yes: boolean) => {
    const t = playTable({ hands: [[blast], []], battlefield: [[elk, ox], [wall]] });
    const aim = aimAt(['Test Wall']);
    const choose: Chooser = (p, table) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes }
      : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Elk'), t.sc.id('Test Ox')] } : aim(p, table));
    const events = t.cast(0, 'Test Blast', choose);
    return { t, events };
  };

  it('taps creatures with total power 3 or more, and then does more', () => {
    const { t, events } = run(true);
    expect([tapped(t, 'Test Elk'), tapped(t, 'Test Ox'), t.sc.find('Test Wall').damage, t.life(1)]).toEqual([true, true, 2, 37]);
    expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
    // The spell is the source of both, and nothing was crewed.
    expect(events.filter((e) => JSON.stringify(e).includes('crew'))).toEqual([]);
  });
  it('is not paid unless its caster says so', () => {
    const { t } = run(false);
    expect([tapped(t, 'Test Elk'), tapped(t, 'Test Ox'), t.sc.find('Test Wall').damage, t.life(1)]).toEqual([false, false, 2, 40]);
  });
  it('cannot be paid with too little power', () => {
    const t = playTable({ hands: [[blast], []], battlefield: [[elk], [wall]] });
    const aim = aimAt(['Test Wall']);
    t.cast(0, 'Test Blast', (p, table) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aim(p, table)));
    expect([tapped(t, 'Test Elk'), t.life(1)]).toEqual([false, 40]);
  });
  it('is explained as a cost, and a teamwork of no number is not read', () => {
    expect(blast.extra.map((a) => explainAbility(a)).join(' ')).toMatch(/total power 3/);
    expect(readings(written('Test Vague', 'Instant', '{R}', 'Teamwork X\nDraw a card.'))).toContain('none');
  });
});
