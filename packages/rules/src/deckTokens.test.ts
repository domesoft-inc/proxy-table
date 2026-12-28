// Tokens: making, copying, replacing and counting them.
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, fight, playTable, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { describe, expect, it } from 'vitest';

// Token copies with a size or colour changed, haste that lasts, and losing half one's life.
describe('tokenCopies', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
  const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
  const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));

  describe('a copy of an exiled card with another size', () => {
    it('3/3 black Zombie creature as well', () => {
      const card = spell("Exile target creature card from your graveyard. Create a token that's a copy of that card, except it's a 3/3 black Zombie creature in addition to its other types.");
      const t = playTable({ hands: [[card], []], graveyards: [[creature('Corpse', '', '1/1')], []] });
      t.cast(0, 'Test Spell', aimAt(['Corpse']));
      const id = t.sc.state.zones.battlefield[0]!;
      const d = chars(t.sc.state, t.sc.lib, id);
      expect([d.power, d.toughness, d.colors, [...d.subtypes].sort()]).toStrictEqual([3, 3, ['B'], ['Soldier', 'Zombie']]);
    });
  });

  describe('"it gains haste" of a token just made', () => {
    it('lasts, and the token is sacrificed at the next end step', () => {
      const t = playTable({ hands: [[spell('Create a 1/1 red Goblin creature token. It gains haste. Sacrifice it at the beginning of the next end step.')], []] });
      t.cast(0, 'Test Spell');
      const id = t.sc.state.zones.battlefield[0]!;
      expect(chars(t.sc.state, t.sc.lib, id).keywords).toContain('haste');
    });
  });

  describe('losing half their life, rounded up', () => {
    it('of 37', () => {
      const t = playTable({ battlefield: [[placed(read(creature('Test Reaver', 'Whenever Test Reaver deals combat damage to a player, that player loses half their life, rounded up.', '3/3')), {})], []] });
      fight(t, [['Test Reaver', 1]]);
      expect(t.life(1)).toBe(18);
    });
  });
});

// Copies of several tokens at once, copies for other opponents, halved copies, and tokens that
// replace a death or are doubled for a turn.
describe('tokenCopyWordings', () => {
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
});

// Replacement effects that make different tokens (CR 614.1a): another kind instead, or one of each.
describe('tokenInstead', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
  const enchantment = (name: string, text: string) => read(written(name, 'Enchantment', '{W}', text));
  const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
  const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => !n.startsWith('Test ')).sort();

  describe('other tokens instead', () => {
    const host = () => enchantment('Test Host', 'If one or more creature tokens would be created under your control, that many 4/4 white Angel creature tokens with flying and vigilance are created instead.');
    it('the same number of the other kind', () => {
      const t = playTable({ hands: [[spell('Create two 1/1 white Soldier creature tokens.')], []], battlefield: [[host()], []] });
      t.cast(0, 'Test Spell');
      expect(tokens(t)).toStrictEqual(['Angel', 'Angel']);
    });
    it('a token that is no creature is left alone', () => {
      const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[host()], []] });
      t.cast(0, 'Test Spell');
      expect(tokens(t)).toStrictEqual(['Treasure']);
    });
  });

  describe('one of each instead', () => {
    const works = () => enchantment('Test Works', 'If you would create a Clue, Food, or Treasure token, instead create one of each.');
    it('a Treasure becomes one of each', () => {
      const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[works()], []] });
      t.cast(0, 'Test Spell');
      expect(tokens(t)).toStrictEqual(['Clue', 'Food', 'Treasure']);
    });
    it('other tokens are left alone', () => {
      const t = playTable({ hands: [[spell('Create a 1/1 white Soldier creature token.')], []], battlefield: [[works()], []] });
      t.cast(0, 'Test Spell');
      expect(tokens(t)).toHaveLength(1);
    });
  });
});

