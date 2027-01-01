// Who "that player" is inside a loop over creatures, and which amounts of one X are told before anything is done (CR 608.2c, 608.2h).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard, type Chooser } from './testing/play.js';
import { creature } from './testing/scenario.js';

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ogre = creature('Test Ogre', '{2}{R}', 3, 3);
const deck = (who: string) => Array.from({ length: 8 }, (_, i) => creature(who + ' card ' + i, '{1}', 1, 1));

describe('a player chosen before a loop over creatures', () => {
  it.each([0, 1])('is "that player" in all of it: seat %i', (seat) => {
    const vigor = readCard('Test Vigor', 'Sorcery', '{2}', 'Choose a player. For each creature, that player gains life equal to its power.');
    const t = playedWhole({ hands: [[vigor], []], battlefield: [[bear], [ogre]] });
    const chosen: Chooser = (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Vigor', chosen);
    expect([0, 1].map((s) => t.life(s) - (before[s] as number))).toStrictEqual(seat === 0 ? [5, 0] : [0, 5]);
  });
});

describe('"Target player draws X cards and you gain life ..., where X is the number of creatures they control"', () => {
  const play = (gain: string) => {
    const boon = readCard('Test Boon', 'Sorcery', '{2}', `Target player draws X cards and you gain ${gain}, where X is the number of creatures they control.`);
    const t = playedWhole({ hands: [[boon], deck('Held').slice(0, 3)], battlefield: [[], [bear, ogre]], libraries: [deck('My'), deck('Their')] });
    const before = t.life(0);
    t.cast(0, 'Test Boon', aimAt([1]));
    return [t.hand(1).length, t.life(0) - before];
  };
  it('an amount of its own is counted when it is done', () => expect(play("life equal to the number of cards in that player's hand")).toStrictEqual([5, 5]));
  it('X itself is told once', () => expect(play('X life')).toStrictEqual([5, 2]));
});
