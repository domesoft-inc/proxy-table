// What is done with the cards just drawn, cards put back from the graveyard, the rest exiled, and a process that goes on while somebody does it.
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard, type Chooser } from './testing/play.js';

const spell = (text: string) => readCard('Test Word', 'Sorcery', '{0}', text);
const body = (name: string) => readCard(name, 'Creature — Bear', '{0}', '', '2/2');
const [cub, mole, elk, ox] = ['Cub', 'Mole', 'Elk', 'Ox'].map(body) as [ReturnType<typeof body>, ReturnType<typeof body>, ReturnType<typeof body>, ReturnType<typeof body>];

describe('cards just drawn', () => {
  it('only one of them may be discarded (CR 608.2c)', () => {
    const t = playedWhole({ hands: [[spell('Draw two cards, then discard one of them.'), ox], []], libraries: [[cub, mole], []] });
    let offered: string[] = [];
    t.cast(0, 'Test Word', (p) => { if (p.body.k === 'chooseObjects') offered = t.names(p.body.from); return undefined; });
    expect([offered.sort(), t.hand(0).length, t.names(t.hand(0)).includes('Ox')]).toStrictEqual([['Cub', 'Mole'], 2, true]);
  });
  it('one that is no land is discarded', () => {
    const wood = readCard('Wood', 'Basic Land — Forest', '', '');
    const kept = (top: typeof cub) => { const t = playedWhole({ hands: [[spell('Draw a card and reveal it. If it isn\'t a land card, discard it.')], []], libraries: [[top], []] }); t.cast(0, 'Test Word'); return t.names(t.hand(0)); };
    expect([kept(wood), kept(cub)]).toStrictEqual([['Wood'], []]);
  });
});

it('one into the hand and the rest exiled', () => {
  const t = playedWhole({ hands: [[spell('Look at the top three cards of your library, put one of them into your hand, and exile the rest.')], []], libraries: [[cub, mole, elk, ox], []] });
  t.cast(0, 'Test Word');
  expect([t.hand(0).length, t.sc.state.zones.exile.length, t.sc.state.zones.library[0]?.length]).toStrictEqual([1, 2, 1]);
});
it('two of the graveyard go back into the library', () => {
  const t = playedWhole({ hands: [[spell('You shuffle up to two cards from your graveyard into your library.')], []], graveyards: [[cub, mole, elk], []] });
  t.cast(0, 'Test Word', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 2) } : undefined));
  expect([t.sc.state.zones.graveyard[0]?.length, t.sc.state.zones.library[0]?.length]).toStrictEqual([2, 2]);
});
it('goes round until nobody puts one', () => {
  const t = playedWhole({ hands: [[spell('Starting with you, each player may put a permanent card from their hand onto the battlefield. Repeat this process until no one puts a card onto the battlefield.'), cub, mole, ox], [elk]] });
  const all: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);
  t.cast(0, 'Test Word', all);
  expect(t.names(t.sc.state.zones.battlefield).sort()).toStrictEqual(['Cub', 'Elk', 'Mole', 'Ox']);
});
it('its controller may put one in its place', () => {
  const t = playedWhole({ hands: [[spell('Destroy target creature. Its controller may put a creature card from their hand onto the battlefield.')], [elk]], battlefield: [[], [cub]] });
  t.cast(0, 'Test Word', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
  expect([t.names(t.sc.state.zones.battlefield), t.sc.find('Elk').controller]).toStrictEqual([['Elk'], 1]);
});
