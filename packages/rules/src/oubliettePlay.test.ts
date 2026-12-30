import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const pit = written('Pit', 'Enchantment', '{B}', 'When this enchantment enters, target creature phases out until this enchantment leaves the battlefield. Tap that creature as it phases in this way.');
const smash = written('Smash', 'Instant', '{G}', 'Destroy target enchantment.');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('phasing held until the source leaves (CR 702.26, 610.3)', () => {
  it('keeps the creature away past its untap step and brings it back tapped', () => {
    const t = playTable({ hands: [[pit, smash], []], battlefield: [[], [bear]], libraries: [[], []] });
    const aim = (name: string) => (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
    const id = t.sc.id('Bear');
    t.cast(0, 'Pit', aim('Bear'));
    expect(t.sc.state.zones.phased).toEqual([id]);
    t.cast(0, 'Smash', aim('Pit'));
    expect([t.sc.find('Bear').zone, t.sc.find('Bear').status.tapped]).toEqual(['battlefield', true]);
  });
});
