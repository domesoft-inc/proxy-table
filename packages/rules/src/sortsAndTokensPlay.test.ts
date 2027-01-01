// "Creatures you control that are Zombies and/or tokens": two sorts of things, either will do and both count once; and a
// discount for the turn whose X is worked out once, as the ability resolves (CR 608.2h, 611.2d).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const being = (name: string, type: string, text = '', pt = '1/1') => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const size = (t: PlayTable, name: string): (number | null)[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };

describe('two sorts of things, one of them tokens', () => {
  it('a Zombie, a token and a Zombie token each get it once; what is neither does not, nor what an opponent has', () => {
    const wings = readCard('Test Wings', 'Enchantment', '{2}', 'Creatures you control that are Zombies and/or tokens get +1/+1 and have flying.');
    const make = readCard('Test Make', 'Sorcery', '{0}', 'Create a 2/2 black Zombie creature token. Create a 1/1 green Elf creature token.');
    const t = playedWhole({ hands: [[make], []], battlefield: [[wings, being('Ghoul', 'Zombie'), being('Bear', 'Bear')], [being('Foe', 'Zombie')]] });
    t.cast(0, 'Test Make');
    expect([size(t, 'Test Ghoul'), size(t, 'Zombie'), size(t, 'Elf'), size(t, 'Test Bear'), size(t, 'Test Foe')]).toEqual([[2, 2], [3, 3], [2, 2], [1, 1], [1, 1]]);
    expect(['Test Ghoul', 'Elf', 'Test Bear'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).keywords.includes('flying'))).toEqual([true, true, false]);
  });
  it('a creature type and a card type, as an instruction', () => {
    const song = readCard('Test Song', 'Sorcery', '{0}', 'Creatures you control that are Otters and/or enchantments get +1/+1 until end of turn.');
    const t = playedWhole({ hands: [[song], []], battlefield: [[being('Otter', 'Otter'), being('Bear', 'Bear'), readCard('Test Shade', 'Enchantment Creature — Spirit', '{1}', '', '1/1')], []] });
    t.cast(0, 'Test Song');
    expect([size(t, 'Test Otter'), size(t, 'Test Shade'), size(t, 'Test Bear')]).toEqual([[2, 2], [2, 2], [1, 1]]);
  });
  it('colors', () => {
    const rain = readCard('Test Rain', 'Sorcery', '{0}', 'All creatures get -1/-1 until end of turn. Creatures that are green and/or white get an additional -2/-2 until end of turn.');
    const of = (name: string, cost: string) => readCard('Test ' + name, 'Creature — Elk', cost, '', '9/9');
    const t = playedWhole({ hands: [[rain], []], battlefield: [[of('Green', '{G}'), of('Both', '{G}{W}')], [of('Red', '{R}')]] });
    t.cast(0, 'Test Rain');
    expect([size(t, 'Test Green'), size(t, 'Test Both'), size(t, 'Test Red')]).toEqual([[6, 6], [6, 6], [8, 8]]);
  });
});

describe('a discount for the turn of X', () => {
  const scion = being('Scion', 'Human', '{0}: Spells you cast this turn that are white and/or blue cost {X} less to cast, where X is the amount of life you gained this turn.');
  const gain = (name: string) => readCard('Test ' + name, 'Instant', '{0}', 'You gain 3 life.');
  const big = (name: string, cost: string) => readCard('Test ' + name, 'Sorcery', cost, 'You gain 1 life.');
  const paid = (t: PlayTable, name: string): number => { const before = t.sc.state.players[0]!.pool.length; t.cast(0, name); return before - t.sc.state.players[0]!.pool.length; };
  it('is what it was as the ability resolved, for spells of those colors', () => {
    const t = playedWhole({ pools: ['WUR'.repeat(12), ''], hands: [[gain('One'), gain('Two'), big('White', '{5}{W}'), big('Blue', '{5}{U}'), big('Red', '{5}{R}')], []], battlefield: [[scion], []] });
    t.cast(0, 'Test One');
    t.activate(0, 'Test Scion', 0);
    t.cast(0, 'Test Two');
    expect([paid(t, 'Test White'), paid(t, 'Test Blue'), paid(t, 'Test Red')]).toEqual([3, 3, 6]);
  });
  it('with no life gained it changes nothing, also when some is gained after', () => {
    const t = playedWhole({ hands: [[gain('One'), big('White', '{5}{W}')], []], battlefield: [[scion], []] });
    t.activate(0, 'Test Scion', 0);
    t.cast(0, 'Test One');
    expect(paid(t, 'Test White')).toBe(6);
  });
});

it.each(['Creatures you control that are Zombies and tokens get +1/+1.', 'Creatures you control that are tokens and/or have flying get +1/+1.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Enchantment', '{1}', text))).not.toContain('understood');
});

it('a creature or a token with nothing else said of them keeps its plain words', () => {
  const said = written('Test Willow', 'Creature — Treefolk', '{3}', 'Whenever Test Willow attacks, you may sacrifice another creature or a token. When you do, draw a card.', { pt: '3/3' }).extra.map((a) => explainAbility(a)).join(' ');
  expect(said).toContain('sacrifice another creature or a token.');
});
