// "You may put a Human card from among them onto the battlefield tapped and attacking. It gains indestructible until end of
// turn. Put the rest on the bottom of your library in a random order." (CR 608.2c, 508.4).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { fight, pick, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const someone = (name: string, type: string) => readCard(name, type, '{5}', '', '2/2');
const REST = ' Put the rest on the bottom of your library in a random order.';

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, look at the top six cards of your library. You may reveal a creature card from among them and put it into your hand. If it\'s legendary, you gain 3 life.' + REST,
      "When ~ enters, look at the top six cards of your library, you may reveal a creature card from among them and put it into your hand and the rest on the bottom of your library in a random order. If it's legendary, you gain 3 life."],
    // What asks something in between, or counts what is still to be put away, stays where it is said.
    ['When this creature enters, look at the top six cards of your library. You may put a creature card from among them onto the battlefield. If you do, you may shuffle.' + REST, 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const caller = () => readCard('Test Caller', 'Creature — Wolf', '{1}', 'Whenever this creature attacks, look at the top three cards of your library. You may put a Human creature card from among them onto the battlefield tapped and attacking. It gains indestructible until end of turn.' + REST, '1/1');
  const cards = () => [someone('Test Bear', 'Creature — Bear'), someone('Test Page', 'Creature — Human'), someone('Test Ox', 'Creature — Ox')];
  it('attacks beside it, and only it is indestructible', () => {
    const t = playTable({ battlefield: [[caller()], []], libraries: [cards(), []] });
    fight(t, [['Test Caller', 1]], [], pick('Test Page'));
    const d = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).keywords.includes('indestructible');
    expect([t.life(1), d('Test Page'), d('Test Caller'), t.names(t.sc.state.zones.library[0]!).sort(), byHand(t)]).toEqual([37, true, false, ['Test Bear', 'Test Ox'], 0]);
  });
  const bard = () => readCard('Test Bard', 'Creature — Bard', '{1}', "When this creature enters, look at the top three cards of your library. You may reveal a creature card from among them and put it into your hand. If it's legendary, you gain 3 life." + REST, '1/1');
  it.each([['Test Hero', 43], ['Test Bear', 40], ['', 40]])('takes "%s"', (name, life) => {
    const t = playTable({ hands: [[bard()], []], libraries: [[someone('Test Hero', 'Legendary Creature — Hero'), ...cards()], []] });
    t.cast(0, 'Test Bard', name ? pick(name) : (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined));
    expect([t.life(0), t.names(t.sc.state.zones.hand[0]!), byHand(t)]).toEqual([life, name ? [name] : [], 0]);
  });
});
