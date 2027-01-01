// Shorter ways to say what the reader knows: a kind "of your choice", "attacks or blocks", "second from the top",
// "one or more target" (CR 608.2d, 508.1d, 509.1c, 601.2c, 601.3).
import { describe, expect, it } from 'vitest';
import { playTable, readCard, readings, written, aimAt, fight } from './testing/play.js';
import { chars } from './characteristics.js';

const being = (name: string, kind = 'Beast', text = '') => readCard('Test ' + name, 'Creature — ' + kind, '{1}', text, '2/2');

describe('of your choice', () => {
  it('the creature type is chosen as the spell resolves', () => {
    const spell = readCard('Test Cull', 'Sorcery', '{B}', 'Destroy all creatures of the creature type of your choice.');
    const t = playTable({ hands: [[spell], []], battlefield: [[being('Ox', 'Ox')], [being('Elk', 'Elk'), being('Big Elk', 'Elk')]] });
    t.cast(0, 'Test Cull', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Elk' } : undefined));
    expect(t.names(t.sc.state.zones.battlefield)).toEqual(['Test Ox']);
  });
  it('of targets, which are chosen before, is asked of the targets: they share a type', () => {
    const t = readCard('Test Odd', 'Sorcery', '{B}', 'Return up to three target creature cards of the creature type of your choice from your graveyard to your hand.');
    expect(JSON.stringify(t.extra)).toContain('"share":"creatureType"');
    expect(JSON.stringify(t.extra)).not.toContain('chooseWord');
  });
});

describe('attacks or blocks each combat if able', () => {
  it('must block when it can', () => {
    const t = playTable({ battlefield: [[being('Ox')], [being('Guard', 'Beast', '~ attacks or blocks each combat if able.')]] });
    expect(() => fight(t, [['Test Ox', 1]], [])).toThrow();
  });
  it('must attack when it can', () => {
    const t = playTable({ battlefield: [[being('Guard', 'Beast', '~ attacks or blocks each combat if able.')], []] });
    expect(() => fight(t, [], [])).toThrow();
  });
});

describe('places and numbers', () => {
  it('second from the top', () => {
    const spell = readCard('Test Tuck', 'Instant', '{W}', "Put target creature into its owner's library second from the top.");
    const old = written('Test Old', 'Sorcery', '{U}', 'Draw a card.');
    const t = playTable({ hands: [[spell], []], battlefield: [[], [being('Ox')]], libraries: [[], [old, old, old]] });
    t.cast(0, 'Test Tuck', aimAt(['Test Ox']));
    expect(t.names(t.sc.state.zones.library[1]!).reverse()).toEqual(['Test Old', 'Test Ox', 'Test Old', 'Test Old']);
  });
  it('one or more targets: at least one', () => {
    const spell = readCard('Test Dye', 'Instant', '{U}', 'One or more target creatures become blue until end of turn.');
    const table = () => playTable({ hands: [[spell], []], battlefield: [[being('Ox')], [being('Elk')]] });
    const t = table();
    t.cast(0, 'Test Dye', aimAt(['Test Ox', 'Test Elk']));
    expect(['Test Ox', 'Test Elk'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).colors)).toEqual([['U'], ['U']]);
    expect(() => table().cast(0, 'Test Dye', aimAt([]))).toThrow();
  });
  it('only if another spell was cast this turn', () => {
    const spell = readCard('Test Second', 'Sorcery', '{U}', "Cast this spell only if you've cast another spell this turn.\nDraw a card.");
    const first = readCard('Test First', 'Sorcery', '{U}', 'You gain 1 life.');
    const t = playTable({ hands: [[spell, first], []], libraries: [[being('Top'), being('Next')], []] });
    expect(() => t.cast(0, 'Test Second')).toThrow();
    t.cast(0, 'Test First');
    t.cast(0, 'Test Second');
    expect(t.hand(0)).toHaveLength(1);
  });
});
