import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { written, playTable } from './testing/play.js';

const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
const blade = written('Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {1}');

describe('unattaching, and exiling an Equipment or doing something else', () => {
  it('takes the Equipment off the creature (CR 701.3d)', () => {
    const slip = written('Slip', 'Instant', '{W}', 'Target creature gets -3/-0 until end of turn. Unattach all Equipment from it.');
    const t = playTable({ hands: [[slip], []], battlefield: [[bear, blade], []] });
    t.sc.find('Blade').attachedTo = { obj: t.sc.id('Bear') };
    t.cast(0, 'Slip', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    expect(t.sc.find('Blade').attachedTo).toBeNull();
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).power).toBe(-1);
  });

  const either = written('Either', 'Instant', '{W}', 'Exile target Equipment, or creatures your opponents control get -3/-0 until end of turn.');

  it('exiles the Equipment that was chosen, and then does not shrink anyone', () => {
    const t = playTable({ hands: [[either], []], battlefield: [[], [bear, blade]] });
    t.cast(0, 'Either', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Blade') }]] } : undefined));
    expect(t.sc.find('Blade').zone).toBe('exile');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).power).toBe(2);
  });

  it('shrinks the opposing creatures when no Equipment was chosen', () => {
    const t = playTable({ hands: [[either], []], battlefield: [[], [bear, blade]] });
    t.cast(0, 'Either', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[]] } : undefined));
    expect(t.sc.find('Blade').zone).toBe('battlefield');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).power).toBe(-1);
  });

  it('gains the total toughness of the creatures that died this turn', () => {
    const zap = written('Zaplet', 'Instant', '{B}', 'Destroy target creature.');
    const toll = written('Toll', 'Sorcery', '{B}', 'You gain life equal to the total toughness of creatures that died this turn.');
    const t = playTable({ hands: [[zap, toll], []], battlefield: [[], [bear]] });
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined));
    t.cast(0, 'Toll');
    expect(t.life(0)).toBe(42);
  });
});
