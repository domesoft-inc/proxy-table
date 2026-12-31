// Abilities a permanent gives to the spells its controller casts (CR 611.3a): each once.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const lands = () => Array.from({ length: 5 }, () => basic('Plains'));

describe('a keyword given to spells by a permanent (CR 611.3a, 702.40a)', () => {
  it('is given once: storm triggers once for the spell', () => {
    const song = (n: number) => readCard('Test Song ' + n, 'Sorcery', '{0}', 'You gain 1 life.');
    const t = playTable({ libraries: [lands(), lands()], battlefield: [[readCard('Test Choir', 'Enchantment', '{1}', 'Instant and sorcery spells you control have storm.')], []], hands: [[song(1), song(2)], []] });
    t.cast(0, 'Test Song 1');
    expect(t.life(0)).toBe(41);
    t.put(0, 'Test Song 2');
    const spell = t.sc.state.zones.stack.find((id) => t.sc.state.objects[id]?.stack?.kind === 'spell') as string;
    expect(chars(t.sc.state, t.sc.lib, spell).abilities.filter((a) => a.ir.kind === 'keyword' && a.ir.kw === 'storm')).toHaveLength(1);
    t.settle();
    // The spell and one copy, for the one spell cast before it.
    expect(t.life(0)).toBe(43);
  });
});