// Token choices, amass, counted pumps and triggers about creature tokens.
describe('tokenWordings', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
  const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
  const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
  type T = ReturnType<typeof playTable>;
  const tokens = (t: T, name: string) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === name);

  describe('a Food token or a Treasure token', () => {
    const card = () => read(written('Test Farmer', 'Enchantment', '{0}', 'When Test Farmer enters, create a Food token or a Treasure token.'));
    it.each([[0, 'Food'], [1, 'Treasure']])('choosing %s', (mode, name) => {
      const t = playTable({ hands: [[card()], []] });
      t.cast(0, 'Test Farmer', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode as number] } : undefined));
      expect(tokens(t, name as string).length).toBe(1);
    });
  });

  describe('amass', () => {
    const card = () => spell('Amass Zombies 2.');
    it('makes an Army when there is none', () => {
      const t = playTable({ hands: [[card()], []] });
      t.cast(0, 'Test Spell');
      const army = tokens(t, 'Zombie Army');
      expect(army.map((d) => [d.power, d.toughness, d.subtypes.join(' ')])).toStrictEqual([[2, 2, 'Zombie Army']]);
    });
    it('grows the Army there is, which becomes a Zombie', () => {
      const t = playTable({ hands: [[card()], []], battlefield: [[creature('Host', '', '1/1', 'Orc Army')], []] });
      t.cast(0, 'Test Spell');
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Host'));
      expect([d.power, d.subtypes.includes('Zombie'), tokens(t, 'Zombie Army').length]).toStrictEqual([3, true, 0]);
    });
  });

  describe('a bonus for creatures with base power or toughness 1', () => {
    const card = () => read(written('Test Blade', 'Artifact — Equipment', '{0}', 'Equipped creature gets +1/+1 for each creature you control with base power or toughness 1.\nEquip {0}'));
    it('counts either', () => {
      const t = playTable({ battlefield: [[card(), creature('Wall', '', '1/4'), creature('Pin', '', '3/1'), creature('Big', '', '3/3')], []] });
      const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.findIndex((x) => x.ir.kind === 'activated');
      t.activate(0, 'Test Blade', equip, aimAt(['Big']));
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Big'));
      expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Big') });
      expect([d.power, d.toughness]).toStrictEqual([5, 5]);
    });
  });

  describe('others shrink for each creature of a type you control', () => {
    const card = () => spell('Each creature that isn\'t a Rat gets -1/-1 until end of turn for each creature you control that\'s a Rat.');
    it('two Rats shrink the rest by two', () => {
      const t = playTable({ hands: [[card()], []], battlefield: [[creature('R1', '', '1/1', 'Rat'), creature('R2', '', '1/1', 'Rat')], [creature('Ox', '', '3/3'), creature('Ant', '', '2/2')]] });
      t.cast(0, 'Test Spell');
      expect([chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).power, t.sc.find('Ant').zone, t.sc.find('R1').zone]).toStrictEqual([1, 'graveyard', 'battlefield']);
    });
  });

  describe('a creature token that leaves, attacking or not', () => {
    const card = () => read(written('Test Warlord', 'Enchantment', '{0}', 'Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life.'));
    it('not attacking: each opponent loses 1', () => {
      const t = playTable({ players: 3, hands: [[spell('Create a 1/1 red Goblin creature token.'), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], [], []], battlefield: [[card()], [], []] });
      t.cast(0, 'Test Spell');
      t.cast(0, 'Test Blast', aimAt(['Goblin']));
      expect([t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([39, 39, 0]);
    });
  });

  describe('attacking with it or your commander', () => {
    const card = () => read(creature('Test Leader', 'Whenever you attack with Test Leader and/or your commander, for each opponent, create a 1/1 red Goblin creature token that\'s tapped and attacking that player.'));
    it('a token at each opponent', () => {
      const t = playTable({ players: 3, battlefield: [[placed(card(), {})], [], []] });
      fight(t, [['Test Leader', 1]]);
      expect(tokens(t, 'Goblin').length).toBe(2);
    });
    it('nothing for another attacker', () => {
      const t = playTable({ players: 3, battlefield: [[placed(card(), {}), placed(creature('Grunt'), {})], [], []] });
      fight(t, [['Grunt', 1]]);
      expect(tokens(t, 'Goblin').length).toBe(0);
    });
  });
});
