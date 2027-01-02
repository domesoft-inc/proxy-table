// More of who may attack and block (CR 508.1c, 509.1a-b, 506.5, 702.3b): what the board, a hand, the turn or the
// other player decides, read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { blockChoices, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, instant, placed } from './testing/scenario.js';

const conf = (text: string): string[] => readings(written('Test Guard', 'Creature — Soldier', '{2}', text, { pt: '3/3' }));
const guard = (text: string, pt = '3/3', name = 'Test Guard') => readCard(name, 'Creature — Soldier', '{2}', text, pt);
const beast = (name: string, p: number, t: number, keywords: string[] = []) => creature(name, '{G}', p, t, { subtypes: ['Beast'], keywords } as never);
const attacks = (t: PlayTable, name: string): boolean => { fight(t, [[name, 1]]); return t.sc.state.players[1]!.life < 40; };
/** Who may block it. */
const blockersOf = (t: PlayTable, attack: [string, number][], name: string): string[] => Object.entries(blockChoices(t, attack)).filter(([, may]) => may.includes(name)).map(([who]) => who).sort();
const blockers = (t: PlayTable, name: string): string[] => blockersOf(t, [[name, 1]], name);

describe('reading', () => {
  it.each([
    "Creatures with power greater than the number of cards in your hand can't attack.",
    "Creatures without flying or islandwalk can't attack.",
    "Creatures you control with power or toughness 1 or less can't be blocked.",
    "Test Guard can't attack or block unless its power is 6 or greater.",
    "Test Guard can't attack unless you've cast a creature spell this turn.",
    "Test Guard can't attack unless an opponent has been dealt damage this turn.",
    "Test Guard can't attack unless defending player is poisoned.",
    "Test Guard can't be blocked as long as defending player controls three or more artifacts.",
    "Test Guard can't be blocked as long as it's attacking alone.",
    "Test Guard can't block unless you control more creatures than attacking player.",
    'Test Guard can block an additional seven creatures each combat.',
    'Creatures with flying can block only creatures with flying.',
    "Creatures with power greater than Test Guard's power can't block it.",
    "Test Guard can't block creatures with power greater than Test Guard's power.",
    "Test Guard can't block or be blocked by creatures with power 2 or greater.",
  ])('is read: %s', (text) => expect(conf(text)).toStrictEqual(['understood']));
  it.each([
    "Creatures with power greater than the number of cards in your head can't attack.",
    "Creatures without flying or hope can't attack.",
    "Test Guard can't attack unless its mood is 6 or greater.",
    "Test Guard can't attack unless you've cast a fishing spell this turn.",
    "Test Guard can't be blocked as long as defending player controls three or more regrets.",
    "Test Guard can't block unless you control more creatures than attacking player's friend.",
    'Creatures with flying can block only creatures with style.',
    "As long as Test Guard's power is 5 or greater, it gets +1/+1.",
    'Test Guard gets +1/+1 as long as its toughness is 3 or less.',
    'Equipped creature gets +1/+1 as long as its power is 3 or less.',
  ])('is not read: %s', (text) => expect(conf(text)).toStrictEqual(['none']));
});

