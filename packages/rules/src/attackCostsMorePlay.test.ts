// More costs and limits on attacking (CR 508.1c, 508.1g-h), read from invented card text and played:
// "you or planeswalkers you control", a cost of one mana for each counter on the creature, a cost a
// spell makes until your next turn, and "for as long as it has a vow counter on it" (CR 611.2b).
import { describe, expect, it } from 'vitest';
import type { CostIR } from './ir.js';
import type { Target } from './state.js';
import { countersOf, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const walker = placed(written('Test Sage', 'Legendary Planeswalker — Test', '{3}', '', { loyalty: '4' }), { counters: { loyalty: 4 } });
/** Cards to draw on the way to a later turn. */
const decks = (n: number) => Array.from({ length: n }, () => [basic('Plains'), basic('Plains'), basic('Plains')]);
/** What each attack would cost: "creature > target": the mana, or 'free'. */
function prices(t: PlayTable): Record<string, string> {
  if (t.sc.state.pending?.prompts[0]?.body.k !== 'attackers') t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
  const b = t.sc.state.pending?.prompts[0]?.body as { options: { id: string; targets: Target[]; costs?: (CostIR | null)[] }[] };
  const words = (x: CostIR | null | undefined): string => (x ? (x.mana ?? []).map((m) => (m.kind === 'generic' ? String(m.n) : m.kind)).join('') : 'free');
  return Object.fromEntries(b.options.flatMap((o) => o.targets.map((to, i) => [t.names([o.id])[0] + ' > ' + ('player' in to ? to.player : t.names([to.obj])[0]), words(o.costs?.[i])])));
}

describe('costs to attack you or planeswalkers you control', () => {
  it('covers both, only while the condition holds, and nobody else', () => {
    const tithe = readCard('Test Collector', 'Creature — Angel', '{3}', "As long as this creature is untapped, creatures can't attack you or planeswalkers you control unless their controller pays {1} for each of those creatures.", '3/5');
    const table = (tapped: boolean): PlayTable => playTable({ players: 3, battlefield: [[creature('Test Orc', '{1}', 2, 2)], [placed(tithe, { tapped }), walker], []] });
    expect(prices(table(false))).toStrictEqual({ 'Test Orc > 1': '1', 'Test Orc > Test Sage': '1', 'Test Orc > 2': 'free' });
    expect(prices(table(true))).toStrictEqual({ 'Test Orc > 1': 'free', 'Test Orc > Test Sage': 'free', 'Test Orc > 2': 'free' });
  });
  it('without the planeswalkers said, an attack on one is free', () => {
    const toll = readCard('Test Toll', 'Enchantment', '{2}', "Creatures can't attack you unless their controller pays {2} for each of those creatures.");
    expect(prices(playTable({ battlefield: [[creature('Test Orc', '{1}', 2, 2)], [toll, walker]] }))).toStrictEqual({ 'Test Orc > 1': '2', 'Test Orc > Test Sage': 'free' });
  });
  it('costs as much as the creature has counters', () => {
    const warden = readCard('Test Warden', 'Creature — Human', '{2}', "Each creature with one or more counters on it can't attack you or planeswalkers you control unless its controller pays {X}, where X is the number of counters on that creature.", '1/4');
    const t = playTable({ battlefield: [[placed(creature('Test Orc', '{1}', 2, 2), { counters: { '+1/+1': 2, stun: 1 } }), creature('Test Elf', '{1}', 1, 1)], [warden]] });
    expect(prices(t)).toStrictEqual({ 'Test Orc > 1': '3', 'Test Elf > 1': 'free' });
  });
  it('a spell makes the cost until your next turn, for creatures that come later too', () => {
    const t = playTable({ libraries: decks(2), hands: [[readCard('Test Wall of Words', 'Sorcery', '{1}', "Until your next turn, creatures can't attack you unless their controller pays {2} for each of those creatures.")], []], battlefield: [[creature('Test Elf', '{1}', 1, 1)], [creature('Test Orc', '{1}', 2, 2)]] });
    t.cast(0, 'Test Wall of Words');
    expect(prices(t)).toStrictEqual({ 'Test Elf > 1': 'free' });
    t.d.run((s) => s.turn.active === 1 && s.pending?.prompts[0]?.body.k === 'attackers');
    expect(prices(t)).toStrictEqual({ 'Test Orc > 0': '2' });
  });
});

describe('a vow counter', () => {
  const loyal = readCard('Test Vow', 'Sorcery', '{1}', "Each player puts a vow counter on a creature they control and sacrifices the rest. Each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it.");
  it('keeps the creature from attacking the one who cast it, while the counter is there', () => {
    const t = playTable({ libraries: decks(3), players: 3, hands: [[loyal], [], []], battlefield: [[creature('Test Elf', '{1}', 1, 1), walker], [creature('Test Orc', '{1}', 2, 2), creature('Test Bat', '{1}', 1, 1)], []] });
    t.cast(0, 'Test Vow', (p, on) => (p.body.k === 'chooseObjects' ? pick(p.seat === 0 ? 'Test Elf' : 'Test Orc')(p, on) : undefined));
    expect([countersOf(t, 'Test Orc', 'vow'), t.sc.find('Test Bat').zone]).toStrictEqual([1, 'graveyard']);
    const theirs = (s: { turn: { active: number }; pending: { prompts: { body: { k: string } }[] } | null }): boolean => s.turn.active === 1 && s.pending?.prompts[0]?.body.k === 'attackers';
    t.d.run(theirs as never);
    expect(prices(t)).toStrictEqual({ 'Test Orc > 2': 'free' });
    const again = playTable({ libraries: decks(3), players: 3, hands: [[loyal], [], []], battlefield: [[walker], [creature('Test Orc', '{1}', 2, 2)], []] });
    again.cast(0, 'Test Vow');
    again.sc.find('Test Orc').counters = {};
    again.d.run(theirs as never);
    expect(Object.keys(prices(again)).sort()).toStrictEqual(['Test Orc > 0', 'Test Orc > 2', 'Test Orc > Test Sage']);
  });
  it('near misses stay by hand', () => {
    const read = (text: string): string[] => readings(written('Test Words', 'Enchantment', '{1}', text));
    expect(read("Creatures can't attack you or artifacts you control unless their controller pays {1} for each of those creatures.")).not.toContain('understood');
    expect(read("Creatures can't attack you unless their controller pays {1}.")).not.toContain('understood');
  });
});
