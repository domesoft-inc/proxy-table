// Faults found by a ninth round of playing and reading what the reader calls automatic. One play for each, with
// invented cards, on a table that throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, option, playedWhole, readCard, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2', kind = 'Bear'): CardSpec => readCard(name, 'Creature — ' + kind, '{G}', '', pt);
const walker = (name: string, text: string): CardSpec => written(name, 'Legendary Planeswalker — Test', '{3}', text, { loyalty: '5' });
const settledWalkers = (t: PlayTable, ...names: string[]): void => { for (const n of names) t.sc.find(n).counters.loyalty = 5; };
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);

it('"<do this to> target ... at the beginning of the next ...": the target is the ability\'s own, chosen now (CR 601.2c, 603.7c)', () => {
  const t = playedWhole({
    libraries: libraries(),
    battlefield: [[walker('Test Veil', '+1: Up to two other target planeswalkers you control phase out at the beginning of the next end step.'), walker('Test First', '+1: You gain 1 life.'), walker('Test Second', '+1: You gain 1 life.')], []],
  });
  settledWalkers(t, 'Test Veil', 'Test First', 'Test Second');
  t.activate(0, 'Test Veil', 0, aimAt(['Test First', 'Test Second']));
  expect(there(t)).toStrictEqual(['Test Veil', 'Test First', 'Test Second']);
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
  expect(there(t)).toStrictEqual(['Test Veil']);
});

it('"target player draws a card at the beginning of the next turn\'s upkeep": that player, chosen as the spell is cast', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Token Gift', 'Instant', '{U}', 'Choose one —\n• Target player draws a card at the beginning of the next turn\'s upkeep.\n• You gain 1 life.')], []] });
  t.cast(0, 'Test Token Gift', both(option(0), aimAt([1])));
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'draw');
  expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 2]);
});

it('"draw that many cards and add that much {R}" after a discard: the cards discarded, not the damage dealt (CR 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(), hands: [[bear('Test One'), bear('Test Two'), bear('Test Three')], []],
    battlefield: [[written('Test Warleader', 'Creature — Minotaur', '{3}', 'Whenever Test Warleader deals combat damage to a player, you may discard any number of cards. If you do, draw that many cards and add that much {R}. Until end of turn, you don\'t lose this mana as steps and phases end.', { pt: '5/5' })], []],
  });
  fight(t, [['Test Warleader', 1]], [], (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 2) } : say(true)(p, t)));
  expect([t.life(1), t.names(t.sc.state.zones.graveyard[0]!).length, t.hand(0).length, t.sc.state.players[0]!.pool.length]).toStrictEqual([35, 2, 3, 2]);
});

it('"if a creature card is put into a graveyard this way, return it. Sacrifice it at ...": a creature that stayed is not sacrificed', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[written('Test Stone Ox', 'Creature — Ox', '{1}', 'Indestructible', { pt: '2/2' }), bear('Test Cub')], []],
    hands: [[1, 2].map((n) => readCard('Test Wrong Way ' + n, 'Sorcery', '{B}', 'Destroy target creature. If a creature card is put into a graveyard this way, return it to the battlefield under your control. Sacrifice it at the beginning of your next end step.')), []] as never,
  });
  t.cast(0, 'Test Wrong Way 1', aimAt(['Test Stone Ox']));
  t.cast(0, 'Test Wrong Way 2', aimAt(['Test Cub']));
  expect(there(t).sort()).toStrictEqual(['Test Cub', 'Test Stone Ox']);
  advance(t, (s) => s.turn.active === 1);
  expect(there(t)).toStrictEqual(['Test Stone Ox']);
});

