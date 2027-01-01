// Costs one or two cards print: any number of things, a life given, a card whose mana value is X (CR 107.3, 118.8, 118.9, 119.7, 601.2b).
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const spell = (text: string, cost = '{0}', name = 'Test Word') => readCard(name, 'Instant', cost, text);
const ADD = 'As an additional cost to cast this spell, ';
const RATHER = " rather than pay this spell's mana cost.\nDraw a card.";
const filler = Array.from({ length: 6 }, () => creature('Filler', '{1}', 1, 1));
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const named = (...names: string[]): Chooser => (p, t) => {
  if (p.body.k !== 'chooseObjects') return undefined;
  const from = [...p.body.from];
  return { k: 'chooseObjects', objs: names.map((n) => from.splice(from.findIndex((id) => t.names([id])[0] === n), 1)[0]!) };
};
const way = (words: string): Chooser => (p) => (p.body.k === 'modes' && p.body.texts.some((w) => w.includes('mana cost')) ? { k: 'modes', modes: [p.body.texts.findIndex((w) => w.includes(words))] } : undefined);
const table = (hand: CardSpec[], mine: CardSpec[] = [], theirs: CardSpec[] = [], players = 2): PlayTable =>
  playedWhole({ players, hands: [hand, ...Array.from({ length: players - 1 }, () => [])], battlefield: [mine, theirs, ...Array.from({ length: players - 2 }, () => [])], libraries: Array.from({ length: players }, () => filler) });

describe('read', () => {
  it.each([
    [ADD + 'sacrifice any number of creatures.\nTarget creature gets +2/+2 until end of turn for each creature sacrificed this way.', 'twice the number of creatures sacrificed this way'],
    [ADD + 'sacrifice any number of creatures.\nCreate an X/X black Zombie creature token, where X is the total power of the sacrificed creatures.', 'total power'],
    [ADD + 'sacrifice all creatures you control.\n~ deals damage to any target equal to the total power of the sacrificed creatures.', 'sacrifice all creatures you control'],
    [ADD + 'you may sacrifice any number of Spirits.\nTarget creature gets +3/+0 until end of turn. For each Spirit sacrificed this way, that creature gets an additional +3/+0 until end of turn.', '3 times the number of Spirits'],
    [ADD + 'discard X cards at random.\n~ deals X damage to each creature.', 'discard X cards at random'],
    [ADD + 'sacrifice all permanents you control and discard your hand.\nTarget player loses 5 life.', 'sacrifice all permanents you control, Discard your hand'],
    ["If an opponent had three or more cards put into their graveyard from anywhere this turn, you may pay {0}" + RATHER, '3 or more cards put into their graveyard'],
    ["If you've been dealt damage by two or more creatures this turn, you may pay {R}" + RATHER, 'by 2 or more creatures'],
    ['If you have no land cards in hand, you may reveal your hand' + RATHER, 'reveal your hand'],
    ["If you control a Forest, rather than pay this spell's mana cost, you may have an opponent gain 3 life.\nDraw a card.", 'have an opponent gain 3 life'],
    ['You may exile the top three black cards of your graveyard' + RATHER, 'top 3 black cards'],
    ["You may exile a blue card with mana value X from your hand rather than pay this spell's mana cost.\nCounter target spell if its mana value is X.", 'mana value is equal to X'],
    ['If you have seven or more land cards in hand, draw a card.', 'lands in your hand'],
  ])('%s', (text, said) => { const c = spell(text); expect(c.extra.every((a) => a.conf === 'understood')).toBe(true); expect(c.extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([ADD + 'sacrifice any number of creatures an opponent controls.\nDraw a card.', ADD + 'tap any number of creatures you control.\nDraw a card.',
    "Target player may have an opponent gain 3 life" + RATHER])('not %s', (text) => { expect(() => spell(text)).toThrow('read as'); });
});

describe('play', () => {
  const [ox, cow] = [creature('Ox', '{1}', 3, 3), creature('Cow', '{1}', 2, 2)];
  it('any number sacrificed: their power together', () => {
    const t = table([spell(ADD + 'sacrifice any number of creatures.\n~ deals damage to any target equal to the total power of the sacrificed creatures.')], [ox, cow, creature('Hen', '{1}', 1, 1)]);
    t.cast(0, 'Test Word', both(x(2), both(named('Ox', 'Cow'), aimAt([1]))));
    expect([t.life(1), t.sc.all('Hen').length]).toEqual([35, 1]);
  });
  it('all sacrificed, which may be none', () => {
    const text = ADD + 'sacrifice all creatures you control.\n~ deals damage to any target equal to the total power of the sacrificed creatures.';
    const t = table([spell(text)], [ox, cow]);
    t.cast(0, 'Test Word', aimAt([1]));
    expect(t.life(1)).toBe(35);
    const none = table([spell(text)]);
    none.cast(0, 'Test Word', aimAt([1]));
    expect([none.life(1), none.hand(0).length]).toEqual([40, 0]);
  });
  it('any number tapped', () => {
    const t = table([spell(ADD + 'tap any number of untapped creatures you control.\nDraw a card for each creature tapped this way.')], [ox, cow]);
    t.cast(0, 'Test Word', both(x(2), named('Ox', 'Cow')));
    expect([t.hand(0).length, t.sc.find('Ox').status.tapped]).toEqual([2, true]);
  });
  it('X is the mana value of the card exiled', () => {
    const shoal = spell("You may exile a red card with mana value X from your hand rather than pay this spell's mana cost.\n~ deals X damage to any target.", '{X}{R}{R}');
    const t = table([shoal, creature('Imp', '{3}{R}', 1, 1), creature('Ape', '{1}{G}', 1, 1)]);
    t.cast(0, 'Test Word', both(way('exile'), both(x(4), both(named('Imp'), aimAt([1])))));
    expect([t.life(1), t.hand(0).length]).toEqual([36, 1]);
  });
  it('one opponent, chosen, gains the life; and nobody can where that player cannot', () => {
    const gift = spell('You may have an opponent gain 3 life' + RATHER, '{9}');
    const t = table([gift], [], [], 3);
    t.cast(0, 'Test Word', way('player 3'));
    expect([t.life(1), t.life(2), t.hand(0).length]).toEqual([40, 43, 1]);
    const stop = table([gift], [], [readCard('Test Stop', 'Artifact', '{1}', "Players can't gain life.")]);
    stop.cast(0, 'Test Word', way('gain'));
    // (Not offered: the mana was paid.)
    expect([stop.life(1), stop.asked.filter((p) => p.body.k === 'modes').length]).toEqual([40, 0]);
  });
  it('each other player gains it', () => {
    const t = table([spell("You may have each other player gain 5 life" + RATHER, '{9}')], [], [], 3);
    t.cast(0, 'Test Word', way('each other'));
    expect([t.life(0), t.life(1), t.life(2)]).toEqual([40, 45, 45]);
  });
});
