// Keywords whose number is worked out: "~ has annihilator X, where X is ..." (CR 702.86a), bushido X (702.45a), ward {X}
// (702.21a); and numbered keywords given to others: fabricate (702.123a), bloodthirst (702.54a). As the ability resolves (CR 608.2h).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { countNamed, countersOf, fight, playedWhole, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic, placed } from './testing/scenario.js';

const being = (name: string, text = '', pt = '2/2', type = 'Creature — Elk') => readCard('Test ' + name, type, '{1}', text, pt);
const table = (o: ScenarioOptions): PlayTable => playedWhole({ libraries: [[basic('Plains'), basic('Plains'), basic('Plains')], [basic('Forest'), basic('Forest'), basic('Forest'), basic('Forest'), basic('Forest')]], ...o });
const size = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test ' + name)); return d.power + '/' + d.toughness; };
const firsts: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.min) } : undefined);

describe('a number worked out', () => {
  it.each([0, 2])('annihilator X with %i counters', (n) => {
    const eater = being('Eater', '~ has annihilator X, where X is the number of +1/+1 counters on it.');
    const t = table({ battlefield: [[placed(eater, { counters: n ? { '+1/+1': n } : {} })], [being('A'), being('B'), being('C')]] });
    fight(t, [['Test Eater', 1]], [], firsts);
    expect(t.sc.state.zones.graveyard[1]!.length).toBe(n);
  });
  it('bushido X, as many as attack', () => {
    const lord = being('Lord', '~ has bushido X, where X is the number of attacking creatures.', '3/9');
    const t = table({ battlefield: [[being('A'), being('B')], [lord]] });
    fight(t, [['Test A', 1], ['Test B', 1]], [['Test Lord', 'Test A']]);
    expect(size(t, 'Lord')).toBe('5/11');
  });
  it.each([[1, 'graveyard', 0], [4, 'battlefield', 2]] as const)('ward {X} for %i mana', (mana, zone, left) => {
    const priest = being('Priest', '~ has ward {X}, where X is the number of creatures you control.');
    const kill = readCard('Test Kill', 'Instant', '{0}', 'Destroy target creature.');
    const t = table({ battlefield: [[priest, being('Elk')], []], hands: [[], [kill]], pools: ['', 'R'.repeat(mana)] });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Kill', (p, tt) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: tt.sc.id('Test Priest') }]] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    // Two creatures: with less than two mana the spell is countered.
    expect([t.sc.find('Test Priest').zone, t.sc.state.players[1]!.pool.length]).toEqual([zone === 'graveyard' ? 'battlefield' : 'graveyard', zone === 'graveyard' ? 1 : left]);
  });
});

describe('given to others', () => {
  it('fabricate asks as each nontoken creature enters', () => {
    const smith = being('Smith', 'Other nontoken creatures you control have fabricate 1.');
    const run = (yes: boolean): number[] => {
      const t = table({ battlefield: [[smith], []], hands: [[being('New')], []], pools: ['W', ''] });
      t.cast(0, 'Test New', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      return [countersOf(t, 'Test New'), countNamed(t, 'Servo')];
    };
    expect([run(true), run(false)]).toEqual([[1, 0], [0, 1]]);
  });
  it('bloodthirst looks back at the turn', () => {
    const lord = being('Lord', 'Each other creature you control has bloodthirst 2.');
    const bolt = readCard('Test Bolt', 'Instant', '{R}', '~ deals 1 damage to each opponent.');
    const t = table({ battlefield: [[lord], []], hands: [[being('One'), being('Two'), bolt], []], pools: ['RRR', ''] });
    t.cast(0, 'Test One');
    t.cast(0, 'Test Bolt');
    t.cast(0, 'Test Two');
    expect([countersOf(t, 'Test One'), countersOf(t, 'Test Two')]).toEqual([0, 2]);
  });
});

describe('the greatest there is in exile, and half a library exiled', () => {
  it('rounded up, and the greatest mana value there', () => {
    const giant = readCard('Test Giant', 'Creature — Elk', '{0}', 'When you cast this spell, target opponent exiles the top half of their library, rounded up.\n~ enters with a number of +1/+1 counters on it equal to the greatest mana value among cards in exile.', '1/1');
    const costs = (n: number) => readCard('Test Cost ' + n, 'Sorcery', '{' + n + '}', 'You gain 1 life.');
    const t = playedWhole({ hands: [[giant], []], libraries: [[], [costs(2), costs(5), costs(3), costs(9), costs(9)]] });
    t.cast(0, 'Test Giant');
    expect([t.sc.state.zones.exile.length, countersOf(t, 'Test Giant')]).toEqual([3, 5]);
  });
});

it.each(['~ has annihilator X.', '~ has ward {X}.', '~ has soulshift X, where X is the number of Spirits you control.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Creature — Elk', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
});
