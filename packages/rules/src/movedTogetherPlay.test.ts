// "One of them", "a creature card from among those cards" after cards that moved together: discarded, put
// into your graveyard, left it (CR 603.2c, 608.2d). The controller picks as the instruction is carried out.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { countersOf, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const digger = () => readCard('Test Digger', 'Creature — Dragon', '{5}{B}', 'Whenever one or more creature cards are put into your graveyard from your library, put one of them onto the battlefield.', '7/6');
const thinker = () => readCard('Test Thinker', 'Creature — Human', '{1}{R}', 'Whenever you discard one or more nonland cards, you may exile one of them from your graveyard. If you do, you may cast it this turn.', '2/2');
const echo = () => readCard('Test Echo', 'Creature — Spirit', '{1}{R}', 'Whenever one or more cards leave your graveyard, put a +1/+1 counter on Test Echo, then you may have Test Echo become a copy of an artifact or creature card from among those cards until end of turn.', '1/1');
const verdict = () => readCard('Test Verdict', 'Enchantment', '{2}{B}', "Whenever one or more cards leave your graveyard, choose one that hasn't been chosen this turn —\n• Draw a card.\n• You gain 3 life.");
const spell = (name: string, text: string) => readCard(name, 'Sorcery', '{U}', text);
const ox = () => creature('Test Ox', '{1}', 5, 5); const elk = () => creature('Test Elk', '{1}', 3, 4); const cat = () => creature('Test Cat', '{1}', 1, 1);
const board = (t: PlayTable) => t.names(t.sc.state.zones.battlefield).sort();
/** Says yes, and picks this card wherever it is asked for one; what was offered is noted. */
const taking = (name: string, seen: string[][] = []): Chooser => (p, t) => {
  if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
  if (p.body.k !== 'chooseObjects' || p.title !== 'choosing one of them') return undefined;
  seen.push(t.names(p.body.from).sort());
  return { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === name) };
};

describe('one of the cards that moved together', () => {
  it('milled creature cards: one of those, not of the lands or of what was there before', () => {
    const t = playTable({ battlefield: [[placed(digger(), {})], []], hands: [[spell('Test Grind', 'Mill three cards.')], []], graveyards: [[cat()], []], libraries: [[ox(), basic('Island'), elk()], []] });
    const seen: string[][] = [];
    t.cast(0, 'Test Grind', taking('Test Elk', seen));
    expect(seen).toStrictEqual([['Test Elk', 'Test Ox']]);
    expect(board(t)).toStrictEqual(['Test Digger', 'Test Elk']);
  });

  it('discarded nonland cards: one trigger, one of them exiled, and only that one may be cast', () => {
    const t = playTable({ battlefield: [[placed(thinker(), {})], []], hands: [[spell('Test Purge', 'Discard three cards.'), ox(), elk(), basic('Island')], []] });
    const seen: string[][] = [];
    t.cast(0, 'Test Purge', taking('Test Ox', seen));
    expect(seen).toStrictEqual([['Test Elk', 'Test Ox']]);
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Ox']);
    expect(() => t.d.act(0, { t: 'cast', obj: t.sc.id('Test Elk'), face: 'front' })).toThrow();
    t.cast(0, 'Test Ox');
    expect(board(t)).toStrictEqual(['Test Ox', 'Test Thinker']);
  });

  it('one that has left the graveyard meanwhile is not offered; declined, nothing is exiled', () => {
    const t = playTable({ battlefield: [[placed(thinker(), {})], []], hands: [[spell('Test Purge', 'Discard two cards.'), ox(), elk()], []] });
    t.cast(0, 'Test Purge', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect(t.sc.state.zones.exile).toHaveLength(0);
  });

  it('cards that left your graveyard: a copy of one that fits, wherever it is now', () => {
    const t = playTable({ battlefield: [[placed(echo(), {})], []], hands: [[spell('Test Sweep', 'Exile all cards from your graveyard.')], []], graveyards: [[ox(), elk(), basic('Island')], []] });
    const seen: string[][] = [];
    const id = t.sc.id('Test Echo');
    t.cast(0, 'Test Sweep', taking('Test Ox', seen));
    expect(seen).toStrictEqual([['Test Elk', 'Test Ox']]);
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.power]).toStrictEqual(['Test Ox', 6]);
  });

  it('with no such card among them it gets the counter and stays itself', () => {
    const t = playTable({ battlefield: [[placed(echo(), {})], []], hands: [[spell('Test Sweep', 'Exile all cards from your graveyard.')], []], graveyards: [[basic('Island'), basic('Swamp')], []] });
    t.cast(0, 'Test Sweep', taking('Island'));
    expect(countersOf(t, 'Test Echo', '+1/+1')).toBe(1);
  });

  it('a mode that was not chosen this turn, once for all the cards', () => {
    const t = playTable({ battlefield: [[placed(verdict(), {})], []], hands: [[spell('Test Sweep', 'Exile all cards from your graveyard.')], []], graveyards: [[ox(), elk()], []], libraries: [[cat()], []] });
    t.cast(0, 'Test Sweep', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.life(0)).toBe(43);
    expect(t.hand(0)).toHaveLength(0);
  });
});

describe('what the engine does not keep together stays with the players', () => {
  it.each([
    'Whenever one or more cards leave your graveyard, exile them.',
    'Whenever one or more cards leave your graveyard, it gains haste until end of turn.',
    'Whenever you discard one or more cards, draw that many cards.',
    'When Test Odd enters, exile one of them from your graveyard.',
    'When Test Odd enters, it becomes a copy of a creature card from among those cards until end of turn.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
