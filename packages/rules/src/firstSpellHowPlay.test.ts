// "The first spell you cast from exile each turn has cascade", "... from anywhere other than your hand ...", "... each turn that mana
// from a Treasure was spent to cast ..." (CR 601.2a, 601.2h, 611.3a, 702.85a, 702.144a), and "+1/+1 counter on them for each mana from
// a Treasure spent to cast them" (CR 106.4, 614.1c).
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { countersOf, playedWhole, readCard, readings, written } from './testing/play.js';

const giver = (what: string): CardSpec => readCard('Test Giver', 'Enchantment', '{1}', what);
const gain = (name: string, n: number, more = ''): CardSpec => readCard('Test ' + name, 'Sorcery', '{1}', 'You gain ' + n + ' life.' + more);
const deck = (): CardSpec[] => [readCard('Test Free', 'Sorcery', '{0}', 'You gain 10 life.'), readCard('Test Free', 'Sorcery', '{0}', 'You gain 10 life.'), basic('Forest'), basic('Forest')];
const treasure = readCard('Test Hoard', 'Artifact — Treasure', '', '{T}, Sacrifice ~: Add one mana of any color.');
const crack = (t: PlayTable): void => { t.d.act(0, { t: 'manaAbility', obj: t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Test Hoard')!, ability: 0, choice: 3 }); };
const life = (t: PlayTable): number => t.sc.state.players[0]!.life - 40;
const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);
const back = '\nFlashback {1}';

describe('from elsewhere', () => {
  it('only the first from elsewhere, whatever was cast from the hand before', () => {
    const t = playedWhole({ pools: ['CCC', ''], battlefield: [[giver('The first spell you cast from anywhere other than your hand each turn has cascade.')], []], hands: [[gain('Plain', 1)], []], graveyards: [[gain('Old', 2, back), gain('Older', 3, back)], []], libraries: [deck(), []] });
    const gained: number[] = [];
    for (const name of ['Plain', 'Old', 'Older']) { t.cast(0, 'Test ' + name, yes); gained.push(life(t)); }
    // The second costs a card of the library, which was free: 2 and 10. The spell cascaded into came from exile: the next has none.
    expect(gained).toEqual([1, 13, 16]);
  });
  it('from exile is not from a graveyard', () => {
    const t = playedWhole({ pools: ['C', ''], battlefield: [[giver('The first spell you cast from exile each turn has cascade.')], []], graveyards: [[gain('Old', 2, back)], []], libraries: [deck(), []] });
    t.cast(0, 'Test Old', yes);
    expect(life(t)).toBe(2);
  });
});

describe('mana from a Treasure', () => {
  it.each([[false, 1], [true, 11]])('spent on it: %s', (hoard, want) => {
    const t = playedWhole({ pools: [hoard ? '' : 'C', ''], battlefield: [[giver('The first spell you cast each turn that mana from a Treasure was spent to cast has cascade.'), ...(hoard ? [treasure] : [])], []], hands: [[gain('Plain', 1)], []], libraries: [deck(), []] });
    if (hoard) crack(t);
    t.cast(0, 'Test Plain', yes);
    expect(life(t)).toBe(want);
  });
  it('counters for each such mana, of its own spell alone', () => {
    const t = playedWhole({ pools: ['CC', ''], battlefield: [[giver('Other creatures you control enter with an additional +1/+1 counter on them for each mana from a Treasure spent to cast them.'), treasure, treasure], []],
      hands: [[readCard('Test Dear', 'Creature — Elk', '{3}', '', '1/1'), readCard('Test Cheap', 'Creature — Elk', '{1}', '', '1/1')], []] });
    crack(t);
    crack(t);
    t.cast(0, 'Test Cheap');
    t.cast(0, 'Test Dear');
    expect([countersOf(t, 'Test Dear'), countersOf(t, 'Test Cheap')]).toEqual([2, 0]);
  });
});

it('mana from anything else is left by hand: the mana does not say it', () => {
  expect(readings(written('Test Odd', 'Creature — Elk', '{1}', '~ enters with a +1/+1 counter on it for each mana from a creature spent to cast it.', { pt: '1/1' }))).not.toContain('understood');
});
