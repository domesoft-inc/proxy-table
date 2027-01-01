import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateAnswer } from './answers.js';
import * as casting from './casting.js';
import * as combat from './combat.js';
import { PROMPT_OWNER } from './contracts.js';
import * as costs from './costs.js';
import * as mulligan from './mulligan.js';
import type { Answer, Prompt, PromptBody, PromptKind } from './prompts.js';
import { scenario } from './testing/scenario.js';

// The modules that own some prompt kinds are stubs in this package until their items land, so
// their checkAnswer is replaced: what is tested here is the dispatch and the generic checks.
vi.mock('./casting.js', () => ({ checkAnswer: vi.fn(() => null) }));
vi.mock('./combat.js', () => ({ checkAnswer: vi.fn(() => null) }));
vi.mock('./costs.js', () => ({ checkAnswer: vi.fn(() => null) }));
vi.mock('./mulligan.js', () => ({ checkAnswer: vi.fn(() => null) }));

const sc = scenario({});
const prompt = (body: PromptBody, def: Answer): Prompt => ({ id: 'p1', seat: 0, for: null, title: 't', body, default: def, private: false });
const check = (p: Prompt, a: unknown): string | null => validateAnswer(sc.state, sc.lib, p, a as Answer);

const plan = { taps: [], fromPool: [], life: 0, x: null };
const req = (min: number, max: number) => ({ what: 'object' as const, min, max, text: 'target creature' });
const A = { obj: 'a' }, B = { obj: 'b' }, C = { obj: 'c' };

