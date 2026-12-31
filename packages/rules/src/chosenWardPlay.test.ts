import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { protectedFrom } from './rules.js';
import { written, playTable } from './testing/play.js';

const ward = written('Ward', 'Enchantment — Aura', '{W}', "Enchant creature\nAs this Aura enters, choose a color.\nEnchanted creature has protection from the chosen color. This effect doesn't remove this Aura.");
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const imp = written('Imp', 'Creature — Imp', '{B}', '', { pt: '1/1' });

const mote = written('Mote', 'Creature — Spirit', '{W}', '', { pt: '1/1' });

describe('protection from the chosen colour that lets its own Aura be (CR 702.16n)', () => {
  it('protects from that colour and keeps the Aura on', () => {
    const t = playTable({ hands: [[ward], []], battlefield: [[bear], [imp, mote]] });
    t.cast(0, 'Ward', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Bear') }]] } : p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    const look = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n));
    const colour = t.sc.find('Ward').chosen?.color;
    expect(colour).toBeDefined();
    expect(protectedFrom(t.sc.state, look('Bear'), look('Imp'))).toBe(colour === 'B');
    expect(protectedFrom(t.sc.state, look('Bear'), look('Mote'))).toBe(colour === 'W');
    expect(protectedFrom(t.sc.state, look('Bear'), look('Ward'), true)).toBe(false);
    expect(t.sc.find('Ward').zone).toBe('battlefield');
  });
});
