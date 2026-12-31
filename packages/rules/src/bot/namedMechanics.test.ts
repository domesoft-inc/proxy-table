// The computer player and the questions of named mechanics: his opening hand, plotting, levelling up, madness,
// entwine and emerge. Every answer is given to the engine, which refuses a wrong one.
import { describe, expect, it } from 'vitest';
import { apply, waitingOn } from '../engine.js';
import type { Action } from '../actions.js';
import { chars } from '../characteristics.js';
import type { GameState } from '../state.js';
import type { CardLibrary } from '../library.js';
import { readCard } from '../testing/play.js';
import type { CardSpec } from '../testing/scenario.js';
import { basic, commander, creature, scenario } from '../testing/scenario.js';
import { newTable } from '../testing/table.js';
import { viewFor } from '../view.js';
import { decide, newMemory } from './index.js';

const woods = (n: number, tag: string): CardSpec[] => Array.from({ length: n }, (_, i) => basic('Forest', 'Wood ' + tag + i));

/** Both seats are computer players until done says so; what seat 0 did, in order. */
function play(start: { state: GameState; lib: CardLibrary }, cards: readonly CardSpec[], done: (s: GameState) => boolean, max = 200): { state: GameState; did: Action[]; named: (zone: 'battlefield' | 'exile' | 'graveyard') => string[] } {
  const own = (name: string) => { const c = cards.find((x) => x.card.name === name)?.card; return c ? { manaCost: c.manaCost ?? '', typeLine: c.typeLine ?? '', text: c.text ?? '' } : undefined; };
  let state = start.state;
  const memories = [0, 1].map(() => newMemory());
  const did: Action[] = [];
  let n = 0;
  for (; n < max && !done(state); n++) {
    const seat = waitingOn(state)[0]!.seat;
    const move = decide(viewFor(state, start.lib, seat), memories[seat]!, { level: 'steady', own, dice: () => 0.99 }) ?? { t: 'pass' as const };
    const r = apply(state, start.lib, seat, move, state.v);
    if (!r.ok) throw new Error('seat ' + seat + ' ' + JSON.stringify(move) + ' refused: ' + r.reason);
    if (seat === 0) did.push(move);
    state = r.state;
  }
  expect(n).toBeLessThan(max);
  const ids = (zone: 'battlefield' | 'exile' | 'graveyard') => (zone === 'graveyard' ? state.zones.graveyard.flat() : state.zones[zone]);
  return { state, did, named: (zone) => ids(zone).map((id) => chars(state, start.lib, id).name) };
}
const turnOver = (s: GameState): boolean => s.turn.active !== 0;

describe('the computer player', () => {
  it('begins the game with what his opening hand lets him begin with', () => {
    const line = readCard('Test Leyline', 'Enchantment', '{2}{U}{U}', 'If this card is in your opening hand, you may begin the game with it on the battlefield.');
    const decks = [[commander('Lead A', '{1}', 1, 1), line, ...woods(3, 'A'), ...woods(3, 'C')], [commander('Lead B', '{1}', 1, 1), ...woods(7, 'B')]];
    const r = play(newTable(decks, 3, { startingPlayer: 0 }), decks.flat(), (s) => s.stage === 'playing');
    expect(r.named('battlefield')).toStrictEqual(['Test Leyline']);
  });
  it('plots a card he cannot cast this turn', () => {
    const card = readCard('Test Rustler', 'Creature — Rogue', '{4}{G}', 'Plot {1}{G}', '4/4');
    const sc = scenario({ hands: [[card]], battlefield: [woods(2, 'A')], libraries: [woods(3, 'L'), woods(3, 'M')] });
    expect(play(sc, [card, ...woods(2, 'A')], turnOver).named('exile')).toStrictEqual(['Test Rustler']);
  });
  it('casts a prototype card small when he cannot pay for the whole of it', () => {
    const card = readCard('Test Golem', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G} — 2/2', '6/6');
    const sc = scenario({ hands: [[card]], battlefield: [woods(2, 'A')], libraries: [woods(3, 'L'), woods(3, 'M')] });
    expect(play(sc, [card, ...woods(2, 'A')], turnOver).named('battlefield')).toContain('Test Golem');
  });
  it('levels up as far as the text goes and no further', () => {
    const card = readCard('Test Squire', 'Creature — Knight', '{W}', 'Level up {1}\nLEVEL 1\n2/2\nLEVEL 2+\n5/5'.replace('LEVEL 1\n', 'LEVEL 1-1\n'), '1/1');
    const sc = scenario({ battlefield: [[card, ...woods(5, 'A')]], libraries: [woods(3, 'L'), woods(3, 'M')] });
    const r = play(sc, [card, ...woods(5, 'A')], turnOver);
    expect(r.state.objects[sc.id('Test Squire')]?.counters.level).toBe(2);
  });
  it('splices what his lands pay for besides the spell (CR 702.47)', () => {
    const card = readCard('Test Weaving', 'Sorcery', '{G}', 'Draw a card.');
    const more = readCard('Test Thread', 'Instant', '{8}', 'You gain 4 life.\nSplice onto instant or sorcery {1}{G}');
    const after = (lands: number) => {
      const sc = scenario({ hands: [[card, more]], battlefield: [woods(lands, 'A')], libraries: [woods(9, 'L'), woods(9, 'M')] });
      const r = play(sc, [card, more, ...woods(lands, 'A')], (s) => s.zones.graveyard[0]!.length > 0 || turnOver(s));
      return [r.state.players[0]!.life, r.state.zones.graveyard[0]!.length];
    };
    expect([after(3), after(2)]).toStrictEqual([[44, 1], [40, 1]]);
  });
  it('pays entwine when his lands reach for both modes, and takes one mode when they do not', () => {
    const card = readCard('Test Weaving', 'Sorcery', '{G}', 'Choose one —\n• You gain 3 life.\n• Draw a card.\nEntwine {2}');
    const after = (lands: number) => {
      const sc = scenario({ hands: [[card]], battlefield: [woods(lands, 'A')], libraries: [woods(9, 'L'), woods(9, 'M')] });
      const r = play(sc, [card, ...woods(lands, 'A')], (s) => s.zones.graveyard[0]!.length > 0 || turnOver(s));
      return [r.state.players[0]!.life, r.state.zones.library[0]!.length];
    };
    expect(after(3)).toStrictEqual([43, 8]);
    const [life, cards] = after(2);
    expect((life === 43) !== (cards === 8)).toBe(true);
  });
  it('answers madness, entwine and emerge so that the game goes on', () => {
    const cards = [
      readCard('Test Raving Imp', 'Creature — Imp', '{5}{G}', 'Madness {G}', '3/3'),
      readCard('Test Rummage', 'Sorcery', '{G}', 'Discard a card. You draw two cards.'),
      readCard('Test Weaving', 'Sorcery', '{G}', 'Choose one —\n• You gain 3 life.\n• Draw a card.\nEntwine {2}'),
      readCard('Test Deep One', 'Creature — Eldrazi', '{9}', 'Emerge {3}{G}', '5/6'),
    ];
    const lands = woods(6, 'A');
    const ox = creature('Test Ox', '{2}{G}', 1, 1);
    for (const hand of [cards.slice(0, 2), [cards[2]!], [cards[3]!]]) {
      const sc = scenario({ hands: [hand], battlefield: [[ox, ...lands]], libraries: [woods(9, 'L'), woods(9, 'M')] });
      const r = play(sc, [...cards, ...lands, ox], turnOver);
      expect(r.did.some((a) => a.t === 'cast')).toBe(true);
    }
  });
});
