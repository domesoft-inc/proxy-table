// "Its owner shuffles their graveyard into their library", "each player shuffles ...", "shuffle all creature cards
// from your graveyard into your library" (CR 701.24, 701.24c).
import { describe, expect, it } from 'vitest';
import { both, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const bear = readCard('Test Bear', 'Creature — Bear', '{1}', '', '2/2');
const idea = readCard('Test Idea', 'Sorcery', '{U}', 'Draw a card.');

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature is put into a graveyard from anywhere, its owner shuffles their graveyard into their library.', 'Whenever a ~ card is put into a graveyard from anywhere, its owner shuffles their graveyard into their library.'],
    ['When this creature enters, each opponent shuffles their graveyard into their library.', 'When ~ enters, each opponent shuffles their graveyard into their library.'],
    ['When this creature enters, shuffle all creature cards from your graveyard into your library.', 'When ~ enters, shuffle all creature cards from your graveyard into your library.'],
    ['When this creature dies, choose a creature type. Shuffle all creature cards of that type from your graveyard into your library.', 'When ~ dies, choose a creature type. Shuffle all creature cards of the chosen type from your graveyard into your library.'],
    ['When this creature enters, shuffle all creatures you control into your library.', 'by hand'],
    ["When this creature enters, its owner shuffles their hand into their library.", 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it("shuffles its owner's graveyard, whoever controlled it", () => {
    const giant = readCard('Test Giant', 'Creature — Giant', '{9}', 'When this creature is put into a graveyard from anywhere, its owner shuffles their graveyard into their library.', '9/9');
    const t = playTable({ hands: [[readCard('Test Drop', 'Sorcery', '{B}', 'Destroy all creatures.')], []], battlefield: [[], [giant]], graveyards: [[bear], [idea, bear]], libraries: [[idea], [idea]] });
    t.cast(0, 'Test Drop');
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toEqual([]);
    expect(t.names(t.sc.state.zones.library[1]!).sort()).toEqual(['Test Bear', 'Test Giant', 'Test Idea', 'Test Idea']);
    expect(t.names(t.sc.state.zones.graveyard[0]!)).toEqual(['Test Bear', 'Test Drop']);
  });
  it('each player, and a library is shuffled for an empty graveyard too', () => {
    const all = readCard('Test Nexus', 'Instant', '{U}', 'Each player shuffles their graveyard into their library.');
    const t = playTable({ hands: [[all], []], graveyards: [[bear], [idea]], libraries: [[idea], [bear]] });
    t.cast(0, 'Test Nexus');
    expect(t.sc.state.zones.graveyard.map((z) => t.names(z))).toEqual([['Test Nexus'], []]);
    expect(t.sc.state.zones.library.map((z) => t.names(z).sort())).toEqual([['Test Bear', 'Test Idea'], ['Test Bear', 'Test Idea']]);
    const empty = playTable({ hands: [[all], []], libraries: [[idea, bear], [idea, bear]] });
    const before = JSON.stringify(empty.sc.state.rng);
    empty.cast(0, 'Test Nexus');
    expect(JSON.stringify(empty.sc.state.rng)).not.toBe(before);
  });
  it('only the creature cards, and not the one it exiled itself', () => {
    const warden = readCard('Test Warden', 'Creature — Elf', '{G}', 'When this creature dies, you may exile it. If you do, shuffle all creature cards from your graveyard into your library.', '1/1');
    const t = playTable({ hands: [[readCard('Test Drop', 'Sorcery', '{B}', 'Destroy all creatures.')], []], battlefield: [[warden], []], graveyards: [[bear, idea], []], libraries: [[idea], []] });
    t.cast(0, 'Test Drop', both(say(true)));
    expect(t.names(t.sc.state.zones.graveyard[0]!).sort()).toEqual(['Test Drop', 'Test Idea']);
    expect(t.names(t.sc.state.zones.library[0]!).sort()).toEqual(['Test Bear', 'Test Idea']);
    expect(t.names(t.sc.state.zones.exile)).toEqual(['Test Warden']);
  });
});
