// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the sixth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));

describe('"up to one hundred target creatures" (CR 115.1b)', () => {
  it('may be a hundred, and not one more', () => {
    const herder = readCard('Test Herder', 'Legendary Creature — Human Warrior', '{1}', 'Whenever Test Herder attacks, up to one hundred target creatures each get +0/+X until end of turn, where X is the number of cards in your hand.', '0/7');
    const t = playTable({ libraries: lands(2), hands: [[ox('Card A'), ox('Card B')], []], battlefield: [[herder, ...Array.from({ length: 101 }, (_, i) => token('Calf ' + i, 1, 1))], []] });
    const all = (n: number): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [(p.body.legal[0] ?? []).slice(0, n)] } : undefined);
    advance(t, (s) => s.pending?.prompts[0]?.body.k === 'targets', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Test Herder'), target: { player: 1 } }] } : undefined));
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: all(101)(prompt, t)! })).not.toBe('');
    t.settle(all(100));
    const grown = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]?.startsWith('Calf') && chars(t.sc.state, t.sc.lib, id).toughness === 3).length;
    expect(grown).toBe(99);
  });
});
