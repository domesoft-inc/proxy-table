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

describe("a target of an opponent's choice that has to go with the one the controller chose (CR 601.2c)", () => {
  const SAME = "Destroy target artifact and another target creature with the same controller of an opponent's choice.";
  const cup = readCard('Test Cup', 'Artifact', '{9}', '');
  const jar = readCard('Test Jar', 'Artifact', '{9}', '');
  it('what the controller chose is looked at, and the only one that goes with it is taken', () => {
    const t = playedWhole({ battlefield: [[ant], [cup, bee]], hands: [[spell(SAME)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([countNamed(t, 'Test Cup'), countNamed(t, 'Test Bee'), countNamed(t, 'Test Ant')]).toStrictEqual([0, 0, 1]);
  });
  it('of several that go with it the opponent chooses, and is offered no other', () => {
    const t = playedWhole({ battlefield: [[jar, ant], [cup, bee, cow]], hands: [[spell(SAME)], []], libraries: [deck, deck] });
    let offered: string[] = [];
    t.cast(0, 'Test Spell', both(by(0, aimAt(['Test Cup'], [])), by(1, (p, at) => {
      if (p.body.k !== 'targets') return undefined;
      offered = p.body.legal.flat().map((x) => ('obj' in x ? at.names([x.obj])[0]! : '?')).sort();
      const answer: Answer = { k: 'targets', chosen: [[], [{ obj: at.sc.id('Test Cow') }]] };
      expect(validateAnswer(at.sc.state, at.sc.lib, p, answer)).toBe(null);
      return answer;
    })));
    expect(offered).toStrictEqual(['Test Bee', 'Test Cow']);
    expect(['Test Jar', 'Test Ant', 'Test Cup', 'Test Bee', 'Test Cow'].map((n) => countNamed(t, n))).toStrictEqual([1, 1, 0, 1, 0]);
  });
  it('the same where the opponent chooses the first of the two and the controller the second', () => {
    const t = playedWhole({ battlefield: [[jar, ant], [cup, bee]], hands: [[spell("Destroy target artifact of an opponent's choice and another target creature with the same controller.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', by(0, aimAt([], ['Test Bee'])));
    expect(['Test Jar', 'Test Ant', 'Test Cup', 'Test Bee'].map((n) => countNamed(t, n))).toStrictEqual([1, 1, 0, 0]);
  });
  it('the controller is not offered one that nothing goes with', () => {
    const t = playedWhole({ battlefield: [[jar], [cup, bee]], hands: [[spell(SAME)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([countNamed(t, 'Test Jar'), countNamed(t, 'Test Cup'), countNamed(t, 'Test Bee')]).toStrictEqual([1, 0, 0]);
  });
});
