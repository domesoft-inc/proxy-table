// What a permanent says of cards that are not on the battlefield: their colours (CR 105.3, 613.1e),
// land types (CR 205.1b) and flash (CR 702.8a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playedWhole, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, instant } from './testing/scenario.js';

const decree = (text: string, cost = '{0}') => readCard('Test Lattice', 'Artifact', cost, text);
const conf = (text: string): string[] => readings(written('Test Lattice', 'Artifact', '{2}', text));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
const blue: Chooser = (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'U' } : undefined);

const COLORLESS = "All cards that aren't on the battlefield, spells, and permanents are colorless.";
const PAINTED = "As Test Lattice enters, choose a color.\nAll cards that aren't on the battlefield, spells, and permanents are the chosen color in addition to their other colors.";
const DESERTS = "Lands you control and land cards you own that aren't on the battlefield are Deserts in addition to their other types.";
const FLASH = "Creature cards you own that aren't on the battlefield have flash.";

describe('what is said of cards everywhere', () => {
  it('reads them', () => {
    for (const text of [COLORLESS, PAINTED, DESERTS, FLASH]) expect(conf(text).filter((c) => c !== 'understood'), text).toStrictEqual([]);
  });
  it('makes cards everywhere, spells and permanents colorless, whoever they belong to', () => {
    const warded = readCard('Test Knight', 'Creature — Knight', '{W}', 'Protection from red', '2/2');
    const spark = readCard('Test Spark', 'Instant', '{R}', 'Test Spark deals 2 damage to target creature.');
    const table = (lattice: boolean) => playedWhole({
      battlefield: [lattice ? [decree(COLORLESS)] : [], [warded]], hands: [[spark], [creature('Their Bear', '{G}', 2, 2)]], graveyards: [[creature('Test Old', '{B}', 1, 1)], []], pools: ['R', ''],
    });
    const t = table(true);
    expect(['Test Knight', 'Test Spark', 'Their Bear', 'Test Old'].map((n) => see(t, n).colors)).toStrictEqual([[], [], [], []]);
    t.cast(0, 'Test Spark', aimAt(['Test Knight']));
    t.settle();
    expect(t.sc.all('Test Knight').map((o) => o.zone)).toStrictEqual(['graveyard']);
    expect(refused(() => table(false).cast(0, 'Test Spark', aimAt(['Test Knight'])))).toBe(true);
  });
  it('adds the chosen color to cards everywhere, and nothing before one is chosen', () => {
    const t = playedWhole({ hands: [[decree(PAINTED), basic('Forest', 'Test Wood'), instant('Test Spark', '{R}')], [creature('Their Bear', '{G}', 2, 2)]], battlefield: [[], [creature('Their Ox', '{W}', 2, 2)]] });
    expect(see(t, 'Test Spark').colors).toStrictEqual(['R']);
    t.cast(0, 'Test Lattice', blue);
    t.settle(blue);
    expect(['Test Lattice', 'Test Wood', 'Test Spark', 'Their Bear', 'Their Ox'].map((n) => [...see(t, n).colors].sort())).toStrictEqual([['U'], ['U'], ['R', 'U'], ['G', 'U'], ['U', 'W']]);
  });
  it('makes Deserts of its controller\'s lands and land cards only, which keep their types', () => {
    const t = playedWhole({ battlefield: [[decree(DESERTS), basic('Forest', 'Test Wood')], [basic('Forest', 'Their Wood')]], hands: [[basic('Island', 'Test Isle'), creature('Test Bear', '{G}', 2, 2)], [basic('Island', 'Their Isle')]], graveyards: [[basic('Swamp', 'Test Bog')], []] });
    const types = (n: string) => [...see(t, n).subtypes].sort();
    expect(['Test Wood', 'Test Isle', 'Test Bog'].map(types)).toStrictEqual([['Desert', 'Forest'], ['Desert', 'Island'], ['Desert', 'Swamp']]);
    expect(['Their Wood', 'Their Isle', 'Test Bear'].map((n) => see(t, n).subtypes.includes('Desert'))).toStrictEqual([false, false, false]);
  });
  it('gives flash to its controller\'s own creature cards, and to nobody else\'s', () => {
    const table = (mage: boolean) => playedWhole({
      turn: { active: 1, priority: 0 }, battlefield: [mage ? [decree(FLASH)] : [], []],
      hands: [[creature('Test Bear', '{G}', 2, 2), readCard('Test Rite', 'Sorcery', '{G}', 'You gain 2 life.')], []], pools: ['GG', ''],
    });
    const t = table(true);
    expect(refused(() => t.cast(0, 'Test Rite'))).toBe(true);
    t.cast(0, 'Test Bear');
    t.settle();
    expect(t.sc.all('Test Bear').map((o) => o.zone)).toStrictEqual(['battlefield']);
    expect(refused(() => table(false).cast(0, 'Test Bear'))).toBe(true);
    const theirs = playedWhole({ battlefield: [[decree(FLASH)], []], hands: [[], [creature('Their Bear', '{G}', 2, 2)]], pools: ['', 'G'], turn: { active: 0, priority: 1 } });
    expect(refused(() => theirs.cast(1, 'Their Bear'))).toBe(true);
  });
});
