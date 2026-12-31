// "... that ability triggers an additional time" (CR 603.2d) of a spell's own ability as it is cast, of
// permanents you don't own, of emblems, and caused by a permanent being turned face up (CR 708.8).
import { expect, it } from 'vitest';
import { aimAt, countersOf, playedWhole, readCard, readings } from './testing/play.js';

const relic = (text: string, name = 'Test Relic') => { const c = readCard(name, 'Artifact', '{1}', text); expect(readings(c), text).toEqual(readings(c).map(() => 'understood')); return c; };
const AGAIN = ', that ability triggers an additional time.';
const kill = readCard('Test Kill', 'Instant', '{0}', 'Destroy target creature.');
const ape = readCard('Test Ape', 'Creature — Ape', '{G}', '', '2/2');

it('of a colorless spell you control or another colorless permanent you control', () => {
  const text = 'If a triggered ability of a colorless spell you control or another colorless permanent you control triggers' + AGAIN + '\nWhenever you cast a spell, you gain 1 life.';
  const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{0}', 'When you cast this spell, you gain 10 life.', '1/1');
  const moth = readCard('Test Moth', 'Creature — Moth', '{G}', 'When you cast this spell, you gain 10 life.', '1/1');
  const t = playedWhole({ players: 2, hands: [[golem, moth], []], battlefield: [[relic(text), relic('Whenever you cast a spell, you gain 100 life.', 'Test Horn')], []] });
  t.cast(0, 'Test Golem');
  // Its own ability twice, that of the Horn twice, that of the Relic once: "another".
  expect(t.life(0)).toBe(40 + 20 + 200 + 1);
  t.cast(0, 'Test Moth');
  expect(t.life(0)).toBe(261 + 10 + 200 + 1);
});

it('of a permanent you control but do not own', () => {
  const horn = (name: string) => readCard(name, 'Artifact Creature — Horn', '{0}', 'Whenever you cast a spell, you gain 1 life.', '1/1');
  const take = readCard('Test Take', 'Sorcery', '{0}', 'Gain control of target creature.');
  const t = playedWhole({ players: 2, hands: [[take, kill], []], battlefield: [[relic('If a triggered ability of a permanent you control but don\'t own triggers' + AGAIN), horn('Test Horn'), ape], [horn('Test Pipe')]] });
  t.cast(0, 'Test Take', aimAt(['Test Pipe']));
  expect(t.life(0)).toBe(41);
  t.cast(0, 'Test Kill', aimAt(['Test Ape']));
  expect(t.life(0)).toBe(41 + 1 + 2);
});

it('of ~ or an emblem you own, caused by a creature dying', () => {
  const sword = 'Whenever a creature dies, put a charge counter on ~.\nIf a creature dying causes a triggered ability of ~ or an emblem you own to trigger' + AGAIN + '\n{0}: You get an emblem with "Whenever a creature dies, you gain 1 life."\nWhenever you cast a spell, put a time counter on ~.';
  const t = playedWhole({ players: 2, hands: [[kill], []], battlefield: [[relic(sword), relic('Whenever a creature dies, you gain 10 life.', 'Test Horn'), ape], []] });
  t.activate(0, 'Test Relic', 2);
  t.cast(0, 'Test Kill', aimAt(['Test Ape']));
  expect([countersOf(t, 'Test Relic', 'charge'), countersOf(t, 'Test Relic', 'time'), t.life(0)]).toEqual([2, 1, 40 + 2 + 10]);
});

it('caused by turning a face-down permanent face up', () => {
  const owl = readCard('Test Owl', 'Creature — Bird', '{2}', 'When ~ is turned face up, you gain 1 life.\nWhenever you cast a spell, you gain 10 life.', '1/1');
  const turnUp = readCard('Test Unveil', 'Instant', '{0}', 'Turn target face-down creature face up.');
  const t = playedWhole({ players: 2, hands: [[turnUp], []], battlefield: [[relic('If turning a face-down permanent face up causes a triggered ability of a permanent you control to trigger' + AGAIN), owl], []] });
  t.sc.find('Test Owl').status.faceDown = true;
  const id = t.sc.id('Test Owl');
  t.cast(0, 'Test Unveil', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
  expect(t.life(0)).toBe(42);
});
