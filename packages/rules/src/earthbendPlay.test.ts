import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const digger = written('Stone Digger', 'Creature — Human', '{1}{G}', 'When Stone Digger enters, earthbend 2.', { pt: '1/1' });
const axe = written('Spare Axe', 'Instant', '{G}', 'Destroy target land you control.');

describe('earthbend', () => {
  it('is read', () => {
    expect(readings(digger)).toEqual(['understood']);
  });

  it('makes a land a creature that comes back tapped when it dies', () => {
    const t = playTable({ hands: [[digger, axe], []], battlefield: [[basic('Forest', 'Spare Land')], []] });
    t.cast(0, 'Stone Digger');
    t.settle();
    const land = t.sc.id('Spare Land');
    const c = chars(t.sc.state, t.sc.lib, land);
    expect(c.types).toContain('creature');
    expect(c.types).toContain('land');
    expect([c.power, c.toughness]).toEqual([2, 2]);
    expect(c.keywords).toContain('haste');
    t.cast(0, 'Spare Axe');
    t.settle();
    const back = t.sc.id('Spare Land');
    expect(t.sc.state.objects[back]?.zone).toBe('battlefield');
    expect(t.sc.find('Spare Land').status.tapped).toBe(true);
    expect(chars(t.sc.state, t.sc.lib, back).types).not.toContain('creature');
  });
});
