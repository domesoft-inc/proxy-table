// "Any number of target players each ..." (CR 601.2c, 608.2c), and halves of what a player has (CR 107.1a).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const cards = (n: number): ReturnType<typeof basic>[] => Array.from({ length: n }, () => basic('Forest'));

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, any number of target players each create a 2/2 black Zombie creature token.', 'When ~ enters, any number of target players each create a 2/2 black Zombie creature token.'],
    ['When this creature enters, any number of target opponents each discard their hands, then draw seven cards.', 'When ~ enters, for each of any number of target opponents, that player discards their hand. Any number of target opponents each draw seven cards.'],
    ['Whenever this creature attacks, defending player mills half their library, rounded up.', 'Whenever ~ attacks, defending player mills X cards, where X is half the number of cards in their library, rounded up.'],
    ['When this creature enters, up to one target player\'s life total becomes half their starting life total, rounded down.', "When ~ enters, up to one target player's life total becomes equal to half your starting life total, rounded down."],
    // No rounding said; an amount of a target among several targets that nobody can tell; two verbs of which one is not read.
    ['Whenever this creature attacks, defending player mills half their library.', 'by hand'],
    ['When this creature enters, any number of target players each mill cards equal to that player\'s speed.', 'by hand'],
    ['When this creature enters, any number of target players each draw a card and phase out.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const sizes = (t: PlayTable, zone: 'library' | 'hand' | 'graveyard'): (number | undefined)[] => [0, 1, 2].map((s) => t.sc.state.zones[zone][s]?.length);
  const spell = (text: string, hands: number[], libs: number[], choose: Chooser, life?: number[]): PlayTable => {
    const it1 = readCard('Test Order', 'Sorcery', '{1}', text);
    const t = playTable({ players: 3, hands: hands.map((n, s) => [...(s === 0 ? [it1] : []), ...cards(n)]), libraries: libs.map(cards), ...(life ? { life } : {}) });
    t.cast(0, 'Test Order', choose);
    return t;
  };
  it('only the targets make tokens, each their own', () => {
    const t = spell('Any number of target players each create a 2/2 black Zombie creature token.', [0, 0, 0], [3, 3, 3], aimAt([0, 2]));
    expect([countNamed(t, 'Zombie'), ...t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.controller)]).toStrictEqual([2, 0, 2]);
  });
  it('each discards their own hand, and the same players draw', () => {
    const t = spell('Any number of target opponents each discard their hands, then draw two cards.', [2, 3, 1], [4, 4, 4], aimAt([1, 2]));
    expect([sizes(t, 'hand'), sizes(t, 'graveyard')]).toStrictEqual([[2, 2, 2], [1, 3, 1]]);
  });
  it('each mills half of their own library', () => {
    const t = spell('Any number of target players each mill half their library, rounded down.', [0, 0, 0], [6, 5, 8], aimAt([1, 2]));
    expect(sizes(t, 'library')).toStrictEqual([6, 3, 4]);
  });
  it('with no target nothing happens', () => {
    const t = spell('Any number of target players each mill half their library, rounded down.', [0, 0, 0], [6, 5, 8], aimAt([]));
    expect(sizes(t, 'library')).toStrictEqual([6, 5, 8]);
  });
  it('each mills as many as lie in their own graveyard', () => {
    const it1 = readCard('Test Order', 'Sorcery', '{1}', 'Any number of target players each mill cards equal to the number of cards in their graveyard.');
    const t = playTable({ players: 3, hands: [[it1]], libraries: [cards(5), cards(5), cards(5)], graveyards: [[], cards(1), cards(3)] });
    t.cast(0, 'Test Order', aimAt([1, 2]));
    expect(sizes(t, 'library')).toStrictEqual([5, 4, 2]);
  });
  it('the defending player loses half of what they have, not of what you have', () => {
    const t = playTable({ players: 3, life: [40, 21, 30], battlefield: [[readCard('Test Raider', 'Creature — Pirate', '{1}', 'Whenever this creature attacks, defending player loses half their life, rounded up.', '0/1')], [], []] });
    fight(t, [['Test Raider', 1]]);
    expect([0, 1, 2].map((s) => t.life(s))).toStrictEqual([40, 10, 30]);
  });
  it('half a starting life total is the same number for whoever is chosen', () => {
    const t = spell("Up to one target player's life total becomes half their starting life total, rounded down.", [0, 0, 0], [1, 1, 1], aimAt([1]), [40, 33, 12]);
    expect([0, 1, 2].map((s) => t.life(s))).toStrictEqual([40, Math.floor(t.sc.state.settings.startingLife / 2), 12]);
  });
});
