// "If you put a Cave onto the battlefield this way", "if another Desert was returned this way", "if you exiled a land card this way" (CR 608.2c, 608.2i).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { both, countersOf, countNamed, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const idea = () => readCard('Test Idea', 'Sorcery', '{U}', 'Draw a card.');
const land = (name: string, type = 'Land') => readCard(name, type, '', '');

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, you may put a land card from your hand onto the battlefield. If you put a Cave onto the battlefield this way, you gain 4 life.', 'When ~ enters, you may put a land card from your hand onto the battlefield. If you put a Cave onto the battlefield this way, you gain 4 life.'],
    ["When this creature enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1.", "When ~ enters, you choose a land you control. Return it to its owner's hand. If another Desert was returned to its owner's hand this way, surveil 1."],
    ['When this creature enters, exile the top two cards of your library. You may play them this turn. If you exiled a land card this way, you gain 1 life.', 'When ~ enters, exile the top two cards of your library, you may play them this turn. If a land card was exiled this way, you gain 1 life.'],
    ['When this creature enters, mill three cards. If at least one Zombie card is milled this way, you gain 2 life.', 'When ~ enters, mill three cards. If 1 or more Zombie cards were milled this way, you gain 2 life.'],
    ["When this creature enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you didn't put a card onto the battlefield this way, you gain 1 life.",
      "When ~ enters, look at the top card of your library. If one of them is a land, you may return one of them to the battlefield under your control tapped. If you didn't put a card onto the battlefield this way, you gain 1 life."],
    // Nothing was put onto the battlefield, or exiled, by what came before.
    ['When this creature enters, draw a card. If you put a Cave onto the battlefield this way, you gain 4 life.', 'by hand'],
    ['When this creature enters, draw a card. If you exiled a land card this way, you gain 4 life.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const guide = () => readCard('Test Guide', 'Creature — Scout', '{1}', 'When this creature enters, draw a card, then you may put a land card from your hand onto the battlefield. If you put a Cave onto the battlefield this way, you gain 4 life.', '1/1');
  it.each([['Test Cave', true, 44], ['Test Field', true, 40], ['Test Cave', false, 40]])('%s, put: %s', (name, put, life) => {
    const t = playTable({ hands: [[guide(), land('Test Cave', 'Land — Cave'), land('Test Field')], []], libraries: [[idea(), idea()], []] });
    t.cast(0, 'Test Guide', both(say(put), pick(name)));
    expect([t.life(0), countNamed(t, name), byHand(t)]).toEqual([life, put ? 1 : 0, 0]);
  });
  // Not a land, declined, and put there.
  it.each([['Test Idea', true, 41], ['Test Field', false, 41], ['Test Field', true, 40]])('%s on top, wanted: %s', (top, wanted, life) => {
    const chief = readCard('Test Chief', 'Creature — Goblin', '{1}', "When this creature enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you didn't put a card onto the battlefield this way, you gain 1 life.", '1/1');
    const t = playTable({ hands: [[chief], []], libraries: [[top === 'Test Field' ? land(top) : idea(), idea()], []] });
    t.cast(0, 'Test Chief', say(wanted));
    expect([t.life(0), countNamed(t, 'Test Field'), byHand(t)]).toEqual([life, 41 - life, 0]);
  });
  const smith = () => readCard('Test Smith', 'Creature — Artificer', '{1}', '{1}: You may put a creature or Vehicle card from your hand onto the battlefield. If you put an artifact onto the battlefield this way, put two +1/+1 counters on it.', '1/1');
  it.each([['Test Golem', true, 2], ['Test Bear', true, 0], ['Test Golem', false, 0]])('the counters go on the card put, %s: %s', (name, put, n) => {
    const t = playTable({ hands: [[readCard('Test Golem', 'Artifact Creature — Golem', '{5}', '', '3/3'), readCard('Test Bear', 'Creature — Bear', '{5}', '', '2/2')], []], battlefield: [[smith()], []] });
    t.activate(0, 'Test Smith', chars(t.sc.state, t.sc.lib, t.sc.id('Test Smith')).abilities.findIndex((a) => a.ir.kind === 'activated'), both(say(put), pick(name)));
    expect([countNamed(t, name), put ? countersOf(t, name) : 0, countersOf(t, 'Test Smith'), byHand(t)]).toEqual([put ? 1 : 0, n, 0, 0]);
  });
  const arch = () => readCard('Test Arch', 'Land — Desert', '', "When this land enters, return a land you control to its owner's hand. If another Desert was returned this way, you gain 3 life.");
  it.each([['Test Dune', 43], ['Test Field', 40], ['Test Arch', 40]])('returns %s', (name, life) => {
    const t = playTable({ hands: [[arch()], []], battlefield: [[land('Test Dune', 'Land — Desert'), land('Test Field')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Arch'), face: 'front' });
    t.settle(pick(name));
    expect([t.life(0), countNamed(t, name), t.names(t.sc.state.zones.hand[0]!), byHand(t)]).toEqual([life, 0, [name], 0]);
  });
  it.each([[['Test Field', 'Test Idea'], 41, 1], [['Test Field', 'Test Field'], 41, 0], [['Test Idea', 'Test Idea'], 40, 1]])('exiles %s', (top, life, bears) => {
    const drake = readCard('Test Drake', 'Creature — Drake', '{1}', 'When this creature enters, exile the top two cards of your library. You may play them this turn. If you exiled a land card this way, you gain 1 life. If you exiled a nonland card this way, create a 2/2 green Bear creature token.', '1/1');
    const t = playTable({ hands: [[drake], []], libraries: [[...top.map((n) => (n === 'Test Field' ? land(n) : idea())), idea()], []] });
    t.cast(0, 'Test Drake');
    expect([t.life(0), t.sc.state.zones.battlefield.length - 1, byHand(t)]).toEqual([life, bears, 0]);
  });
});
