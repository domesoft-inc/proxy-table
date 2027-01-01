// Statics that hold while something does, what enters, and abilities that may be used once more (CR 604.3a, 611.3a, 614.12).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, countNamed, fight, playedWhole, read, readCard, readings, written } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const trip2 = creature('Test Filler', '{9}', 9, 9);
const ogre = creature('Test Ogre', '{1}', 2, 2);
const size = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.find(name).id); return d.power + '/' + d.toughness; };
const equip = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.find(name).id).abilities.findIndex((a) => a.ir.kind === 'activated');
const LIEGE = "As long as Test Thing isn't attacking, its power and toughness are each equal to the number of Forests you control. As long as Test Thing is attacking, its power and toughness are each equal to the number of Forests defending player controls.";
const MOB = "During your turn, Test Thing's power and toughness are each equal to 2 plus the number of Swamps your opponents control. During turns other than yours, Test Thing's power and toughness are each 2.";
const ADVENTURER = 'Each creature you control that has an Adventure enters with an additional +1/+1 counter on it.';
const UNHANDED = "Each nontoken creature you control that wasn't cast from your hand enters with two additional +1/+1 counters on it.";
const AGAIN = "During your turn, as long as you haven't activated an exhaust ability this turn, you may activate exhaust abilities as though they haven't been activated.";
const MORE = 'Each power-up ability of permanents you control can be activated an additional time.';
const THORNS = '[+1]: Until your next turn, whenever a creature deals combat damage to Testa, destroy that creature.';
const SEVEN = '[−7]: Test Walker deals 6 damage to each opponent. Each player dealt damage this way gets an emblem with "At the beginning of your upkeep, this emblem deals 3 damage to you."';
const RIOT = '{T}: Add {R}. If that mana is spent on a creature spell, it gains riot.';
const BARK = "As long as equipped creature's toughness is greater than its power, it assigns combat damage equal to its toughness rather than its power.";

