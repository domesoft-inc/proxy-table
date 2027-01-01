// "Any opponent may have you put that card into your graveyard. If a player does, ~ deals damage to that player ...
// Otherwise, ...": one card can be put there only once, so the opponents are asked in turn order and the first who
// accepts ends it (CR 101.4, 608.2d).
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { playTable, read, readings, written } from './testing/play.js';

const land = written('Forest', 'Basic Land — Forest', '', '');
const ox = written('Ox', 'Creature — Ox', '{2}{G}', '', { pt: '3/3' });
const OFFER = 'Reveal the top card of your library. Any opponent may have you put that card into your graveyard. ';
const dared = read(written('Test Dare', 'Sorcery', '{0}', OFFER + "If a player does, Test Dare deals damage to that player equal to that card's mana value. Otherwise, put that card into your hand."));
const spared = read(written('Test Dare', 'Sorcery', '{0}', OFFER + 'If no one does, put that card into your hand.'));

function play(card: typeof dared, yes: number[]): { asked: number[]; life: number[]; hand: string[]; grave: string[] } {
  const t = playTable({ players: 4, hands: [[card], [], [], []], libraries: [[ox, ox, ox], [land], [land], [land]] });
  const asked: number[] = [];
  t.cast(0, 'Test Dare', (p) => {
    if (p.body.k !== 'yesNo') return undefined;
    asked.push(p.seat);
    return { k: 'yesNo', yes: yes.includes(p.seat) };
  });
  return { asked, life: [0, 1, 2, 3].map((s) => t.life(s)), hand: t.names(t.hand(0)), grave: t.names(t.sc.state.zones.graveyard[0] ?? []).filter((n) => n !== 'Test Dare') };
}

describe('an offer that can be accepted once', () => {
  it('ends with the first who accepts, who takes the damage', () => {
    expect(play(dared, [2, 3])).toEqual({ asked: [1, 2], life: [40, 40, 37, 40], hand: [], grave: ['Ox'] });
  });
  it('does what is said otherwise when nobody accepts', () => {
    expect(play(dared, [])).toEqual({ asked: [1, 2, 3], life: [40, 40, 40, 40], hand: ['Ox'], grave: [] });
  });
  it('"if no one does"', () => {
    expect(play(spared, [1, 2])).toMatchObject({ asked: [1], hand: [], grave: ['Ox'] });
    expect(play(spared, [])).toMatchObject({ asked: [1, 2, 3], hand: ['Ox'], grave: [] });
  });
  it('is explained as one offer to all of them', () => {
    expect(spared.extra.map((x) => explainAbility(x)).join(' ')).toMatch(/Any opponent may have this happen: .*If nobody does, /);
  });
  it('is not read of what every player could be given: that player of several stays by hand', () => {
    expect(readings(written('Test Dare', 'Sorcery', '{0}', 'Each opponent may have you draw a card. If a player does, that player loses 1 life.'))).toStrictEqual(['none']);
  });
});
