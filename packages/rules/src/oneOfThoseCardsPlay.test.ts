// "Put one of those cards ...": the top cards of a library in the wordings that name no kind of card, that put a
// card back on top or into the graveyard, that wait for "if you do", and cards taken from among those milled
// (CR 701.17c, 701.20, 608.2d, 401.4).
import { describe, expect, it } from 'vitest';
import { basic } from './testing/scenario.js';
import { both, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const bear = (name: string, type = 'Creature — Bear'): ReturnType<typeof readCard> => readCard(name, type, '{G}', '', '2/2');
const spell = (text: string): ReturnType<typeof readCard> => readCard('Test Spell', 'Sorcery', '{R}', text);
const lib = [bear('Test A'), basic('Forest'), bear('Test B', 'Creature — Elf'), basic('Island')];
const take = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)) } : undefined);
/** What is where after the spell: hand, library from the top, graveyard without the spell. */
const after = (text: string, choose: Chooser, more: { battlefield?: ReturnType<typeof readCard>[]; pool?: string } = {}): string[][] => {
  const t = playTable({ hands: [[spell(text)], []], libraries: [lib, []], battlefield: [more.battlefield ?? [], []] });
  t.cast(0, 'Test Spell', both(choose, pick()));
  const z = t.sc.state.zones;
  return [t.names(t.hand(0)), t.names([...(z.library[0] ?? [])].reverse()), t.names([...(z.graveyard[0] ?? [])]).filter((n) => n !== 'Test Spell').sort()];
};

describe('one of those cards', () => {
  it.each<[string, Chooser, string[][]]>([
    ['Look at the top three cards of your library. Put one of those cards into your hand and the rest into your graveyard.', take('Test B'), [['Test B'], ['Island'], ['Forest', 'Test A']]],
    ['Look at the top two cards of your library. Put one of them into your graveyard.', take('Test A'), [[], ['Forest', 'Test B', 'Island'], ['Test A']]],
    ['Look at the top three cards of your library. You may put one of those cards back on top of your library. Put the rest into your graveyard.', take('Forest'), [[], ['Forest', 'Island'], ['Test A', 'Test B']]],
    ['Look at the top three cards of your library. You may put one of those cards back on top of your library. Put the rest into your graveyard.', take(), [[], ['Island'], ['Forest', 'Test A', 'Test B']]],
    ['You may look at the top three cards of your library. If you do, reveal up to one land card from among them, then put that card on top of your library and the rest on the bottom in any order.', both(say(true), take('Forest')), [[], ['Forest', 'Island', 'Test A', 'Test B'], []]],
    ['Look at the top three cards of your library. You may reveal an Elf creature card or a Forest card from among them and put it into your hand. Put the rest into your graveyard.', take('Test A', 'Test B'), [['Test B'], ['Island'], ['Forest', 'Test A']]],
  ])('%s', (text, choose, left) => { expect(after(text, choose)).toStrictEqual(left); });
  it('as many as X says, and none at all with X 0', () => {
    const text = 'Look at the top X cards of your library, where X is the number of creatures you control. Put one of those cards into your hand and the rest into your graveyard.';
    expect(after(text, take('Forest'), { battlefield: [bear('Test X'), bear('Test Y')] })).toStrictEqual([['Forest'], ['Test B', 'Island'], ['Test A']]);
    expect(after(text, take('Forest'))).toStrictEqual([[], ['Test A', 'Forest', 'Test B', 'Island'], []]);
  });
  it('after a payment, all of it or nothing', () => {
    const text = 'You may pay {0}. If you do, look at the top two cards of your library. Put one of them into your hand and the other into your graveyard.';
    expect(after(text, both(say(true), take('Forest')))[2]).toStrictEqual(['Test A']);
    expect(after(text, say(false))).toStrictEqual([[], ['Test A', 'Forest', 'Test B', 'Island'], []]);
  });
});

describe('from among the cards milled', () => {
  it.each<[string, Chooser, string[][]]>([
    ['Mill three cards, then put all creature cards from among them into your hand.', take(), [['Test A', 'Test B'], ['Island'], ['Forest']]],
    ['Mill three cards, then return up to two permanent cards from among them to your hand.', take('Test A', 'Forest'), [['Test A', 'Forest'], ['Island'], ['Test B']]],
    ['Mill three cards, then you may put a creature or land card from among the milled cards on top of your library.', both(say(true), take('Test B')), [[], ['Test B', 'Island'], ['Forest', 'Test A']]],
    ['Mill three cards. You may put any number of creature cards from among them into your hand.', both(say(true), take('Test B')), [['Test B'], ['Island'], ['Forest', 'Test A']]],
  ])('%s', (text, choose, left) => { const got = after(text, choose); expect([[...(got[0] ?? [])].sort(), got[1], got[2]]).toStrictEqual([[...(left[0] ?? [])].sort(), left[1], left[2]]); });
  it('of every player, under your control', () => {
    const t = playTable({ hands: [[spell('Each player mills two cards. Put a creature card from among the milled cards onto the battlefield under your control.')], []], libraries: [[basic('Forest')], [bear('Test Ox')]] });
    t.cast(0, 'Test Spell', both(take('Test Ox'), pick()));
    expect(t.sc.find('Test Ox')).toMatchObject({ controller: 0, owner: 1, zone: 'battlefield' });
  });
});

it('near misses stay by hand', () => {
  for (const text of [
    "Look at the top two cards of target player's library. Put one of them into their graveyard.",
    'Mill four cards. You may put an Elf card and/or a land card from among them onto the battlefield.',
    'You may look at the top three cards of your library. Reveal up to one land card from among them, then put that card on top of your library and the rest on the bottom.',
    'Look at the top three cards of your library. You may exile one of those cards. Put the rest into your graveyard.',
    'Mill three cards, then put up to two creature cards from among them on top of your library.',
  ]) expect([text, readings(written('Test Card', 'Sorcery', '{1}', text)).includes('understood')]).toStrictEqual([text, false]);
});
