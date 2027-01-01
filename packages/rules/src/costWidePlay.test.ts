// More of what a cost change looks at (CR 601.2f): whose things a spell targets, each opponent's first spell, an amount
// of life missing, an attacking or tapped target, how far another player is ahead.
import { describe, expect, it } from 'vitest';
import type { Seat } from './state.js';
import { spellCostChanges } from './playerRules.js';
import { chars } from './characteristics.js';
import { basic, placed } from './testing/scenario.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const being = (name: string, kind = 'Beast', cost = '{1}') => readCard('Test ' + name, 'Creature — ' + kind, cost, '', '2/2');
const bolt = readCard('Test Spark', 'Instant', '{R}', '~ deals 1 damage to any target.');
/** Whether seat can cast the card with this mana, aimed so. */
const pays = (t: () => PlayTable, seat: Seat, name: string, ...aim: Parameters<typeof aimAt>): boolean => {
  try { t().cast(seat, name, aim.length > 0 ? aimAt(...aim) : undefined); return true; } catch { return false; }
};
const less = (t: PlayTable, seat: Seat, name: string): string[] => spellCostChanges(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id(name)), seat, 0).notes;

describe('spells that target you or a permanent you control', () => {
  const ward = readCard('Test Ward', 'Enchantment', '{W}', 'Spells your opponents cast that target you or a permanent you control cost {2} more to cast.');
  const table = (pool: string) => () => playTable({ hands: [[], [bolt]], battlefield: [[ward, being('Ox')], [being('Elk')]], pools: ['', pool], turn: { active: 1 } });
  it('cost more, others do not', () => {
    for (const [aim, dear] of [[0, true], ['Test Ox', true], [1, false], ['Test Elk', false]] as const) {
      expect([aim, pays(table('R'), 1, 'Test Spark', [aim]), pays(table('RRR'), 1, 'Test Spark', [aim])]).toEqual([aim, !dear, true]);
    }
  });
});

describe('the first spell of each opponent', () => {
  it('and only theirs, and only the first', () => {
    const tax = readCard('Test Toll', 'Enchantment', '{W}', 'The first noncreature spell each opponent casts each turn costs {1} more to cast.');
    const t = playTable({ hands: [[], [bolt, written('Test Spell', 'Instant', '{R}', 'Draw a card.'), being('Ox')]], battlefield: [[tax], []], pools: ['', 'RR'], turn: { active: 1 } });
    expect([less(t, 1, 'Test Spell').length, less(t, 1, 'Test Ox').length]).toEqual([1, 0]);
    t.cast(1, 'Test Spark');
    expect(less(t, 1, 'Test Spell')).toEqual([]);
  });
});

describe('amounts', () => {
  it('the life missing from the starting total', () => {
    const card = readCard('Test Fury', 'Creature — Beast', '{9}', 'If your life total is less than your starting life total, ~ costs {X} less to cast, where X is the difference.', '2/2');
    const at = (life: number) => { const t = playTable({ hands: [[card], []] }); t.sc.state.players[0]!.life = life; return less(t, 0, 'Test Fury'); };
    expect([at(33), at(40), at(50)]).toEqual([['{7} less'], [], []]);
  });
  it('an opponent who is far enough ahead', () => {
    const card = readCard('Test Late', 'Sorcery', '{6}{W}', 'If an opponent controls at least four more creatures than you, ~ costs {6} less to cast.\nYou gain 1 life.');
    const at = (mine: number, theirs: number) => less(playTable({ hands: [[card], []], battlefield: [Array(mine).fill(being('Ox')), Array(theirs).fill(being('Elk'))] }), 0, 'Test Late').length;
    expect([at(0, 3), at(0, 4), at(1, 4), at(1, 5)]).toEqual([0, 1, 0, 1]);
  });
  it('a target that is attacking or tapped', () => {
    const card = readCard('Test Strike', 'Instant', '{1}{W}', '~ costs {1} less to cast if it targets an attacking or tapped creature.\nDestroy target creature.');
    const table = () => playTable({ hands: [[card], []], battlefield: [[], [placed(being('Ox'), { tapped: true }), being('Elk')]], pools: ['W', ''] });
    expect([pays(table, 0, 'Test Strike', ['Test Ox']), pays(table, 0, 'Test Strike', ['Test Elk'])]).toEqual([true, false]);
  });
  it('the commander cast so many times, and cards drawn', () => {
    expect(readings(written('Test Marshal', 'Creature — Elf', '{G}', "Instant and sorcery spells you cast cost {1} less to cast for each time you've cast a commander from the command zone this game.", { pt: '1/1' }))).toEqual(['understood']);
    const card = readCard('Test Deep', 'Sorcery', '{4}{U}', "~ costs {1} less to cast for each card you've drawn this turn.\nDraw a card.");
    const t = playTable({ hands: [[card, written('Test Read', 'Sorcery', '{U}', 'Draw two cards.')], []], libraries: [Array(3).fill(basic('Island')), []] });
    t.cast(0, 'Test Read');
    expect(less(t, 0, 'Test Deep')).toEqual(['{2} less']);
  });
});

describe('kinds said at length', () => {
  it('each kind once, a spell of both colors once', () => {
    const t = playTable({
      hands: [[readCard('Test Fiend', 'Creature — Demon Horror', '{3}', '', '1/1'), being('Ox'), readCard('Test Moss', 'Enchantment', '{G}{W}', 'Creatures you control get +1/+1.')], []],
      battlefield: [[readCard('Test Cult', 'Enchantment', '{B}', "Each spell you cast that's a Demon, Horror, or Nightmare costs {1} less to cast."), readCard('Test Drought', 'Enchantment', '{B}', 'Green enchantment spells and white enchantment spells cost {2} more to cast.')], []],
    });
    expect([less(t, 0, 'Test Fiend'), less(t, 0, 'Test Ox'), less(t, 0, 'Test Moss')]).toEqual([['{1} less (Test Cult)'], [], ['{2} more (Test Drought)']]);
  });
});
