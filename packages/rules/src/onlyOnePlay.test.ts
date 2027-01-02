// A controller with no other creatures, card types among the spells cast, a clash left to you, counters and life that were or were not lost,
// mana values shown from a hand, another card's name that ends in this one's (CR 201.2, 202.3, 205.2a, 601.2i, 608.2c, 701.30).
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { isPlaying } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, countNamed, fight, readings, say, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { compileCard } from './text/compile.js';
import { beast, charm, gained, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';

const gain = (name = 'Test Draught') => sorcery(name, 'You gain 1 life.');

describe('read whole', () => {
  it.each([
    ["When Test Word enters, target creature an opponent controls gets -2/-2 until end of turn if that opponent controls no other creatures."],
    ["At the beginning of your end step, draw a card for each card type among spells you've cast this turn."],
    ['At the beginning of combat on your turn, you may clash with an opponent. If you win, Test Word gets +2/+0 until end of turn.'],
    ['At the beginning of your first main phase, remove all flood counters from Test Word. If no counters were removed this way, put a flood counter on Test Word and draw a card. Otherwise, add {C}{G}{U}.'],
    ['At the beginning of your end step, target opponent loses life equal to the life that player lost this turn. If no life is lost this way, draw a card.'],
    ['Whenever Test Word deals damage to an opponent, you may reveal your hand. If cards with at least six different mana values are revealed this way, that player loses the game.'],
    ["At the beginning of your upkeep, you may remove a +1/+1 counter from Test Word. If you don't, sacrifice Test Word and it deals damage equal to the number of +1/+1 counters on it to each creature without flying and each player."],
    ["At the beginning of your upkeep, put a +1/+1 counter on Test Word. Then you may pay {X}, where X is the number of +1/+1 counters on it. If you don't, tap Test Word and it deals X damage to you."],
    ["At the beginning of each player's draw step, that player may draw an additional card. If they do, spells they cast this turn cost {2} more to cast."],
  ])('%s', (text) => expect(readings(beast('Test Word', text))).toEqual(['understood']));
});

it('a creature shrinks only where its controller has no other', () => {
  const shade = beast('Test Shade', 'When Test Shade enters, target creature an opponent controls gets -2/-2 until end of turn if that opponent controls no other creatures.');
  for (const others of [0, 1]) {
    const t = tableOf([[ox('Test Mine')], [ox('Test Prey', 4, 4), ...(others ? [ox('Test Other')] : [])]], { hands: [[shade], []] });
    t.cast(0, 'Test Shade', aimAt(['Test Prey']));
    expect(now(t, 'Test Prey').power).toBe(others ? 4 : 2);
  }
});

it('each card type of the spells you cast counts once, those of others not at all', () => {
  const press = charm('Test Press', "At the beginning of your end step, you gain 1 life for each card type among spells you've cast this turn.");
  const t = tableOf([[press], []], { hands: [[gain(), gain('Test Second'), written('Test Golem', 'Artifact Creature — Golem', '{1}', '', { pt: '1/1' })], [written('Test Flash', 'Instant', '{1}', 'You gain 1 life.')]] });
  t.cast(0, 'Test Draught'); t.cast(0, 'Test Second'); t.cast(0, 'Test Golem');
  expect(gained(t, 0, () => advance(t, mainOf(1, t.sc.state.turn.number)))).toBe(3);
});

it('you may leave a clash be', () => {
  const oak = beast('Test Oak', 'At the beginning of combat on your turn, you may clash with an opponent. If you win, Test Oak gets +2/+0 until end of turn.');
  for (const yes of [true, false]) {
    const t = tableOf([[oak], []], { libraries: [[creature('Test Six', '{6}', 1, 1), ...wood('a')], wood('b')] });
    let most = 0;
    advance(t, (s) => { most = Math.max(most, now(t, 'Test Oak').power ?? 0); return s.turn.step === 'main2'; }, say(yes));
    expect(most).toBe(yes ? 4 : 2);
  }
});

it('counters that were there, and none the next time', () => {
  const pool = charm('Test Pool', 'At the beginning of your upkeep, remove all flood counters from Test Pool. If no counters were removed this way, put a flood counter on Test Pool and you gain 1 life. Otherwise, you gain 10 life.');
  const t = tableOf([[pool], []], { libraries: [wood('a'), wood('b')] });
  const turn = () => gained(t, 0, () => { advance(t, mainOf(1, t.sc.state.turn.number)); advance(t, mainOf(0, t.sc.state.turn.number)); });
  expect([turn(), countersOf(t, 'Test Pool', 'flood'), turn(), countersOf(t, 'Test Pool', 'flood'), turn()]).toEqual([1, 1, 10, 0, 1]);
});

it('no life lost: something else instead', () => {
  const blitz = charm('Test Blitz', 'At the beginning of your end step, target opponent loses life equal to the life that player lost this turn. If no life is lost this way, you gain 7 life.');
  for (const hurt of [0, 3]) {
    const t = tableOf([[blitz], []], { hands: [[sorcery('Test Sting', 'Each opponent loses 3 life.')], []] });
    if (hurt) t.cast(0, 'Test Sting');
    const mine = t.life(0), theirs = t.life(1);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect([t.life(0) - mine, t.life(1) - theirs]).toEqual(hurt ? [0, -3] : [7, 0]);
  }
});

it('six mana values shown, not five, and only if the hand is shown', () => {
  const seer = beast('Test Seer', 'Whenever Test Seer deals damage to an opponent, you may reveal your hand. If cards with at least six different mana values are revealed this way, that player loses the game.');
  const lost = (n: number, yes: boolean) => {
    const t = tableOf([[seer], [], []], { players: 3, hands: [Array.from({ length: n }, (_x, i) => creature('Test Card ' + i, '{' + (i + 1) + '}', 1, 1)), [], []] });
    fight(t, [['Test Seer', 1]], [], say(yes));
    return !isPlaying(t.sc.state, 1);
  };
  expect([lost(6, true), lost(6, false), lost(5, true)]).toEqual([true, false, false]);
});

it('the counters it had when it was sacrificed are the damage', () => {
  const saur = beast('Test Saur', "At the beginning of your upkeep, you may remove a +1/+1 counter from Test Saur. If you don't, sacrifice Test Saur and it deals damage equal to the number of +1/+1 counters on it to each creature without flying and each player.");
  const t = tableOf([[], [ox('Test Small', 2, 2), ox('Test Big', 4, 4)]], { hands: [[written('Test Hatch', 'Sorcery', '{1}', 'Put three +1/+1 counters on target creature.'), saur], []], libraries: [wood('a'), wood('b')] });
  t.cast(0, 'Test Saur'); t.cast(0, 'Test Hatch', aimAt(['Test Saur']));
  const before = [t.life(0), t.life(1)];
  advance(t, mainOf(1, t.sc.state.turn.number)); advance(t, mainOf(0, t.sc.state.turn.number), say(false));
  expect([t.life(0) - before[0]!, t.life(1) - before[1]!, countNamed(t, 'Test Saur'), countNamed(t, 'Test Small'), countNamed(t, 'Test Big')]).toEqual([-3, -3, 0, 0, 1]);
});

it("another card whose name ends in this one's name is that card", () => {
  const text = "At the beginning of your upkeep, if you don't control a creature named Keeper of Emberlin, Emberlin deals 3 damage to you and attacks this turn if able.";
  const djinn = ox('Emberlin', 3, 5);
  const extra = compileCard({ ...djinn.card, text, cmc: 0, printings: [] } as unknown as Card, null, { names: ['Keeper of Emberlin'] }).faces[0]?.abilities ?? [];
  expect(extra.map((a) => a.conf)).toEqual(['understood']);
  for (const kept of [true, false]) {
    const t = tableOf([[{ ...djinn, extra }, ...(kept ? [ox('Keeper of Emberlin')] : [])], []], { libraries: [wood('a'), wood('b')] });
    expect(gained(t, 0, () => { advance(t, mainOf(1, t.sc.state.turn.number)); advance(t, mainOf(0, t.sc.state.turn.number)); })).toBe(kept ? 0 : -3);
  }
});

it('the card drawn makes the spells of that player dearer, and no one else', () => {
  const t = tableOf([[charm('Test Mentor', "At the beginning of each player's draw step, that player may draw an additional card. If they do, spells they cast this turn cost {2} more to cast.")], []], { libraries: [wood('a'), wood('b')], hands: [[written('Test Spark', 'Instant', '{1}', 'You gain 1 life.')], [written('Test Flash', 'Instant', '{1}', 'You gain 1 life.')]] });
  const held = t.hand(1).length;
  advance(t, mainOf(1, t.sc.state.turn.number), both(say(true)));
  expect(t.hand(1).length).toBe(held + 2);
  // With five mana each: what is left says what was paid.
  for (const p of t.sc.state.players) p.pool = Array.from({ length: 5 }, () => ({ type: 'R', snow: false, source: null, restriction: null }));
  t.put(1, 'Test Flash');
  t.d.pass(1);
  t.put(0, 'Test Spark');
  expect(t.sc.state.players.map((p) => 5 - p.pool.length)).toEqual([1, 3]);
});
