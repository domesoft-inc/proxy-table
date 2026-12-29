import { pick, playTable, say, spellOf, written, type PlayTable } from './testing/play.js';
import { instant } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { continueCast } from './casting.js';
import { convokeReduce } from './convoke.js';
import type { Task } from './state.js';
import { describe, expect, it } from 'vitest';

// Fixes that came out of a review of the engine: one section for each.

const beast = (name: string, pt = '1/1', text = '') => written(name, 'Creature — Beast', '{1}', text, { pt });

// CR 702.174: whether the gift was promised is asked by the spell and by the permanent it becomes.
describe('if the gift was promised', () => {
  const play = (text: string, yes: boolean) => {
    const card = written('Test Giver', 'Creature — Beast', '{1}', 'Gift a card\n' + text, { pt: '2/2' });
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ hands: [[card], []], libraries: [[], [beast('Top')]] });
    const before = t.life(0);
    t.cast(0, 'Test Giver', say(yes));
    return { t, gained: t.life(0) - before, given: t.hand(1).length };
  };
  it('an enters trigger of the permanent with an intervening "if" sees the promise', () => {
    const text = 'When Test Giver enters, if the gift was promised, you gain 3 life.';
    expect([play(text, true).gained, play(text, true).given]).toStrictEqual([3, 1]);
    expect([play(text, false).gained, play(text, false).given]).toStrictEqual([0, 0]);
  });
  it('an instruction of the permanent\'s ability sees it', () => {
    const text = 'When Test Giver enters, you gain 3 life if the gift was promised.';
    expect([play(text, true).gained, play(text, false).gained]).toStrictEqual([3, 0]);
  });
  it('a static ability of the permanent sees it', () => {
    const text = 'Test Giver gets +2/+2 as long as the gift was promised.';
    const power = (yes: boolean) => { const { t } = play(text, yes); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Giver')).power; };
    expect([power(true), power(false)]).toStrictEqual([4, 2]);
  });
  it('a declined gift is not a promised one for a trigger of the spell', () => {
    const text = 'When you cast this spell, if the gift was promised, you gain 3 life.';
    expect([play(text, true).gained, play(text, false).gained]).toStrictEqual([3, 0]);
  });
});

