// Copies of several tokens at once, copies for other opponents, halved copies, and tokens that
// replace a death or are doubled for a turn.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, fight, playTable, written } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';

const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const spell = (text: string, name = 'Test Spell') => read(written(name, 'Sorcery', '{0}', text));
const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
type T = ReturnType<typeof playTable>;
const all = (t: T) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
const named = (t: T, name: string) => all(t).filter((d) => d.name === name);
const goblin = () => spell('Create a 1/1 red Goblin creature token.', 'Test Goblin Call');
const squirrel = () => spell('Create a 1/1 green Squirrel creature token.', 'Test Nut Call');

describe('a copy of each token you control', () => {
  const card = () => spell("For each token you control, create a token that's a copy of that permanent.");
  it('doubles them, and leaves other permanents alone', () => {
    const t = playTable({ hands: [[card(), goblin(), squirrel()], []], battlefield: [[creature('Solid')], []] });
    t.cast(0, 'Test Goblin Call'); t.cast(0, 'Test Nut Call'); t.cast(0, 'Test Spell');
    expect([named(t, 'Goblin').length, named(t, 'Squirrel').length, named(t, 'Solid').length]).toStrictEqual([2, 2, 1]);
  });
  it('nothing with no token', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Spell');
    expect(all(t).length).toBe(0);
  });
});

describe('a copy of a token, twice if it is a Squirrel', () => {
  const card = () => read(written('Test Root', 'Enchantment', '{0}', "At the beginning of your end step, create a token that's a copy of target token you control. If that token is a Squirrel, instead create two tokens that are copies of it."));
  it.each([['Test Nut Call', 'Squirrel', 3], ['Test Goblin Call', 'Goblin', 2]])('%s', (call, name, n) => {
    const t = playTable({ hands: [[squirrel(), goblin()], []], battlefield: [[card()], []], libraries: [[creature('L1'), creature('L2')], [creature('M1'), creature('M2')]] });
    t.cast(0, call as string);
    t.d.run((s) => s.turn.step === 'end');
    t.settle();
    expect(named(t, name as string).length).toBe(n);
  });
});

describe('attacking copies of the tokens that entered this turn', () => {
  const card = () => read(creature('Test Singer', "Whenever Test Singer attacks, for each creature token you control that entered this turn, create a tapped and attacking token that's a copy of that token. At the beginning of the next end step, sacrifice those tokens.", '2/4'));
  it('copies only the new token', () => {
    const t = playTable({ hands: [[goblin()], []], battlefield: [[placed(card(), {}), creature('Solid')], []] });
    t.cast(0, 'Test Goblin Call');
    fight(t, [['Test Singer', 1]]);
    expect(named(t, 'Goblin').length).toBeGreaterThanOrEqual(1);
    expect(t.life(1)).toBe(37);
  });
});

describe('a copy of itself for each other opponent', () => {
  const card = () => read(written('Test Lord', 'Legendary Creature — Ninja', '{1}', "Whenever Test Lord attacks a player, for each other opponent, create a token that's a copy of Test Lord tapped and attacking that player, except it isn't legendary. Sacrifice those tokens at end of combat.", { pt: '3/3' }));
  it('one for each opponent it is not attacking', () => {
    const t = playTable({ players: 4, battlefield: [[placed(card(), {})], [], []] });
    fight(t, [['Test Lord', 1]]);
    expect([t.life(1), t.life(2), t.life(3), named(t, 'Test Lord').length]).toStrictEqual([37, 37, 37, 1]);
  });
});

describe('halved copies of a destroyed creature', () => {
  const card = () => spell("Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time.");
  it('two halves, rounded up, for its controller', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[], [creature('Ogre', '', '5/3')]] });
    t.cast(0, 'Test Spell', aimAt(['Ogre']));
    expect(named(t, 'Ogre').map((d) => [d.power, d.toughness, d.controller])).toStrictEqual([[3, 2, 1], [3, 2, 1]]);
  });
  it('none when it does not die', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[], [creature('Rock', 'Indestructible')]] });
    t.cast(0, 'Test Spell', aimAt(['Rock']));
    expect(named(t, 'Rock').length).toBe(1);
  });
});

describe('a death replaced with exile and a token', () => {
  const card = () => read(creature('Test Traitor', 'If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token.', '3/4'));
  it('exiles theirs and makes a Zombie, not for yours', () => {
    const t = playTable({ hands: [[spell('Destroy all creatures with power 2 or less.')], []], battlefield: [[card(), creature('Mine')], [creature('Theirs')]] });
    t.cast(0, 'Test Spell');
    expect([t.sc.find('Theirs').zone, t.sc.find('Mine').zone, named(t, 'Zombie').length]).toStrictEqual(['exile', 'graveyard', 1]);
  });
});

describe('tokens doubled until end of turn', () => {
  const card = () => spell('Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.');
  it('doubles the next ones', () => {
    const t = playTable({ hands: [[card(), goblin()], []] });
    t.cast(0, 'Test Spell'); t.cast(0, 'Test Goblin Call');
    expect(named(t, 'Goblin').length).toBe(2);
  });
});
