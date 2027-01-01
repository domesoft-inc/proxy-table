// Targets of an opponent's choice (aims.ts): "another target" looks at what the controller chose, and none chosen is an answer.
import { describe, expect, it } from 'vitest';
import type { Answer, Prompt } from './prompts.js';
import { validateAnswer } from './answers.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const [ant, bee, cow] = ['Test Ant', 'Test Bee', 'Test Cow'].map((n) => creature(n, '{G}', 1, 1)) as [ReturnType<typeof creature>, ReturnType<typeof creature>, ReturnType<typeof creature>];
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{R}', text);
const by = (seat: number, c: Chooser): Chooser => (p, t) => (p.seat === seat ? c(p, t) : undefined);
const targets = (t: PlayTable, seat: number): Prompt[] => t.asked.filter((p) => p.seat === seat && p.body.k === 'targets');

describe('another target in one sentence with the first', () => {
  it('is another one (CR 115.3)', () => {
    const t = playedWhole({ battlefield: [[], [ant, bee, cow]], hands: [[spell('Destroy target creature and another target creature.')], []], libraries: [deck, deck] });
    const bad: (string | null)[] = [];
    t.cast(0, 'Test Spell', (p, at) => {
      const a = { obj: at.sc.id('Test Ant') };
      if (p.body.k === 'targets') bad.push(validateAnswer(at.sc.state, at.sc.lib, p, { k: 'targets', chosen: [[a], [a]] }));
      return undefined;
    });
    expect([bad.length, bad[0] === null, countNamed(t, 'Test Ant') + countNamed(t, 'Test Bee') + countNamed(t, 'Test Cow')]).toStrictEqual([1, false, 1]);
  });
});

describe("a target of an opponent's choice", () => {
  const ANOTHER = "Destroy target creature and another target creature of an opponent's choice.";
  it('is another than the one the controller chose (CR 115.3, 601.2c)', () => {
    const t = playedWhole({ battlefield: [[ant], [bee, cow]], hands: [[spell(ANOTHER)], []], libraries: [deck, deck] });
    const bad: (string | null)[] = [];
    t.cast(0, 'Test Spell', both(by(0, aimAt(['Test Ant'], [])), by(1, (p, at) => {
      if (p.body.k !== 'targets') return undefined;
      const same: Answer = { k: 'targets', chosen: [[], [{ obj: at.sc.id('Test Ant') }]] };
      bad.push(validateAnswer(at.sc.state, at.sc.lib, p, same));
      return undefined;
    })));
    expect(bad).toHaveLength(1);
    expect(bad[0]).not.toBe(null);
    expect([ant, bee, cow].map((c) => countNamed(t, c.card.name))).toStrictEqual([0, 0, 1]);
  });
  it('the controller is not offered the one that would leave the opponent none', () => {
    const t = playedWhole({ battlefield: [[ant], [bee]], hands: [[spell("Destroy target creature and another target creature of an opponent's choice they control.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    const body = targets(t, 0)[0]!.body;
    expect(body.k === 'targets' && body.legal[0]!.length).toBe(1);
    expect([countNamed(t, 'Test Ant'), countNamed(t, 'Test Bee')]).toStrictEqual([0, 0]);
  });
  it.each([[[], 1], [['Test Bee'], 0]] as const)('up to one: %j is an answer, asked for once', (chosen, left) => {
    const t = playedWhole({ battlefield: [[], [ant, bee]], hands: [[spell("Destroy up to one target creature of an opponent's choice.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', by(1, aimAt([...chosen])));
    expect([targets(t, 1).length, countNamed(t, 'Test Bee'), countNamed(t, 'Test Ant')]).toStrictEqual([1, left, 1]);
  });
});
