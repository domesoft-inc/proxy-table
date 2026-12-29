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

describe('earthbend, then what measures that land', () => {
  const shape = written('Stone Shape', 'Instant', '{W}', "Earthbend 3. Then each creature you control with power less than or equal to that land's power gains hexproof and indestructible until end of turn.");
  const small = written('Small Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
  const big = written('Big Bear', 'Creature — Bear', '{G}', '', { pt: '5/5' });

  it('covers only the creatures no stronger than the land', () => {
    const t = playTable({ hands: [[shape], []], battlefield: [[small, big, basic('Forest', 'Spare Land')], []] });
    t.cast(0, 'Stone Shape');
    t.settle();
    const keywords = (name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
    expect(keywords('Small Cub')).toContain('indestructible');
    expect(keywords('Spare Land')).toContain('hexproof');
    expect(keywords('Big Bear')).not.toContain('indestructible');
  });
});
