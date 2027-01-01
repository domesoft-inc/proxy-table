// "Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put
// the card into your hand, you may put it into your graveyard" (CR 608.2c): read and played.
import { describe, expect, it } from 'vitest';
import { both, playedWhole, readCard, written, type Chooser } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const HAND = "Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard.";
const FIELD = "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, put it on the bottom of your library.";
// (The last card of a library is its top.)
/** Answers the yes/no questions in this order; a question more than that fails the test. */
const answers = (...yes: boolean[]): Chooser => (p) => { if (p.body.k !== 'yesNo') return undefined; const a = yes.shift(); if (a === undefined) throw new Error('asked once too often'); return { k: 'yesNo', yes: a }; };
const play = (text: string, top: 'land' | 'creature' | 'none', yes: boolean[]) => {
  const card = top === 'land' ? basic('Island') : creature('Test Ox', '{1}', 2, 2);
  const t = playedWhole({ hands: [[readCard('Test Peek', 'Sorcery', '{0}', text)], []], libraries: [top === 'none' ? [] : [card, basic('Forest'), basic('Forest')], [basic('Forest')]] });
  t.cast(0, 'Test Peek', both(answers(...yes)));
  if (top === 'none') return '';
  const o = t.sc.find(top === 'land' ? 'Island' : 'Test Ox');
  return o.zone === 'library' ? 'library ' + t.sc.state.zones.library[0]?.indexOf(o.id) : o.zone;
};

describe('the top card, taken if it fits and else put away', () => {
  it.each([
    [HAND, 'land', [true], 'hand'],
    [HAND, 'land', [false, true], 'graveyard'],
    [HAND, 'land', [false, false], 'library 2'],
    [HAND, 'creature', [true], 'graveyard'],
    [HAND, 'creature', [false], 'library 2'],
    [FIELD, 'land', [true], 'battlefield'],
    [FIELD, 'land', [false], 'library 0'],
    [FIELD, 'creature', [], 'library 0'],
  ] as const)('%s (%s, %j): %s', (text, top, yes, to) => { expect(play(text, top, [...yes])).toBe(to); });
  it('an empty library', () => { expect(play(HAND, 'none', [true, true])).toBe(''); });
});

it.each([
  ["Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card onto the battlefield, you may put it into your graveyard."],
  ["Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into an opponent's graveyard."],
])('left to the players: %s', (text) => { expect(written('Test Peek', 'Sorcery', '{1}', text).extra.map((a) => a.conf)).toStrictEqual(['none']); });
