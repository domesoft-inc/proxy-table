// "You may <do something>. If you do, ..." and "... When you do, ...": what follows happens only when the thing was really done
// (CR 608.2c, 608.2d, 118.12, 603.12), for every kind of thing a card offers to do.
import { describe, expect, it } from 'vitest';
import { basic } from './testing/scenario.js';
import type { ScenarioOptions } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard } from './testing/play.js';

const bear = (name = 'Test Bear'): ReturnType<typeof readCard> => readCard(name, 'Creature \u{2014} Bear', '{1}{G}', '', '2/2');
const rock = (name = 'Test Rock'): ReturnType<typeof readCard> => readCard(name, 'Artifact', '{2}', '');

type Board = Pick<ScenarioOptions, 'battlefield' | 'graveyards' | 'libraries'> & { hand?: ReturnType<typeof readCard>[] };
/** A sorcery "You may X. If you do, you gain 3 life." (and with "When you do"), cast on this board; the life gained. */
function gained(x: string, link: 'If' | 'When', yes: boolean, board: () => Board): number {
  const spell = readCard('Test Offer', 'Sorcery', '{W}', 'You may ' + x + '. ' + link + ' you do, you gain 3 life.');
  const { hand, ...rest } = board();
  const t: PlayTable = playedWhole({ hands: [[spell, ...(hand ?? [])]], libraries: [[basic('Forest', 'L1'), basic('Forest', 'L2')]], ...rest });
  const before = t.life(0);
  t.cast(0, 'Test Offer', (p) => {
    if (p.body.k === 'yesNo') return { k: 'yesNo', yes };
    if (p.body.k === 'chooseObjects') return { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) };
    if (p.body.k === 'targets') return { k: 'targets', chosen: p.body.legal.map((l) => l.slice(0, 1)) };
    return undefined;
  });
  return t.life(0) - before;
}

/** What is offered; a board on which it can be done; boards on which it can't. */
const OFFERS: [string, () => Board, (() => Board)[]][] = [
  ['discard a card', () => ({ hand: [rock()] }), [() => ({})]],
  ['discard a land card', () => ({ hand: [basic('Forest', 'F')] }), [() => ({}), () => ({ hand: [rock()] })]],
  ['discard two land cards', () => ({ hand: [basic('Forest', 'F1'), basic('Forest', 'F2')] }), [() => ({ hand: [basic('Forest', 'F1')] }), () => ({ hand: [basic('Forest', 'F1'), rock()] })]],
  ['exile two creature cards from your hand', () => ({ hand: [bear('A'), bear('B')] }), [() => ({ hand: [bear()] }), () => ({ hand: [bear(), rock()] })]],
  ['discard two cards', () => ({ hand: [rock('A'), rock('B')] }), [() => ({}), () => ({ hand: [rock()] })]],
  ['sacrifice a creature', () => ({ battlefield: [[bear()]] }), [() => ({}), () => ({ battlefield: [[rock()], [bear()]] })]],
  ['sacrifice two creatures', () => ({ battlefield: [[bear('A'), bear('B')]] }), [() => ({ battlefield: [[bear()]] })]],
  ['tap an untapped artifact you control', () => ({ battlefield: [[rock()]] }), [() => ({}), () => ({ battlefield: [[], [rock()]] })]],
  ['tap two untapped creatures you control', () => ({ battlefield: [[bear('A'), bear('B')]] }), [() => ({ battlefield: [[bear()]] })]],
  ['exile a creature card from your graveyard', () => ({ graveyards: [[bear()]] }), [() => ({}), () => ({ graveyards: [[rock()]] })]],
  ['exile two creature cards from your graveyard', () => ({ graveyards: [[bear('A'), bear('B')]] }), [() => ({}), () => ({ graveyards: [[bear()]] })]],
  ['exile a card from your hand', () => ({ hand: [rock()] }), [() => ({})]],
  ['exile a creature card from your hand', () => ({ hand: [bear()] }), [() => ({ hand: [rock()] })]],
  ['put a card from your hand on the bottom of your library', () => ({ hand: [rock()] }), [() => ({})]],
  ['put a creature card from your hand on the bottom of your library', () => ({ hand: [bear()] }), [() => ({ hand: [rock()] })]],
  ['put a creature card from your hand onto the battlefield', () => ({ hand: [bear()] }), [() => ({}), () => ({ hand: [rock()] })]],
  ['reveal a creature card from your hand', () => ({ hand: [bear()] }), [() => ({}), () => ({ hand: [rock()] })]],
  ['return an artifact you control to its owner\u{2019}s hand'.replace('\u{2019}', "'"), () => ({ battlefield: [[rock()]] }), [() => ({}), () => ({ battlefield: [[bear()]] })]],
  ['exile a creature you control', () => ({ battlefield: [[bear()]] }), [() => ({}), () => ({ battlefield: [[rock()]] })]],
  ['mill two cards', () => ({}), [() => ({ libraries: [[]] }), () => ({ libraries: [[basic('Forest', 'L1')]] })]],
  ['put a -1/-1 counter on a creature you control', () => ({ battlefield: [[bear()]] }), [() => ({}), () => ({ battlefield: [[rock()]] })]],
  ['reveal the top card of your library', () => ({}), [() => ({ libraries: [[]] })]],
  ['forage', () => ({ graveyards: [[rock('A'), rock('B'), rock('C')]] }), [() => ({}), () => ({ graveyards: [[rock('A'), rock('B')]] })]],
  ['blight 2', () => ({ battlefield: [[bear()]] }), [() => ({}), () => ({ battlefield: [[rock()]] })]],
  ['behold a Bear', () => ({ hand: [bear()] }), [() => ({}), () => ({ hand: [rock()] })]],
  ['pay {2}{W}', () => ({}), []],
  ['pay 2 life', () => ({}), []],
];

const ban = (text: string): ReturnType<typeof readCard> => readCard('Test Ban', 'Enchantment', '{1}', text);
describe('a rule in force and the top of the library', () => {
  it('a draw that is forbidden is not offered; one out of an empty library is (CR 121.3)', () => {
    expect(gained('draw a card', 'If', true, () => ({}))).toBe(3);
    expect(gained('draw a card', 'If', true, () => ({ libraries: [[]] }))).toBe(3);
    expect(gained('draw a card', 'If', true, () => ({ battlefield: [[ban("Players can't draw cards.")]] }))).toBe(0);
  });
  it('told to mill more than there is, a player mills what there is (CR 701.17b)', () => {
    const t = playedWhole({ hands: [[readCard('Test Mill', 'Creature \u{2014} Crab', '{U}', 'When ~ enters, mill four cards. When you do, return target creature card from your graveyard to your hand.', '1/1')]], libraries: [[bear()]] });
    t.cast(0, 'Test Mill');
    expect(t.sc.find('Test Bear').zone).toBe('hand');
  });
});

describe('"you may X. If you do, Y"', () => {
  for (const [x, can, cannot] of OFFERS) for (const link of ['If', 'When'] as const) {
    it(x + ': ' + link + ' you do', () => {
      expect([gained(x, link, true, can), gained(x, link, false, can), ...cannot.map((b) => gained(x, link, true, b))]).toEqual([x === 'pay 2 life' ? 1 : 3, 0, ...cannot.map(() => 0)]);
    });
  }
});
