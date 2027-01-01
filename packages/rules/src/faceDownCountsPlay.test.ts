// What is counted or compared among cards in exile never tells of a card exiled face down: it has no characteristics
// (CR 406.3a), so the number, the board and the log are the same whatever the card is.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { countersOf, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const hide = readCard('Test Hide', 'Sorcery', '{0}', "Look at the top card of each player's library, then exile those cards face down. You may play them without paying their mana costs for as long as they remain exiled.");
const giant = readCard('Test Giant', 'Creature — Elk', '{0}', '~ enters with a number of +1/+1 counters on it equal to the greatest mana value among cards in exile.', '1/1');
const swarm = readCard('Test Swarm', 'Creature — Insect', '{8}', 'This spell costs {1} less to cast for each creature card you own in exile and in your graveyard.', '2/2');
const spell = (name: string, cost: string) => readCard('Test ' + name, 'Sorcery', cost, 'You gain 1 life.');
const beast = readCard('Test Beast', 'Creature — Beast', '{9}', '', '9/9');
/** Two cards hidden in exile, one of each player; face up there is a card that costs {2}. */
const hidden = (hands: CardSpec[], mine: CardSpec, theirs: CardSpec): PlayTable => {
  const t = playedWhole({ players: 3, hands: [[hide, ...hands], [], []], libraries: [[mine], [theirs], []], exile: [[spell('Open', '{2}')], [], []] });
  t.cast(0, 'Test Hide');
  expect(t.sc.find(mine.card.name).status.faceDown && t.sc.find(theirs.card.name).status.faceDown).toBe(true);
  return t;
};

describe('face-down cards in exile are not looked into', () => {
  it('the greatest mana value there is that of the cards face up, and nobody is told of the others', () => {
    const t = hidden([giant], spell('Nine', '{9}'), spell('Seven', '{7}'));
    const events = t.cast(0, 'Test Giant');
    expect(countersOf(t, 'Test Giant')).toBe(2);
    for (const seat of [1, 2, null]) {
      const sent = JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, events)]);
      expect(sent.includes('Test Open')).toBe(true);
      expect(/Test (?:Nine|Seven)/.test(sent)).toBe(false);
    }
  });
  it('with nothing but face-down cards there it is 0', () => {
    const t = playedWhole({ hands: [[hide, giant], []], libraries: [[spell('Nine', '{9}')], []] });
    t.cast(0, 'Test Hide');
    t.cast(0, 'Test Giant');
    expect(countersOf(t, 'Test Giant')).toBe(0);
  });
  it('a face-down creature card of your own is no creature card to count', () => {
    const cost = (own: CardSpec, up: boolean): number => {
      const t = hidden([swarm], own, spell('Seven', '{7}'));
      if (up) t.sc.find(own.card.name).status.faceDown = false;
      const before = t.sc.state.players[0]!.pool.length;
      t.cast(0, 'Test Swarm');
      return before - t.sc.state.players[0]!.pool.length;
    };
    expect([cost(beast, false), cost(beast, true), cost(spell('Nine', '{9}'), false)]).toEqual([8, 7, 8]);
  });
  it('an instruction that counts them as it resolves finds the same', () => {
    const grow = readCard('Test Grow', 'Sorcery', '{0}', 'You gain life equal to the greatest mana value among cards in exile. You gain 10 life for each creature card you own in exile.');
    const t = hidden([grow], beast, spell('Seven', '{7}'));
    t.cast(0, 'Test Grow');
    expect(t.life(0)).toBe(42);
  });
});
