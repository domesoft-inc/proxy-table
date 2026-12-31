// "Reveal cards from the top of your library until you reveal ..." with a number of cards, for another
// player, and into exile (CR 701.20, 608.2c); "that many" after an instruction on a whole group.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, playTable, readCard, say } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const spell = (text: string): CardSpec => readCard('Test Order', 'Sorcery', '{R}', text);
const automatic = (text: string): boolean => compileText(text, { isSpell: true }).every((a) => a.conf === 'understood');
const bear = (name: string, type = 'Bear') => readCard(name, 'Creature — ' + type, '{1}{G}', '', '2/2');
const libraryNames = (t: ReturnType<typeof playTable>, seat: number): string[] => t.names(t.sc.state.zones.library[seat] ?? []).sort();

describe('reveal until', () => {
  it('reads one card, several, and another player\'s; not what says two different things', () => {
    for (const text of ['Reveal cards from the top of your library until you reveal two land cards. Put those cards into your hand and the rest on the bottom of your library in a random order.',
      'Exile all creatures you control, then draw that many cards.', 'Target opponent reveals cards from the top of their library until they reveal a creature card. They put that card into their hand and the rest into their graveyard.',
    ]) expect([text, automatic(text)]).toStrictEqual([text, true]);
    for (const text of ['Reveal cards from the top of your library until you reveal two land cards. Put that card into your hand and the rest on the bottom of your library in a random order.',
      'Reveal cards from the top of your library until you reveal two land cards. Put all creature cards revealed this way into your hand and the rest on the bottom of your library in a random order.',
      'Exile target creature, then draw that many cards.', 'Destroy all artifacts, then draw a card, then draw that many cards.']) expect([text, automatic(text)]).toStrictEqual([text, false]);
  });
  it('as many as were exiled, and the rest is shuffled away', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell('Exile all creatures you control, then reveal cards from the top of your library until you reveal that many creature cards. Put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library.')], []],
      battlefield: [[bear('A'), bear('B')], [bear('Theirs')]], libraries: [[bear('New 1'), basic('Forest', 'L1'), bear('New 2'), basic('Forest', 'L2'), bear('New 3')], []] });
    const deckBefore = t.sc.state.zones.library[0]?.length ?? 0;
    t.cast(0, 'Test Order');
    expect(['A', 'B', 'Theirs'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile', 'battlefield']);
    expect(['New 1', 'New 2', 'New 3'].filter((n) => t.sc.find(n).zone === 'battlefield')).toHaveLength(2);
    expect(t.sc.state.zones.library[0]?.length).toBe(deckBefore - 2);
  });
  it('with nothing exiled nothing is revealed', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell('Exile all creatures you control, then reveal cards from the top of your library until you reveal that many creature cards. Put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library.')], []], libraries: [[bear('New 1')], []] });
    t.cast(0, 'Test Order');
    expect([t.sc.find('New 1').zone, t.sc.find('New 1').revealedTo]).toStrictEqual(['library', []]);
  });
  it('X creature cards of the chosen type, X as it was when the revealing began', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell('Choose a creature type. Reveal cards from the top of your library until you reveal X creature cards of the chosen type, where X is the number of creatures you control of that type. Put those cards onto the battlefield, then shuffle the rest of the revealed cards into your library.')], []],
      battlefield: [[bear('A', 'Elf'), bear('B', 'Elf'), bear('C', 'Bear')], []], libraries: [['E1', 'E2', 'E3'].map((n) => bear(n, 'Elf')).concat([bear('Other', 'Bear')]), []] });
    t.cast(0, 'Test Order', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Elf' } : undefined));
    expect([['E1', 'E2', 'E3'].filter((n) => t.sc.find(n).zone === 'battlefield').length, t.sc.find('Other').zone]).toStrictEqual([2, 'library']);
  });
  it('that creature\'s controller reveals and gets the card', () => {
    const t = playTable({ pools: ['R', ''], hands: [[spell("Put target creature on the bottom of its owner's library. That creature's controller reveals cards from the top of their library until they reveal a creature card. The player puts that card onto the battlefield and the rest on the bottom of their library in any order.")], []],
      battlefield: [[], [bear('Old')]], libraries: [[bear('Mine')], [bear('New'), basic('Island', 'I1')]] });
    t.cast(0, 'Test Order', aimAt(['Old']));
    expect([t.sc.find('Old').zone, t.sc.find('New').zone, t.sc.find('New').controller, t.sc.find('Mine').zone]).toStrictEqual(['library', 'battlefield', 1, 'library']);
  });
  it('the card is exiled and may be cast for nothing; not taken, it stays in exile', () => {
    const text = 'Shuffle your library, then reveal cards from the top of it until you reveal a nonland card. Exile that card and put the rest on the bottom of your library in a random order. You may cast the exiled card without paying its mana cost.';
    const play = (yes: boolean) => {
      const t = playTable({ pools: ['R', ''], hands: [[spell(text)], []], libraries: [[bear('Prize'), basic('Forest', 'L1'), basic('Forest', 'L2')], []] });
      t.cast(0, 'Test Order', both((p) => (p.body.k === 'chooseObjects' && p.body.max === 1 && yes ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined), say(yes)));
      return [t.sc.find('Prize').zone, libraryNames(t, 0).join()];
    };
    expect([play(true), play(false)]).toStrictEqual([['battlefield', 'L1,L2'], ['exile', 'L1,L2']]);
  });
  it('an instruction of several sentences hangs on the condition before it', () => {
    const text = 'If you control an artifact, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order.';
    const play = (mine: CardSpec[]) => {
      const t = playTable({ pools: ['R', ''], hands: [[spell(text)], []], battlefield: [mine, []], libraries: [[bear('New')], []] });
      t.cast(0, 'Test Order');
      return countNamed(t, 'New');
    };
    expect([play([readCard('Rock', 'Artifact', '{1}', '')]), play([])]).toStrictEqual([1, 0]);
  });
});
