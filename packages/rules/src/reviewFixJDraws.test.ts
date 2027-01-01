// The order of two effects on all the cards of one draw (CR 616.1): asked for also where what each single card becomes
// takes more than the library has, and the instruction after the draw still knows which cards were drawn.
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const always = readCard('Test Always', 'Enchantment', '{U}', 'If you would draw one or more cards, you draw that many cards plus one instead.');
const twice = readCard('Test Twice', 'Enchantment', '{U}', 'If you would draw a card, draw two cards instead.');
const alms = readCard('Test Alms', 'Creature — Spirit', '{W}', 'If an opponent would draw two or more cards, instead you and that player each draw a card.', '3/4');
const study = readCard('Test Study', 'Sorcery', '{U}', 'Draw two cards.');
const sift = readCard('Test Sift', 'Sorcery', '{U}', 'Draw two cards, then discard one of them.');
const deck = (n: number) => Array.from({ length: n }, (_x, i) => readCard('Card ' + i, 'Artifact', '{9}', ''));
const held = (t: PlayTable): number[] => t.sc.state.players.map((p) => t.hand(p.seat).length);
const first = (words: RegExp, seen: string[][] = []): Chooser => (p) => {
  if (p.body.k !== 'replacement') return undefined;
  seen.push(p.body.options);
  return { k: 'replacement', choice: p.body.options.findIndex((o) => words.test(o)) };
};

describe('the order of two effects on one draw, with a third on each card of it', () => {
  const run = (words: RegExp, cards: number) => {
    const t = playedWhole({ hands: [[study]], battlefield: [[always, twice], [alms]], libraries: [deck(cards), deck(9)] });
    const seen: string[][] = [];
    t.cast(0, 'Test Study', first(words, seen));
    return [held(t), seen.length, t.sc.state.players[0]?.status];
  };
  it('is asked where the library has enough for the draws but not for what each becomes', () => {
    expect(run(/^Test Always/, 3)).toStrictEqual([[2, 1], 1, 'playing']);
    expect(run(/^Test Alms/, 3)).toStrictEqual([[0, 1], 1, 'lost']);
  });
  it('is not asked where the library has enough for all of it', () => {
    expect(run(/^Test Always/, 9)).toStrictEqual([[4, 1], 0, 'playing']);
  });
});

describe('"then discard one of them" after a question about the draw', () => {
  const offered = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [t.names(p.body.from)] : []));
  it('offers the cards drawn after the order was said', () => {
    const t = playedWhole({ hands: [[sift, readCard('Old Card', 'Artifact', '{9}', '')]], battlefield: [[always], [alms]], libraries: [deck(2), deck(9)] });
    const seen: string[][] = [];
    t.cast(0, 'Test Sift', first(/^Test Always/, seen));
    expect([seen.length, held(t), t.names(t.hand(0)), t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([1, [1, 1], ['Old Card'], 2]);
  });
  it('offers every card drawn, and no other, where there are more', () => {
    const t = playedWhole({ hands: [[sift, readCard('Old Card', 'Artifact', '{9}', '')]], battlefield: [[always], [alms]], libraries: [deck(2), deck(9)] });
    let from: string[] = [];
    t.cast(0, 'Test Sift', (p, at) => {
      if (p.body.k === 'chooseObjects') from = at.names(p.body.from);
      return first(/^Test Alms/)(p, at);
    });
    expect([from.sort(), held(t)]).toStrictEqual([['Card 0', 'Card 1'], [2, 1]]);
    expect(offered(t).flat()).not.toContain('Old Card');
  });
  it('offers both where the draw stopped at the first card drawn for another question (CR 702.94a)', () => {
    const wonder = readCard('Test Wonder', 'Sorcery', '{9}', 'You gain 3 life.\nMiracle {W}');
    const t = playedWhole({ hands: [[sift]], libraries: [[readCard('Under', 'Artifact', '{9}', ''), wonder].reverse(), deck(9)] });
    let from: string[] = [];
    t.cast(0, 'Test Sift', (p, at) => {
      if (p.body.k === 'chooseObjects') from = at.names(p.body.from);
      return undefined;
    });
    expect([from.sort(), t.hand(0).length]).toStrictEqual([['Test Wonder', 'Under'], 1]);
  });
});
