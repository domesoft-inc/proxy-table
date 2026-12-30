// Two lists of modes in one spell or ability (CR 700.2): each is asked about in turn as it is cast,
// activated or put on the stack, and each carries out its own choices.
import { describe, expect, it } from 'vitest';
import type { AbilityIR, StepIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { Prompt } from './prompts.js';
import { stackTop } from './state.js';
import { aimAt, both, playTable, readings, spellOf, written, type Chooser, type PlayTable } from './testing/play.js';
import { artifact, instant } from './testing/scenario.js';

const man = (n: string) => written(n, 'Creature \u{2014} Soldier', '{1}', '', { pt: '2/2' });
/** Answers the lists in the order they are asked about. */
const inTurn = (...answers: number[][]): Chooser => {
  let at = 0;
  return (p) => (p.body.k === 'modes' ? { k: 'modes', modes: answers[at++] ?? [] } : undefined);
};
const lists = (t: PlayTable) => t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.texts.length] : []));
const gain = (n: number): StepIR => ({ op: 'gainLife', who: 'you', n });
const lose = (n: number): StepIR => ({ op: 'loseLife', who: 'eachOpponent', n });
const list = (steps: StepIR[], more: Partial<Extract<StepIR, { op: 'modal' }>> = {}): StepIR => ({ op: 'modal', min: 1, max: 1, modes: steps.map((s) => ({ steps: [s] })), ...more });
const first = list([gain(1), lose(2), gain(4)]);
const second = list([lose(8), gain(16)]);

describe('a spell with two lists', () => {
  const card = () => written('Test Menu', 'Sorcery', '{1}', 'Choose one or both \u{2014}\n\u{2022} Destroy target creature.\n\u{2022} You gain 2 life.\nChoose one \u{2014}\n\u{2022} Each opponent loses 3 life.\n\u{2022} Destroy target artifact.\n\u{2022} You gain 5 life.');
  const table = () => {
    expect(readings(card())).toStrictEqual(['understood', 'understood']);
    return playTable({ life: [40, 40], hands: [[card()], []], battlefield: [[], [man('Theirs'), written('Test Relic', 'Artifact', '{1}', '')]] });
  };
  const after = (t: PlayTable) => [t.life(0), t.life(1), t.sc.find('Theirs').zone, t.sc.find('Test Relic').zone];

  it.each([
    [[1], [0], [], [42, 37, 'battlefield', 'battlefield']],
    [[1], [2], [], [47, 40, 'battlefield', 'battlefield']],
    [[0], [2], [['Theirs']], [45, 40, 'graveyard', 'battlefield']],
    [[1], [1], [['Test Relic']], [42, 40, 'battlefield', 'graveyard']],
    [[0, 1], [1], [['Theirs'], ['Test Relic']], [42, 40, 'graveyard', 'graveyard']],
  ] as const)('%j from the first and %j from the second', (one, two, targets, did) => {
    const t = table();
    t.cast(0, 'Test Menu', both(inTurn([...one], [...two]), aimAt(...targets.map((g) => [...g]))));
    expect(after(t)).toStrictEqual(did);
    expect(lists(t)).toStrictEqual([2, 3]);
  });

  it('a mode of the first list with no target there is refused before the second is asked about', () => {
    const t = playTable({ hands: [[card()], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Menu'), face: 'front' });
    const prompt = () => t.sc.state.pending?.prompts[0] as Prompt;
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt().id, answer: { k: 'modes', modes: [0] } })).toContain('no legal target');
    t.d.act(0, { t: 'answer', prompt: prompt().id, answer: { k: 'modes', modes: [1] } });
    expect(prompt().body).toMatchObject({ k: 'modes', max: 1 });
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt().id, answer: { k: 'modes', modes: [1] } })).toContain('no legal target');
  });

  it('a list drawn at random is not asked about, and the other is', () => {
    const drawn = playTable({ life: [40, 40], hands: [[instant('Test Menu', '{1}', { abilities: [spellOf('Two lists.', [list([gain(1), gain(1)], { random: true }), second])] })], []] });
    drawn.cast(0, 'Test Menu', inTurn([1]));
    expect([lists(drawn), drawn.life(0), drawn.life(1)]).toStrictEqual([[2], 57, 40]);
  });

  it('the additional costs of the modes chosen from the second list are paid, and not those of the others (CR 601.2f)', () => {
    const cost = (n: number) => ({ mana: [{ kind: 'generic' as const, n }], parts: [] });
    const dear = instant('Test Menu', '{1}', { abilities: [spellOf('Two lists.', [list([gain(1), gain(1)], { costs: [cost(3), null] }), list([lose(8), gain(16)], { costs: [cost(4), cost(2)] })])] });
    for (const [one, two, spent] of [[0, 0, 8], [1, 0, 5], [1, 1, 3]] as const) {
      const t = playTable({ hands: [[dear], []] });
      const before = t.sc.state.players[0]?.pool.length ?? 0;
      t.put(0, 'Test Menu', inTurn([one], [two]));
      expect(before - (t.sc.state.players[0]?.pool.length ?? 0), one + '/' + two).toBe(spent);
    }
  });

  it('one already on the stack in a game saved with one flat list resolves by it', () => {
    const t = table();
    const id = t.put(0, 'Test Menu', inTurn([1], [0]));
    const st = t.sc.state.objects[id]?.stack;
    if (!st) throw new Error('not on the stack');
    expect(st).toMatchObject({ modes: [1], moreModes: [[0]] });
    delete st.moreModes;
    st.modes = [0];
    st.targets = [[{ obj: t.sc.id('Theirs') }]];
    t.settle();
    expect([after(t), lists(t)]).toStrictEqual([[40, 37, 'graveyard', 'battlefield'], []]);
  });
});

