// Cards exiled from the top of a library until they have enough mana value together, one player after the other
// (CR 101.4, 202.3, 406.3), and what may be cast from among them (CR 601.2a, 608.2g).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const costs = (n: number, name: string) => readCard('Test ' + name, 'Sorcery', '{' + n + '}', 'You gain ' + n + ' life.');
// The first of a library is its top card.
const table = (text: string, mine = [costs(2, 'Top'), basic('Plains'), costs(3, 'Low'), costs(9, 'Deep')], theirs = [costs(1, 'Over'), costs(4, 'Under'), costs(9, 'Far')]): PlayTable =>
  playedWhole({ hands: [[readCard('Test Laugh', 'Sorcery', '{0}', text)], []], libraries: [mine, theirs] });
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile).slice().sort();

describe('until the total is there', () => {
  it('lands count for nothing, and the card that reaches it goes too', () => {
    const t = table('Exile cards from the top of your library until you exile cards with total mana value 4 or greater. You may cast any number of spells from among them without paying their mana costs.');
    const offered: string[][] = [];
    t.cast(0, 'Test Laugh', (p, tt) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      offered.push(tt.names(p.body.from).slice().sort());
      return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) };
    });
    expect(offered[0]).toEqual(['Test Low', 'Test Top']);
    expect([t.life(0), exiled(t), t.sc.state.zones.library[0]!.length]).toEqual([45, ['Plains'], 1]);
  });
  it('each opponent their own, and never you', () => {
    const t = table('Each opponent exiles cards from the top of their library until that player has exiled cards with total mana value 5 or greater.');
    t.cast(0, 'Test Laugh');
    expect([exiled(t), t.sc.state.zones.library[0]!.length]).toEqual([['Test Over', 'Test Under'], 4]);
  });
  it('a library with less than that is exiled whole', () => {
    const t = table('Each opponent exiles cards from the top of their library until that player has exiled cards with total mana value 20 or greater.');
    t.cast(0, 'Test Laugh');
    expect(exiled(t)).toEqual(['Test Far', 'Test Over', 'Test Under']);
  });
  it('and for this turn you may cast those cards for nothing, but play no land', () => {
    const t = table('Each opponent exiles cards from the top of their library until they have exiled cards with total mana value 5 or greater this way. Until end of turn, you may cast cards exiled this way without paying their mana costs.',
      undefined, [costs(1, 'Over'), basic('Plains'), costs(4, 'Under'), costs(9, 'Far')]);
    t.cast(0, 'Test Laugh');
    const may = () => legalActions(t.sc.state, t.sc.lib, 0).flatMap((h) => (h.obj !== null ? t.names([h.obj]) : [])).sort();
    expect(may()).toEqual(['Test Over', 'Test Under']);
    t.cast(0, 'Test Under');
    expect([t.life(0), may()]).toEqual([44, ['Test Over']]);
  });
});
