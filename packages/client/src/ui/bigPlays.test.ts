// Which cards to hold up when somebody plays one, and which cards in hand were just drawn.
import { describe, expect, it } from 'vitest';
import { cardView, indexCard, lookup, makeView, playerSummary } from '../testing/tableKit.js';
import { drawnCards, plays } from './bigPlays.js';

const index = lookup([indexCard('Test Bear', 'Creature — Bear'), indexCard('Test Grove', 'Land')]);
const bear = cardView('Test Bear', { iid: 'b1' });
const bob = (battlefield = [bear], extra = {}) => playerSummary(1, { battlefield }, { name: 'Bob', ...extra });
const table = (battlefield = [bear], more = {}) => makeView({ players: [playerSummary(0), bob(battlefield)], ...more });
const empty = table([]);

describe('a card played', () => {
  it('is held up when another player puts it on the battlefield', () => {
    expect(plays(empty, table(), [], index)).toEqual([{ name: 'Test Bear', seat: 1, iid: 'b1' }]);
  });

  it('is not held up for the player who played it', () => {
    expect(plays({ ...empty, seat: 1 }, { ...table(), seat: 1 }, [], index)).toEqual([]);
  });

  it('leaves out lands, tokens, face-down cards and cards already there', () => {
    const quiet = [cardView('Test Grove', { iid: 'l' }), cardView('Test Bear', { iid: 't', token: true }), cardView('Test Bear', { iid: 'f', faceDown: true })];
    expect(plays(empty, table(quiet), [], index)).toEqual([]);
    expect(plays(table(), table(), [], index)).toEqual([]);
  });

  it('says nothing on a first look, an undo or a whole board arriving at once', () => {
    expect(plays(null, table(), [], index)).toEqual([]);
    expect(plays(empty, table([bear], { log: ['Bob undoes their last action'] }), [], index)).toEqual([]);
    // Only typed in the chat: the play is still held up.
    expect(plays(empty, table([bear], { log: ['Bob: he undoes their last action'] }), [], index)).toHaveLength(1);
    const many = [1, 2, 3, 4].map((n) => cardView('Test Bear', { iid: 'm' + n }));
    expect(plays(empty, table(many), [], index)).toEqual([]);
  });

  it('holds up a spell on the stack once, not again when it lands', () => {
    const casting = new Map<string, number>();
    const spell = [{ id: 's1', kind: 'spell', controller: 1, source: { key: 'k', name: 'Test Bear' } }];
    expect(plays(empty, empty, spell, index, casting)).toEqual([{ name: 'Test Bear', seat: 1, iid: 's1' }]);
    expect(plays(empty, empty, spell, index, casting)).toEqual([]);
    expect(plays(empty, table(), [], index, casting)).toEqual([]);
  });
});

describe('a card drawn', () => {
  const mine = (ids: string[], libraryCount: number, more = {}) =>
    makeView({ hand: ids.map((iid) => cardView('Test Bear', { iid })), players: [playerSummary(0, {}, { libraryCount, handCount: ids.length }), playerSummary(1)], ...more });

  it('is the new card that came off the library', () => {
    expect(drawnCards(mine(['a'], 10), mine(['a', 'n'], 9))).toEqual(['n']);
  });

  it('is nothing when a card comes back from elsewhere, or a hand is dealt or redrawn', () => {
    expect(drawnCards(mine(['a'], 10), mine(['a', 'n'], 10))).toEqual([]);
    expect(drawnCards(null, mine(['a'], 9))).toEqual([]);
    expect(drawnCards(mine([], 40, { started: false }), mine(['a'], 39))).toEqual([]);
    expect(drawnCards(mine(['a'], 10), mine(['n', 'm'], 9, { log: ['Player 1 mulligans (mulligan 1: draws 7, puts 1 on the bottom)'] }))).toEqual([]);
  });
});
