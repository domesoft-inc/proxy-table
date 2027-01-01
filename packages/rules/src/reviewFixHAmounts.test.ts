// Amounts, sizes and conditions: when they are worked out, and of what (CR 608.2c, 608.2h).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, option, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const spell = (text: string, type = 'Instant') => readCard('Test Spell', type, '{0}', text);
const thing = (name: string, text: string, type = 'Enchantment') => readCard(name, type, '{1}', text);
const deck = () => Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const understood = (text: string, type = 'Sorcery', cost = '{1}'): boolean => readings(written('Test Spell', type, cost, text, type === 'Creature' ? { pt: '2/2' } : {})).every((c) => c === 'understood');
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const ox = creature('Ox', '{1}{R}', 3, 9);

it('a size defined only on the battlefield is the printed one anywhere else (CR 604.3a)', () => {
  const herd = readCard('Herd', 'Creature — Test', '{1}', "As long as Herd is on the battlefield, Herd's power and toughness are each equal to the number of creatures you control.", '1/1');
  const other = creature('Elk', '{1}', 2, 2);
  const there = playedWhole({ battlefield: [[herd, other, ox], []] });
  const gone = playedWhole({ battlefield: [[other, other, ox], []], graveyards: [[herd], []] });
  expect([size(there, 'Herd'), size(gone, 'Herd')]).toStrictEqual([[3, 3], [1, 1]]);
});

