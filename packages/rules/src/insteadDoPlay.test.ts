// What happens in the place of damage or of a draw, or besides damage that is prevented (CR 614.6, 615.5):
// read by text/grammar/insteadDo.ts, carried out at once by atOnce.ts.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { aimAt, countNamed, countersOf, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const wall = (text: string, pt = '2/2') => readCard('Test Ward', 'Creature — Wall', '{1}', text, pt);
const bolt = (name = 'Test Bolt', n = 3) => readCard(name, 'Instant', '{R}', name + ' deals ' + n + ' damage to any target.');
const card = (text: string) => written('Test Ward', 'Creature — Wall', '{1}', text, { pt: '2/2' });
const deck = (n: number, tag = 'Card') => Array.from({ length: n }, (_, i) => basic('Forest', 'Test ' + tag + ' ' + i));
const yard = (t: PlayTable, seat: number): number => t.sc.state.zones.graveyard[seat]!.length;
const library = (t: PlayTable, seat: number): number => t.sc.state.zones.library[seat]!.length;
const draws = (n: number, name = 'Test Study') => readCard(name, 'Sorcery', '{U}', n === 1 ? 'Draw a card.' : 'Draw two cards.');
/** Nothing of an effect carried out at once stays behind. */
const clean = (t: PlayTable): boolean => t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null && t.sc.state.agenda.length === 0;

describe('reading', () => {
  it.each([
    ['If damage would be dealt to Test Ward, put that many +1/+1 counters on it instead.', 'If damage would be dealt to ~, instead put that many +1/+1 counters on ~'],
    ['If a source you control would deal damage to an opponent, prevent that damage and each opponent mills that many cards.', 'If a source you control would deal damage to an opponent, prevent that damage and each opponent mills that many cards'],
    ['If you would draw a card while your library has no cards in it, skip that draw instead.', 'If you would draw a card while there are 0 or fewer cards in your library, skip that draw instead'],
    ['If you would draw a card, you may put a study counter on Test Ward instead.', 'If you would draw a card, you may put a study counter on ~ instead'],
  ])('%s', (text, says) => expect(wall(text).extra.map((a) => explainAbility(a).replace(/\.$/, ''))).toStrictEqual([says]));
  it.each([
    'If damage would be dealt to Test Ward, prevent that damage and dance.',
    'If damage would be dealt to Test Ward, Test Ward deals 2 damage to any target instead.',
    'If damage would be dealt to Test Ward, put two +1/+1 counters on it instead.',
    'If damage would be dealt to you, exile that many cards from your graveyard instead. If you can\'t, you lose the game.',
    'If you would draw a card, draw a zebra instead.',
    'If you would draw a card, destroy target creature instead.',
    'If damage would be dealt to a player, that player mills cards instead.',
  ])('is not read: %s', (text) => expect(readings(card(text)).every((c) => c === 'understood')).toBe(false));
});

it('a payment for each of several things is not one payment for all of them', () => {
  const read = (tail: string) => readings(card('At the beginning of your upkeep, remove all delay counters from Test Ward. For each delay counter removed this way, you lose 1 life' + tail)).every((c) => c === 'understood');
  expect([read('.'), read(' unless you pay {1}{W}.')]).toStrictEqual([true, false]);
});

