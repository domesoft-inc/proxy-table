// Choices and designations: findings put off from a review of the engine.
import { expect, it } from 'vitest';
import { hasStory } from './blessing.js';
import { chosenWords } from './chosen.js';
import { playTable, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

it('an enduring story where no card says storied and a permanent has it all the same (CR 702.195a)', () => {
  const lord = (name: string): CardSpec => readCard(name, 'Legendary Artifact', '{1}', '');
  for (const n of [2, 3]) {
    const t = playTable({ battlefield: [['Test A', 'Test B', 'Test C'].slice(0, n).map(lord), []] });
    t.d.act(0, { t: 'fix', op: { op: 'keyword', obj: t.sc.id('Test A'), kw: 'storied', grant: true, until: 'permanent' } });
    t.d.act(0, { t: 'fix', op: { op: 'addMana', seat: 0, mana: ['C'] } });
    t.settle();
    expect(hasStory(t.sc.state, 0)).toBe(n === 3);
  }
});

it('modes worth more than there are modes: what they may be worth stays five (CR 700.2i)', () => {
  const spell = readCard('Test Season', 'Sorcery', '{0}', 'Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P}{P}{P} — You gain 3 life.\n{P}{P}{P}{P} — You gain 4 life.');
  const t = playedWhole({ hands: [[spell], []] });
  let max = 0;
  t.cast(0, 'Test Season', (p) => { if (p.body.k !== 'modes') return undefined; max = p.body.max; return { k: 'modes', modes: [1] }; });
  expect([max, t.life(0)]).toStrictEqual([5, 44]);
});

it('both players a permanent had chosen are told', () => {
  expect([chosenWords({ player: 0, second: 1 }), chosenWords({ player: 1 }), chosenWords({ color: 'G', player: 0, second: 2 })]).toStrictEqual(['player 1 and player 2', 'player 2', 'green, player 1 and player 3']);
});
