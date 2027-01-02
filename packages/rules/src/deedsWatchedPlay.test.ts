// What a player or a permanent did, called by a keyword: investigated, foraged, gave a gift, paid an echo cost or a cumulative
// upkeep, mentored, championed, used teamwork (CR 701.16, 701.61, 702.24, 702.30, 702.72, 702.134, 702.174, 702.194).
import { expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countNamed, countersOf, fight, pick, readings, say, written } from './testing/play.js';
import { artifact } from './testing/scenario.js';
import { beast, bell, charm, gained, now, ox, sorcery, tableOf } from './testing/wordingTable.js';

const turnTo = (t: ReturnType<typeof tableOf>, seat: 0 | 1, choose?: Chooser) => advance(t, mainOf(seat, t.sc.state.turn.number), choose);

it('investigates for the first time each turn, and a Clue made in another way is none', () => {
  const t = tableOf([[charm('Test Lamp', 'Whenever you investigate for the first time each turn, investigate an additional time.'), bell('Whenever you investigate')], []],
    { hands: [[sorcery('Test Look', 'Investigate.'), sorcery('Test Look Twice', 'Investigate twice.'), sorcery('Test Make', 'Create a Clue token.')], []] });
  expect(gained(t, 0, () => t.cast(0, 'Test Make'))).toBe(0);
  expect(gained(t, 0, () => t.cast(0, 'Test Look'))).toBe(2);
  expect(countNamed(t, 'Clue')).toBe(3);
  expect(gained(t, 0, () => t.cast(0, 'Test Look Twice'))).toBe(2);
  expect(countNamed(t, 'Clue')).toBe(5);
});

it('forages by an offer and by a cost; a Food given up for something else is none', () => {
  const food = (n: string) => written(n, 'Artifact — Food', '{0}', '');
  const t = tableOf([[bell('Whenever you forage'), beast('Test Squirrel', '{1}, Forage: Test Squirrel gains trample until end of turn. (To forage, exile three cards from your graveyard or sacrifice a Food.)'),
    beast('Test Cook', 'Sacrifice a Food: Draw a card.'), food('Test Pie'), food('Test Jam'), food('Test Ham')], []], { hands: [[sorcery('Test Root', 'You may forage. If you do, draw a card.')], []] });
  expect(gained(t, 0, () => t.activate(0, 'Test Cook', 0, pick('Test Pie')))).toBe(0);
  expect(gained(t, 0, () => t.activate(0, 'Test Squirrel', 1, pick('Test Jam')))).toBe(1);
  expect(gained(t, 0, () => t.cast(0, 'Test Root', both(say(true), pick('Test Ham'))))).toBe(1);
});

it('gives a gift with a spell and with a permanent', () => {
  const t = tableOf([[bell('Whenever you give a gift')], []], { hands: [[sorcery('Test Wish', 'Gift a card\nDraw a card.'), beast('Test Guest', 'Gift a Treasure')], []] });
  expect(gained(t, 0, () => t.cast(0, 'Test Wish', say(true)))).toBe(1);
  expect(gained(t, 0, () => t.cast(0, 'Test Guest', say(true)))).toBe(1);
  expect(countNamed(t, 'Treasure')).toBe(1);
});

it('an echo cost and a cumulative upkeep paid, or not', () => {
  for (const yes of [true, false]) {
    const t = tableOf([[charm('Test Ember', "Cumulative upkeep {0}\nWhenever you pay Test Ember's cumulative upkeep, you gain 1 life for each age counter on Test Ember.")], []],
      { hands: [[beast('Test Flame', "Echo {0}\nWhen Test Flame's echo cost is paid, each opponent may draw up to three cards.")], []] });
    t.cast(0, 'Test Flame');
    turnTo(t, 1);
    const before = [t.life(0), t.hand(1).length];
    turnTo(t, 0, both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 || yes } : undefined), (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined)));
    expect([t.life(0) - before[0]!, t.hand(1).length - before[1]!, now(t, 'Test Flame').zone]).toEqual(yes ? [1, 2, 'battlefield'] : [0, 0, 'graveyard']);
  }
});

it('mentors a creature: that one', () => {
  const t = tableOf([[beast('Test Captain', 'Mentor', '3/3'), ox('Test Recruit', 1, 1), charm('Test Code', 'Whenever a creature you control mentors a creature, put a shield counter on that creature.')], []]);
  fight(t, [['Test Captain', 1], ['Test Recruit', 1]], [], aimAt(['Test Recruit']));
  expect([countersOf(t, 'Test Recruit'), countersOf(t, 'Test Recruit', 'shield'), countersOf(t, 'Test Captain', 'shield')]).toEqual([1, 1, 0]);
});

it('a Beast is championed', () => {
  for (const yes of [true, false]) {
    const t = tableOf([[beast('Test Cub', '')], [artifact('Cog', '{0}')]], { hands: [[beast('Test Clique', 'Champion a Beast\nWhen a Beast is championed with Test Clique, tap all artifacts target player controls.')], []] });
    let asked = '';
    t.cast(0, 'Test Clique', both((p) => { if (p.body.k === 'yesNo') asked = p.body.text; return undefined; }, both(say(yes), aimAt([1]))));
    expect(asked).not.toContain('If you do:');
    expect([now(t, 'Test Cub').zone, t.sc.find('Cog').status.tapped]).toEqual(yes ? ['exile', true] : ['battlefield', false]);
  }
});

it('teamwork: whoever was tapped for it, and the spell cast with it', () => {
  const team = 'Teamwork 2\nDraw a card.';
  const t = tableOf([[beast('Test Hand', 'Whenever Test Hand becomes tapped to pay a teamwork cost, put a +1/+1 counter on Test Hand.'), bell('Whenever you cast a spell using teamwork')], []], { hands: [[sorcery('Test Rally', team), sorcery('Test Alone', team)], []] });
  expect(gained(t, 0, () => t.cast(0, 'Test Alone', say(false)))).toBe(0);
  expect(gained(t, 0, () => t.cast(0, 'Test Rally', both(say(true), pick('Test Hand'))))).toBe(1);
  expect(countersOf(t, 'Test Hand')).toBe(1);
});

it('near misses stay unread', () => {
  for (const text of ["Whenever Test Ember's cumulative upkeep is paid, it gets +1/+0 until end of turn for each {B} or {R} spent this way.", 'Whenever a creature is championed, draw a card.']) expect(readings(beast('Test Ember', text))).not.toEqual(['understood']);
});
