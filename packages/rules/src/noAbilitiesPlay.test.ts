// "Creatures with no abilities", "creatures with abilities" (CR 113.3): printed and given ones alike, read or not.
import { expect, it } from 'vitest';
import { blockChoices, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';

const being = (name: string, text = '', type = 'Creature — Bear') => readCard('Test ' + name, type, '{G}', text, '2/2');
const rule = (text: string) => { const c = readCard('Test Lodge', 'Enchantment', '{0}', text); expect(readings(c), text).toEqual(readings(c).map(() => 'understood')); return c; };
const bear = being('Bear');
const flyer = being('Kite', 'Flying');
/** One the engine cannot read is an ability all the same. */
const odd = written('Test Riddle', 'Creature — Bear', '{G}', 'Whenever the moon hums, ponder it.', { pt: '2/2' });

it('a creature that has none, was given one, or lost all of them', () => {
  const t = playedWhole({ hands: [[readCard('Test Wings', 'Enchantment', '{0}', 'Bears you control have flying.'), readCard('Test Hush', 'Enchantment', '{0}', 'Creatures you control lose all abilities.')], []],
    battlefield: [[rule('Creatures with no abilities get +2/+2.'), bear, being('Owl', 'Vigilance', 'Creature — Owl'), odd], [being('Ape', '', 'Creature — Ape')]] });
  const powers = () => ['Test Bear', 'Test Owl', 'Test Riddle', 'Test Ape'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power);
  expect(powers()).toEqual([4, 2, 2, 4]);
  t.cast(0, 'Test Wings');
  expect(powers()).toEqual([2, 2, 2, 4]);
  t.cast(0, 'Test Hush');
  expect(powers()[1]).toBe(4);
});

it("can't be blocked by creatures with abilities", () => {
  const t = playedWhole({ hands: [[], []], battlefield: [[rule("Creatures you control with no abilities can't be blocked by creatures with abilities."), bear], [flyer, being('Ape')]] });
  expect(blockChoices(t, [['Test Bear', 1]])).toEqual({ 'Test Ape': ['Test Bear'] });
});

it('a card in a graveyard, and mana for a spell', () => {
  const back = readCard('Test Call', 'Sorcery', '{0}', 'Return target creature card with no abilities from your graveyard to your hand.');
  const grove = readCard('Test Grove', 'Land', '', '{T}: Add {G}. Spend this mana only to cast creature spells with no abilities.');
  expect([...readings(back), ...readings(grove)]).toEqual(['understood', 'understood']);
  const t = playedWhole({ pools: ['', ''], hands: [[back, being('Cub'), being('Finch', 'Flying')], []], graveyards: [[bear, flyer, odd], []], battlefield: [[grove], []] });
  const castable = () => playableActions(t.sc.state, t.sc.lib, 0).flatMap((a) => (a.action.t === 'cast' && a.obj !== null ? [a.obj] : [])).map((id) => t.names([id])[0]).sort();
  expect(castable()).toEqual(['Test Call', 'Test Cub']);
  t.cast(0, 'Test Call', pick('Test Bear'));
  expect(t.names(t.sc.state.zones.graveyard[0]!).sort()).toEqual(['Test Call', 'Test Kite', 'Test Riddle']);
});
