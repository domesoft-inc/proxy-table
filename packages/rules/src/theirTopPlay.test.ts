import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const pry = written('Pry', 'Sorcery', '{B}', 'Target opponent exiles the top three cards of their library. Until the end of your next turn, you may play those cards. If you cast a spell this way, mana of any type can be spent to cast it.');
const rock = (tag: string) => written(tag, 'Artifact', '{0}', '');

describe("playing the top of an opponent's library (CR 601.2a, 609.4b)", () => {
  it('exiles three of theirs and lets the caster play one', () => {
    const t = playTable({ hands: [[pry], []], libraries: [[rock('A1'), rock('A2')], [rock('B1'), rock('B2'), rock('B3'), rock('B4')]] });
    t.cast(0, 'Pry', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect(t.sc.state.zones.exile ?? []).toBeDefined();
    const got = ['B1', 'B2', 'B3', 'B4'].filter((n) => t.sc.find(n).zone === 'exile');
    expect(got).toHaveLength(3);
    t.cast(0, got[0]!);
    expect(t.sc.find(got[0]!).controller).toBe(0);
  });
});
