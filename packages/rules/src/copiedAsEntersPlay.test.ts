// Creatures that enter as a copy of a permanent that says so, loyalty abilities of other planeswalkers, counters that stay as
// their permanent moves (CR 122.2, 606.3, 614.12, 707.5).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { countNamed, playedWhole, readCard, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);

describe('"enter as a copy of ~"', () => {
  const essence = readCard('Essence', 'Creature — Avatar', '{0}', 'Creatures you control enter as a copy of Essence.', '6/6');
  it('creatures of its controller, tokens too, and no others', () => {
    const nest = readCard('Nest', 'Sorcery', '{0}', 'Create a 1/1 green Snake creature token.');
    const t = playedWhole({ hands: [[ox, nest], []], battlefield: [[essence], []] });
    t.cast(0, 'Ox');
    t.cast(0, 'Nest');
    expect([countNamed(t, 'Essence'), countNamed(t, 'Ox'), countNamed(t, 'Snake')]).toEqual([3, 0, 0]);
    const other = playedWhole({ hands: [[ox], []], battlefield: [[], [essence]] });
    other.cast(0, 'Ox');
    expect([countNamed(other, 'Essence'), countNamed(other, 'Ox')]).toEqual([1, 1]);
  });
});

describe('loyalty abilities of other planeswalkers', () => {
  const healer = readCard('Healer', 'Legendary Planeswalker — Healer', '{0}', '[+1]: You gain 2 life.', undefined);
  const walker = (text: string) => readCard('Thief', 'Legendary Planeswalker — Thief', '{0}', text, undefined);
  const abilities = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.filter(({ ir }) => ir.kind === 'activated' && ir.loyalty !== undefined).length;
  it('has them, and uses its own counters', () => {
    const t = playedWhole({ battlefield: [[placed(walker('Thief has all loyalty abilities of all other planeswalkers on the battlefield.\n[−1]: Draw a card.'), { counters: { loyalty: 4 } })], [placed(healer, { counters: { loyalty: 3 } })]] });
    expect([abilities(t, 'Thief'), abilities(t, 'Healer')]).toEqual([2, 1]);
    t.activate(0, 'Thief', chars(t.sc.state, t.sc.lib, t.sc.id('Thief')).abilities.findIndex(({ ir }) => ir.kind === 'activated' && ir.loyalty === 1));
    expect([t.sc.find('Thief').counters['loyalty'], t.life(0)]).toEqual([5, 42]);
  });
  it('gives its own to the others its controller has', () => {
    const t = playedWhole({ battlefield: [[placed(walker('Each other planeswalker you control has the loyalty abilities of Thief.\n[−1]: Draw a card.'), { counters: { loyalty: 4 } }), placed(healer, { counters: { loyalty: 3 } })], []] });
    expect([abilities(t, 'Thief'), abilities(t, 'Healer')]).toEqual([1, 2]);
  });
});

it('counters stay but in a hand or a library', () => {
  const wight = written('Wight', 'Creature — Zombie', '{0}', "Counters remain on Wight as it moves to any zone other than a player's hand or library.", { pt: '1/1' });
  const t = playedWhole({ hands: [[readCard('Doom', 'Instant', '{0}', 'Destroy all creatures.'), readCard('Dawn', 'Sorcery', '{0}', 'Return all creature cards from your graveyard to the battlefield.'), readCard('Wave', 'Instant', '{0}', "Return all creatures to their owners' hands.")], []], battlefield: [[placed(wight, { counters: { '+1/+1': 2 } }), placed(ox, { counters: { '+1/+1': 1 } })], []] });
  const counters = (name: string): number => t.sc.find(name).counters['+1/+1'] ?? 0;
  t.cast(0, 'Doom');
  expect([t.sc.find('Wight').zone, counters('Wight'), counters('Ox')]).toEqual(['graveyard', 2, 0]);
  t.cast(0, 'Dawn');
  expect([t.sc.find('Wight').zone, counters('Wight'), counters('Ox')]).toEqual(['battlefield', 2, 0]);
  t.cast(0, 'Wave');
  expect([t.sc.find('Wight').zone, counters('Wight')]).toEqual(['hand', 0]);
});
