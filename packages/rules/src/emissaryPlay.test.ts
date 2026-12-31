import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const envoy = written('Envoy', 'Creature — Angel', '{W}', 'As this creature enters, choose a card type.\nYou and creatures you control have protection from the chosen card type.', { pt: '7/7' });
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to any target.');

describe('protection from a chosen card type (CR 702.16b)', () => {
  it('covers its controller and their creatures', () => {
    const t = playTable({ hands: [[envoy], [zap]], battlefield: [[], []] });
    t.cast(0, 'Envoy', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => x.startsWith('Instant'))] } : p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Instant' } : undefined));
    t.d.act(0, { t: 'pass' });
    let legal: unknown[] = [];
    t.put(1, 'Zaplet', (p) => { if (p.body.k !== 'targets') return undefined; legal = p.body.legal[0]!; return { k: 'targets', chosen: [[{ player: 1 }]] }; });
    expect(t.asked.map((p) => p.body.k)).toContain('chooseType');
    expect(legal).toContainEqual({ player: 1 });
    expect(legal).not.toContainEqual({ player: 0 });
    expect(legal).not.toContainEqual({ obj: t.sc.id('Envoy') });
  });
});
