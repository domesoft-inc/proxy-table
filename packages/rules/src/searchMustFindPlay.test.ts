// Searching for a number of cards of no stated quality: they must be found, or as many as there are
// (CR 701.23d). "Up to" that many, any number, and cards with a stated quality are the player's choice (CR 701.23b).
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const pool = (n: number) => ['Test Ant', 'Test Bee', 'Test Cat', 'Test Dog'].slice(0, n).map((name) => creature(name, '{1}', 1, 1));
const tome = (text: string) => readCard('Test Tome', 'Artifact', '{2}', '{0}: ' + text);
/** Activates it, taking what stands at the start of the question; what was asked, and the hand afterwards. */
function searched(text: string, cards = 4): { ask: [number, number | undefined] | undefined; said: string; hand: number; t: PlayTable } {
  const t = playTable({ battlefield: [[placed(tome(text), {})], []], libraries: [pool(cards), pool(4)] });
  let ask: [number, number | undefined] | undefined;
  let said = '';
  t.activate(0, 'Test Tome', 0, (p) => {
    if (p.body.k !== 'chooseObjects') return undefined;
    ask ??= [p.body.min, p.body.max];
    said ||= p.body.text;
    return p.default.k === 'chooseObjects' ? p.default : undefined;
  });
  return { ask, said, hand: t.hand(0).length, t };
}

describe('how many must be found', () => {
  it.each<[string, number, [number, number], number]>([
    ['Search your library for a card, put it into your hand, then shuffle.', 4, [1, 1], 1],
    ['Search your library for three cards, put them into your hand, then shuffle.', 4, [3, 3], 3],
    // As many as there are.
    ['Search your library for three cards, put them into your hand, then shuffle.', 2, [2, 2], 2],
    ['Search your library for up to three cards, put them into your hand, then shuffle.', 4, [0, 3], 0],
    ['Search your library for any number of cards, put them into your hand, then shuffle.', 4, [0, 4], 0],
    ['Search your library for a creature card, reveal it, put it into your hand, then shuffle.', 4, [0, 1], 0],
    ['Search your library for two creature cards, reveal them, put them into your hand, then shuffle.', 4, [0, 2], 0],
  ])('%s (%i in the library)', (text, cards, ask, hand) => {
    const s = searched(text, cards);
    expect([s.ask, s.hand]).toStrictEqual([ask, hand]);
    expect(s.said.includes('up to')).toBe(ask[0] === 0 && !text.includes('any number'));
  });
  it('an answer with too few is refused, and the question stays', () => {
    const t = playTable({ battlefield: [[placed(tome('Search your library for two cards, put them into your hand, then shuffle.'), {})], []], libraries: [pool(4), []] });
    expect(() => t.activate(0, 'Test Tome', 0, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined))).toThrow();
    expect(t.hand(0)).toHaveLength(0);
  });
  it('each player who searches finds theirs', () => {
    const t = playTable({ battlefield: [[placed(tome('Each player searches their library for a card, puts it into their hand, then shuffles.'), {})], []], libraries: [pool(4), pool(4)] });
    const least: number[] = [];
    t.activate(0, 'Test Tome', 0, (p) => { if (p.body.k !== 'chooseObjects') return undefined; least.push(p.body.min); return p.default; });
    expect([least, t.hand(0).length, t.hand(1).length]).toStrictEqual([[1, 1], 1, 1]);
  });
});

it.each([['three cards', false], ['up to three cards', true]])('%s is said so', (what, upTo) => {
  const [a] = written('Test Quest', 'Sorcery', '{3}', `Search your library for ${what}, put them into your hand, then shuffle.`).extra;
  expect(a && explainAbility(a).includes('up to')).toBe(upTo);
});