describe('a list that no announcement asked about, or that an older save holds', () => {
  const pause = { op: 'may', who: 'you', body: { steps: [gain(100)] } } as unknown as StepIR;
  /** The spell with its first question open, and what its resolution still has to do. */
  const stopped = (steps: StepIR[], choose: Chooser) => {
    const t = playTable({ life: [40, 40], hands: [[instant('Test Menu', '{1}', { abilities: [spellOf('Lists.', steps)] })], []] });
    const id = t.put(0, 'Test Menu', choose);
    return { t, id };
  };
  it('is asked about as it resolves, once, and written down', () => {
    const { t, id } = stopped([second, second], inTurn([0], [0]));
    const st = t.sc.state.objects[id]?.stack;
    if (!st) throw new Error('not on the stack');
    st.moreModes = [];
    t.settle(inTurn([1]));
    expect([lists(t), t.life(0), t.life(1)]).toStrictEqual([[2], 56, 32]);
  });
  it('a resolution begun in a game saved with the bare lists goes on with what was chosen', () => {
    const { t } = stopped([pause, second], inTurn([1]));
    while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority as number);
    const memo = t.sc.state.agenda.map((x) => (x as { memo?: Record<string, unknown> }).memo).find((m) => Array.isArray(m?.q)) as Record<string, unknown>;
    expect(memo).toMatchObject({ listed: true, q: [{ op: 'may' }, { op: '_chosen' }] });
    delete memo.listed;
    memo.q = [pause, second];
    t.settle();
    expect([lists(t), t.life(0), t.life(1)]).toStrictEqual([[], 56, 40]);
  });
});

