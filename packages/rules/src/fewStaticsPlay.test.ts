// Statics and ways of entering that few cards have: from the graveyard, by mana symbols and mana costs, of the untap step, of what may be targeted.
import { expect, it } from 'vitest';
import { aimAt, countNamed, playedWhole, readCard } from './testing/play.js';
import { artifact, basic, creature, placed } from './testing/scenario.js';
import { whyNot } from './casting.js';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';

const size = (t: PlayTable, name: string): (number | null)[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };

it('"each Human you control enters with an additional counter" from the graveyard, and only there (CR 113.6b)', () => {
  const gone = readCard('Fond Farewell', 'Creature — Spirit', '{0}', 'Flying\nAs long as Fond Farewell is in your graveyard, each Human creature you control enters with an additional +1/+1 counter on it.', '5/5');
  const human = (n: string) => creature(n, '{0}', 1, 1, { subtypes: ['Human'] });
  const t = playedWhole({ hands: [[human('Ann'), creature('Ox', '{0}', 2, 2)], [human('Bob')]], graveyards: [[gone, gone], []], turn: { active: 0, step: 'main1', priority: 0 } });
  t.cast(0, 'Ann');
  t.cast(0, 'Ox');
  expect([size(t, 'Ann'), size(t, 'Ox')]).toEqual([[3, 3], [2, 2]]);
  const there = playedWhole({ hands: [[human('Ann')], []], battlefield: [[gone], []] });
  there.cast(0, 'Ann');
  expect(size(there, 'Ann')).toEqual([1, 1]);
  const theirs = playedWhole({ hands: [[human('Ann')], []], graveyards: [[], [gone]] });
  theirs.cast(0, 'Ann');
  expect(size(theirs, 'Ann')).toEqual([1, 1]);
});

it('for each white mana symbol in its mana cost, hybrid ones too; for each different mana cost in the graveyard', () => {
  const light = readCard('Inner Light', 'Enchantment', '{2}{W}', 'Chroma — Each creature you control gets +1/+1 for each white mana symbol in its mana cost.');
  const t = playedWhole({ battlefield: [[light, creature('Knight', '{1}{W}{W}', 1, 1), creature('Mage', '{W/U}{U}', 1, 1), creature('Ox', '{3}', 1, 1)], [creature('Foe', '{W}', 1, 1)]] });
  expect(['Knight', 'Mage', 'Ox', 'Foe'].map((n) => size(t, n)[0])).toEqual([3, 2, 1, 1]);

  const pain = readCard('Sum of Pains', 'Creature — Demon', '{0}', 'Sum of Pains enters with a +1/+1 counter on it for each different mana cost among nonland cards in your graveyard.', '0/0');
  const yard = [artifact('A', '{2}'), artifact('B', '{2}'), artifact('C', '{1}{R}'), artifact('D', '{R}{1}'), creature('E', '{B}{B}', 1, 1), basic('Forest')];
  const p = playedWhole({ hands: [[pain], []], graveyards: [yard, []] });
  p.cast(0, 'Sum of Pains');
  expect(size(p, 'Sum of Pains')).toEqual([3, 3]);
});

it('creature types among creatures already controlled: what enters is not among them', () => {
  const jean = readCard('Grand Captain', 'Legendary Creature — Human', '{0}', 'Faeries you control enter with an additional +1/+1 counter on them for each creature type among non-Borg creatures you already control.', '2/2');
  const t = playedWhole({ hands: [[creature('Pixie', '{0}', 1, 1, { subtypes: ['Faerie'] })], []], battlefield: [[jean, creature('Drone', '{0}', 1, 1, { subtypes: ['Borg', 'Cat'] }), creature('Elfkin', '{0}', 1, 1, { subtypes: ['Elf'] })], []] });
  t.cast(0, 'Pixie');
  expect(size(t, 'Pixie')).toEqual([3, 3]);
});

it('"you can\'t untap more than one land during your untap step" is for its controller alone', () => {
  const worm = readCard('Slow Wurm', 'Creature — Wurm', '{0}', "You can't untap more than one land during your untap step.", '6/5');
  const wood = (n: string) => placed(basic('Forest', n), { tapped: true });
  const lib = () => Array.from({ length: 9 }, () => basic('Island'));
  const t = playedWhole({ battlefield: [[worm, wood('A'), wood('B')], [wood('C'), wood('D')]], libraries: [lib(), lib()], turn: { active: 0, step: 'end', priority: 0 } });
  const tapped = (names: string[]): number => names.filter((n) => t.sc.find(n).status.tapped).length;
  t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 4000);
  expect([tapped(['A', 'B']), tapped(['C', 'D'])]).toEqual([2, 0]);
  t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1', 4000);
  expect(tapped(['A', 'B'])).toBe(1);
});

it('an untapped creature is no target as it is cast, and may be one afterwards (CR 601.2c, 608.2b)', () => {
  const hold = readCard('Firm Hold', 'Enchantment — Aura', '{3}{U}', "Enchant creature\nYou can't choose an untapped creature as this spell's target as you cast it.\nYou control enchanted creature.");
  const none = playedWhole({ hands: [[hold], []], battlefield: [[], [creature('Ox', '{0}', 2, 2)]] });
  expect(whyNot(none.sc.state, none.sc.lib, 0, none.sc.id('Firm Hold'))).toEqual(['There is nothing legal for it to target.']);
  const t = playedWhole({ hands: [[hold], []], battlefield: [[], [creature('Ox', '{0}', 2, 2), placed(creature('Elk', '{0}', 2, 2), { tapped: true })]] });
  t.put(0, 'Firm Hold', aimAt(['Elk']));
  const asked = t.asked.concat(t.sc.state.pending?.prompts ?? []).find((p) => p.body.k === 'targets');
  if (asked) expect(JSON.stringify(asked.body)).not.toContain(t.sc.id('Ox'));
  t.sc.find('Elk').status.tapped = false;
  t.settle();
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Elk')).controller).toBe(0);
});

it('damage prevented is drawn by whoever controls the source, for each source apart', () => {
  const swans = readCard('Calm Swans', 'Creature — Bird', '{0}', "Flying\nIf a source would deal damage to Calm Swans, prevent that damage. The source's controller draws cards equal to the damage prevented this way.", '4/3');
  const bolt = readCard('Plain Bolt', 'Instant', '{R}', 'Plain Bolt deals 3 damage to any target.');
  const t = playedWhole({ hands: [[], [bolt]], battlefield: [[swans], []], libraries: [[], Array.from({ length: 9 }, () => basic('Island'))], turn: { active: 1, step: 'main1', priority: 1 } });
  t.cast(1, 'Plain Bolt', aimAt(['Calm Swans']));
  expect([t.hand(1).length, countNamed(t, 'Calm Swans')]).toEqual([3, 1]);
  readCard('Secret Lord', 'Legendary Creature — Vampire', '{0}', 'If Secret Lord would deal combat damage to a player, instead put that many +1/+1 counters on Secret Lord and that player mills that many cards.', '5/5');
});