describe('attacking (CR 508.1c)', () => {
  it('compares power with a hand, of the one whose rule it is', () => {
    const bridge = readCard('Test Bridge', 'Artifact', '{3}', "Creatures with power greater than the number of cards in your hand can't attack.");
    const run = (p: number): boolean => attacks(playTable({ battlefield: [[beast('Test Ox', p, 3)], [bridge]], hands: [[], [beast('A', 1, 1), beast('B', 1, 1)]] }), 'Test Ox');
    expect([run(2), run(3)]).toStrictEqual([true, false]);
  });
  it('keeps what has neither ability from attacking', () => {
    const sea = readCard('Test Sea', 'Enchantment', '{3}', "Creatures without flying or islandwalk can't attack.");
    const run = (kw: string[]): boolean => attacks(playTable({ battlefield: [[beast('Test Ox', 2, 2, kw), sea], []] }), 'Test Ox');
    expect([run([]), run(['flying']), run(['islandwalk'])]).toStrictEqual([false, true, true]);
  });
  it('asks its own power as it is now', () => {
    const run = (n: number): boolean => attacks(playTable({ battlefield: [[placed(guard("Test Guard can't attack or block unless its power is 6 or greater."), { counters: { '+1/+1': n } })], []] }), 'Test Guard');
    expect([run(2), run(3)]).toStrictEqual([false, true]);
  });
  it('asks what was cast this turn', () => {
    const run = (cast: string | null): boolean => {
      const t = playTable({ battlefield: [[guard("Test Guard can't attack unless you've cast a creature spell this turn.")], []], hands: [[beast('Test Ox', 1, 1), instant('Test Spark', '{R}')], []] });
      if (cast) t.cast(0, cast);
      return attacks(t, 'Test Guard');
    };
    expect([run(null), run('Test Spark'), run('Test Ox')]).toStrictEqual([false, false, true]);
  });
  it('asks about the player it would attack, each for themself', () => {
    const run = (seat: number): number => {
      const t = playTable({ players: 3, pools: ['', '', ''], battlefield: [[guard("Test Guard can't attack unless defending player controls an Island.")], [], [basic('Island', 'Test Isle')]] });
      fight(t, [['Test Guard', seat]]);
      return t.sc.state.players[seat]!.life;
    };
    expect(() => run(1)).toThrow('cannot attack there');
    expect(run(2)).toBe(37);
  });
});

describe('blocking (CR 509.1b)', () => {
  it('counts what the defending player controls, and whether it attacks alone', () => {
    const cog = (n: string) => readCard(n, 'Artifact', '{1}', '');
    const run = (n: number): string[] => blockers(playTable({ battlefield: [[guard("Test Guard can't be blocked as long as defending player controls three or more artifacts.")], [beast('Test Ox', 2, 2), ...['A', 'B', 'C'].slice(0, n).map(cog)]] }), 'Test Guard');
    expect([run(2), run(3)]).toStrictEqual([['Test Ox'], []]);
    const lone = guard("Test Guard can't be blocked as long as it's attacking alone.");
    const with2 = (n: number): string[] => { const t = playTable({ battlefield: [[lone, beast('Test Elk', 1, 1)], [beast('Test Ox', 2, 2)]] }); return blockersOf(t, ([['Test Guard', 1], ['Test Elk', 1]] as [string, number][]).slice(0, n), 'Test Guard'); };
    expect([with2(1), with2(2)]).toStrictEqual([[], ['Test Ox']]);
  });
  it('compares powers both ways', () => {
    const them = [beast('A', 1, 1), beast('B', 3, 3), beast('C', 4, 4)];
    expect(blockers(playTable({ battlefield: [[guard("Creatures with power greater than Test Guard's power can't block it.")], them] }), 'Test Guard')).toStrictEqual(['A', 'B']);
    const mine = guard("Test Guard can't block creatures with power greater than Test Guard's power.");
    const run = (p: number): string[] => blockers(playTable({ battlefield: [[beast('Test Ox', p, 5)], [mine]] }), 'Test Ox');
    expect([run(3), run(4)]).toStrictEqual([['Test Guard'], []]);
    expect(blockers(playTable({ battlefield: [[guard("Creatures with power less than the number of Islands you control can't block Test Guard."), basic('Island', 'I1'), basic('Island', 'I2')], them] }), 'Test Guard')).toStrictEqual(['B', 'C']);
  });
  it('keeps fliers to fliers', () => {
    const canopy = readCard('Test Canopy', 'Enchantment', '{G}', 'Creatures with flying can block only creatures with flying.');
    const run = (kw: string[]): string[] => blockers(playTable({ battlefield: [[beast('Test Ox', 2, 2, kw)], [canopy, beast('Test Kite', 1, 1, ['flying']), beast('Test Elk', 1, 1)]] }), 'Test Ox');
    expect([run([]), run(['flying'])]).toStrictEqual([['Test Elk'], ['Test Kite']]);
  });
  it('needs more creatures than the attacking player', () => {
    const run = (n: number): string[] => blockers(playTable({ battlefield: [[beast('Test Ox', 2, 2)], [guard("Test Guard can't block unless you control more creatures than attacking player."), ...['A', 'B'].slice(0, n).map((x) => beast(x, 1, 1))]] }), 'Test Ox');
    expect([run(0), run(1)]).toStrictEqual([[], ['A', 'Test Guard']]);
  });
});
