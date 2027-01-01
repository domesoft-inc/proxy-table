// Half of what each player has (text/grammar/halves.ts), abilities that trigger again for either of two kinds, and
// wordings that say a known thing another way (text/sameWords.ts), read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { creature, enchantment, instant, land } from './testing/scenario.js';

const conf = (text: string, type = 'Sorcery'): string[] => readings(written('Test Half', type, '{0}', text));
const half = (text: string) => readCard('Test Half', 'Sorcery', '{0}', text);
const fill = (n: number, tag: string) => Array.from({ length: n }, (_, i) => creature(tag + i, '{9}', 1, 1));
const counts = (t: PlayTable, seat: number) => [t.life(seat), t.hand(seat).length, t.sc.state.zones.library[seat]!.length, t.sc.state.zones.graveyard[seat]!.length];

describe('reading', () => {
  it.each([
    'Target player mills half their library, rounded down.',
    'Target opponent loses half their life, rounded up.',
    'Each player discards half the cards in their hand, rounded up.',
    'Target player draws cards equal to half the number of cards in their library and loses half their life. Round up each time.',
    "Exile all nonland permanents that aren't legendary.",
    "Return all creatures to their owners' hands except for Krakens, Leviathans, Octopuses, and Serpents.",
  ])('is read: %s', (text) => expect(conf(text)).toStrictEqual(['understood']));
  it.each([
    'Target player mills half their library.',
    'Target player mills half their neighbor, rounded down.',
    'Target player draws cards equal to half the number of cards in their library and loses half their life. Round randomly each time.',
    "Exile all nonland permanents that aren't pretty.",
  ])('is not read: %s', (text) => expect(conf(text)).not.toStrictEqual(['understood']));
  it('is read on permanents and as a condition to cast', () => {
    expect(conf("Each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells.", 'Enchantment')).toStrictEqual(['understood']);
    expect(conf("Each player who has cast a nonartifact spell this turn can't cast additional creature spells.", 'Enchantment')).toStrictEqual(['none']);
    expect(conf("You can't cast this spell unless an opponent lost life this turn.", 'Creature — Demon')).toStrictEqual(['understood']);
    expect(conf("You can't cast creature spells unless an opponent lost life this turn.", 'Enchantment')).toStrictEqual(['none']);
  });
});

describe('play', () => {
  it('takes half of what the player has, rounded the way it says', () => {
    const run = (text: string) => { const t = playTable({ hands: [[half(text)], fill(5, 'H')], libraries: [fill(4, 'L'), fill(7, 'M')], life: [40, 21] }); t.cast(0, 'Test Half', aimAt([1])); return counts(t, 1); };
    expect(run('Target player mills half their library, rounded down.')).toStrictEqual([21, 5, 4, 3]);
    expect(run('Target opponent loses half their life, rounded up.')).toStrictEqual([10, 5, 7, 0]);
    expect(run('Target player draws cards equal to half the number of cards in their library and loses half their life. Round up each time.')).toStrictEqual([10, 9, 3, 0]);
  });
  it('is each player\'s own half', () => {
    const t = playTable({ hands: [[half('Each player discards half the cards in their hand, rounded up.'), ...fill(2, 'A')], fill(5, 'H')] });
    t.cast(0, 'Test Half');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, 2]);
  });
  it('triggers again for either kind entering, and for no other', () => {
    const twice = readCard('Test Echo', 'Enchantment', '{0}', 'If a land or Bird you control entering the battlefield causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
    const gain = readCard('Test Shrine', 'Enchantment', '{0}', 'Whenever a permanent you control enters, you gain 1 life.');
    const t = playTable({ battlefield: [[twice, gain], []], hands: [[land('Test Port', ['U']), creature('Test Wren', '{G}', 1, 1, { subtypes: ['Bird'] }), creature('Test Ox', '{G}', 1, 1)], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Port'), face: 'front' }); t.settle();
    expect(t.life(0)).toBe(42);
    t.cast(0, 'Test Wren');
    expect(t.life(0)).toBe(44);
    t.cast(0, 'Test Ox');
    expect(t.life(0)).toBe(45);
  });
  it('counts what was cast before it came', () => {
    const canon = readCard('Test Canon', 'Artifact Creature — Human', '{0}', "Each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells.", '2/2');
    const t = playTable({ hands: [[instant('Test Spark', '{R}'), instant('Test Flash', '{R}'), canon, readCard('Test Cog', 'Artifact', '{0}', '')], []] });
    t.cast(0, 'Test Spark');
    t.cast(0, 'Test Canon');
    t.cast(0, 'Test Cog');
    expect(() => t.cast(0, 'Test Flash')).toThrow();
  });
  it('leaves the legendary ones and the lands', () => {
    const t = playTable({ hands: [[half("Exile all nonland permanents that aren't legendary.")], []], battlefield: [[creature('Test Queen', '{G}', 2, 2, { supertypes: ['legendary'] }), creature('Test Ox', '{G}', 1, 1)], [land('Test Port', ['U']), enchantment('Test Veil', '{W}')]] });
    t.cast(0, 'Test Half');
    expect(t.names(t.sc.state.zones.battlefield).sort()).toStrictEqual(['Test Port', 'Test Queen']);
  });
});
