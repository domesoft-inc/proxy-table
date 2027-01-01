// A vote is read as the question that was asked, also where what allowed another vote has left the game meanwhile (CR 701.38d, 800.4a).
import { describe, expect, it } from 'vitest';
import { playTable, readCard } from './testing/play.js';
import { placed } from './testing/scenario.js';

const broker = placed(readCard('Test Broker', 'Creature — Human', '{2}{W}', 'While voting, you may vote an additional time.', '2/3'), { controller: 2 });
const poll = readCard('Test Poll', 'Sorcery', '{0}', 'Each player secretly votes for another player, then those votes are revealed. For each vote you received, draw a card.');
const council = readCard('Test Council', 'Sorcery', '{0}', 'Starting with you, each player votes for tide or ember. You gain 1 life for each tide vote.');

/** Seat 0 casts it; the third seat is asked twice, for the second vote after the owner of what gives it has conceded or not. What was noted of the votes. */
const voted = (card: typeof poll, last: string, leaves: boolean): string[] => {
  const t = playTable({ players: 4, battlefield: [[], [broker], [], []], hands: [[card], [], [], []] });
  let asked = 0;
  const events = t.cast(0, card.card.name, (p, x) => {
    if (p.title !== 'voting' || p.seat !== 2) return undefined;
    asked += 1;
    if (asked < 2) return undefined;
    if (leaves) x.d.act(1, { t: 'concede' });
    return { k: 'chooseType', type: last };
  });
  expect(asked).toBe(2);
  return events.flatMap(({ e }) => (e.k === 'choice' && e.seat === 2 ? [e.text] : [])).slice(1);
};

describe.each([[false], [true]])('the second vote, its permanent gone: %s', (leaves) => {
  it('is for the player who was named', () => { expect(voted(poll, 'Seat 4', leaves)).toStrictEqual(['to vote for Seat 4']); });
  it('may be left', () => {
    expect(voted(poll, 'no more votes', leaves)).toStrictEqual(['to vote for nothing']);
    expect(voted(council, 'no more votes', leaves)).toStrictEqual(['to vote for nothing']);
  });
});