it('"whenever a face-down creature you control dies, exile it if it\'s an instant or sorcery card. You may cast that card": that one, and no creature card', () => {
  const play = (top: (i: number) => CardSpec): [string[], string[]] => {
    const t = playedWhole({
      libraries: [Array.from({ length: 9 }, (_x, i) => top(i)), woods()], battlefield: [[readCard('Test Pursuit', 'Enchantment', '{3}', 'Whenever a face-down creature you control dies, exile it if it\'s an instant or sorcery card. You may cast that card until the end of your next turn.')], []],
      hands: [[readCard('Test Mask', 'Sorcery', '{0}', 'Manifest the top card of your library.'), readCard('Test Flood', 'Sorcery', '{0}', 'Destroy all creatures.')], []],
    });
    t.cast(0, 'Test Mask');
    t.cast(0, 'Test Flood');
    const can = viewFor(t.sc.state, t.sc.lib, 0).myActions.flatMap((h) => (h.action.t === 'cast' ? t.names([h.action.obj]) : []));
    return [t.names(t.sc.state.zones.exile), can];
  };
  expect(play((i) => readCard('Test Spell ' + i, 'Instant', '{0}', 'You gain 1 life.'))).toStrictEqual([['Test Spell 0'], ['Test Spell 0']]);
  expect(play((i) => readCard('Test Ox ' + i, 'Creature — Ox', '{0}', '', '1/1'))).toStrictEqual([[], []]);
});

it('"put a counter on enchanted creature if it ... . Otherwise, remove a counter from it": from the creature', () => {
  const t = playedWhole({
    libraries: [woods(), woods()], battlefield: [[readCard('Test Elk', 'Creature — Elk', '{0}', '', '2/2')], []],
    hands: [[readCard('Test Shape', 'Enchantment — Aura', '{0}', 'Enchant creature\nWhen Test Shape enters, put three +1/+1 counters on enchanted creature.\nAt the beginning of your upkeep, put a +1/+1 counter on enchanted creature if it has power 9 or greater. Otherwise, remove a +1/+1 counter from it.')], []],
  });
  t.cast(0, 'Test Shape', aimAt(['Test Elk']));
  advance(t, (s) => s.turn.number > 3 && s.turn.active === 0 && s.turn.step === 'draw');
  expect(t.sc.find('Test Elk').counters['+1/+1']).toBe(2);
});

it('coins of which only heads and tails count are neither won nor lost, unless an effect says so (CR 705.2)', () => {
  const luck = readCard('Test Luck', 'Enchantment', '{0}', 'Whenever you win a coin flip, you gain 1 life.');
  const sure = readCard('Test Sure Coin', 'Enchantment', '{0}', 'The first time you flip one or more coins each turn, those coins come up heads and you win those flips.');
  const texts = ['Flip five coins. Draw a card for each coin that comes up heads.', 'Flip two coins. If both coins come up heads, draw a card. If both coins come up tails, draw two cards.'];
  const play = (text: string, board: CardSpec[], seed: number): { won: number; drawn: number; heads: number } => {
    const t = playedWhole({ seed, libraries: libraries(), battlefield: [board, []], hands: [[readCard('Test Toss', 'Sorcery', '{0}', text)], []] });
    const coins = t.cast(0, 'Test Toss').flatMap(({ e }) => (e.k === 'coin' ? [e] : []));
    return { won: t.life(0) - 40, drawn: t.hand(0).length, heads: coins.filter((c) => c.heads).length };
  };
  for (let seed = 1; seed <= 6; seed++) {
    const five = play(texts[0] as string, [luck], seed);
    expect(five).toMatchObject({ won: 0, drawn: five.heads });
    const two = play(texts[1] as string, [luck], seed);
    expect(two).toMatchObject({ won: 0, drawn: [2, 0, 1][two.heads] });
  }
  expect(play(texts[0] as string, [luck, sure], 1)).toStrictEqual({ won: 5, drawn: 5, heads: 5 });
});

it('"gain control of target permanent an opponent controls. That opponent draws": the one who had it', () => {
  const t = playedWhole({ libraries: libraries(), battlefield: [[], [bear('Test Ox')]], hands: [[readCard('Test Deal', 'Sorcery', '{0}', 'Gain control of target nonland permanent an opponent controls. That opponent draws three cards.')], []] });
  t.cast(0, 'Test Deal', aimAt(['Test Ox']));
  expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).controller, t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 0, 3]);
});
