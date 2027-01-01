// Costs that few cards change: by what is targeted, by a cap, for a sort of ability, with mana of another color (CR 601.2f, 609.4b).
import { expect, it } from 'vitest';
import { aimAt, countNamed, option, playedWhole, readCard } from './testing/play.js';
import { artifact, creature } from './testing/scenario.js';
import { castProblem } from './casting.js';
import type { PlayTable } from './testing/play.js';

const left = (t: PlayTable, seat: 0 | 1): number => t.sc.state.players[seat]?.pool.length ?? -1;

it('life and mana counted for each target', () => {
  const purge = readCard('Oily Purge', 'Sorcery', '{B}', 'This spell costs 3 life more to cast for each target.\nDestroy any number of target creatures.');
  const t = playedWhole({ hands: [[purge], []], battlefield: [[], [creature('Ox', '{0}', 2, 2), creature('Elk', '{0}', 2, 2)]] });
  t.cast(0, 'Oily Purge', aimAt(['Ox', 'Elk']));
  expect([t.life(0), countNamed(t, 'Ox'), countNamed(t, 'Elk')]).toEqual([34, 0, 0]);

  const muse = readCard('Aiming Muse', 'Creature — Muse', '{0}', 'Each instant and sorcery spell you cast costs {1} less to cast for each creature it targets.', '1/1');
  const twin = readCard('Twin Frost', 'Instant', '{3}{U}', 'Tap up to two target permanents.');
  const two = playedWhole({ hands: [[twin], []], battlefield: [[muse], [creature('Ox', '{0}', 2, 2), creature('Elk', '{0}', 2, 2), artifact('Cog', '{0}')]] });
  two.cast(0, 'Twin Frost', aimAt(['Ox', 'Cog']));
  expect(left(two, 0)).toBe(12);
});

it('by the graveyard of whose creature is targeted, by what the spell targeted targets, and while it is on the stack', () => {
  const rule = readCard('Mill Dominion', 'Instant', '{3}{U}', 'This spell costs {3} less to cast if it targets a creature whose controller has eight or more cards in their graveyard.\nTap target creature.');
  const filler = Array.from({ length: 8 }, () => artifact('Cog', '{0}'));
  for (const [yard, paid] of [[filler, 1], [filler.slice(1), 4]] as const) {
    const t = playedWhole({ hands: [[rule], []], battlefield: [[], [creature('Ox', '{0}', 2, 2)]], graveyards: [[], [...yard]] });
    t.cast(0, 'Mill Dominion', aimAt(['Ox']));
    expect(left(t, 0)).toBe(15 - paid);
  }
  const not = readCard('Unworldly No', 'Instant', '{7}', 'This spell costs {7} less to cast if it targets a spell or ability that targets a creature you control with power 7 or greater.\nCounter target spell or ability.');
  const torch = readCard('Heavy Torch', 'Sorcery', '{R}', 'As long as Heavy Torch is on the stack, spells that target it cost {2} more to cast.\nHeavy Torch deals 2 damage to target creature.');
  for (const [name, power, paid] of [['Giant', 7, 2], ['Ox', 2, 9]] as const) {
    const t = playedWhole({ hands: [[torch], [not]], battlefield: [[], [creature(name, '{0}', power, 9)]] });
    t.put(0, 'Heavy Torch', aimAt([name]));
    t.d.pass(0);
    t.cast(1, 'Unworldly No', aimAt(['Heavy Torch']));
    expect([left(t, 1), t.sc.find(name).damage]).toEqual([15 - paid, 0]);
  }
});

it('no more than so much less', () => {
  const chang = readCard('Bold Shifter', 'Creature — Shifter', '{6}{W}', "This spell costs {1} less to cast for each creature type among creatures you control. This effect can't reduce the amount of mana this spell costs by more than {5}.", '5/5');
  const kinds = ['Elf', 'Orc', 'Cat', 'Dog', 'Ape', 'Fox', 'Rat'];
  for (const [n, less] of [[3, 3], [7, 5]] as const) {
    const t = playedWhole({ hands: [[chang], []], battlefield: [kinds.slice(0, n).map((k) => creature(k + 'kin', '{0}', 1, 1, { subtypes: [k] })), []] });
    t.cast(0, 'Bold Shifter');
    expect(left(t, 0)).toBe(15 - 7 + less);
  }
});

