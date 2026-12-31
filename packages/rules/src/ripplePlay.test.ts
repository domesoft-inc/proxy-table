// Ripple (CR 702.60) from card text to the table.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const wave = readCard('Test Wave', 'Instant', '{0}', 'Ripple 4 (When you cast this spell, you may reveal the top four cards of your library. You may cast spells with the same name as this spell from among those cards without paying their mana costs. Put the rest on the bottom of your library.)\nYou gain 1 life.');
const song = readCard('Test Song', 'Instant', '{0}', 'You gain 5 life.');
const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined);

/** Casts the one card of the hand: others of its name are in the library. */
function castIt(t: PlayTable, choose: Chooser): GameEvent[] {
  const cast = viewFor(t.sc.state, t.sc.lib, 0).myActions.map((a) => a.action).find((a) => a.t === 'cast')!;
  const events = t.d.act(0, cast).events;
  return [...events, ...t.settle(choose)];
}

describe('ripple (CR 702.60)', () => {
  it('casts the cards of the same name among the top four, which ripple too, and puts the rest on the bottom', () => {
    const t = playTable({ hands: [[wave]], libraries: [[song, wave, basic('Forest', 'Test Wood'), basic('Forest', 'Test Tree'), wave, ...woods], woods] });
    castIt(t, yes);
    expect(t.life(0)).toBe(43);
    const deck = t.sc.state.zones.library[0]!;
    expect(deck).toHaveLength(12);
    // The last element is the top: two cards were never reached by the three ripples.
    expect(deck.indexOf(t.sc.id('Test Song'))).toBeLessThan(10);
  });
  it('may be left, and nothing is shown then', () => {
    const t = playTable({ hands: [[wave]], libraries: [[wave, ...woods], woods] });
    const events = castIt(t, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect([t.life(0), events.some(({ e }) => e.k === 'reveal')]).toStrictEqual([41, false]);
  });
  it('any number of cards are cast from among revealed ones that stay on the library', () => {
    const find = readCard('Test Find', 'Sorcery', '{0}', 'Reveal the top four cards of your library. You may cast any number of instant spells from among them without paying their mana costs. Put the rest on the bottom of your library in any order.');
    const t = playTable({ hands: [[find]], libraries: [[song, readCard('Test Hymn', 'Instant', '{3}', 'You gain 2 life.'), ...woods], woods] });
    castIt(t, yes);
    expect([t.life(0), t.sc.state.zones.library[0]!.length]).toStrictEqual([47, 9]);
  });
  it('is given to other spells, for their own name', () => {
    const stone = readCard('Test Stone', 'Artifact', '{5}', 'Spells you cast have ripple 4.');
    const t = playTable({ hands: [[song]], battlefield: [[stone]], libraries: [[song, wave, ...woods], woods] });
    castIt(t, yes);
    expect(t.life(0)).toBe(50);
  });
});
