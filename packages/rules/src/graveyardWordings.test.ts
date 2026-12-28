// Graveyards, mill picks, two-card land searches and cycling: wordings the engine can already
// carry out and the reader now reads.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, pick, playTable, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const land = (name: string, type: string) => written(name, 'Basic Land — ' + type, '', '');
const lib = (p = 'L') => Array.from({ length: 6 }, (_, i) => creature(p + i));

describe('cards exiled from graveyards, counted', () => {
  const card = () => spell('Exile up to two target cards from graveyards. For each creature card exiled this way, you gain 1 life.');
  it('counts only the creature cards', () => {
    const t = playTable({ hands: [[card()], []], graveyards: [[creature('Dead')], [written('Test Note', 'Sorcery', '{0}', 'Draw a card.')]] });
    t.cast(0, 'Test Spell', aimAt(['Dead', 'Test Note']));
    expect([t.sc.find('Dead').zone, t.life(0)]).toStrictEqual(['exile', 41]);
  });
  it('nothing to target', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Spell');
    expect(t.life(0)).toBe(40);
  });
});

describe('a creature card put on top of your library', () => {
  const card = () => read(written('Test Hut', 'Enchantment', '{0}', 'When Test Hut enters, you may put target creature card from your graveyard on top of your library.'));
  it.each([[true, 'library'], [false, 'graveyard']])('%s', (yes, zone) => {
    const t = playTable({ hands: [[card()], []], graveyards: [[creature('Dead')], []], libraries: [lib(), lib('M')] });
    t.cast(0, 'Test Hut', both(aimAt(['Dead']), say(yes as boolean)));
    expect(t.sc.find('Dead').zone).toBe(zone);
  });
});

describe('a card picked from among the milled ones', () => {
  it.each([
    'Mill four cards. You may put a permanent card from among the cards milled this way into your hand.',
    'Mill four cards, then you may put a permanent card from among them into your hand.',
  ])('%s', (text) => {
    const t = playTable({ hands: [[spell(text)], []], libraries: [lib(), lib('M')] });
    t.cast(0, 'Test Spell', both(say(true), pick('L1')));
    expect([t.sc.find('L1').zone, t.hand(0).length]).toStrictEqual(['hand', 1]);
  });
  it('onto the battlefield', () => {
    const t = playTable({ hands: [[spell('Mill four cards. You may put a permanent card from among them onto the battlefield.')], []], libraries: [lib(), lib('M')] });
    t.cast(0, 'Test Spell', both(say(true), pick('L2')));
    expect(t.sc.find('L2').zone).toBe('battlefield');
  });
});

describe('a search for one land of each of two types', () => {
  const card = () => spell('Search your library for a Forest card and a Plains card, put them onto the battlefield tapped, then shuffle.');
  it('finds both', () => {
    const t = playTable({ hands: [[card()], []], libraries: [[land('Wood', 'Forest'), land('Field', 'Plains'), land('Hill', 'Mountain')], lib('M')] });
    t.cast(0, 'Test Spell', (p, tb) => (p.body.k === 'chooseObjects' ? pick(tb.names(p.body.from).includes('Wood') ? 'Wood' : 'Field')(p, tb) : undefined));
    expect([t.sc.find('Wood').zone, t.sc.find('Field').zone, t.sc.find('Hill').zone]).toStrictEqual(['battlefield', 'battlefield', 'library']);
  });
});

describe('any number of permanents sacrificed, then cards drawn', () => {
  const card = () => read(creature('Test God', 'When Test God enters, sacrifice any number of other permanents, then draw that many cards.'));
  it('draws one for each', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[creature('A'), creature('B'), creature('C')], []], libraries: [lib(), lib('M')] });
    t.cast(0, 'Test God', pick('A', 'B'));
    expect([t.sc.find('A').zone, t.sc.find('C').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 2]);
  });
});

describe('up to four creature cards that died this turn', () => {
  const card = () => spell('Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield.');
  it('only the one that died', () => {
    const t = playTable({ hands: [[card(), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], []], battlefield: [[creature('Fresh')], []], graveyards: [[creature('Old')], []] });
    t.cast(0, 'Test Blast', aimAt(['Fresh']));
    t.cast(0, 'Test Spell', aimAt(['Fresh']));
    expect([t.sc.find('Fresh').zone, t.sc.find('Old').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
});

describe('"when you cycle this card"', () => {
  const card = () => read(written('Test Decree', 'Sorcery', '{8}', 'Cycling {0}\nWhen you cycle this card, all creatures get -2/-2 until end of turn.'));
  it('happens on cycling', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[creature('Mine')], [creature('Theirs', '', '3/3')]], libraries: [lib(), lib('M')] });
    t.activate(0, 'Test Decree', chars(t.sc.state, t.sc.lib, t.sc.id('Test Decree')).abilities.findIndex((x) => x.ir.kind === 'activated'));
    expect([t.sc.find('Mine').zone, t.sc.find('Theirs').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 1]);
  });
});

describe('a creature that escapes with counters', () => {
  const card = () => read(creature('Test Strider', 'Escape—{0}, Exile two other cards from your graveyard.\nTest Strider escapes with two +1/+1 counters on it.'));
  it('from the graveyard it has them', () => {
    const t = playTable({ graveyards: [[card(), creature('X'), creature('Y')], []] });
    t.cast(0, 'Test Strider', pick('X', 'Y'));
    expect(t.sc.find('Test Strider').counters['+1/+1']).toBe(2);
  });
  it('from the hand it has none', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Strider');
    expect(t.sc.find('Test Strider').counters['+1/+1'] ?? 0).toBe(0);
  });
});
