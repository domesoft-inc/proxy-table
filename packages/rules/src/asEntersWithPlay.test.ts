// What is done as a permanent enters with what it enters with for it; cumulative upkeep done for an opponent; decks with cards of other colors
// (CR 614.1c, 614.12, 702.24a, 903.5c).
import { describe, expect, it } from 'vitest';
import { checkDeck } from './commander.js';
import type { AbilityIR } from './ir.js';
import { defKey } from './library.js';
import { both, countNamed, countersOf, pick, playedWhole, readCard, say } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { artifact, basic, commander, creature, land, libraryOf } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);
const elk = creature('Elk', '{0}', 2, 2);
const beast = (text: string, kind = 'Sphinx') => readCard('Test Beast', 'Creature — ' + kind, '{0}', text, '4/4');

describe('as it enters', () => {
  it('a permanent returned for a counter, or not', () => {
    const play = (yes: boolean): PlayTable => {
      const t = playedWhole({ hands: [[beast('As Test Beast enters, you may return a nonland permanent you control to its owner\'s hand. If you do, Test Beast enters with a +1/+1 counter on it.')], []], battlefield: [[ox], []] });
      t.cast(0, 'Test Beast', both(say(yes), pick('Ox')));
      return t;
    };
    expect([play(true), play(false)].map((t) => [countersOf(t, 'Test Beast'), countNamed(t, 'Ox')])).toEqual([[1, 0], [0, 1]]);
  });
  it('a Dragon shown or had', () => {
    const play = (had: boolean, shown: boolean): number => {
      const wyrm = readCard('Wyrm', 'Creature — Dragon', '{0}', '', '2/2');
      const t = playedWhole({ hands: [[beast('As Test Beast enters, you may reveal a Dragon card from your hand. If you do or if you control a Dragon, Test Beast enters with a +1/+1 counter on it.'), ...(shown ? [wyrm] : [])], []], battlefield: [had ? [wyrm] : [ox], []] });
      t.cast(0, 'Test Beast', both(say(true), pick('Wyrm')));
      return countersOf(t, 'Test Beast');
    };
    expect([play(true, false), play(false, true), play(false, false), play(true, true)]).toEqual([1, 1, 0, 1]);
  });
  it('tapped for two rad counters', () => {
    const base = readCard('Test Base', 'Land', '', 'You may have Test Base enter tapped. If you do, you get two rad counters.');
    const t = playedWhole({ hands: [[base], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Base'), face: 'front' });
    t.settle(say(true));
    expect([t.sc.find('Test Base').status.tapped, t.sc.state.players[0]!.counters['rad']]).toEqual([true, 2]);
  });
});

describe('cumulative upkeep done for an opponent', () => {
  /** Two of its controller's upkeeps with the answer given. */
  const twice = (text: string, yes: boolean, theirs = [ox]): PlayTable => {
    const t = playedWhole({ hands: [[beast('Cumulative upkeep—' + text)], []], battlefield: [[], theirs], libraries: [Array(8).fill(elk), Array(8).fill(elk)] });
    t.cast(0, 'Test Beast');
    for (let i = 0; i < 900 && t.sc.state.turn.number < 8; i++) { t.settle(both(say(yes), pick('Ox'))); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    return t;
  };
  it('once for each age counter, each time anew', () => {
    const life = twice('An opponent gains 1 life.', true);
    expect([life.sc.find('Test Beast').counters['age'], life.life(1)]).toEqual([2, 43]);
    expect(countersOf(twice('Put a +1/+1 counter on a creature an opponent controls.', true), 'Ox')).toBe(3);
    expect(countNamed(twice('Have an opponent create a 1/1 red Survivor creature token.', true), 'Survivor')).toBe(3);
  });
  it('not done, or with nobody it can be done for, it goes', () => {
    expect(countNamed(twice('An opponent gains 1 life.', false), 'Test Beast')).toBe(0);
    expect(countNamed(twice('Put a +1/+1 counter on a creature an opponent controls.', true, []), 'Test Beast')).toBe(0);
  });
});

it('no upkeep without cards in hand', () => {
  expect(beast('Hellbent — Skip your upkeep step if you have no cards in hand.').extra.map((a) => a.conf)).toEqual(['understood']);
});

describe('"A deck with this commander can have ..."', () => {
  const warned = (rule: string, card: CardSpec): number => {
    const c = readCard('Root Chief', 'Legendary Creature — Elf', '{G}', 'A deck with this commander can have ' + rule, '2/2');
    const chief = commander('Root Chief', '{G}', 2, 2, { abilities: c.extra as AbilityIR[] });
    const cards = [card, ...Array.from({ length: 98 }, () => basic('Forest'))];
    const lib = libraryOf([[chief, ...cards]]);
    return checkDeck(lib, { commanders: [defKey(0, 'Root Chief')], cards: cards.map((x) => defKey(0, x.card.name)) }).filter((w) => w.includes('color identity')).length;
  };
  it.each<[string, CardSpec, number]>([
    ['any land cards.', land('Red Hill', ['R']), 0],
    ['any land cards.', creature('Red Imp', '{R}', 1, 1), 1],
    ['Angel cards of any color identity and any basic land cards.', creature('Red Angel', '{R}', 1, 1, { subtypes: ['Angel'] }), 0],
    ['Angel cards of any color identity and any basic land cards.', creature('Red Imp', '{R}', 1, 1), 1],
    ['artifact creature and Equipment cards of any color identity and any basic land cards.', artifact('Red Axe', '{R}', { subtypes: ['Equipment'] }), 0],
    ['artifact creature and Equipment cards of any color identity and any basic land cards.', artifact('Red Jar', '{R}'), 1],
    ['creature cards with mana value 7 or greater of any color identity and any basic land cards.', creature('Red Wurm', '{6}{R}', 7, 7), 0],
    ['creature cards with mana value 7 or greater of any color identity and any basic land cards.', creature('Red Imp', '{5}{R}', 7, 7), 1],
  ])('%s %#', (rule, card, n) => { expect(warned(rule, card)).toBe(n); });
});
