// "Target creature deals damage equal to its power to itself. If it has flying, ... instead": the creature asked
// about is the one that deals the damage, and "twice that much" is what it would have dealt (CR 608.2c).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const ogre = creature('Test Ogre', '{R}', 2, 9);
const bird = readCard('Test Bird', 'Creature — Bird', '{W}', 'Flying', '2/9');

describe('a creature that deals damage to itself, more if it flies', () => {
  it.each([
    ['Target creature deals damage equal to its power to itself. If it has flying, it deals 5 damage to itself instead.', 5],
    ['Target creature deals damage to itself equal to its power. If that creature has flying, it deals twice that much damage to itself instead.', 4],
  ])('%s', (text, flying) => {
    const t = playedWhole({ battlefield: [[], [ogre, bird]], hands: [[readCard('Test Jolt', 'Instant', '{R}', text), readCard('Test Jab', 'Instant', '{R}', text)], []] });
    t.cast(0, 'Test Jolt', aimAt(['Test Ogre']));
    t.cast(0, 'Test Jab', aimAt(['Test Bird']));
    expect([t.sc.find('Test Ogre').damage, t.sc.find('Test Bird').damage]).toEqual([2, flying]);
  });
});
