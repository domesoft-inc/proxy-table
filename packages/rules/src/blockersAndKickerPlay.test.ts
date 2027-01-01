// "Can't be blocked except by N or more creatures" (CR 509.1b) and multikicker (CR 702.33c), read
// from invented card text and played.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { viewFor } from './view.js';
import { aimAt, blockChoices, both, countersOf, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const plain = (name: string, pt: string, text = '') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const answerBlocks = (t: PlayTable, by: string[], attacker: string) => {
  const p = t.sc.state.pending!.prompts[0]!;
  return { t: 'answer' as const, prompt: p.id, answer: { k: 'blockers' as const, blocks: by.map((b) => ({ id: t.sc.id(b), attackers: [t.sc.id(attacker)] })) } };
};
const bigTrio = readCard('Test Colossus', 'Creature — Giant', '{4}', "Test Colossus can't be blocked except by three or more creatures.", '6/6');
const guards = [plain('Guard A', '3/3'), plain('Guard B', '3/3'), plain('Guard C', '3/3'), plain('Guard D', '3/3')];

describe("can't be blocked except by N or more creatures", () => {
  it('two may not block it, three may', () => {
    const t = playTable({ battlefield: [[bigTrio], guards] });
    blockChoices(t, [['Test Colossus', 1]]);
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(prompt.body.k === 'blockers' && prompt.body.needs).toStrictEqual({ [t.sc.id('Test Colossus')]: 3 });
    expect(t.d.refuse(1, answerBlocks(t, ['Guard A', 'Guard B'], 'Test Colossus'))).toMatch(/except by 3 or more creatures/);
    t.d.act(1, answerBlocks(t, ['Guard A', 'Guard B', 'Guard C'], 'Test Colossus'));
    expect(t.sc.state.turn.combat?.blockers).toHaveLength(3);
  });

  it('with too few creatures nobody is offered the block', () => {
    const t = playTable({ battlefield: [[bigTrio], guards.slice(0, 2)] });
    expect(Object.values(blockChoices(t, [['Test Colossus', 1]])).flat()).toStrictEqual([]);
  });

  it('for a turn, and the higher of that and menace counts', () => {
    const t = playTable({ battlefield: [[plain('Test Runner', '2/2', 'Menace')], guards], hands: [[readCard('Test Feint', 'Instant', '{R}', "Target creature can't be blocked this turn except by three or more creatures.")], []] });
    t.cast(0, 'Test Feint', aimAt(['Test Runner']));
    blockChoices(t, [['Test Runner', 1]]);
    expect(t.d.refuse(1, answerBlocks(t, ['Guard A', 'Guard B'], 'Test Runner'))).toMatch(/except by 3 or more/);
  });

  it('the computer player blocks with as many as it takes when that brings the attacker down, and never with fewer', () => {
    for (const [n, expected] of [[4, 3], [2, 0]] as const) {
      const t = playTable({ battlefield: [[bigTrio, plain('Test Walker', '1/1')], guards.slice(0, n)] });
      blockChoices(t, [['Test Colossus', 1]]);
      const prompt = t.sc.state.pending?.prompts[0];
      if (prompt?.body.k !== 'blockers') { expect(expected).toBe(0); continue; }
      const a = decide(viewFor(t.sc.state, t.sc.lib, 1), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.5 });
      const blocks = a?.t === 'answer' && a.answer.k === 'blockers' ? a.answer.blocks : [];
      expect(blocks.filter((b) => b.attackers.includes(t.sc.id('Test Colossus')))).toHaveLength(expected);
    }
  });

  it('is read whole or not at all', () => {
    expect(readings(bigTrio)).toStrictEqual(['understood']);
    expect(readings(plain('Test Oddity', '6/6', "Test Oddity can't be blocked except by three or more creatures you like."))).toStrictEqual(['none']);
  });
});

describe('multikicker', () => {
  const times = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  const sentry = readCard('Test Sentry', 'Creature — Golem', '{1}', 'Multikicker {1}\nTest Sentry enters with a +1/+1 counter on it for each time it was kicked.\nWhen Test Sentry enters, it deals 1 damage to each of up to X targets, where X is the number of times it was kicked.', '1/1');
  it('is paid any number of times, counts them as it enters, and in the trigger after', () => {
    expect(readings(sentry)).toStrictEqual(['understood', 'understood', 'understood']);
    const t = playTable({ hands: [[sentry], []], battlefield: [[], [plain('Guard A', '3/3'), plain('Guard B', '3/3')]] });
    const life = t.life(1);
    t.cast(0, 'Test Sentry', both(times(2), aimAt(['Guard A', 1])));
    expect([countersOf(t, 'Test Sentry'), t.sc.find('Guard A').damage, life - t.life(1)]).toStrictEqual([2, 1, 1]);
    const aim = t.asked.find((p) => p.body.k === 'targets');
    expect(JSON.stringify(aim?.body)).toContain('"max":2');
  });

  it('not paid at all: no counter, and nothing to choose', () => {
    const t = playTable({ hands: [[sentry], []], battlefield: [[], [plain('Guard A', '3/3')]] });
    t.cast(0, 'Test Sentry', times(0));
    expect([countersOf(t, 'Test Sentry'), t.sc.find('Guard A').damage, t.sc.find('Test Sentry').zone]).toStrictEqual([0, 0, 'battlefield']);
  });

  it('on a spell it counts for the spell, and "if it was kicked" holds from the first time on (CR 702.33d)', () => {
    const volley = readCard('Test Volley', 'Sorcery', '{R}', 'Multikicker {1}\nYou gain 1 life for each time Test Volley was kicked. If this spell was kicked, draw a card.');
    expect(readings(volley)).toStrictEqual(['understood', 'understood']);
    for (const n of [0, 3]) {
      const t = playTable({ hands: [[volley], []], libraries: [[basic('Forest', 'F1'), basic('Forest', 'F2')], []] });
      const life = t.life(0);
      t.cast(0, 'Test Volley', times(n));
      expect([t.life(0) - life, t.hand(0).length]).toStrictEqual([n, n > 0 ? 1 : 0]);
    }
  });

  it('of another spell it is not read', () => {
    expect(readings(plain('Test Clerk', '1/1', 'Whenever you cast a spell, draw a card for each time it was kicked.'))).toStrictEqual(['none']);
  });
});
