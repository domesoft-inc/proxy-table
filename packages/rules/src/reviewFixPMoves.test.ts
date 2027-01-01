// What an instruction moves together, and how what it puts onto the battlefield enters (CR 303.4i, 614.12, 701.33).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countersOf, pick, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ox = creature('Test Ox', '{1}', 2, 2);
const elk = creature('Test Elk', '{1}', 3, 3);
const now = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));

it('two piles that go to different places leave together: once for "one or more cards leave your graveyard"', () => {
  const split = readCard('Test Split', 'Sorcery', '{1}', "Separate all creature cards in your graveyard into two piles. Exile the pile of an opponent's choice and return the other to the battlefield.");
  const bell = readCard('Test Bell', 'Enchantment', '{1}', 'Whenever one or more cards leave your graveyard, you gain 1 life.');
  const t = playedWhole({ hands: [[split], []], graveyards: [[ox, elk], []], battlefield: [[bell], []] });
  t.cast(0, 'Test Split', pick('Test Ox'));
  expect([['Test Ox', 'Test Elk'].map((n) => t.sc.find(n).zone).sort(), t.life(0)]).toStrictEqual([['battlefield', 'exile'], 41]);
});

describe('returned face down with counters (CR 708.3, 122.6)', () => {
  it.each([['', 0], [' face down', 2]])('returned%s', (how, _n) => {
    const raise = readCard('Test Raise', 'Sorcery', '{1}', `Choose a creature card in your graveyard. Return it to the battlefield${how} under your control. It enters with two additional +1/+1 counters on it.`);
    const t = playedWhole({ hands: [[raise], []], graveyards: [[ox, elk], []], battlefield: [[], []] });
    t.cast(0, 'Test Raise', pick('Test Elk'));
    expect([t.sc.find('Test Elk').zone, t.sc.find('Test Elk').status.faceDown, countersOf(t, 'Test Elk'), now(t, 'Test Elk').power]).toStrictEqual(['battlefield', how !== '', 2, how === '' ? 5 : 4]);
  });
});

describe('a card returned as an Aura attached to what the instruction names (CR 303.4i)', () => {
  it.each([['creature', 'Test Ox', 'battlefield'], ['land', 'Forest', 'graveyard']])('to target %s', (host, name, zone) => {
    const charm = readCard('Test Charm', 'Enchantment', '{1}', `{1}: Return ~ from your graveyard to the battlefield attached to target ${host}. It's an Aura enchantment with enchant creature and "Enchanted creature gets +1/+1."`);
    const t = playedWhole({ graveyards: [[charm], []], battlefield: [[ox, basic('Forest')], []] });
    const entered = t.activate(0, 'Test Charm', 0, aimAt([name])).some((e) => JSON.stringify(e).includes('"battlefield"'));
    expect([t.sc.find('Test Charm').zone, entered, now(t, 'Test Ox').power]).toStrictEqual([zone, zone === 'battlefield', zone === 'battlefield' ? 3 : 2]);
  });
});
