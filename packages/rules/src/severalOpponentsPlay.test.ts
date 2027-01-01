// One event about several opponents at once (ir.ts TriggerMore.players, CR 603.2c): damage to one or more of
// your opponents, a player who attacks more than one of them, and what is done "for each opponent dealt damage".
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const witness = (text: string): ReturnType<typeof readCard> => readCard('Test Witness', 'Enchantment', '{1}', text);
const pirate = (name: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Pirate', '{R}', '', '2/2');
const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever one or more Pirates you control deal damage to your opponents, you create a Treasure token for each opponent dealt damage.', 'Whenever one or more Pirates you control deals damage to one or more of your opponents, create a Treasure token for each opponent dealt damage this way.'],
    ['Whenever a player attacks one or more of your opponents, that attacking player creates a Treasure token.', 'Whenever a player attacks one or more of your opponents, that player creates a Treasure token.'],
    ['Whenever an opponent attacks another one of your opponents, you and the attacking player each draw a card and lose 1 life.', 'Whenever an opponent attacks a player other than you, draw a card. That player draws a card. You lose 1 life. That player loses 1 life.'],
    // Which of several players, and an event that is not about several.
    ['Whenever one or more Pirates you control deal damage to your opponents, that player discards a card.', 'by hand'],
    ['Whenever one or more Pirates you control deal damage to a player, create a Treasure token for each opponent dealt damage.', 'by hand'],
    ['When this creature enters, exile the top card of each of those opponents\' libraries. You may play those cards this turn.', 'by hand'],
    ['Whenever an opponent attacks another one of your opponents, you and the attacking player each draw a card and sacrifice it.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const attack = (text: string, to: [string, number][], choose?: Parameters<typeof fight>[3]): ReturnType<typeof playTable> => {
    const t = playTable({ players: 4, battlefield: [[pirate('Test Mate'), pirate('Test Rover'), pirate('Test Bosun'), witness(text)], [pirate('Test Corsair'), pirate('Test Cook')], [], []],
      libraries: [[basic('Forest'), basic('Forest'), basic('Forest')], [basic('Island')], [basic('Swamp')], [basic('Plains')]] });
    fight(t, to, [], choose);
    return t;
  };
  it('three Pirates and two opponents: one trigger, and one Treasure for each of the two', () => {
    const t = attack('Whenever one or more Pirates you control deal damage to your opponents, you create a Treasure token for each opponent dealt damage.', [['Test Mate', 1], ['Test Rover', 1], ['Test Bosun', 2]]);
    expect(countNamed(t, 'Treasure')).toBe(2);
  });
  it('draws as many as there were opponents, not as much as the damage, and discards that many', () => {
    const t = attack('Whenever one or more Pirates you control deal combat damage to one or more of your opponents, you may draw cards equal to the number of opponents dealt damage this way. If you do, discard that many cards.', [['Test Mate', 1], ['Test Rover', 1], ['Test Bosun', 2]], both(say(true), pick('Forest', 'Forest')));
    expect([t.sc.state.zones.library[0]?.length, t.hand(0).length, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([1, 0, 2]);
  });
  it('exiles the top card of those opponents only', () => {
    const t = attack("Whenever one or more Pirates you control deal damage to your opponents, exile the top card of each of those opponents' libraries. You may play those cards this turn.", [['Test Mate', 1], ['Test Bosun', 3]]);
    expect([1, 2, 3].map((s) => t.sc.state.zones.library[s]?.length)).toStrictEqual([0, 1, 0]);
  });
  // Seat 0 attacks, and seat 1 is the one who watches.
  const watched = (text: string, to: [string, number][]): ReturnType<typeof playTable> => {
    const deck = [basic('Forest'), basic('Forest')];
    const t = playTable({ players: 4, battlefield: [[pirate('Test Corsair'), pirate('Test Cook')], [witness(text)], [], []], libraries: [deck, deck, deck, deck] });
    fight(t, to);
    return t;
  };
  it('a player who attacks two of your opponents makes one Treasure, for that player', () => {
    const t = watched('Whenever a player attacks one or more of your opponents, that attacking player creates a Treasure token.', [['Test Corsair', 2], ['Test Cook', 3]]);
    expect([countNamed(t, 'Treasure'), t.sc.find('Treasure').controller]).toStrictEqual([1, 0]);
  });
  it('an attack on you is no attack on another of your opponents', () => {
    const text = 'Whenever an opponent attacks another one of your opponents, you and the attacking player each draw a card and lose 1 life.';
    const t = watched(text, [['Test Corsair', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
    const u = watched(text, [['Test Corsair', 2]]);
    expect([u.life(0), u.life(1), u.hand(0).length, u.hand(1).length]).toStrictEqual([39, 39, 1, 1]);
  });
  it('a source that damages each opponent at one time is one event', () => {
    const t = playTable({ players: 3, hands: [[readCard('Test Blaze', 'Sorcery', '{R}', 'Test Blaze deals 2 damage to each opponent.')], [], []],
      battlefield: [[witness('Whenever a source you control deals noncombat damage to one or more of your opponents, create a Treasure token.')], [], []] });
    t.cast(0, 'Test Blaze', aimAt());
    expect(countNamed(t, 'Treasure')).toBe(1);
  });
});
