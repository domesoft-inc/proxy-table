// A draw in place of one player's scry is finished, its questions with it, before the next player scries (CR 101.4, 614.6, 616.1).
import { expect, it } from 'vitest';
import { playTable, readCard } from './testing/play.js';
import { artifact, creature, placed } from './testing/scenario.js';

const rule = readCard('Test Rule', 'Enchantment', '{1}', 'If you would scry a number of cards, draw that many cards instead.');
const pace = readCard('Test Pace', 'Enchantment', '{1}', 'If you would draw a card, you may untap a permanent instead.');
const spell = readCard('Test Spell', 'Sorcery', '{0}', 'Each player scries 1.\nYou gain 1 life.');
const cards = ['A', 'B', 'C'].map((x) => creature('Test Ox ' + x, '{1}', 2, 2));

it.each([[2], [3]])('each of %s players scries, the first drawing instead and asked about that draw', (players) => {
  const t = playTable({ players, hands: [[spell]], battlefield: [[rule, pace, placed(artifact('Test Relic', '{1}'), { tapped: true })]], libraries: Array.from({ length: players }, () => cards) });
  const before = t.hand(0).length;
  const events = t.cast(0, 'Test Spell', (p) => (p.title === 'scrying' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
  const scried = events.flatMap(({ e }) => (e.k === 'scried' ? [e.seat] : []));
  expect(scried).toStrictEqual(Array.from({ length: players - 1 }, (_x, i) => i + 1));
  expect(t.asked.slice(0, 1).map((p) => p.seat)).toStrictEqual([0]);
  expect(t.asked.length).toBeGreaterThan(players - 1);
  expect([t.hand(0).length - before, t.life(0)]).toStrictEqual([0, 41]);
});
