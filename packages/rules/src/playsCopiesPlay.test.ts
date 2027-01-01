// The first card drawn each turn, revealed as it is drawn; copies of cards cast for their mana cost; what a spell costs by what
// happened this turn (CR 121.2, 601.2f, 603.2, 707.12).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, pick, playedWhole, readCard, say } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);
const isle = readCard('Isle', 'Basic Land — Island', '', '');
const spark = readCard('Spark', 'Instant', '{2}', 'You gain 3 life.');
const seer = (text: string) => readCard('Seer', 'Creature — God', '{0}', text, '2/2');
const drink = readCard('Drink', 'Sorcery', '{0}', 'Draw two cards.');

const inZone = (t: PlayTable, zone: 'hand' | 'exile'): number => Object.values(t.sc.state.objects).filter((o) => o.zone === zone && t.names([o.id])[0] === 'Spark').length;

describe('the first card drawn each turn', () => {
  const play = (text: string, top: 'Isle' | 'Spark' | 'Ox', yes = true): PlayTable => {
    const t = playedWhole({ hands: [[drink], []], pools: ['', ''], battlefield: [[seer(text)], []], libraries: [[...(top === 'Isle' ? [isle] : top === 'Spark' ? [spark] : [ox]), isle, isle, isle], []] });
    t.cast(0, 'Drink', both(say(yes), aimAt([1])));
    return t;
  };
  it('a land or not, always shown', () => {
    const text = 'Reveal the first card you draw on each of your turns. Whenever you reveal a land card this way, draw a card. Whenever you reveal a nonland card this way, Seer deals 3 damage to any target.';
    const land = play(text, 'Isle'); const other = play(text, 'Ox');
    expect([land, other].map((t) => [t.sc.state.zones.hand[0]!.length, t.life(1)])).toEqual([[3, 40], [2, 37]]);
    // Hidden again afterwards.
    expect(other.sc.find('Ox').revealedTo).not.toBe('all');
  });
  it('shown if they wish: a copy for {2} less', () => {
    const text = 'You may reveal the first card you draw each turn as you draw it. Whenever you reveal an instant or sorcery card this way, copy that card and you may cast the copy. That copy costs {2} less to cast.';
    const yes = play(text, 'Spark'); const no = play(text, 'Spark', false);
    expect([yes, no].map((t) => [t.life(0), inZone(t, 'hand')])).toEqual([[43, 1], [40, 1]]);
    expect(play(text, 'Ox').life(0)).toBe(40);
  });
});

it('a copy cast for its mana cost', () => {
  const song = readCard('Song', 'Sorcery', '{0}', 'Exile target instant or sorcery card from your graveyard. Copy it. You may cast the copy.');
  const play = (n: number): PlayTable => {
    const t = playedWhole({ hands: [[song], []], pools: ['C'.repeat(n), ''], graveyards: [[spark], []] });
    t.cast(0, 'Song', both(say(true), pick('Spark')));
    return t;
  };
  const t = play(2);
  expect([t.life(0), inZone(t, 'exile')]).toEqual([43, 1]);
  // Not for nothing: {1} does not pay for it.
  expect(() => play(1)).toThrow();
});

it('a spell that costs less by the spells cast this turn', () => {
  const big = readCard('Big', 'Creature — Ox', '{U}{U}', "This spell costs {U} less to cast for each instant and sorcery spell you've cast this turn.", '5/5');
  const nil = (name: string) => readCard(name, 'Instant', '{0}', 'You gain 1 life.');
  const play = (n: number): number => {
    const t = playedWhole({ pools: ['', ''], hands: [[big, nil('Nil'), nil('Null')], []] });
    for (const name of ['Nil', 'Null'].slice(0, n)) t.cast(0, name);
    t.cast(0, 'Big');
    return countNamed(t, 'Big');
  };
  expect(play(2)).toBe(1);
  expect(() => play(1)).toThrow();
});