describe('statics that hold while something does', () => {
  it.each([
    ['Creature — Ogre', LIEGE], ['Creature — Ogre', MOB], ['Creature — Ogre', ADVENTURER], ['Creature — Ogre', UNHANDED], ['Creature — Ogre', AGAIN], ['Creature — Ogre', MORE],
    ['Artifact — Equipment', BARK], ['Creature — Ogre', RIOT],
    ['Creature — Ogre', 'Thick Miasma — All lands have "{T}: Add one mana of any color" and lose all other abilities.'],
    ['Enchantment', 'Artifacts you control have "{2}, Sacrifice this artifact: It deals damage to any target equal to 1 plus the number of permanents named Test Thing you control."'],
    ['Enchantment', "Creatures you control have trample and haste and get +2/+2 for each differently named dungeon you've completed."],
  ])('%s: %s', (type, text) => expect(readings(written('Test Thing', type, '{1}', text, type.startsWith('Creature') ? { pt: '1/1' } : {})).every((c) => c === 'understood')).toBe(true));

  it('the size depends on whether it attacks', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Thing', 'Creature — Ogre', '{1}', LIEGE, '*/*'), basic('Forest'), basic('Forest')], [basic('Forest')]] });
    expect(size(t, 'Test Thing')).toBe('2/2');
    fight(t, [['Test Thing', 1]]);
    expect(t.sc.state.players[1]?.life).toBe(39);
  });
  it('the size depends on whose turn it is', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Thing', 'Creature — Ogre', '{1}', MOB, '2/2')], [basic('Swamp'), basic('Swamp', 'Bog')]], libraries: [[ogre], [ogre, ogre]] });
    expect(size(t, 'Test Thing')).toBe('4/4');
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(size(t, 'Test Thing')).toBe('2/2');
  });
  it('the equipped creature deals its toughness only while that is greater', () => {
    const wood = readCard('Test Bark', 'Artifact — Equipment', '{1}', BARK + '\nEquip {0}');
    for (const [p, tough, dealt] of [[1, 4, 4], [4, 1, 4]] as const) {
      const t = playedWhole({ battlefield: [[creature('Test Elk', '{1}', p, tough), wood], []] });
      t.activate(0, 'Test Bark', equip(t, 'Test Bark'), aimAt(['Test Elk']));
      fight(t, [['Test Elk', 1]]);
      expect(t.sc.state.players[1]?.life).toBe(40 - dealt);
    }
  });
  it('the count of a name in a given ability is of permanents with that name', () => {
    const fight_ = readCard('Test Pie Fight', 'Enchantment', '{R}', 'Artifacts you control have "{2}, Sacrifice this artifact: It deals damage to any target equal to 1 plus the number of permanents named Test Pie Fight you control."');
    const t = playedWhole({ battlefield: [[fight_, fight_, readCard('Test Pie', 'Artifact', '{1}', ''), basic('Mountain'), basic('Mountain')], []] });
    t.activate(0, 'Test Pie', 0, aimAt([1]));
    expect(t.sc.state.players[1]?.life).toBe(37);
  });
});

describe('what enters', () => {
  const trip = read(written('Test Traveler // Test Trip', 'Creature — Ogre // Sorcery — Adventure', '{1} // {1}', 'Vigilance\n\n---\n\nYou gain 2 life. (Then exile this card. You may cast the creature later from exile.)', { pt: '2/2', layout: 'adventure' }));
  it('a creature with an Adventure enters with one more', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Lane', 'Enchantment', '{1}', ADVENTURER), basic('Forest'), basic('Forest')], []], hands: [[trip, ogre], []] });
    t.cast(0, 'Test Traveler');
    t.cast(0, 'Test Ogre');
    expect([countersOf(t, 'Test Traveler'), countersOf(t, 'Test Ogre')]).toEqual([1, 0]);
  });
  it('one that was not cast from the hand enters with two more', () => {
    const raise = readCard('Test Raise', 'Sorcery', '{1}', 'Return target creature card from your graveyard to the battlefield.');
    const t = playedWhole({ battlefield: [[readCard('Test Guide', 'Enchantment', '{1}', UNHANDED), basic('Swamp'), basic('Swamp')], []], hands: [[raise, ogre], []], graveyards: [[creature('Test Elk', '{1}', 1, 1)], []] });
    t.cast(0, 'Test Ogre');
    t.cast(0, 'Test Raise', aimAt(['Test Elk']));
    expect([countersOf(t, 'Test Ogre'), countersOf(t, 'Test Elk')]).toEqual([0, 2]);
  });
  it('a creature spell paid with that mana has riot', () => {
    const t = playedWhole({ pools: ['', ''], battlefield: [[readCard('Test Spark', 'Artifact', '{1}', RIOT)], []], hands: [[ogre], []] });
    t.cast(0, 'Test Ogre', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    const d = chars(t.sc.state, t.sc.lib, t.sc.find('Test Ogre').id);
    expect(countersOf(t, 'Test Ogre') === 1 || d.keywords.includes('haste')).toBe(true);
  });
});

describe('once more', () => {
  const grow = readCard('Test Racer', 'Creature — Ogre', '{1}', 'Exhaust — {0}: Put a +1/+1 counter on Test Racer.', '1/1');
  it('an exhaust ability again on each of your turns, as the first of the turn', () => {
    const t = playedWhole({ battlefield: [[grow, readCard('Test Fueler', 'Creature — Ogre', '{1}', AGAIN, '1/1')], []], libraries: [[ogre, ogre], [ogre, ogre]] });
    t.activate(0, 'Test Racer', 0);
    expect(() => t.activate(0, 'Test Racer', 0)).toThrow();
    advance(t, mainOf(0, t.sc.state.turn.number));
    t.activate(0, 'Test Racer', 0);
    expect(countersOf(t, 'Test Racer')).toBe(2);
  });
  it('a power-up ability twice and no more', () => {
    const hero = readCard('Test Hero', 'Creature — Ogre', '{1}', 'Power-up — {0}: Put a +1/+1 counter on Test Hero.', '1/1');
    const t = playedWhole({ battlefield: [[hero, readCard('Test Coach', 'Creature — Ogre', '{1}', MORE, '1/1')], []] });
    t.activate(0, 'Test Hero', 0);
    t.activate(0, 'Test Hero', 0);
    expect(() => t.activate(0, 'Test Hero', 0)).toThrow();
    expect(countersOf(t, 'Test Hero')).toBe(2);
  });
});

describe('planeswalkers', () => {
  it('a creature that deals combat damage to it is destroyed, until your next turn', () => {
    const t = playedWhole({ battlefield: [[placed(written('Testa the Hidden', 'Legendary Planeswalker — Testa', '{1}', THORNS, { loyalty: '5' }), { counters: { loyalty: 5 } })], [ogre, creature('Test Elk', '{1}', 1, 1)]], libraries: [[trip2, trip2], [trip2, trip2]] });
    t.activate(0, 'Testa the Hidden', 0);
    const turn = t.sc.state.turn.number;
    const walker = t.sc.find('Testa the Hidden').id;
    advance(t, mainOf(0, turn), (q) => (q.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Test Ogre'), target: { obj: walker } }, { id: t.sc.id('Test Elk'), target: { player: 0 } }] } : undefined));
    expect([countNamed(t, 'Test Ogre'), countNamed(t, 'Test Elk')]).toEqual([0, 1]);
  });
  it('the emblem goes to each player dealt damage, and is theirs', () => {
    const t = playedWhole({ battlefield: [[placed(written('Test Walker', 'Legendary Planeswalker — Testa', '{1}', SEVEN, { loyalty: '8' }), { counters: { loyalty: 8 } })], []], libraries: [[ogre, ogre], [ogre, ogre]] });
    t.activate(0, 'Test Walker', 0);
    expect(t.sc.state.players[1]?.life).toBe(34);
    advance(t, mainOf(1, t.sc.state.turn.number));
    advance(t, mainOf(0, t.sc.state.turn.number));
    expect(t.sc.state.players.map((p) => p.life)).toEqual([40, 31]);
  });
});