describe('besides damage that is prevented (CR 615.5)', () => {
  it('that many cards milled, once the damage is prevented', () => {
    const t = playTable({ battlefield: [[wall('If a source you control would deal damage to an opponent, prevent that damage and each opponent mills that many cards.')], []], hands: [[bolt()], []], libraries: [[], deck(5)] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect([t.life(1), yard(t, 1), clean(t)]).toStrictEqual([40, 3, true]);
  });
  it('a token for each 1 damage', () => {
    const t = playTable({ battlefield: [[wall('If a spell you control would deal damage to an opponent, prevent that damage. Create a 3/1 red Elemental creature token for each 1 damage prevented this way.')], []], hands: [[bolt()], []] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect([t.life(1), countNamed(t, 'Elemental')]).toStrictEqual([40, 3]);
  });
  it('damage that cannot be prevented: "that many" is still done, "for each 1 damage prevented" is not (CR 615.12, 615.12a)', () => {
    const sure = readCard('Test Truth', 'Enchantment', '{R}', "Damage can't be prevented.");
    const play = (text: string) => {
      const t = playTable({ battlefield: [[sure, wall(text)], []], hands: [[bolt()], []], libraries: [[], deck(5)] });
      t.cast(0, 'Test Bolt', aimAt([1]));
      return [t.life(1), yard(t, 1), countNamed(t, 'Elemental')];
    };
    expect(play('If a source you control would deal damage to an opponent, prevent that damage and each opponent mills that many cards.')).toStrictEqual([37, 3, 0]);
    expect(play('If a spell you control would deal damage to an opponent, prevent that damage. Create a 3/1 red Elemental creature token for each 1 damage prevented this way.')).toStrictEqual([37, 0, 0]);
  });
  it('counters taken off and as many tokens', () => {
    const t = playTable({ battlefield: [[wall('Test Ward enters with five +1/+1 counters on it.\nIf damage would be dealt to Test Ward, prevent that damage, remove that many +1/+1 counters from Test Ward, and create that many 1/1 colorless Spirit creature tokens.')], []], hands: [[], [bolt()]] });
    t.sc.find('Test Ward').counters['+1/+1'] = 5;
    t.d.pass(0);
    t.cast(1, 'Test Bolt', aimAt(['Test Ward']));
    expect([countersOf(t, 'Test Ward'), countNamed(t, 'Spirit'), t.sc.find('Test Ward').damage]).toStrictEqual([2, 3, 0]);
  });
  it('"a creature would deal": once for each of two at once', () => {
    const text = 'If a creature would deal combat damage to Test Ward, prevent that damage and put a +1/+1 counter on Test Ward.';
    const t = playTable({ battlefield: [[wall(text, '1/4')], [creature('Test A', '{R}', 1, 1), creature('Test B', '{R}', 2, 2)]] });
    fight(t, [['Test Ward', 1]], [['Test A', 'Test Ward'], ['Test B', 'Test Ward']]);
    expect([countersOf(t, 'Test Ward'), t.sc.find('Test Ward').damage]).toStrictEqual([2, 0]);
  });
});

describe('in the place of damage (CR 614.6)', () => {
  it('counters, also where damage cannot be prevented', () => {
    const t = playTable({ battlefield: [[wall('If damage would be dealt to Test Ward, put that many +1/+1 counters on it instead.'), readCard('Test Truth', 'Enchantment', '{R}', "Damage can't be prevented.")], []], hands: [[bolt()], []] });
    t.cast(0, 'Test Bolt', aimAt(['Test Ward']));
    expect([countersOf(t, 'Test Ward'), t.sc.find('Test Ward').damage, clean(t)]).toStrictEqual([3, 0, true]);
  });
  it('the player chooses permanents to sacrifice in the middle of the damage', () => {
    const t = playTable({ battlefield: [[wall('If damage would be dealt to Test Ward, sacrifice that many permanents instead.'), ...deck(3, 'Land')], []], hands: [[bolt('Test Bolt', 2)], []] });
    t.cast(0, 'Test Bolt', (p, u) => aimAt(['Test Ward'])(p, u) ?? (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] !== 'Test Ward').slice(0, 2) } : undefined));
    expect([countNamed(t, 'Test Ward'), yard(t, 0), t.sc.find('Test Ward').damage, clean(t)]).toStrictEqual([1, 3, 0, true]);
  });
  it('that player mills instead of combat damage', () => {
    const t = playTable({ battlefield: [[wall('If a Wall you control would deal combat damage to a player, instead that player mills that many cards.')], []], libraries: [[], deck(4)] });
    fight(t, [['Test Ward', 1]]);
    expect([t.life(1), yard(t, 1)]).toStrictEqual([40, 2]);
  });
});

describe('in the place of a draw (CR 614.11)', () => {
  const rule = (text: string) => readCard('Test Rule', 'Enchantment', '{1}', text);
  it('something else, for each of the draws', () => {
    const t = playTable({ battlefield: [[rule('If you would draw a card, look at the top three cards of your library instead. Put one of those cards into your hand and the rest on the bottom of your library in any order.')], []], hands: [[draws(2)], []], libraries: [deck(8), []] });
    t.cast(0, 'Test Study');
    expect([t.sc.state.zones.hand[0]!.length, library(t, 0), t.sc.state.players[0]!.drewFromEmpty ?? false, clean(t)]).toStrictEqual([2, 6, false, true]);
  });
  it('what it draws itself is not replaced again (CR 614.5)', () => {
    const t = playTable({ battlefield: [[rule('If you would draw a card while you have no cards in hand, instead you draw two cards and you lose 1 life.')], []], hands: [[draws(1)], []], libraries: [deck(5), []] });
    t.cast(0, 'Test Study');
    expect([t.sc.state.zones.hand[0]!.length, t.life(0)]).toStrictEqual([2, 39]);
  });
  it('"if you can\'t, you lose the game"', () => {
    const play = (cards: number) => {
      const lens = readCard('Test Lens', 'Artifact', '{0}', '{0}: Draw a card.');
      const t = playTable({ battlefield: [[lens, rule("If you would draw a card, return a card from your graveyard to your hand instead. If you can't, you lose the game.")], []], graveyards: [deck(cards), []], libraries: [deck(5, 'Page'), []] });
      t.activate(0, 'Test Lens', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      return [t.sc.state.players[0]!.status !== 'playing', t.names(t.sc.state.zones.hand[0]!)];
    };
    expect(play(1)).toStrictEqual([false, ['Test Card 0']]);
    expect(play(0)[0]).toBe(true);
  });
  it('a draw skipped, and one the player may skip', () => {
    const none = playTable({ battlefield: [[], [rule('If a player would draw a card, that player skips that draw instead.')]], hands: [[draws(2)], []], libraries: [deck(3), []] });
    none.cast(0, 'Test Study');
    expect(library(none, 0)).toBe(3);
    const t = playTable({ battlefield: [[rule('If you would draw a card, you may skip that draw instead.')], []], hands: [[draws(1), draws(1, 'Test Notes')], []], libraries: [deck(3), []] });
    t.cast(0, 'Test Study', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    const skipped = library(t, 0);
    t.cast(0, 'Test Notes', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect([skipped, library(t, 0), t.sc.state.zones.hand[0]!.length]).toStrictEqual([3, 2, 1]);
  });
  it("an opponent's draw becomes yours", () => {
    const t = playTable({ battlefield: [[], [rule('If an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a Treasure token.')]], hands: [[draws(2)], []], libraries: [deck(3), []] });
    t.cast(0, 'Test Study');
    const made = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Treasure').map((id) => t.sc.state.objects[id]!.controller);
    expect([library(t, 0), made]).toStrictEqual([3, [1, 1]]);
  });
});
