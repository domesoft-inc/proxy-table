// More than one vote for a player (CR 701.38d) from card text to the table.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const may = readCard('Test Broker', 'Creature — Human', '{2}{W}', 'While voting, you may vote an additional time. (The votes can be for different choices or for the same choice.)', '2/3');
const must = readCard('Test Envoy', 'Creature — Human', '{2}{W}', 'While voting, you get an additional vote.', '1/4');
const council = readCard('Test Council', 'Sorcery', '{0}', 'Starting with you, each player votes for tide or ember. Draw a card for each tide vote. You gain 1 life for each ember vote.');
const secret = readCard('Test Secret', 'Sorcery', '{0}', 'Each player secretly votes for up to one creature, then those votes are revealed. Destroy each creature with the most votes or tied for most votes.');
const result = (t: PlayTable) => [t.hand(0).length, t.life(0) - 40];

describe('an additional vote (CR 701.38d)', () => {
  it('is cast before the next player votes, may be for another word, and may be left', () => {
    const t = playTable({ battlefield: [[may]], hands: [[council]], libraries: [woods, woods] });
    const answers = ['tide', 'ember', 'ember'];
    t.cast(0, 'Test Council', (p) => (p.title === 'voting' ? { k: 'chooseType', type: answers.shift()! } : undefined));
    expect(t.asked.filter((p) => p.title === 'voting').map((p) => p.seat)).toStrictEqual([0, 0, 1]);
    expect(result(t)).toStrictEqual([1, 2]);
    const less = playTable({ battlefield: [[may]], hands: [[council]], libraries: [woods, woods] });
    const some = ['tide', 'no more votes', 'ember'];
    less.cast(0, 'Test Council', (p) => (p.title === 'voting' ? { k: 'chooseType', type: some.shift()! } : undefined));
    expect(result(less)).toStrictEqual([1, 1]);
  });
  it('each such permanent gives one, and one that must be used cannot be left', () => {
    const t = playTable({ battlefield: [[], [may, must]], hands: [[council]], libraries: [woods, woods] });
    t.cast(0, 'Test Council', (p) => (p.title === 'voting' ? { k: 'chooseType', type: 'ember' } : undefined));
    const asked = t.asked.filter((p) => p.title === 'voting');
    expect(asked.map((p) => [p.seat, p.body.k === 'chooseType' ? p.body.options.length : 0])).toStrictEqual([[0, 2], [1, 2], [1, 2], [1, 3]]);
    expect(result(t)).toStrictEqual([0, 4]);
  });
  it('a secret vote says nothing before the last vote is in', () => {
    const t = playTable({ battlefield: [[may, creature('Test Ox', '{G}', 2, 2)], [creature('Test Yak', '{G}', 2, 2)]], hands: [[secret]], libraries: [woods, woods] });
    const said: number[] = [];
    const events = t.cast(0, 'Test Secret', (p, x) => {
      if (p.title !== 'voting' || p.body.k !== 'chooseObjects') return undefined;
      said.push(JSON.stringify(viewFor(x.sc.state, x.sc.lib, 1)).split('votes for Test').length - 1);
      return { k: 'chooseObjects', objs: [t.sc.id(p.seat === 0 ? 'Test Yak' : 'Test Ox')] };
    });
    expect(events.filter(({ e }) => e.k === 'choice')).toHaveLength(3);
    expect(said).toStrictEqual([0, 0, 0]);
    expect([t.sc.find('Test Yak').zone, t.sc.find('Test Ox').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('the computer player uses it', () => {
    const t = playTable({ battlefield: [[may]], hands: [[council]], libraries: [woods, woods] });
    t.cast(0, 'Test Council', (p) => {
      if (p.title !== 'voting') return undefined;
      const move = decide(viewFor(t.sc.state, t.sc.lib, p.seat), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect(t.hand(0).length + t.life(0) - 40).toBe(3);
  });
  it('is no more than it says', () => {
    expect(readings(written('Test Tyrant', 'Creature — Human', '{2}', 'While voting, your opponents get an additional vote.', { pt: '1/1' }))).not.toStrictEqual(['understood']);
  });
});
