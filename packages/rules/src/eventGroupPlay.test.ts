// "The same number and kind of counters" (CR 122.6), creatures that attacked together watched for
// the rest of the combat (CR 603.7c), a permanent that becomes a copy and keeps the ability that did it
// (CR 707.9a), and an owner who chooses the top or the bottom of their library (CR 401.4),
// played from invented card text.
import { describe as suite, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameState } from './state.js';
import { aimAt, both, countersOf, fight, playTable, readings, say, written, type Chooser } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const deck = (tag: string, n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const libraries = [deck('A'), deck('B')];
const modes = (...m: number[]): Chooser => (prompt) => (prompt.body.k === 'modes' ? { k: 'modes', modes: m } : undefined);

const mirror = written('Test Mirror Captain', 'Creature \u{2014} Kree Hero', '{3}', 'Whenever you put one or more counters on another creature, if it\'s not a Kree, you may put the same number and kind of counters on Test Mirror Captain.', { pt: '2/2' });
const gift = written('Test Gift', 'Sorcery', '{1}', 'Put two +1/+1 counters on target creature.');
const spread = written('Test Spread', 'Sorcery', '{1}', 'Proliferate.');
const duo = written('Test Duet', 'Enchantment', '{1}', 'Whenever you attack with exactly two creatures, those creatures gain first strike until end of turn, then draw a card. Whenever either of those creatures deals combat damage to a player this combat, put a +1/+1 counter on it.');
const ronso = written('Test Blue Beast', 'Creature \u{2014} Beast', '{4}', 'At the beginning of combat on your turn, put a +1/+1 counter on Test Blue Beast and tap target creature an opponent controls. Then you may have Test Blue Beast become a copy of that creature, except its name is Test Blue Beast and it has vigilance and this ability.', { pt: '3/3' });
const detourCard = (name: string): CardSpec => written(name, 'Instant', '{2}', 'The owner of target spell, nonland permanent, or card in a graveyard puts it on their choice of the top or bottom of their library.');

const detour = detourCard('Test Detour');

suite('the same number and kind of counters', () => {
  it('as many as the event put, of each kind, and only of the creatures it speaks of', () => {
    expect([mirror, duo, ronso, detour].map((c) => readings(c))).toStrictEqual([['understood'], ['understood'], ['understood'], ['understood']]);
    const cousin = creature('Test Cousin', '{1}', 1, 1, { subtypes: ['Kree'] });
    const t = playTable({ hands: [[gift, written('Test Gift Two', 'Sorcery', '{1}', 'Put two +1/+1 counters on target creature.')], []], battlefield: [[mirror, creature('Test Ox', '{1}', 1, 1), cousin], []], libraries });
    t.cast(0, 'Test Gift', both(aimAt(['Test Ox']), say(true)));
    expect(countersOf(t, 'Test Mirror Captain')).toBe(2);
    t.cast(0, 'Test Gift Two', both(aimAt(['Test Cousin']), say(true)));
    expect([countersOf(t, 'Test Mirror Captain'), countersOf(t, 'Test Cousin')]).toStrictEqual([2, 2]);
  });

  it('several kinds put on one creature together are one trigger with all of them', () => {
    const t = playTable({ hands: [[spread], []], battlefield: [[mirror, creature('Test Ox', '{1}', 1, 1)], []], libraries });
    (t.sc.state.objects[t.sc.id('Test Ox')] as { counters: Record<string, number> }).counters = { '+1/+1': 1, charge: 3 };
    t.cast(0, 'Test Spread', (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : prompt.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [...prompt.body.from] } : undefined));
    expect([t.sc.find('Test Ox').counters, t.sc.find('Test Mirror Captain').counters]).toStrictEqual([{ '+1/+1': 2, charge: 4 }, { '+1/+1': 1, charge: 1 }]);
  });

  it('is not read after any other event', () => {
    expect(readings(written('Test Odd', 'Creature', '{1}', 'Whenever another creature enters, put the same number and kind of counters on Test Odd.', { pt: '1/1' }))).not.toContain('understood');
  });
});

suite('exactly two attackers, watched for that combat', () => {
  it('each that hits a player gets a counter; one or three attackers do nothing', () => {
    const board = (): CardSpec[] => [creature('Test One', '{1}', 1, 1), creature('Test Two', '{1}', 1, 1), creature('Test Three', '{1}', 1, 1)];
    const start = () => playTable({ battlefield: [[duo, ...board()], [creature('Test Wall', '{1}', 0, 5)]], libraries });
    const t = start();
    const cards = t.hand(0).length;
    fight(t, [['Test One', 1], ['Test Two', 1]], [['Test Wall', 'Test Two']]);
    expect(['Test One', 'Test Two', 'Test Three'].map((n) => countersOf(t, n))).toStrictEqual([1, 0, 0]);
    expect(t.hand(0).length).toBe(cards + 1);
    const u = start();
    fight(u, [['Test One', 1], ['Test Two', 1], ['Test Three', 1]]);
    expect(['Test One', 'Test Two', 'Test Three'].map((n) => countersOf(u, n))).toStrictEqual([0, 0, 0]);
  });
});

suite('a copy that keeps its name and the ability that made it', () => {
  it('has both, with the counters it had', () => {
    const t = playTable({ battlefield: [[ronso], [creature('Test Flyer', '{1}', 1, 4, { keywords: ['flying'] })]], libraries });
    fight(t, [], [], both(aimAt(['Test Flyer']), say(true)));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Blue Beast'));
    expect([d.name, d.power, d.toughness, [...d.keywords].sort()]).toStrictEqual(['Test Blue Beast', 2, 5, ['flying', 'vigilance']]);
    expect(d.abilities.some((a) => a.ir.kind === 'triggered')).toBe(true);
  });
});

suite('the owner chooses the top or the bottom', () => {
  const lib = (s: GameState, seat: number) => s.zones.library[seat] as string[];
  it('of a permanent, a spell and a card in a graveyard; the owner is asked, not the caster', () => {
    const t = playTable({ hands: [[detour, detourCard('Test Detour Two')], [gift]], battlefield: [[], [creature('Test Ox', '{1}', 1, 1)]], graveyards: [[], [creature('Test Old', '{1}', 1, 1)]], libraries, turn: { active: 1, priority: 1 } });
    t.cast(1, 'Test Gift', aimAt(['Test Ox']));
    t.d.pass(1);
    t.cast(0, 'Test Detour', both(aimAt(['Test Ox']), modes(1)));
    expect(t.asked.filter((p) => p.body.k === 'modes').map((p) => p.seat)).toStrictEqual([1]);
    expect(t.names([lib(t.sc.state, 1)[0] as string])).toStrictEqual(['Test Ox']);
    t.d.pass(1);
    t.cast(0, 'Test Detour Two', both(aimAt(['Test Old']), modes(0)));
    expect(t.names(lib(t.sc.state, 1).slice(-1))).toStrictEqual(['Test Old']);
  });
});