// CR 702.51a: a creature pays for one mana of its colour, and a hybrid symbol may be paid with either of its colours (CR 107.4e).
describe('convoke and hybrid symbols', () => {
  const spell = (cost: string) => written('Test Rally', 'Sorcery', cost, 'Convoke\nYou gain 2 life.');
  const soldier = (n: string, color = '') => { const c = written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' }); if (color) c.card.colors = [color as 'W']; return c; };
  const tapped = (t: PlayTable, name: string) => t.sc.find(name).status.tapped;
  const convokePrompt = (t: PlayTable) => t.asked.find((p) => p.body.k === 'chooseObjects' && p.body.text.startsWith('Convoke'))?.body;
  it('a green creature pays {G/W}', () => {
    const t = playTable({ pools: ['', ''], hands: [[spell('{G/W}')], []], battlefield: [[soldier('A', 'G')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Rally', pick('A'));
    expect([t.life(0) - before, tapped(t, 'A'), t.sc.state.zones.stack.length]).toStrictEqual([2, true, 0]);
  });
  it('any creature pays one of the two of {2/W}, and a white one all of it', () => {
    const t = playTable({ pools: ['C', ''], hands: [[spell('{2/W}')], []], battlefield: [[soldier('A')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Rally', pick('A'));
    expect([t.life(0) - before, tapped(t, 'A'), t.sc.state.players[0]?.pool.length]).toStrictEqual([2, true, 0]);
    expect(convokeReduce([{ kind: 'hybrid', options: [2, 'W'] }], [{ id: 'a', colors: ['W'] }])).toStrictEqual({ mana: [], paid: ['a'] });
    expect(convokeReduce([{ kind: 'hybrid', options: [2, 'W'] }], [{ id: 'a', colors: [] }, { id: 'b', colors: ['U'] }])).toStrictEqual({ mana: [], paid: ['a', 'b'] });
  });
  it('a plain coloured symbol is taken before a hybrid one, which is easier to pay with mana', () => {
    expect(convokeReduce([{ kind: 'hybrid', options: ['G', 'W'] }, { kind: 'color', c: 'G' }], [{ id: 'a', colors: ['G'] }])).toStrictEqual({ mana: [{ kind: 'hybrid', options: ['G', 'W'] }], paid: ['a'] });
    expect(convokeReduce([{ kind: 'hybrid', options: ['G', 'W'] }, { kind: 'color', c: 'G' }], [{ id: 'a', colors: ['G'] }, { id: 'b', colors: ['G'] }])).toStrictEqual({ mana: [], paid: ['a', 'b'] });
  });
  it('a creature of neither colour does not pay a hybrid symbol, and nothing is asked when no creature can pay', () => {
    expect(convokeReduce([{ kind: 'hybrid', options: ['G', 'W'] }], [{ id: 'a', colors: ['U'] }])).toStrictEqual({ mana: [{ kind: 'hybrid', options: ['G', 'W'] }], paid: [] });
    const t = playTable({ pools: ['G', ''], hands: [[spell('{G/W}')], []], battlefield: [[soldier('A', 'U'), soldier('B')], []] });
    t.cast(0, 'Test Rally');
    expect([convokePrompt(t), tapped(t, 'A'), tapped(t, 'B'), t.sc.state.zones.stack.length]).toStrictEqual([undefined, false, false, 0]);
  });
  it('no more creatures are offered than can pay: {W} with two white creatures offers one', () => {
    const t = playTable({ pools: ['W', ''], hands: [[spell('{W}')], []], battlefield: [[soldier('A', 'W'), soldier('B', 'W')], []] });
    t.cast(0, 'Test Rally');
    const body = convokePrompt(t);
    expect(body?.k === 'chooseObjects' ? body.max : null).toBe(1);
  });
});

// CR 615.1: one effect may prevent the damage to a player and to everything that player controls.
describe('prevent all damage to you and permanents you control', () => {
  // As data: the reader does not know this sentence yet, and the instruction must be right the day it does.
  const ward = () => instant('Test Ward', '{W}', { abilities: [spellOf('Prevent all damage that would be dealt to you and permanents you control this turn.', [{ op: 'prevent', player: 'you', andPermanents: true }])] });
  const blast = () => written('Test Blast', 'Sorcery', '{R}', 'Test Blast deals 3 damage to each creature and each player.');
  it('shields the player and their permanents, and nobody else', () => {
    expect(blast().extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[ward(), blast()], []], battlefield: [[beast('Mine', '2/2')], [beast('Theirs', '2/2')]] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Ward');
    t.cast(0, 'Test Blast');
    expect([t.life(0) - (before[0] ?? 0), t.life(1) - (before[1] ?? 0), t.sc.find('Mine').zone, t.sc.find('Theirs').zone]).toStrictEqual([0, -3, 'battlefield', 'graveyard']);
  });
  it('"to you" alone still shields the player only', () => {
    const mine = instant('Test Ward', '{W}', { abilities: [spellOf('Prevent all damage that would be dealt to you this turn.', [{ op: 'prevent', player: 'you' }])] });
    const t = playTable({ hands: [[mine, blast()], []], battlefield: [[beast('Mine', '2/2')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Ward');
    t.cast(0, 'Test Blast');
    expect([t.life(0) - before, t.sc.find('Mine').zone]).toStrictEqual([0, 'graveyard']);
  });
});

describe('the questions asked as a spell is cast', () => {
  it('one with a name nobody knows is an error, not the kicker question', () => {
    const t = playTable();
    const task = { k: 'custom', module: 'casting', name: 'kikcer', stage: 0, memo: { obj: 'nothing' } } as Task;
    expect(() => continueCast(t.sc.state, t.sc.lib, task as never)).toThrow(/no question named kikcer/);
  });
});
