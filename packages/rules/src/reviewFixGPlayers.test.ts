// What is said of each player, of a player's half, and of who a rule is for (text/grammar/otherPlayers.ts, halves.ts, eventsWide.ts, playerRules.ts).
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const [ant, bee] = [creature('Test Ant', '{G}', 1, 1), creature('Test Bee', '{G}', 1, 1)];
const rock = readCard('Test Rock', 'Artifact', '{1}', '');
const pebble = readCard('Test Pebble', 'Artifact', '{1}', '');
const rite = (text: string) => readCard('Test Rite', 'Sorcery', '{R}', text);

describe('what a player did this turn', () => {
  it('counts only what the words describe (CR 608.2h)', () => {
    const made = (first: typeof ant) => {
      const t = playedWhole({ hands: [[first, rock, pebble, ant, rite('Each player who had two or more creatures enter under their control this turn draws a card.')], []], libraries: [deck, deck] });
      for (const c of [first, rock, pebble, ant]) t.cast(0, c.card.name);
      const before = t.hand(0).length;
      t.cast(0, 'Test Rite');
      return t.hand(0).length - before;
    };
    expect([made(readCard('Test Stone', 'Artifact', '{1}', '')), made(bee)]).toStrictEqual([-1, 0]);
  });
  it('a spell of another kind is not one of the kind', () => {
    const t = playedWhole({ hands: [[rock, rite("Each player who didn't cast a creature spell this turn draws a card.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Rock');
    t.cast(0, 'Test Rite');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, 1]);
  });
  it('poison counters are counted for each player', () => {
    const t = playedWhole({ hands: [[rite('Each player who has two or fewer poison counters draws a card.')], []], libraries: [deck, deck] });
    t.sc.state.players[1]!.poison = 3;
    t.cast(0, 'Test Rite');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, 0]);
  });
});

describe('the target of a spell', () => {
  const says = (whose: string) => written('Test Elf', 'Creature — Elf', '{G}', 'Whenever ~ becomes the target of an instant spell' + whose + ', draw a card.', { pt: '1/1' });
  it('a spell of a player the event does not know is left unread', () => {
    expect(readings(says(' defending player controls'))).not.toContain('understood');
    expect([readings(says(' an opponent controls')), readings(says(''))]).toStrictEqual([['understood'], ['understood']]);
  });
});

describe('half of it', () => {
  it.each([
    ["Target opponent loses half their life, rounded up.", [20, 5]],
    ["Target opponent loses half your life, rounded up.", [20, 0]],
  ])('%s', (text, lives) => {
    const t = playedWhole({ hands: [[rite(text)], []], libraries: [deck, deck], life: [20, 10] });
    t.cast(0, 'Test Rite');
    expect([t.life(0), t.life(1)]).toStrictEqual(lives);
  });
  it('each player, half of yours: one amount, of your hand', () => {
    const t = playedWhole({ hands: [[rite('Each player draws cards equal to half the number of cards in your hand, rounded down.'), ant, ant, ant, ant], []], libraries: [deck, deck] });
    t.cast(0, 'Test Rite');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([6, 2]);
  });
});

describe('as though it had no hexproof', () => {
  const shell = readCard('Test Shell', 'Creature — Turtle', '{U}', 'Hexproof', '1/1');
  const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Destroy target creature.');
  it.each([
    ["This turn, creatures your opponents control with hexproof can be the targets of spells and abilities as though they didn't have hexproof.", 0],
    ["This turn, creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof.", 1],
  ])('%s', (text, left) => {
    const t = playedWhole({ players: 3, battlefield: [[], [shell], []], hands: [[rite(text)], [], [bolt]], libraries: [deck, deck, deck] });
    t.cast(0, 'Test Rite');
    t.d.pass(0);
    t.d.pass(1);
    try { t.cast(2, 'Test Bolt', aimAt(['Test Shell'])); } catch { /* no legal target */ }
    expect(countNamed(t, 'Test Shell')).toBe(left);
  });
});

describe('the next spell costs {X} less', () => {
  const golem = (n: string) => readCard(n, 'Artifact Creature — Golem', '{5}', '', '2/2');
  const paid = (text: string): number[] => {
    const t = playedWhole({ hands: [[rite(text), golem('Test First'), golem('Test Second'), ant], []], libraries: [deck, deck] });
    t.cast(0, 'Test Rite');
    return ['Test First', 'Test Second'].map((n) => { const had = t.sc.state.players[0]!.pool.length; t.cast(0, n); return had - t.sc.state.players[0]!.pool.length; });
  };
  it.each([
    ['The next creature spell you cast this turn costs {X} less to cast, where X is the number of cards in your hand.', [2, 5]],
    ['The next creature spell you cast this turn costs {X} more to cast, where X is the number of cards in your hand.', [8, 5]],
    ['The next creature spell you cast this turn costs {X} less to cast, where X is the number of creatures you control.', [5, 5]],
  ])('X is worked out as the effect begins (CR 611.2d): %s', (text, costs) => {
    expect(paid(text)).toStrictEqual(costs);
  });
});