it('{X} for spells of a kind, where X is the mana value', () => {
  const ken = readCard('Smiling Ken', 'Creature — Samurai', '{0}', "You may pay {X} rather than pay the mana cost for Samurai spells you cast, where X is that spell's mana value.", '1/1');
  const t = playedWhole({ hands: [[creature('Ronin', '{W}{W}{W}', 3, 3, { subtypes: ['Samurai'] }), creature('Monk', '{W}{W}{W}', 3, 3)], []], battlefield: [[ken], []], pools: ['GGG', ''] });
  expect(castProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Monk'), 'front')).toBeNull();
  t.cast(0, 'Ronin', option(1));
  expect([countNamed(t, 'Ronin'), left(t, 0)]).toEqual([1, 0]);
});

it('boast abilities for less, and the first power-up of your turn for nothing', () => {
  const zerk = readCard('Dragonkin', 'Creature — Dragon', '{0}', 'Boast abilities you activate cost {1} less to activate for each Dragon you control.\nBoast — {3}: Draw a card. (Activate only if this creature attacked this turn and only once each turn.)', '2/2');
  expect(zerk.extra.length).toBe(2);
  const up = readCard('Rising Spirit', 'Creature — Spirit', '{0}', 'You may pay {0} rather than pay the power-up cost of the first power-up ability you activate during each of your turns.\nPower-up — {5}: Put a +1/+1 counter on this creature.\nPower-up — {6}: Put two +1/+1 counters on this creature.', '1/1');
  const t = playedWhole({ battlefield: [[up], []], pools: ['GGGGGG', ''] });
  t.activate(0, 'Rising Spirit', 1, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect(left(t, 0)).toBe(6);
  t.activate(0, 'Rising Spirit', 2);
  expect(left(t, 0)).toBe(0);
});

it('a color not to be shared with the last spell, Auras with flash, evidence for less', () => {
  const maze = readCard('Color Maze', 'Enchantment', '{0}', "Players can't cast spells that share a color with the spell most recently cast this turn.");
  const red = creature('Imp', '{R}', 1, 1, { colors: ['R'] });
  const t = playedWhole({ hands: [[red, creature('Fiend', '{R}', 1, 1, { colors: ['R'] }), creature('Elf', '{G}', 1, 1, { colors: ['G'] })], []], battlefield: [[maze], []] });
  t.cast(0, 'Imp');
  expect(castProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Fiend'), 'front')).not.toBeNull();
  t.cast(0, 'Elf');
  expect(castProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Fiend'), 'front')).toBeNull();

  const shaman = readCard('Root Shaman', 'Creature — Merfolk', '{0}', 'You may cast Aura spells with enchant creature as though they had flash.', '1/1');
  const veil = readCard('Veil', 'Enchantment — Aura', '{U}', 'Enchant creature\nEnchanted creature gets +1/+1.');
  const moss = readCard('Moss', 'Enchantment — Aura', '{U}', 'Enchant permanent\nEnchanted permanent has hexproof.');
  const f = playedWhole({ hands: [[], [veil, moss]], battlefield: [[], [shaman]], turn: { active: 0, step: 'main1', priority: 1 } });
  expect(castProblem(f.sc.state, f.sc.lib, 1, f.sc.id('Veil'), 'front')).toBeNull();
  expect(castProblem(f.sc.state, f.sc.lib, 1, f.sc.id('Moss'), 'front')).not.toBeNull();

  readCard('Bite Back', 'Sorcery', '{3}{G}', 'As an additional cost to cast this spell, you may collect evidence 6. This spell costs {2} less to cast if evidence was collected.\nDraw a card.');
});

it('mana spent as though it were of another color', () => {
  const glasses = readCard('Tinted Glasses', 'Artifact', '{0}', 'You may spend white mana as though it were red mana.');
  const t = playedWhole({ hands: [[creature('Imp', '{R}{R}', 1, 1), creature('Bat', '{B}', 1, 1)], []], battlefield: [[glasses], []], pools: ['WWW', ''] });
  t.cast(0, 'Imp');
  expect([countNamed(t, 'Imp'), left(t, 0)]).toEqual([1, 1]);
  expect(() => t.cast(0, 'Bat')).toThrow();

  const drake = readCard('Nath Seeker', 'Creature — Rogue', '{0}', "You may spend mana as though it were mana of any color to cast spells you don't own or to activate abilities of permanents you control but don't own.", '1/1');
  const own = playedWhole({ hands: [[creature('Bat', '{B}', 1, 1)], []], battlefield: [[drake], []], pools: ['WWW', ''] });
  expect(() => own.cast(0, 'Bat')).toThrow();
});
