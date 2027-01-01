import { describe, expect, it } from 'vitest';
import { playTable, written } from './testing/play.js';

const bloom = written('Bloom Charter', 'Enchantment', '{G}', 'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.');
const chorus = written('Loud Chorus', 'Enchantment', '{G}', 'If one or more tokens would be created, twice that many of those tokens are created instead.');
const pup = written('Pup', 'Creature — Dog', '{G}', '', { pt: '1/1' });

describe('doubling effects', () => {
  it('doubles counters an effect puts', () => {
    const feed = written('Feed', 'Sorcery', '{G}', 'Put a +1/+1 counter on target creature.');
    const t = playTable({ hands: [[feed], []], battlefield: [[bloom, pup], []] });
    t.cast(0, 'Feed');
    expect(t.sc.find('Pup', { zone: 'battlefield' }).counters['+1/+1']).toBe(2);
  });

  it('doubles the tokens of either player', () => {
    const call = written('Call', 'Sorcery', '{G}', 'Create a 1/1 white Soldier creature token.');
    const t = playTable({ hands: [[call], []], battlefield: [[], [chorus]] });
    t.cast(0, 'Call');
    expect(t.sc.state.zones.battlefield.length).toBe(3);
  });
});

describe('protection from each color', () => {
  it('keeps a spell of any color from targeting', () => {
    const veil = written('Prism Veil', 'Instant', '{W}', 'Creatures you control gain protection from each color until end of turn.');
    const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
    const t = playTable({ hands: [[veil], [zap]], battlefield: [[pup], []] });
    t.cast(0, 'Prism Veil');
    t.d.pass(0);
    expect(() => t.cast(1, 'Zaplet')).toThrow();
  });
});
