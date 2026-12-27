// A mana ability with X in its cost (CR 107.3, 605.3): the player chooses X, bounded by what the
// cost allows, and the ability is carried out at once, without the stack.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { Answer, Prompt } from './prompts.js';
import { playTable, readings, written, type PlayTable } from './testing/play.js';
import { placed } from './testing/scenario.js';

const TEXT = '{T}, Remove X storage counters from ~: Add X mana in any combination of colors.';
const vault = () => written('Test Vault', 'Land', '', TEXT);
const table = (counters: number, card = vault()): PlayTable => playTable({ pools: ['', ''], battlefield: [[placed(card, { counters: counters > 0 ? { storage: counters } : {} })], []] });
const offered = (t: PlayTable): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'manaAbility' && h.action.obj === t.sc.id('Test Vault'));
const tap = (t: PlayTable) => t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Vault'), ability: 0, choice: null });
const open = (t: PlayTable): Prompt => { const p = t.sc.state.pending?.prompts[0]; if (!p) throw new Error('nothing is asked'); return p; };
const answer = (t: PlayTable, a: Answer) => t.d.act(0, { t: 'answer', prompt: open(t).id, answer: a });
const pool = (t: PlayTable): string => (t.sc.state.players[0]?.pool ?? []).map((u) => u.type).sort().join('');

describe('"Remove X storage counters: Add X mana in any combination of colors" (CR 107.3, 605.3)', () => {
  it('is read, is offered, and asks for X up to the counters there are', () => {
    expect(readings(vault())).toStrictEqual(['understood']);
    const t = table(5);
    expect(offered(t)).toBe(true);
    tap(t);
    expect(open(t)).toMatchObject({ seat: 0, body: { k: 'chooseNumber', min: 0, max: 5 } });
    expect(t.d.refuse(0, { t: 'answer', prompt: open(t).id, answer: { k: 'chooseNumber', n: 6 } })).toMatch(/0 to 5/);
    // Nothing is paid until the choices are made.
    expect(t.sc.find('Test Vault')).toMatchObject({ counters: { storage: 5 }, status: { tapped: false } });
  });

  it('X = 4 as two white, one blue and one green: the counters go, the land taps, the mana is there, nothing uses the stack', () => {
    const t = table(5);
    tap(t);
    answer(t, { k: 'chooseNumber', n: 4 });
    answer(t, { k: 'chooseNumber', n: 2 });   // {W}
    answer(t, { k: 'chooseNumber', n: 1 });   // {U}
    answer(t, { k: 'chooseNumber', n: 0 });   // {B}
    answer(t, { k: 'chooseNumber', n: 0 });   // {R}; the rest is {G}
    expect(t.sc.state.pending).toBeNull();
    expect(pool(t)).toBe('GUWW');
    expect(t.sc.find('Test Vault')).toMatchObject({ counters: { storage: 1 }, status: { tapped: true } });
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    expect(t.sc.state.turn.priority).toBe(0);
  });

  it('the defaults take every counter', () => {
    const t = table(3);
    tap(t);
    t.settle();
    expect(pool(t)).toBe('WWW');
    expect(t.sc.find('Test Vault').counters).toStrictEqual({});
  });

  it('with no counter, tapped, or in the middle of a payment it is not activated', () => {
    const none = table(0);
    expect(offered(none)).toBe(false);
    expect(none.d.refuse(0, { t: 'manaAbility', obj: none.sc.id('Test Vault'), ability: 0, choice: null })).toMatch(/no storage counters/);
    const t = playTable({ pools: ['', ''], hands: [[written('Test Charm', 'Instant', '{1}', 'Draw a card.')], []], battlefield: [[placed(vault(), { counters: { storage: 2 } })], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Charm'), face: 'front' });
    expect(open(t).body).toMatchObject({ k: 'pay', plan: null });
    expect(offered(t)).toBe(false);
    expect(t.d.refuse(0, { t: 'manaAbility', obj: t.sc.id('Test Vault'), ability: 0, choice: null })).toMatch(/asks for X/);
  });

  it('"of any one color": X, then one colour for all of it', () => {
    // As data: the same ability without "in any combination".
    const one = vault();
    one.extra = one.extra.map((a) => (a.kind === 'activated' ? { ...a, effect: { steps: a.effect.steps.map((s) => (s.op === 'addMana' ? { op: 'addMana', choices: s.choices, n: s.n } : s)) } } : a));
    const t = table(3, one);
    tap(t);
    answer(t, { k: 'chooseNumber', n: 2 });
    expect(open(t).body.k).toBe('modes');
    answer(t, { k: 'modes', modes: [3] });
    expect(pool(t)).toBe('RR');
    expect(t.sc.find('Test Vault').counters).toStrictEqual({ storage: 1 });
  });

  it('counters taken away by a fix while the mana is chosen: no more mana than counters are paid', () => {
    const lower = (t: PlayTable, by: number) => t.d.act(0, { t: 'fix', op: { op: 'counters', on: { obj: t.sc.id('Test Vault') }, kind: 'storage', delta: -by } } as never);
    const one = vault();
    one.extra = one.extra.map((a) => (a.kind === 'activated' ? { ...a, effect: { steps: a.effect.steps.map((s) => (s.op === 'addMana' ? { op: 'addMana', choices: s.choices, n: s.n } : s)) } } : a));
    const t = table(3, one);
    tap(t);
    answer(t, { k: 'chooseNumber', n: 3 });
    lower(t, 2);
    answer(t, { k: 'modes', modes: [3] });
    expect(pool(t)).toBe('R');
    expect(t.sc.find('Test Vault').counters).toStrictEqual({});
    // "Any combination": what was allotted of the larger X is asked again, of the smaller one.
    const u = table(3);
    tap(u);
    answer(u, { k: 'chooseNumber', n: 3 });
    answer(u, { k: 'chooseNumber', n: 2 });   // {W}
    lower(u, 2);
    answer(u, { k: 'chooseNumber', n: 1 });   // {U}, of an X that can no longer be paid
    expect(open(u).body).toMatchObject({ k: 'chooseNumber', min: 0, max: 1 });
    u.settle();
    expect(pool(u)).toBe('W');
    expect(u.sc.find('Test Vault').counters).toStrictEqual({});
  });

  it('a question asked again (the reask fix) is the same question', () => {
    const t = table(4);
    tap(t);
    answer(t, { k: 'chooseNumber', n: 3 });
    const before = open(t).body;
    t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } } as never);
    expect(open(t).body).toStrictEqual(before);
    t.settle();
    expect(pool(t)).toBe('WWW');
  });
});
