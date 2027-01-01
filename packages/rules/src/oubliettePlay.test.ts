import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const pit = written('Pit', 'Enchantment', '{B}', 'When this enchantment enters, target creature phases out until this enchantment leaves the battlefield. Tap that creature as it phases in this way.');
const smash = written('Smashlet', 'Instant', '{G}', 'Destroy target enchantment.');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const filler = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');

describe('phasing held until the source leaves (CR 702.26, 610.3)', () => {
  it('keeps the creature away past its untap step and brings it back tapped', () => {
    const t = playTable({ hands: [[pit, smash], []], battlefield: [[written('Plain Wood', 'Basic Land — Forest', '', '')], [bear]], libraries: [[filler, filler, filler], [filler, filler, filler]] });
    const aim = (name: string) => (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
    const id = t.sc.id('Bear');
    t.cast(0, 'Pit', aim('Bear'));
    expect((t.sc.state.phased ?? []).map((p) => p.id)).toEqual([id]);
    // Through its controller's untap step and back to the caster's turn.
    const turn = t.sc.state.turn.number;
    for (let i = 0; i < 100 && !(t.sc.state.turn.number >= turn + 2 && t.sc.state.turn.step === 'main1'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    expect((t.sc.state.phased ?? []).map((p) => p.id)).toEqual([id]);
    t.cast(0, 'Smashlet', aim('Pit'));
    expect([t.sc.find('Bear').zone, t.sc.find('Bear').status.tapped]).toEqual(['battlefield', true]);
  });
});