describe('an ability with two lists', () => {
  const play = (kind: 'activated' | 'triggered', steps: StepIR[], choose: Chooser) => {
    const about = { conf: 'understood' as const, span: dataSpan('Two lists.'), effect: { steps } };
    const text = kind === 'activated' ? '{T}: You gain 1 life.' : 'When Test Lever enters, you gain 1 life.';
    const own = { ...(written('Test Lever', 'Artifact', '{1}', text).extra[0] as AbilityIR), ...about } as AbilityIR;
    const lever = artifact('Test Lever', '{1}', { abilities: [own] });
    const t = playTable({ life: [40, 40], hands: [kind === 'triggered' ? [lever] : [], []], battlefield: [kind === 'activated' ? [lever] : [], []] });
    if (kind === 'activated') t.activate(0, 'Test Lever', 0, choose);
    else t.cast(0, 'Test Lever', choose);
    return { asked: lists(t), did: [t.life(0), t.life(1)] };
  };
  it.each(['activated', 'triggered'] as const)('%s: each list by its own choice', (kind) => {
    expect(play(kind, [first, second], inTurn([1], [1]))).toStrictEqual({ asked: [3, 2], did: [56, 38] });
    expect(play(kind, [first, second], inTurn([2], [0]))).toStrictEqual({ asked: [3, 2], did: [44, 32] });
  });
  it.each(['activated', 'triggered'] as const)('%s: none from one list is none from that list only', (kind) => {
    const free = { ...first, min: 0 } as StepIR;
    expect(play(kind, [free, second], inTurn([], [1]))).toStrictEqual({ asked: [3, 2], did: [56, 40] });
    expect(play(kind, [second, free], inTurn([1], []))).toStrictEqual({ asked: [2, 3], did: [56, 40] });
  });
  it.each(['activated', 'triggered'] as const)('%s: a list inside another instruction is asked about as that is carried out', (kind) => {
    const inner: StepIR = { op: 'may', who: 'you', body: { steps: [second] } } as unknown as StepIR;
    const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    expect(play(kind, [first, inner], both(inTurn([1], [0]), yes))).toStrictEqual({ asked: [3, 2], did: [40, 30] });
  });
  it.each(['activated', 'triggered'] as const)('%s: a list inside another instruction is asked about though it reads like one chosen before', (kind) => {
    const inner = { op: 'may', who: 'you', body: { steps: [second] } } as unknown as StepIR;
    const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    expect(play(kind, [second, inner], both(inTurn([0], [1]), yes))).toStrictEqual({ asked: [2, 2], did: [56, 32] });
    expect(play(kind, [inner, second], both(inTurn([1], [0]), yes))).toStrictEqual({ asked: [2, 2], did: [56, 32] });
    // Inside a mode chosen, and next to two alike of the ability's own.
    expect(play(kind, [list([inner, gain(1)]), second, second], both(inTurn([0], [0], [1], [1]), yes))).toStrictEqual({ asked: [2, 2, 2, 2], did: [72, 32] });
  });
  it('three lists', () => {
    expect(play('activated', [first, second, list([gain(32), lose(1)])], inTurn([0], [1], [1]))).toStrictEqual({ asked: [3, 2, 2], did: [57, 39] });
  });
});

describe('the lines of one spell each have their own targets (CR 601.2c, 608.2c)', () => {
  const table = (text: string) => {
    const card = written('Test Ruin', 'Sorcery', '{1}', text);
    expect(readings(card)).toStrictEqual(['understood', 'understood']);
    return playTable({ life: [40, 40], hands: [[card], []], battlefield: [[], [man('Theirs'), written('Test Relic', 'Artifact', '{1}', '')]] });
  };
  const zones = (t: PlayTable) => ['Theirs', 'Test Relic'].map((n) => t.sc.find(n).zone);
  it('two lines with a target each', () => {
    const t = table('Destroy target creature.\nDestroy target artifact.');
    t.cast(0, 'Test Ruin', aimAt(['Theirs'], ['Test Relic']));
    expect(zones(t)).toStrictEqual(['graveyard', 'graveyard']);
  });
  it('a line with a target after a list of modes, chosen with a target or without', () => {
    const text = 'Choose one \u{2014}\n\u{2022} Destroy target creature.\n\u{2022} You gain 2 life.\nDestroy target artifact.';
    const hit = table(text);
    hit.cast(0, 'Test Ruin', both(inTurn([0]), aimAt(['Theirs'], ['Test Relic'])));
    expect([zones(hit), hit.life(0)]).toStrictEqual([['graveyard', 'graveyard'], 40]);
    const spared = table(text);
    spared.cast(0, 'Test Ruin', both(inTurn([1]), aimAt(['Test Relic'])));
    expect([zones(spared), spared.life(0)]).toStrictEqual([['battlefield', 'graveyard'], 42]);
  });
  it('two targets on one line are counted once', () => {
    const card = written('Test Ruin', 'Sorcery', '{1}', 'Destroy target creature. Destroy target artifact.');
    expect([...JSON.stringify(card.extra).matchAll(/"t":"target","i":(\d+)/g)].map((m) => m[1])).toStrictEqual(['0', '1']);
  });
});

it('the spell on the stack is a plain one when it has one list', () => {
  const t = playTable({ hands: [[instant('Test Menu', '{1}', { abilities: [spellOf('One list.', [first])] })], []] });
  t.put(0, 'Test Menu', inTurn([1]));
  expect(stackTop(t.sc.state)?.stack).toMatchObject({ modes: [1] });
  expect(stackTop(t.sc.state)?.stack).not.toHaveProperty('moreModes');
});
