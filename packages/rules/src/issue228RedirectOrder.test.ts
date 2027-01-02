// "The next 2 damage ... is dealt to target creature instead" beside an effect that changes how much damage it is: the affected
// player, or the controller of the affected permanent, says which applies first (CR 616.1, 614.9).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { dealDamage } from './damage.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, type PlayTable } from './testing/play.js';
import { creature, placed, token, type CardSpec } from './testing/scenario.js';

const monk = readCard('Test Monk', 'Creature — Human Monk', '{1}', '{0}: The next 2 damage that would be dealt to Test Monk this turn is dealt to target creature you control instead.', '9/9');
const ox = creature('Test Ox', '{1}', 9, 9);
const rod = readCard('Test Rod', 'Artifact', '{1}', '{0}: Test Rod deals 3 damage to any target.');
const twice = readCard('Test Furnace', 'Enchantment', '{1}', 'If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.');
const more = readCard('Test Torch', 'Enchantment', '{1}', 'If a source would deal damage to a permanent or player, it deals that much damage plus 1 instead.');
const hurt = (t: PlayTable, name: string): number => t.sc.find(name).damage;
/** Seat 1 strikes the Monk, whose controller is seat 0; the answers about the order, first to last. */
function strike(extra: CardSpec[], ...choices: number[]): { t: PlayTable; asked: { seat: number; options: string[] }[] } {
  const t = playTable({ battlefield: [[monk, ox], [rod, ...extra]] });
  const at = (name: string) => ({ k: 'targets' as const, chosen: [[{ obj: t.sc.id(name) }]] });
  t.activate(0, 'Test Monk', 0, () => at('Test Ox'));
  const asked: { seat: number; options: string[] }[] = [];
  t.d.pass(0);
  t.activate(1, 'Test Rod', 0, (p) => {
    if (p.body.k !== 'replacement') return at('Test Monk');
    asked.push({ seat: p.seat, options: p.body.options });
    return { k: 'replacement', choice: choices[asked.length - 1] ?? 0 };
  });
  return { t, asked };
}

it('reads', () => { for (const c of [monk, twice, more]) expect(explainAbility(c.extra[0]!)).toBeTruthy(); });

it('the redirect first: 2 of 3 go to the Ox, and each part is doubled', () => {
  const { t, asked } = strike([twice], 0);
  expect([hurt(t, 'Test Ox'), hurt(t, 'Test Monk')]).toStrictEqual([4, 2]);
  expect(asked).toStrictEqual([{ seat: 0, options: ['the next 2 damage is dealt to Test Ox instead (3 damage from Test Rod to Test Monk)', 'Test Furnace: twice that much instead (3 damage from Test Rod to Test Monk)'] }]);
});

it('the doubling first: 2 of 6 go to the Ox, and neither part is doubled again (CR 614.5)', () => {
  const { t, asked } = strike([twice], 1);
  expect([hurt(t, 'Test Ox'), hurt(t, 'Test Monk'), asked.length]).toStrictEqual([2, 4, 1]);
});

it('two changes: each in its place', () => {
  // Plus 1, then the redirect, then the doubling of both parts.
  const { t, asked } = strike([twice, more], 2, 0);
  expect([hurt(t, 'Test Ox'), hurt(t, 'Test Monk'), asked.length]).toStrictEqual([4, 4, 2]);
});

it('nobody is asked where the order makes no difference, or only one of the two applies', () => {
  expect(strike([]).asked).toStrictEqual([]);
  const wall = readCard('Test Wall', 'Enchantment — Aura', '{1}', "Enchant creature you control\nAll damage that would be dealt to you is dealt to enchanted creature instead.");
  const hit = (boost: CardSpec, choice: number): { asked: number; ox: number; life: number } => {
    const t = playTable({ pools: ['C', ''], hands: [[wall]], battlefield: [[ox, boost], [rod]] });
    t.cast(0, 'Test Wall', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ox') }]] } : undefined));
    const life = t.life(0);
    let asked = 0;
    t.d.pass(0);
    t.activate(1, 'Test Rod', 0, (p) => (p.body.k === 'replacement' ? (asked++, { k: 'replacement', choice }) : { k: 'targets', chosen: [[{ player: 0 }]] }));
    return { asked, ox: hurt(t, 'Test Ox'), life: t.life(0) - life };
  };
  expect(hit(twice, 0)).toStrictEqual({ asked: 0, ox: 6, life: 0 });
  // One that speaks of damage to players applies only as long as it would be dealt to one.
  const you = readCard('Test Curse', 'Enchantment', '{1}', 'If a source would deal damage to a player, it deals double that damage to that player instead.');
  expect(hit(you, 0)).toStrictEqual({ asked: 1, ox: 3, life: 0 });
  expect(hit(you, 1)).toStrictEqual({ asked: 1, ox: 6, life: 0 });
});

it('each of a stack of sources is changed by itself', () => {
  const dealt = (pick: number): [number, number] => {
    const t = playTable({ battlefield: [[monk, ox], [token('Test Imp', 1, 1), more]] });
    t.activate(0, 'Test Monk', 0, () => ({ k: 'targets', chosen: [[{ obj: t.sc.id('Test Ox') }]] }));
    const imp = t.sc.find('Test Imp');
    imp.many = 3;
    dealDamage(t.sc.state, t.sc.lib, [{ src: chars(t.sc.state, t.sc.lib, imp.id), to: { obj: t.sc.id('Test Monk') }, n: 3, sources: 3 }], true, [pick]);
    return [hurt(t, 'Test Ox'), hurt(t, 'Test Monk')];
  };
  // Three deal 2 each: 2 of those 6 go to the Ox. Or 2 of the 3 go there, from two of them, and then each that deals any deals 1 more.
  expect([dealt(1), dealt(0)]).toStrictEqual([[2, 4], [4, 2]]);
});

it('a change that applies before and after the redirect is offered where it alters one that applies only before', () => {
  const wall = readCard('Test Wall', 'Enchantment — Aura', '{1}', 'Enchant creature you control\nAll damage that would be dealt to you is dealt to enchanted creature instead.');
  const curse = readCard('Test Curse', 'Enchantment', '{1}', 'If a source would deal damage to a player, it deals that much damage plus 1 to that player instead.');
  const dealt = (...choices: number[]): [number, string[][]] => {
    const t = playTable({ battlefield: [[ox, placed(wall, { attachedTo: 'Test Ox' }), twice, curse], [rod]] });
    const asked: string[][] = [];
    t.d.pass(0);
    t.activate(1, 'Test Rod', 0, (p) => {
      if (p.body.k !== 'replacement') return { k: 'targets', chosen: [[{ player: 0 }]] };
      asked.push(p.body.options.map((o) => o.split(':')[0]!));
      return { k: 'replacement', choice: choices[asked.length - 1] ?? 0 };
    });
    return [hurt(t, 'Test Ox'), asked];
  };
  // The redirect, then double; 1 more, the redirect, double; double, 1 more, the redirect.
  expect([dealt(0)[0], dealt(2, 0)[0], dealt(1, 1)[0]]).toStrictEqual([6, 8, 7]);
  expect(dealt(1, 1)[1]).toStrictEqual([['Test Wall', 'Test Furnace', 'Test Curse'], ['Test Wall', 'Test Curse']]);
});
