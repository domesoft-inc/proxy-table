import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const mite = written('Mite', 'Creature — Mite', '{W}', "{W}, {T}: Choose a color. Another target creature you control gains toxic 1 and hexproof from that color until end of turn. It can't be blocked by creatures of that color this turn.", { pt: '1/1' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to target creature.');
const snip = written('Snip', 'Instant', '{B}', 'Destroy target creature.');

describe('a chosen color to guard with (CR 702.11e)', () => {
  it('stops that color from targeting it, and only that color', () => {
    const t = playTable({ hands: [[], [zap, snip]], battlefield: [[mite, ox], []] });
    const ox0 = t.sc.id('Ox');
    t.activate(0, 'Mite', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: ox0 }]] } : p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined));
    expect(chars(t.sc.state, t.sc.lib, ox0).keywords).toContain('toxic');
    t.d.act(0, { t: 'pass' });
    const legalFor = (name: string): unknown[] => {
      let legal: unknown[] = [];
      t.put(1, name, (p) => { if (p.body.k !== 'targets') return undefined; legal = p.body.legal[0]!; return { k: 'targets', chosen: [[p.body.legal[0]!.at(-1)!]] }; });
      return legal;
    };
    const zapped = legalFor('Zaplet');
    expect(zapped).toContainEqual({ obj: t.sc.id('Mite') });
    expect(zapped).not.toContainEqual({ obj: ox0 });
    expect(legalFor('Snip')).toContainEqual({ obj: ox0 });
  });
});