/** One prompt of every kind, each with a default that must be legal. */
const PROMPTS: Prompt[] = [
  prompt({ k: 'mulligan', handSize: 7, free: false }, { k: 'mulligan', keep: true }),
  prompt({ k: 'bottom', n: 2, from: ['a', 'b', 'c'] }, { k: 'bottom', objs: ['a', 'b'] }),
  prompt({ k: 'targets', reqs: [req(1, 1), req(0, 2)], legal: [[A, B], [B, C, { player: 1 }]] }, { k: 'targets', chosen: [[A], []] }),
  prompt({ k: 'modes', min: 1, max: 2, texts: ['x', 'y', 'z'] }, { k: 'modes', modes: [0] }),
  prompt({ k: 'x', max: 5 }, { k: 'x', x: 0 }),
  prompt({ k: 'divide', total: 5, among: [A, B], min: 1 }, { k: 'divide', amounts: [3, 2] }),
  prompt({ k: 'pay', cost: { parts: [] }, plan: null }, { k: 'pay', plan: null }),
  prompt({ k: 'orderTriggers', items: [{ id: 't1', source: null, text: '' }, { id: 't2', source: null, text: '' }] }, { k: 'orderTriggers', order: ['t1', 't2'] }),
  prompt({ k: 'attackers', options: [{ id: 'a', targets: [{ player: 1 }, B] }], must: [] }, { k: 'attackers', attacks: [] }),
  prompt({ k: 'blockers', options: [{ id: 'a', canBlock: ['x', 'y'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [] }),
  prompt({ k: 'assignDamage', source: 'a', total: 4, recipients: [A, B], lethal: [2, 2], trample: false }, { k: 'assignDamage', amounts: [2, 2] }),
  prompt({ k: 'replacement', options: ['r1', 'r2'] }, { k: 'replacement', choice: 0 }),
  prompt({ k: 'commanderToCommand', obj: 'a', from: 'graveyard', to: 'command' }, { k: 'commanderToCommand', move: true }),
  prompt({ k: 'yesNo', text: 'ok?' }, { k: 'yesNo', yes: true }),
  prompt({ k: 'chooseObjects', from: ['a', 'b', 'c'], min: 1, max: 2, text: '' }, { k: 'chooseObjects', objs: ['a'] }),
  prompt({ k: 'choosePlayer', options: [1, 2], text: '' }, { k: 'choosePlayer', seat: 1 }),
  prompt({ k: 'chooseColor', options: ['R', 'G'], text: '' }, { k: 'chooseColor', color: 'R' }),
  prompt({ k: 'chooseNumber', min: 2, max: 6, text: '' }, { k: 'chooseNumber', n: 2 }),
  prompt({ k: 'chooseType', options: ['Elf', 'Imp'], free: false, text: '' }, { k: 'chooseType', type: 'Elf' }),
  prompt({ k: 'chooseType', options: [], free: true, text: '' }, { k: 'chooseType', type: 'Goat' }),
  prompt({ k: 'legend', objs: ['a', 'b'] }, { k: 'legend', keep: 'a' }),
  prompt({ k: 'confirmReading', obj: 'a', explained: '' }, { k: 'confirmReading', apply: true }),
  prompt({ k: 'resolveByHand', obj: null, text: '' }, { k: 'resolveByHand', done: true }),
];

const owners = [casting.checkAnswer, combat.checkAnswer, costs.checkAnswer, mulligan.checkAnswer] as unknown as ReturnType<typeof vi.fn>[];
beforeEach(() => owners.forEach((m) => m.mockClear().mockReturnValue(null)));

describe('every kind of prompt is covered and its default is legal', () => {
  it('has a prompt for every kind', () => {
    const kinds = new Set(PROMPTS.map((p) => p.body.k));
    const all: PromptKind[] = ['mulligan', 'bottom', 'targets', 'modes', 'x', 'divide', 'pay', 'orderTriggers', 'attackers', 'blockers', 'assignDamage', 'replacement', 'commanderToCommand', 'yesNo', 'chooseObjects', 'choosePlayer', 'chooseColor', 'chooseNumber', 'chooseType', 'legend', 'confirmReading', 'resolveByHand'];
    expect([...kinds].sort()).toStrictEqual([...all].sort());
  });

  it.each(PROMPTS.map((p, i) => [p.body.k + ' #' + i, p] as const))('the default of %s validates', (_name, p) => {
    expect(check(p, p.default)).toBeNull();
  });
});

describe('shape', () => {
  it.each<[string, unknown]>([
    ['wrong kind', { k: 'yesNo', yes: true }],
    ['extra field', { k: 'x', x: 1, y: 2 }],
    ['wrong type', { k: 'x', x: '1' }],
    ['negative', { k: 'x', x: -1 }],
    ['null', null],
    ['no k', { x: 1 }],
  ])('rejects %s without asking anyone', (_name, answer) => {
    expect(check(PROMPTS[4] as Prompt, answer)).toBe('That is not an answer to this question.');
    expect(owners.every((m) => m.mock.calls.length === 0)).toBe(true);
  });
});

// Each row: [prompt body, answer, expected reason substring or null].
type Row = [string, PromptBody, Answer, string | null];
const rows: Row[] = [
  // bottom: exactly n (or all there are), each offered, once
  ['bottom: right cards', { k: 'bottom', n: 2, from: ['a', 'b', 'c'] }, { k: 'bottom', objs: ['c', 'a'] }, null],
  ['bottom: too few', { k: 'bottom', n: 2, from: ['a', 'b', 'c'] }, { k: 'bottom', objs: ['a'] }, 'Put 2 cards'],
  ['bottom: not offered', { k: 'bottom', n: 1, from: ['a', 'b'] }, { k: 'bottom', objs: ['z'] }, 'from your hand'],
  ['bottom: twice', { k: 'bottom', n: 2, from: ['a', 'b'] }, { k: 'bottom', objs: ['a', 'a'] }, 'only once'],
  ['bottom: fewer cards than n means all of them', { k: 'bottom', n: 3, from: ['a', 'b'] }, { k: 'bottom', objs: ['b', 'a'] }, null],
  ['bottom: n is 0', { k: 'bottom', n: 0, from: ['a'] }, { k: 'bottom', objs: [] }, null],
  // targets
  ['targets: legal', { k: 'targets', reqs: [req(1, 1), req(0, 2)], legal: [[A, B], [B, C]] }, { k: 'targets', chosen: [[B], [B, C]] }, null],
  ['targets: not a candidate', { k: 'targets', reqs: [req(1, 1)], legal: [[A, B]] }, { k: 'targets', chosen: [[C]] }, 'not a legal target'],
  ['targets: too few', { k: 'targets', reqs: [req(1, 1)], legal: [[A, B]] }, { k: 'targets', chosen: [[]] }, 'Choose 1 target'],
  ['targets: too many', { k: 'targets', reqs: [req(1, 2)], legal: [[A, B, C]] }, { k: 'targets', chosen: [[A, B, C]] }, '1 to 2'],
  ['targets: the same one twice', { k: 'targets', reqs: [req(0, 2)], legal: [[A, B]] }, { k: 'targets', chosen: [[A, A]] }, 'only once'],
  ['targets: a player', { k: 'targets', reqs: [req(1, 1)], legal: [[{ player: 1 }]] }, { k: 'targets', chosen: [[{ player: 1 }]] }, null],
  ['targets: a player not offered', { k: 'targets', reqs: [req(1, 1)], legal: [[{ player: 1 }]] }, { k: 'targets', chosen: [[{ player: 0 }]] }, 'not a legal target'],
  // modes
  ['modes: within', { k: 'modes', min: 1, max: 2, texts: ['x', 'y', 'z'] }, { k: 'modes', modes: [2, 0] }, null],
  ['modes: too many', { k: 'modes', min: 1, max: 2, texts: ['x', 'y', 'z'] }, { k: 'modes', modes: [0, 1, 2] }, '1 to 2 modes'],
  ['modes: none when one is needed', { k: 'modes', min: 1, max: 1, texts: ['x', 'y'] }, { k: 'modes', modes: [] }, 'one mode'],
  ['modes: none allowed', { k: 'modes', min: 0, max: 1, texts: ['x'] }, { k: 'modes', modes: [] }, null],
  ['modes: no such mode', { k: 'modes', min: 1, max: 1, texts: ['x', 'y'] }, { k: 'modes', modes: [2] }, 'does not exist'],
  ['modes: the same mode twice', { k: 'modes', min: 1, max: 2, texts: ['x', 'y'] }, { k: 'modes', modes: [1, 1] }, 'only once'],
  // x
  ['x: at the maximum', { k: 'x', max: 5 }, { k: 'x', x: 5 }, null],
  ['x: over the maximum', { k: 'x', max: 5 }, { k: 'x', x: 6 }, 'at most 5'],
  ['x: no maximum', { k: 'x', max: null }, { k: 'x', x: 9999 }, null],
  // divide
  ['divide: adds up', { k: 'divide', total: 5, among: [A, B], min: 1 }, { k: 'divide', amounts: [1, 4] }, null],
  ['divide: wrong sum', { k: 'divide', total: 5, among: [A, B], min: 1 }, { k: 'divide', amounts: [1, 3] }, 'add up to 5'],
  ['divide: below the minimum', { k: 'divide', total: 5, among: [A, B], min: 1 }, { k: 'divide', amounts: [0, 5] }, 'at least 1'],
  ['divide: a zero share is fine when min is 0', { k: 'divide', total: 2, among: [A, B], min: 0 }, { k: 'divide', amounts: [0, 2] }, null],
  // orderTriggers
  ['order: a permutation', { k: 'orderTriggers', items: [{ id: 't1', source: null, text: '' }, { id: 't2', source: null, text: '' }, { id: 't3', source: null, text: '' }] }, { k: 'orderTriggers', order: ['t3', 't1', 't2'] }, null],
  ['order: one missing', { k: 'orderTriggers', items: [{ id: 't1', source: null, text: '' }, { id: 't2', source: null, text: '' }] }, { k: 'orderTriggers', order: ['t1'] }, 'every ability'],
  ['order: a repeat', { k: 'orderTriggers', items: [{ id: 't1', source: null, text: '' }, { id: 't2', source: null, text: '' }] }, { k: 'orderTriggers', order: ['t1', 't1'] }, 'every ability'],
  ['order: a stranger', { k: 'orderTriggers', items: [{ id: 't1', source: null, text: '' }] }, { k: 'orderTriggers', order: ['t9'] }, 'every ability'],
  // attackers
  ['attackers: legal', { k: 'attackers', options: [{ id: 'a', targets: [{ player: 1 }, B] }, { id: 'b', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [{ id: 'a', target: B }, { id: 'b', target: { player: 1 } }] }, null],
  ['attackers: not an attacker', { k: 'attackers', options: [{ id: 'a', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [{ id: 'z', target: { player: 1 } }] }, 'cannot attack.'],
  ['attackers: not that target', { k: 'attackers', options: [{ id: 'a', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [{ id: 'a', target: { player: 2 } }] }, 'cannot attack there'],
  ['attackers: twice', { k: 'attackers', options: [{ id: 'a', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [{ id: 'a', target: { player: 1 } }, { id: 'a', target: { player: 1 } }] }, 'only once'],
  // blockers
  ['blockers: legal', { k: 'blockers', options: [{ id: 'a', canBlock: ['x', 'y'], maxBlocks: 2 }] }, { k: 'blockers', blocks: [{ id: 'a', attackers: ['x', 'y'] }] }, null],
  ['blockers: not a blocker', { k: 'blockers', options: [{ id: 'a', canBlock: ['x'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [{ id: 'q', attackers: ['x'] }] }, 'cannot block.'],
  ['blockers: not that attacker', { k: 'blockers', options: [{ id: 'a', canBlock: ['x'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [{ id: 'a', attackers: ['y'] }] }, 'cannot block that'],
  ['blockers: too many at once', { k: 'blockers', options: [{ id: 'a', canBlock: ['x', 'y'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [{ id: 'a', attackers: ['x', 'y'] }] }, 'at most 1 attacker'],
  ['blockers: nothing blocked', { k: 'blockers', options: [{ id: 'a', canBlock: ['x'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [{ id: 'a', attackers: [] }] }, 'must block something'],
  ['blockers: the same blocker twice', { k: 'blockers', options: [{ id: 'a', canBlock: ['x', 'y'], maxBlocks: 2 }] }, { k: 'blockers', blocks: [{ id: 'a', attackers: ['x'] }, { id: 'a', attackers: ['y'] }] }, 'only once'],
  ['blockers: one attacker twice', { k: 'blockers', options: [{ id: 'a', canBlock: ['x'], maxBlocks: 2 }] }, { k: 'blockers', blocks: [{ id: 'a', attackers: ['x', 'x'] }] }, 'only once'],
  // assignDamage
  ['damage: all assigned', { k: 'assignDamage', source: 's', total: 4, recipients: [A, B], lethal: [2, 2], trample: false }, { k: 'assignDamage', amounts: [1, 3] }, null],
  ['damage: too little', { k: 'assignDamage', source: 's', total: 4, recipients: [A, B], lethal: [2, 2], trample: false }, { k: 'assignDamage', amounts: [1, 2] }, 'exactly 4'],
  // replacement
  ['replacement: an option', { k: 'replacement', options: ['a', 'b'] }, { k: 'replacement', choice: 1 }, null],
  ['replacement: no such option', { k: 'replacement', options: ['a', 'b'] }, { k: 'replacement', choice: 2 }, 'does not exist'],
  // chooseObjects
  ['objects: in range', { k: 'chooseObjects', from: ['a', 'b', 'c'], min: 1, max: 2, text: '' }, { k: 'chooseObjects', objs: ['b', 'c'] }, null],
  ['objects: too many', { k: 'chooseObjects', from: ['a', 'b', 'c'], min: 1, max: 2, text: '' }, { k: 'chooseObjects', objs: ['a', 'b', 'c'] }, '1 to 2'],
  ['objects: too few', { k: 'chooseObjects', from: ['a', 'b', 'c'], min: 2, max: 2, text: '' }, { k: 'chooseObjects', objs: ['a'] }, 'Choose 2'],
  ['objects: not offered', { k: 'chooseObjects', from: ['a'], min: 0, max: 1, text: '' }, { k: 'chooseObjects', objs: ['z'] }, 'shown'],
  ['objects: twice', { k: 'chooseObjects', from: ['a', 'b'], min: 0, max: 2, text: '' }, { k: 'chooseObjects', objs: ['a', 'a'] }, 'only once'],
  ['objects: min above what there is means all of it', { k: 'chooseObjects', from: ['a'], min: 2, max: 2, text: '' }, { k: 'chooseObjects', objs: ['a'] }, null],
  ['objects: nothing to choose from', { k: 'chooseObjects', from: [], min: 1, max: 1, text: '' }, { k: 'chooseObjects', objs: [] }, null],
  // choosePlayer / color / number / type / legend
  ['player: offered', { k: 'choosePlayer', options: [1, 2], text: '' }, { k: 'choosePlayer', seat: 2 }, null],
  ['player: not offered', { k: 'choosePlayer', options: [1, 2], text: '' }, { k: 'choosePlayer', seat: 0 }, 'players shown'],
  ['color: offered', { k: 'chooseColor', options: ['R', 'G'], text: '' }, { k: 'chooseColor', color: 'G' }, null],
  ['color: not offered', { k: 'chooseColor', options: ['R', 'G'], text: '' }, { k: 'chooseColor', color: 'U' }, 'colors shown'],
  ['number: in range', { k: 'chooseNumber', min: 2, max: 6, text: '' }, { k: 'chooseNumber', n: 6 }, null],
  ['number: below', { k: 'chooseNumber', min: 2, max: 6, text: '' }, { k: 'chooseNumber', n: 1 }, '2 to 6'],
  ['number: above', { k: 'chooseNumber', min: 2, max: 6, text: '' }, { k: 'chooseNumber', n: 7 }, '2 to 6'],
  ['number: negative range', { k: 'chooseNumber', min: -3, max: 3, text: '' }, { k: 'chooseNumber', n: -3 }, null],
  ['type: listed', { k: 'chooseType', options: ['Elf', 'Imp'], free: false, text: '' }, { k: 'chooseType', type: 'Imp' }, null],
  ['type: not listed', { k: 'chooseType', options: ['Elf', 'Imp'], free: false, text: '' }, { k: 'chooseType', type: 'Goat' }, 'choices shown'],
  ['type: free text', { k: 'chooseType', options: ['Elf'], free: true, text: '' }, { k: 'chooseType', type: 'Goat' }, null],
  ['type: free text, absurdly long', { k: 'chooseType', options: [], free: true, text: '' }, { k: 'chooseType', type: 'x'.repeat(201) }, 'too long'],
  ['legend: one of them', { k: 'legend', objs: ['a', 'b'] }, { k: 'legend', keep: 'b' }, null],
  ['legend: a stranger', { k: 'legend', objs: ['a', 'b'] }, { k: 'legend', keep: 'c' }, 'shown'],
  // kinds with nothing to check against the body
  ['yes/no', { k: 'yesNo', text: '' }, { k: 'yesNo', yes: false }, null],
  ['commander', { k: 'commanderToCommand', obj: 'a', from: 'hand', to: 'library' }, { k: 'commanderToCommand', move: false }, null],
  ['confirm', { k: 'confirmReading', obj: 'a', explained: '' }, { k: 'confirmReading', apply: false }, null],
];

describe('the checks a prompt body allows by itself', () => {
  it.each(rows)('%s', (_name, body, answer, reason) => {
    const result = check(prompt(body, answer), answer);
    if (reason === null) expect(result).toBeNull();
    else {
      expect(result).not.toBeNull();
      expect(result).toContain(reason);
    }
  });
});

describe("the owning module's check", () => {
  const OWNED: [PromptKind, Answer, typeof casting.checkAnswer][] = [
    ['mulligan', { k: 'mulligan', keep: false }, mulligan.checkAnswer],
    ['bottom', { k: 'bottom', objs: ['a', 'b'] }, mulligan.checkAnswer],
    ['targets', { k: 'targets', chosen: [[A], []] }, casting.checkAnswer],
    ['modes', { k: 'modes', modes: [0] }, casting.checkAnswer],
    ['pay', { k: 'pay', plan: null }, costs.checkAnswer],
    ['attackers', { k: 'attackers', attacks: [] }, combat.checkAnswer],
    ['blockers', { k: 'blockers', blocks: [] }, combat.checkAnswer],
    ['assignDamage', { k: 'assignDamage', amounts: [2, 2] }, combat.checkAnswer],
  ];
  const promptOf = (kind: PromptKind): Prompt => PROMPTS.find((p) => p.body.k === kind) as Prompt;

  it('covers exactly the kinds in PROMPT_OWNER', () => {
    expect(OWNED.map(([k]) => k).sort()).toStrictEqual(Object.keys(PROMPT_OWNER).sort());
  });

  it.each(OWNED)('%s goes to its owner, with the state, library, prompt and answer', (kind, answer, fn) => {
    const p = promptOf(kind);
    expect(check(p, answer)).toBeNull();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(sc.state, sc.lib, p, answer);
  });

  it.each(OWNED)("%s returns the owner's reason", (kind, answer, fn) => {
    (fn as unknown as ReturnType<typeof vi.fn>).mockReturnValue('Not by the rules.');
    expect(check(promptOf(kind), answer)).toBe('Not by the rules.');
  });

  it('asks only the owner of that kind', () => {
    check(promptOf('blockers'), { k: 'blockers', blocks: [] });
    expect([casting, costs, mulligan].map((m) => (m.checkAnswer as unknown as ReturnType<typeof vi.fn>).mock.calls.length)).toStrictEqual([0, 0, 0]);
  });

  it('the generic check comes first: an illegal answer never reaches the owner', () => {
    const p = promptOf('assignDamage');
    expect(check(p, { k: 'assignDamage', amounts: [1, 1] })).toContain('exactly 4');
    expect(combat.checkAnswer).not.toHaveBeenCalled();
    expect(check(promptOf('targets'), { k: 'targets', chosen: [[{ obj: 'zz' }], []] })).toContain('not a legal target');
    expect(casting.checkAnswer).not.toHaveBeenCalled();
  });

  it('kinds nobody owns never reach a module', () => {
    for (const p of PROMPTS.filter((x) => !(x.body.k in PROMPT_OWNER))) expect(check(p, p.default)).toBeNull();
    expect(owners.every((m) => m.mock.calls.length === 0)).toBe(true);
  });

  it('does not change the state', () => {
    const before = JSON.stringify(sc.state);
    for (const p of PROMPTS) check(p, p.default);
    expect(JSON.stringify(sc.state)).toBe(before);
  });
});
