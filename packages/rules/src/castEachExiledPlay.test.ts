// A spell of each player's own exiled cards, cast for nothing as the effect resolves, and one from among the cards
// everybody milled (CR 101.4, 400.3, 608.2g, 701.17, 305.9).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playedWhole, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { canSee } from './view.js';
import { getObject } from './state.js';

const being = (name: string) => readCard(name, 'Creature — Bear', '{5}', '', '2/2');
const gain = (name: string, n: number) => readCard(name, 'Sorcery', '{5}', 'You gain ' + n + ' life.');
const libraries = [
  [basic('Forest', 'A Land'), being('A Bear'), being('A Deep')],
  [gain('B Gain', 3), being('B Bear'), being('B Deep')],
  [basic('Forest', 'C Land'), basic('Forest', 'C Land 2'), being('C Deep')],
];
const table = (text: string): PlayTable => playedWhole({ players: 3, pools: [], hands: [[readCard('Test Word', 'Sorcery', '{0}', text)]], libraries });
/** Takes the last card offered, or says yes; seen: what was offered, by name. */
const taking = (seen: unknown[], take = true): Chooser => (p, t) => {
  if (p.body.k === 'yesNo') { seen.push(p.body.text); return { k: 'yesNo', yes: take }; }
  if (p.body.k !== 'chooseObjects') return undefined;
  seen.push(t.names(p.body.from).sort());
  return { k: 'chooseObjects', objs: take ? p.body.from.slice(-1) : [] };
};
const at = (t: PlayTable, name: string): [string, number] => { const o = t.sc.find(name); return [o.zone, chars(t.sc.state, t.sc.lib, o.id).controller ?? o.controller]; };

describe('for each player, a spell that player exiled this way', () => {
  const TEXT = "Exile the top two cards of each player's library. For each player, you may cast a spell that player exiled this way without paying its mana cost.";
  it('one of each player’s own, in turn order, and a land is none', () => {
    const t = table(TEXT);
    const seen: unknown[] = [];
    t.cast(0, 'Test Word', taking(seen));
    // (Nothing is asked about the third player, who exiled only lands.)
    expect(seen).toHaveLength(2);
    expect(String(seen[0])).toContain('A Bear');
    expect(seen[1]).toEqual(['B Bear', 'B Gain']);
    expect(at(t, 'A Bear')).toEqual(['battlefield', 0]);
    const other = ['B Bear', 'B Gain'].map((n) => t.sc.find(n).zone).sort();
    expect([['battlefield', 'exile'], ['exile', 'graveyard']]).toContainEqual(other);
    expect(['A Land', 'C Land', 'C Land 2'].map((n) => t.sc.find(n).zone)).toEqual(['exile', 'exile', 'exile']);
  });
  it('another player’s is yours to control and goes back to their graveyard', () => {
    const t = table(TEXT);
    const life = t.life(0);
    t.cast(0, 'Test Word', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'B Gain') } : undefined));
    expect([t.life(0) - life, t.sc.find('B Gain').zone, t.sc.find('B Gain').owner]).toEqual([3, 'graveyard', 1]);
  });
  it('or none of them: they stay exiled', () => {
    const t = table(TEXT);
    t.cast(0, 'Test Word', taking([], false));
    expect(['A Bear', 'B Bear', 'B Gain'].map((n) => t.sc.find(n).zone)).toEqual(['exile', 'exile', 'exile']);
  });
  it('nobody sees a card that is still in a library', () => {
    const t = table(TEXT);
    t.cast(0, 'Test Word', taking([]));
    for (const n of ['A Deep', 'B Deep', 'C Deep']) for (const seat of [0, 1, 2]) expect(canSee(t.sc.state, getObject(t.sc.state, t.sc.id(n)), seat), n + seat).toBe(false);
  });
  it('"for each opponent", and only a kind of card', () => {
    const t = table("Exile the top two cards of each player's library. For each opponent, you may cast a creature card that player exiled this way without paying its mana cost.");
    const seen: unknown[] = [];
    t.cast(0, 'Test Word', taking(seen));
    expect(seen).toHaveLength(1);
    expect([at(t, 'B Bear'), t.sc.find('A Bear').zone, t.sc.find('B Gain').zone]).toEqual([['battlefield', 0], 'exile', 'exile']);
  });
  it('after a mill the same of the graveyards, as before', () => {
    const t = table('Each player mills two cards. For each player, you may cast a spell that player milled this way without paying its mana cost.');
    const seen: unknown[] = [];
    t.cast(0, 'Test Word', taking(seen));
    expect(seen).toHaveLength(2);
    expect(at(t, 'A Bear')).toEqual(['battlefield', 0]);
  });
  it.each([
    // Nobody exiled anything.
    'Each player mills two cards. For each player, you may cast a spell that player exiled this way without paying its mana cost.',
    "Exile the top two cards of each player's library. For each player, you may cast a spell that player milled this way without paying its mana cost.",
  ])('left to the players: %s', (text) => expect(readings(written('Test Words', 'Sorcery', '{0}', text))).toEqual(['none']));
});
