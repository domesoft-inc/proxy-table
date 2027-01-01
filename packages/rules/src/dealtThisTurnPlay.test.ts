// "The number of opponents that were dealt combat damage this turn" (CR 510.2), as what a payment costs and gives; a player
// who lost the game since is still counted (CR 800.4i).
import { describe, expect, it } from 'vitest';
import { countNamed, fight, playTable, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const PAYS = 'At the beginning of each of your postcombat main phases, you may pay X life, where X is the number of opponents that were dealt combat damage this turn. If you do, draw X cards.';
const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['At the beginning of your end step, draw a card for each player who was dealt combat damage this turn.', 'At the beginning of your end step, draw a card for each player who was dealt combat damage this turn.'],
    ['When this creature enters, draw cards equal to the number of opponents who were dealt combat damage this turn.', 'When ~ enters, draw a card for each opponent who was dealt combat damage this turn.'],
    ['When this creature enters, draw cards equal to the number of opponents who were dealt combat damage last turn.', 'by hand'],
    ['When this creature enters, draw cards equal to the number of opponents who were dealt noncombat damage this turn.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const run = (attacks: [string, 1 | 2 | 3][], yes: boolean, before?: (t: ReturnType<typeof playTable>) => void) => {
    const ids = Array.from({ length: 6 }, (_, i) => readCard('Test Idea ' + i, 'Sorcery', '{U}', 'Draw a card.'));
    const t = playTable({ players: 4, hands: [[], [], [], []], libraries: [ids, [], [], []], battlefield: [[readCard('Test Weaver', 'Creature — Human', '{1}', PAYS, '2/2'), ...['Test Bear', 'Test Ox', 'Test Elk'].map((n) => readCard(n, 'Creature — Beast', '{1}', '', '2/2'))], [], [], []] });
    before?.(t);
    fight(t, attacks, [], say(yes));
    t.settle(say(yes));
    return [t.sc.state.zones.hand[0]?.length, t.life(0), t.asked.filter((p) => p.body.k === 'resolveByHand').length];
  };
  it('one for each opponent dealt combat damage, however many creatures dealt it', () => {
    expect([run([['Test Bear', 1], ['Test Ox', 1]], true), run([['Test Bear', 1], ['Test Ox', 2], ['Test Elk', 3]], true)]).toEqual([[1, 39, 0], [3, 37, 0]]);
  });
  it('life for each creature you control is paid as well', () => {
    const t = playTable({ hands: [[], []], libraries: [Array.from({ length: 4 }, (_, i) => readCard('Test Idea ' + i, 'Sorcery', '{U}', 'Draw a card.')), []], battlefield: [[readCard('Test Weaver', 'Creature — Human', '{1}', 'Whenever this creature attacks, you may pay X life, where X is the number of creatures you control. If you do, draw X cards.', '2/2'), readCard('Test Bear', 'Creature — Bear', '{1}', '', '2/2')], []] });
    fight(t, [['Test Weaver', 1]], [], say(true));
    expect([t.sc.state.zones.hand[0]?.length, t.life(0)]).toEqual([2, 38]);
  });
  it('nothing paid, nothing drawn', () => {
    expect([run([['Test Bear', 1]], false), run([], true)]).toEqual([[0, 40, 0], [0, 40, 0]]);
  });
  it('an opponent who lost to the damage still counts', () => {
    expect(run([['Test Bear', 1], ['Test Ox', 2]], true, (t) => { const p = t.sc.state.players[1]; if (p) p.life = 1; })).toEqual([2, 38, 0]);
  });
});

describe('a third player who has left the game (CR 800.4a, 800.4i)', () => {
  /** Two opponents are dealt combat damage and one of them dies of it: the cards drawn, the life of both and the tokens at your next end step. */
  const after = (text: string): [number | undefined, number, number, number] => {
    const ids = Array.from({ length: 6 }, (_, i) => readCard('Test Idea ' + i, 'Sorcery', '{U}', 'Draw a card.'));
    const t = playedWhole({ players: 4, hands: [[], [], [], []], libraries: [ids, ids, ids, ids], battlefield: [[readCard('Test Weaver', 'Creature — Human', '{1}', 'At the beginning of each of your postcombat main phases, ' + text, '2/2'), ...['Test Bear', 'Test Ox'].map((n) => readCard(n, 'Creature — Beast', '{1}', '', '2/2'))], [], [], []] });
    const p = t.sc.state.players[1];
    if (p) p.life = 1;
    fight(t, [['Test Bear', 1], ['Test Ox', 2]]);
    t.settle();
    expect(t.sc.state.players.map((x) => x.status)).toEqual(['playing', 'lost', 'playing', 'playing']);
    return [t.sc.state.zones.hand[0]?.length, t.life(2), t.life(3), countNamed(t, 'Treasure')];
  };
  it.each([
    ['draw a card for each opponent who was dealt combat damage this turn.', 2, 38, 40, 0],
    ['draw a card for each opponent who was dealt damage this turn.', 2, 38, 40, 0],
    ['draw a card for each opponent who lost life this turn.', 2, 38, 40, 0],
    ['for each opponent who was dealt combat damage this turn, you create a Treasure token.', 0, 38, 40, 2],
    // Opponents as they are now: the one who left is none of them.
    ['draw a card for each opponent you have.', 2, 38, 40, 0],
    ['for each opponent, you create a Treasure token.', 0, 38, 40, 2],
    ['draw a card for each opponent who has no cards in hand.', 2, 38, 40, 0],
    ['each opponent loses 1 life and you draw a card.', 1, 37, 39, 0],
  ])('%s', (text, cards, life2, life3, treasures) => expect(after(text)).toEqual([cards, life2, life3, treasures]));
});