describe('"if it shares a color with a creature you control" (CR 105.2)', () => {
  const kill = spell('Destroy target creature if it shares a color with a creature you control.');
  it.each([['your only red creature', '{R}', 'graveyard'], ['a colorless one', '{1}', 'battlefield']])('%s', (_what, cost, zone) => {
    const t = playedWhole({ battlefield: [[creature('Elk', cost, 2, 2)], []], hands: [[kill], []] });
    t.cast(0, 'Test Spell', aimAt(['Elk']));
    expect(t.sc.find('Elk').zone).toBe(zone);
  });
  it("an opponent's red creature with none of yours", () => {
    const t = playedWhole({ battlefield: [[], [ox]], hands: [[kill], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(t.sc.find('Ox').zone).toBe('battlefield');
  });
});

describe('doubling a life total (CR 701.10d)', () => {
  it.each([[-3, -6], [7, 14], [0, 0]])('of %i, by its controller, makes it %i', (from, to) => {
    const charm = thing('Charm', "Enchant creature\nWhenever enchanted creature becomes tapped, double its controller's life total.", 'Enchantment — Aura');
    const t = playedWhole({ battlefield: [[thing('Ward', "You can't lose the game and your opponents can't win the game."), placed(ox, {}), placed(charm, { attachedTo: 'Ox' })], []], life: [from, 40], hands: [[spell('Tap target creature.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(t.life(0)).toBe(to);
  });
  it.each([[-3, -6], [7, 14]])('of %i, as a target, makes it %i', (from, to) => {
    const t = playedWhole({ battlefield: [[thing('Ward', "You can't lose the game and your opponents can't win the game.")], []], life: [from, 40], hands: [[spell("Double target player's life total.")], []] });
    t.cast(0, 'Test Spell', aimAt([0]));
    expect(t.life(0)).toBe(to);
  });
});

describe('"Counter target spell if it has the same mana value as the discarded card."', () => {
  const sage = readCard('Sage', 'Creature — Test', '{1}', '{2}{U}, Discard a card: Counter target spell if it has the same mana value as the discarded card.', '1/1');
  it.each([['{1}{G}', 'graveyard'], ['{G}', 'battlefield']])('any spell is a target, and a discarded card of %s is compared as it resolves', (cost, zone) => {
    const t = playedWhole({ battlefield: [[], [sage]], hands: [[ox], [creature('Cub', cost, 1, 1)]] });
    t.put(0, 'Ox');
    t.d.pass(0);
    t.activate(1, 'Sage', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.stack[0] as string }]] } : undefined));
    expect([t.sc.find('Ox').zone, t.hand(1)]).toStrictEqual([zone, []]);
  });
  it('is not read where no card is discarded', () => { expect(understood('{2}{U}: Counter target spell if it has the same mana value as the discarded card.', 'Creature')).toBe(false); });
});

describe('one of two sizes is chosen as it is done (CR 608.2d)', () => {
  it.each([[0, [1, 9]], [1, [3, 1]]])('base power or base toughness: %i', (at, now) => {
    const t = playedWhole({ battlefield: [[], [ox]], hands: [[spell('Until end of turn, target creature has base power 1 or base toughness 1.')], []] });
    t.put(0, 'Test Spell', aimAt(['Ox']));
    t.settle(option(at));
    expect([t.asked.filter((p) => p.body.k === 'modes').length, size(t, 'Ox')]).toStrictEqual([1, now]);
  });
  it('4/1 or 1/4', () => {
    const t = playedWhole({ battlefield: [[readCard('Imp', 'Creature — Test', '{1}', "{1}: Imp's base power and toughness become 4/1 or 1/4 until end of turn.", '2/2')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Imp'), ability: 0 });
    while (t.sc.state.casting) t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: t.sc.state.pending!.prompts[0]!.default! });
    expect([t.sc.state.zones.stack.length, size(t, 'Imp')]).toStrictEqual([1, [2, 2]]);
    t.settle(option(1));
    expect([t.asked.filter((p) => p.body.k === 'modes').length, size(t, 'Imp')]).toStrictEqual([1, [1, 4]]);
  });
});

describe('counters of a kind removed this way (CR 608.2c)', () => {
  it.each([
    ['Remove all counters from target permanent. Draw a card for each +1/+1 counter removed this way.', false],
    ['Remove all counters from target permanent. You gain life equal to the number of +1/+1 counters removed this way.', false],
    ['Remove all counters from target permanent. If one or more charge counters were removed this way, draw a card.', false],
    ['Remove all counters from target permanent. Draw a card for each counter removed this way.', true],
    ['Remove all +1/+1 counters from target permanent. Draw a card for each +1/+1 counter removed this way.', true],
    ['Remove all +1/+1 counters from target permanent. Draw a card for each charge counter removed this way.', false],
  ])('%s', (text, is) => { expect(understood(text)).toBe(is); });
  it.each([['+1/+1', true], ['charge', false]])('paid as a cost, and asked for as %s', (kind, is) => {
    expect(understood('Remove all +1/+1 counters from Test Spell: Draw a card for each ' + kind + ' counter removed this way.', 'Creature')).toBe(is);
  });
  it('of the kind that was taken', () => {
    const t = playedWhole({ battlefield: [[placed(ox, { counters: { '+1/+1': 1, charge: 2 } })], []], libraries: [deck(), deck()], hands: [[spell('Remove all +1/+1 counters from target creature. Draw a card for each +1/+1 counter removed this way.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(t.hand(0)).toHaveLength(1);
  });
});

it('"with total mana value X or less from among them" is the X announced (CR 107.3a)', () => {
  const words = 'Exile the top four cards of your library. You may put any number of permanent cards with total mana value X or less from among them onto the battlefield.';
  const card = readCard('Test Spell', 'Sorcery', '{X}', words);
  const t = playedWhole({ libraries: [[creature('Ant', '{1}', 1, 1), creature('Bee', '{2}', 1, 1), creature('Cow', '{4}', 1, 1), basic('Forest')], deck()], hands: [[card], []] });
  let offered: string[] = [];
  t.cast(0, 'Test Spell', both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined), (p) => {
    if (p.body.k !== 'chooseObjects') return undefined;
    offered = t.names(p.body.from).sort();
    return { k: 'chooseObjects', objs: p.body.from };
  }));
  expect([offered, t.names(t.sc.state.zones.battlefield).sort()]).toStrictEqual([['Ant', 'Bee', 'Forest'], ['Ant', 'Bee', 'Forest']]);
});

describe('"If X is three or more" after "where X is ..."', () => {
  it.each([
    ['Create X 1/1 white Soldier creature tokens, where X is the number of creatures you control. If X is three or more, you gain 5 life.', false],
    ['Destroy X target creatures, where X is the number of creatures you control. If X is three or more, you gain 5 life.', false],
    ["Draw X cards, where X is the number of permanents you've sacrificed this turn. Sacrifice a creature. If X is three or more, you gain 5 life.", false],
    ['All creatures get -X/-X until end of turn, where X is the number of lands you control. If X is three or more, create a 1/1 white Soldier creature token.', true],
    ['Draw X cards, where X is the number of lands you control. If X is three or more, you gain 5 life.', true],
    ["Put X +1/+1 counters on target creature, where X is the number of permanents you've sacrificed this turn. If X is three or more, that creature gains lifelink until end of turn.", true],
  ])('%s', (text, is) => { expect(understood(text)).toBe(is); });
});
