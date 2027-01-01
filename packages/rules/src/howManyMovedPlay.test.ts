// "When one or more ... are exiled this way, ... that many": one ability with the number of those described; an exiled card's
// power and toughness apart; a card with less mana value than what was sacrificed (CR 202.3, 208.1, 603.12, 608.2h).
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, countNamed, fight, readings, say } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { beast, now, ox, tableOf, wood } from './testing/wordingTable.js';

describe('read whole', () => {
  it.each([
    ['Whenever Test Word attacks, each player exiles a card from their graveyard. When one or more nonland cards are exiled this way, put that many +1/+1 counters on target attacking creature.'],
    ['Whenever Test Word attacks, mill three cards. When one or more creature cards are milled this way, draw a card.'],
    ["Whenever Test Word attacks, exile the top card of your library. If it's a creature card, Test Word gets +X/+Y until end of turn, where X is the exiled creature card's power and Y is its toughness."],
    ['At the beginning of your end step, you may sacrifice another creature. If you do, reveal cards from the top of your library until you reveal a nonlegendary creature card with lesser mana value, put it onto the battlefield, then put the rest on the bottom of your library in a random order.'],
  ])('%s', (text) => expect(readings(beast('Test Word', text))).toEqual(['understood']));
});

it('counts only the nonland cards, and is one ability; with none there is none', () => {
  const marshal = beast('Test Marshal', 'Whenever Test Marshal attacks, each player exiles a card from their graveyard. When one or more nonland cards are exiled this way, put that many +1/+1 counters on target attacking creature.');
  const put = (...yards: string[]) => {
    const t = tableOf([[marshal], [], []], { players: 3, graveyards: yards.map((y) => (y === 'none' ? [] : [y === 'land' ? basic('Forest') : ox('Test Bones')])) });
    fight(t, [['Test Marshal', 1]], [], aimAt(['Test Marshal']));
    expect(t.sc.state.zones.exile.length).toBe(yards.filter((y) => y !== 'none').length);
    return countersOf(t, 'Test Marshal');
  };
  expect([put('card', 'card', 'card'), put('card', 'land', 'none'), put('land', 'land', 'none')]).toEqual([3, 1, 0]);
});

it('the exiled card gives its power and its toughness, each where it belongs', () => {
  const plasm = beast('Test Plasm', "Whenever Test Plasm attacks, exile the top card of your library. If it's a creature card, Test Plasm gets +X/+Y until end of turn, where X is the exiled creature card's power and Y is its toughness.", '4/4');
  for (const found of [true, false]) {
    const t = tableOf([[plasm], []], { libraries: [[found ? creature('Test Hill', '{3}', 1, 5) : basic('Forest'), ...wood('a')], wood('b')] });
    fight(t, [['Test Plasm', 1]]);
    expect([now(t, 'Test Plasm').power, now(t, 'Test Plasm').toughness]).toEqual(found ? [5, 9] : [4, 4]);
  }
});

it('passes over a creature as dear as the one sacrificed', () => {
  const rite = beast('Test Rite', 'When Test Rite enters, you may sacrifice another creature. If you do, reveal cards from the top of your library until you reveal a nonlegendary creature card with lesser mana value, put it onto the battlefield, then put the rest on the bottom of your library in a random order.');
  const t = tableOf([[creature('Test Offering', '{3}', 2, 2)], []], { hands: [[rite], []], libraries: [[creature('Test Same', '{3}', 1, 1), basic('Forest'), creature('Test Less', '{2}', 1, 1), ...wood('a')], wood('b')] });
  t.cast(0, 'Test Rite', say(true));
  expect([countNamed(t, 'Test Offering'), countNamed(t, 'Test Same'), countNamed(t, 'Test Less')]).toEqual([0, 0, 1]);
});
