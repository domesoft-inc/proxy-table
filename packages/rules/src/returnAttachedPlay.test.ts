import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const gift = written('Gift', 'Enchantment — Aura', '{W}', "Enchant creature\nWhen enchanted creature dies, return that card to the battlefield under its owner's control. Return this card to the battlefield attached to that creature at the beginning of the next end step.");
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');

describe('an Aura that comes back with its creature', () => {
  it('returns attached at the end step', () => {
    const t = playTable({ hands: [[gift, zap], []], battlefield: [[ox], []] });
    t.cast(0, 'Gift');
    t.cast(0, 'Zaplet');
    t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1, 900);
    const aura = t.sc.find('Gift');
    expect([aura.zone, aura.attachedTo && 'obj' in aura.attachedTo ? aura.attachedTo.obj : null]).toEqual(['battlefield', t.sc.id('Ox')]);
  });
});
