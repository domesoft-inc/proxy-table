// "Put one of those cards into your hand, one on top of your library, and one on the bottom" (CR 608.2c-d, 701.20): one card to each place;
// "that token" after cards were milled or discarded is still the token (CR 608.2c).
import { describe, expect, it } from 'vitest';
import type { Answer } from './prompts.js';
import { playedWhole, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';

const conf = (text: string): string[] => written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf);

describe('one card to each place', () => {
  const deal = (to: string) => {
    const t = playedWhole({ hands: [[readCard('Test Word', 'Sorcery', '{0}', 'Look at the top three cards of your library. Put one of those cards into your hand, ' + to)], []], libraries: [['A', 'B', 'C', 'D'].map((n) => sorcery('Page ' + n, '{1}')), []] });
    const order = ['Page C', 'Page A', 'Page B'];
    t.cast(0, 'Test Word', (p): Answer | undefined => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(order.shift() as string)] } : undefined));
    const names = (ids: readonly string[] | undefined) => (ids ?? []).map((id) => ['A', 'B', 'C', 'D'].find((n) => t.sc.id('Page ' + n) === id)).filter((n) => n !== undefined);
    return { library: names(t.sc.state.zones.library[0]), hand: names(t.sc.state.zones.hand[0]), yard: names(t.sc.state.zones.graveyard[0]) };
  };
  // A library is listed from the bottom up.
  it('hand, top and bottom', () => { expect(deal('one on top of your library, and one on the bottom of your library.')).toStrictEqual({ library: ['B', 'D', 'A'], hand: ['C'], yard: [] }); });
  it('hand, graveyard and bottom', () => { expect(deal('one into your graveyard, and one on the bottom of your library.')).toStrictEqual({ library: ['B', 'D'], hand: ['C'], yard: ['A'] }); });
  it('not with one place twice', () => { expect(conf('Look at the top three cards of your library. Put one of those cards into your hand, one on top of your library, and one on top of your library.')).toStrictEqual(['none']); });
});

describe('that token, after something else', () => {
  it.each(['mill a card', 'discard a card', 'scry 1', 'draw a card', 'surveil 1'])('%s', (then) => {
    const t = playedWhole({ hands: [[creature('Ox', '{1}', 2, 2), readCard('Test Word', 'Sorcery', '{0}', 'Create a 1/1 black Insect creature token, then ' + then + '. Put a +1/+1 counter on that token.')], []], libraries: [['A', 'B', 'C'].map((n) => creature('Ox ' + n, '{1}', 2, 2)), []] });
    t.cast(0, 'Test Word');
    expect(t.sc.find('Insect').counters).toStrictEqual({ '+1/+1': 1 });
  });
  it.each(['proliferate', 'sacrifice an artifact'])('%s: unread', (then) => { expect(conf('Create a 1/1 black Insect creature token, then ' + then + '. Put a +1/+1 counter on that token.')).toStrictEqual(['none']); });
});
