// "Each player mills a card. You may cast a spell from among those cards without paying its mana cost" (CR 608.2g, 701.17).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playedWhole, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const gain = (name: string, n: number) => readCard(name, 'Sorcery', '{5}', 'You gain ' + n + ' life.');
const bear = (name: string) => readCard(name, 'Creature — Bear', '{5}', '', '2/2');
const table = (text: string): PlayTable => playedWhole({
  players: 3, pools: [], hands: [[readCard('Test Word', 'Sorcery', '{0}', text)]], graveyards: [[], [bear('B Old')]],
  libraries: [[basic('Forest', 'A Land'), bear('A Deep')], [bear('B Bear'), bear('B Deep')], [gain('C Gain', 4), bear('C Deep')]],
});
const offered = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [t.names(p.body.from).sort()] : []));

it('one of them, whoever milled it, and nothing that was in a graveyard before', () => {
  const t = table('Each player mills a card. You may cast a spell from among those cards without paying its mana cost.');
  let from: string[] = [];
  t.cast(0, 'Test Word', (p, x) => {
    if (p.body.k !== 'chooseObjects') return undefined;
    from = x.names(p.body.from).sort();
    return { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'B Bear') };
  });
  expect(from).toEqual(['B Bear', 'C Gain']);
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('B Bear')).controller).toBe(0);
  expect([t.sc.find('B Bear').zone, t.sc.find('C Gain').zone, t.sc.find('A Land').zone, t.sc.find('B Old').zone]).toEqual(['battlefield', 'graveyard', 'graveyard', 'graveyard']);
  expect(offered(t)).toHaveLength(1);
});
it('of a kind, and after "then"', () => {
  const t = table('Each player mills a card. Then you may cast an instant or sorcery spell from among those cards without paying its mana cost.');
  const life = t.life(0);
  t.cast(0, 'Test Word', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
  expect([t.life(0) - life, t.sc.find('C Gain').zone, t.sc.find('B Bear').zone]).toEqual([4, 'graveyard', 'graveyard']);
});
it('nothing was milled before it: left to the players', () =>
  expect(readings(written('Test Words', 'Sorcery', '{0}', 'Draw a card. You may cast a spell from among those cards without paying its mana cost.'))).toEqual(['none']));
