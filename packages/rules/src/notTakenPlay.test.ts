// The card on top of the library that was not taken: "if you don't put the card into your hand, you may put it into your
// graveyard", "if you don't cast it, put it into your hand / draw a card" (CR 608.2c), and a card cast at once only if
// its mana value is odd, less than, or the same as that of the spell just cast (CR 202.3, 608.2g).
import { describe, expect, it } from 'vitest';
import { both, playedWhole, readings, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const wood = (tag: string, n = 6): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const gain = (name: string, cost: string): CardSpec => written(name, 'Sorcery', cost, 'You gain 3 life.');
const host = (text: string): CardSpec => written('Test Host', 'Enchantment', '{0}', text);
const library = (t: PlayTable): string[] => t.names(t.sc.state.zones.library[0] ?? []).reverse();
/** Takes the card offered or not, and answers every "may" after it. */
const answers = (take: boolean, may: boolean): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: may } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: take ? p.body.from.slice(0, p.body.max) : [] } : undefined);

describe('near misses stay by hand', () => {
  it.each([
    "When ~ enters, look at the top two cards of your library. You may put one of them into your hand and the rest on the bottom of your library. If you don't put the card into your hand, you may put it into your graveyard.",
    "When ~ enters, draw a card. If you don't put the card into your hand, you may put it into your graveyard.",
    "When ~ enters, reveal the top card of your library. You may cast it without paying its mana cost if it's a spell with lesser mana value. If you don't cast it, put it into your hand.",
  ])('%s', (text) => expect(readings(host(text))).not.toEqual(['understood']));
});

describe('looked at and not put into the hand', () => {
  const land = basic('Island', 'Test Top'), spell = gain('Test Top', '{1}');
  const run = (to: string, top: CardSpec, take: boolean, may: boolean): [string, number] => {
    const t = playedWhole({ hands: [[host("When ~ enters, look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it " + to + '.')], []], libraries: [[top, ...wood('A')], wood('B')] });
    // The first question is whether to take it, where it is a land; the other whether to put it away.
    let asked = top === land ? 0 : 1;
    t.cast(0, 'Test Host', (p, d) => (p.body.k === 'yesNo' && asked++ === 0 ? { k: 'yesNo', yes: take } : answers(take, may)(p, d)));
    const at = library(t).indexOf('Test Top');
    return [t.sc.find('Test Top').zone, at];
  };
  it('taken: nothing more is asked; not taken or no such card: yours to put away', () => {
    expect([run('into your graveyard', land, true, true), run('into your graveyard', land, false, true), run('into your graveyard', land, false, false)]).toEqual([['hand', -1], ['graveyard', -1], ['library', 0]]);
    expect([run('into your graveyard', spell, true, true), run('on the bottom of your library', spell, true, true), run('on the bottom of your library', spell, true, false)]).toEqual([['graveyard', -1], ['library', 6], ['library', 0]]);
  });
  it('the same of one put onto the battlefield', () => {
    const put = (top: CardSpec, yes: (n: number) => boolean): [string, number] => {
      let asked = 0;
      const t = playedWhole({ hands: [[host("When ~ enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, you may put it on the bottom of your library.")], []], libraries: [[top, ...wood('A')], wood('B')] });
      t.cast(0, 'Test Host', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: yes(asked++) } : undefined));
      return [t.sc.find('Test Top').zone, library(t).indexOf('Test Top')];
    };
    expect([put(land, () => true), put(land, (n) => n > 0), put(land, () => false), put(spell, () => true)]).toEqual([['battlefield', -1], ['library', 6], ['library', 0], ['library', 6]]);
  });
});

describe('revealed and cast at once', () => {
  const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
  const cast = (text: string, own: string, top: CardSpec, choose: Chooser, by: 0 | 1 = 0): [number, string, number] => {
    const trigger = gain('Test Call', own);
    const t = playedWhole({ hands: by === 0 ? [[trigger], []] : [[], [trigger]], turn: { active: by }, battlefield: [[host(text)], []], libraries: [[top, ...wood('A')], wood('B')] });
    t.cast(by, 'Test Call', both(choose, (p) => (p.body.k === 'chooseObjects' && p.body.min === 0 ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)));
    return [t.life(0) - 40, t.sc.find('Test Top').zone, t.hand(0).length];
  };
  it('with lesser mana value than the spell just cast; otherwise into the hand', () => {
    const text = "Whenever you cast your first spell each turn, reveal the top card of your library. You may cast it without paying its mana cost if it's a spell with lesser mana value. If you don't cast it, put it into your hand.";
    expect(cast(text, '{3}', gain('Test Top', '{2}'), yes)).toEqual([6, 'graveyard', 0]);
    expect(cast(text, '{3}', gain('Test Top', '{3}'), yes)).toEqual([3, 'hand', 1]);
    expect(cast(text, '{3}', basic('Island', 'Test Top'), yes)).toEqual([3, 'hand', 1]);
  });
  it('declined it goes into the hand too', () => {
    const text = "Whenever you cast your first spell each turn, reveal the top card of your library. You may cast it without paying its mana cost if it's a spell with lesser mana value. If you don't cast it, put it into your hand.";
    const t = playedWhole({ hands: [[gain('Test Call', '{3}')], []], battlefield: [[host(text)], []], libraries: [[gain('Test Top', '{2}'), ...wood('A')], wood('B')] });
    t.cast(0, 'Test Call', answers(false, false));
    expect([t.life(0), t.sc.find('Test Top').zone]).toEqual([43, 'hand']);
  });
  it('the same mana value as an opponent\'s spell, when it was revealed', () => {
    const text = 'Whenever an opponent casts a spell, you may reveal the top card of your library. If you do, you may cast that card without paying its mana cost if the two spells have the same mana value.';
    expect(cast(text, '{2}', gain('Test Top', '{1}{G}'), yes, 1)).toEqual([3, 'graveyard', 0]);
    expect(cast(text, '{2}', gain('Test Top', '{1}'), yes, 1)).toEqual([0, 'library', 0]);
    expect(cast(text, '{2}', gain('Test Top', '{1}{G}'), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined), 1)).toEqual([0, 'library', 0]);
  });
  it('an odd mana value; a card drawn when it was not cast: the one revealed', () => {
    const text = "Whenever you cast a sorcery spell from your hand, reveal the top card of your library. You may cast it without paying its mana cost if its mana value is odd. If you don't cast it, draw a card.";
    const odd = written('Test Host', 'Creature — Sphinx', '{0}', text.replace('Whenever you cast a sorcery spell from your hand', 'When ~ enters'), { pt: '1/1' });
    const run = (top: CardSpec): [number, string] => {
      const t = playedWhole({ hands: [[odd], []], libraries: [[top, ...wood('A')], wood('B')] });
      t.cast(0, 'Test Host', yes);
      return [t.life(0) - 40, t.sc.find('Test Top').zone];
    };
    expect([run(gain('Test Top', '{2}{G}')), run(gain('Test Top', '{2}')), run(basic('Island', 'Test Top'))]).toEqual([[3, 'graveyard'], [0, 'hand'], [0, 'hand']]);
  });
});
