// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the sixth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string): CardSpec => readCard(name, type, '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));

describe('a payment says what it takes besides tapping (CR 118.3, 605.3a)', () => {
  const staff = thing('Test Staff', 'Artifact', '{T}, Pay 1 life: Destroy target permanent you own.\n{T}, Pay 2 life: Add one mana of any color.');
  const roots = being('Test Roots', 'Plant Wall', '0/5', 'Defender\nPut a -0/-1 counter on this creature: Add {G}. Activate only once each turn.');
  const moss = readCard('Test Moss', 'Artifact', '{G}', '');
  const paid = (own: CardSpec[]): { takes: string[] | undefined; life: number; counters: number } => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[moss], []], battlefield: [own, []] });
    t.cast(0, 'Test Moss');
    const pay = t.asked.flatMap((p) => (p.body.k === 'pay' ? [p.body] : []))[0];
    return { takes: pay?.takes, life: t.life(0), counters: t.sc.all('Test Roots')[0]?.counters['-0/-1'] ?? 0 };
  };
  it('life and counters are named; what only taps is used first and says nothing', () => {
    expect(paid([staff])).toStrictEqual({ takes: ['Test Staff: pay 2 life'], life: 38, counters: 0 });
    expect(paid([roots])).toStrictEqual({ takes: ['Test Roots: put a -0/-1 counter on it'], life: 40, counters: 1 });
    expect(paid([staff, roots, basic('Forest')])).toStrictEqual({ takes: undefined, life: 40, counters: 0 });
  });
  it('follows the payer who makes the mana by hand', () => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[moss], []], battlefield: [[staff, placed(basic('Forest'), { tapped: true })], []] });
    const now = (): string[] | undefined => { const b = t.sc.state.pending?.prompts[0]?.body; return b?.k === 'pay' ? b.takes : undefined; };
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Moss'), face: 'front' });
    expect(now()).toStrictEqual(['Test Staff: pay 2 life']);
    t.d.act(0, { t: 'fix', op: { op: 'tap', obj: t.sc.id('Forest'), tapped: false } } as never);
    expect(now()).toBeUndefined();
  });
});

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
