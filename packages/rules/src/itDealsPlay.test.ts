// "It deals damage" after a sentence in which ~ dealt some: ~ again, not what was damaged (CR 608.2c).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

const play = (text: string, aim = 'Ox A') => {
  const t = playedWhole({ battlefield: [[readCard('Test Brawler', 'Creature \u{2014} Ogre', '{1}', text, '3/9')], [creature('Ox A', '{1}', 5, 9)]] });
  t.activate(0, 'Test Brawler', 0, aimAt([aim]));
  return [t.sc.find('Test Brawler').damage, t.sc.find('Ox A').damage, t.life(0)];
};

describe('who deals the damage', () => {
  it.each([
    ['{T}: ~ deals 2 damage to target creature. It deals damage equal to its power to itself.', [3, 2, 40]],
    ['{T}: ~ deals 2 damage to target creature, then it deals 1 damage to itself.', [1, 2, 40]],
    ['{T}: ~ deals 2 damage to target creature. It deals damage equal to its power to you.', [0, 2, 37]],
    ['{T}: ~ deals 2 damage to target creature. That creature deals damage equal to its power to itself.', [0, 7, 40]],
    ['{T}: ~ deals damage equal to its power to target creature. That creature deals damage equal to its power to ~.', [5, 3, 40]],
  ])('%s', (text, after) => { expect(play(text.replaceAll('~', 'Test Brawler'))).toStrictEqual(after); });
  it.each([
    ['Sorcery', '~ deals 2 damage to target creature. It deals damage equal to its power to itself.'],
    ['Sorcery', 'Target creature you control deals damage equal to its power to target creature an opponent controls. It deals damage equal to its power to itself.'],
  ])('left to the players where the dealer is not ~ or is a spell: %s %s', (type, text) => {
    expect(written('Test Blow', type, '{R}', text.replaceAll('~', 'Test Blow')).extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});
