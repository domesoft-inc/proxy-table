// The question for X always has a maximum (CR 107.3a, 601.2h): the largest X the player could pay
// for as things stand, so that every X that may be announced can be paid; and the computer player's
// answer to it is always a legal one.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import type { Prompt } from './prompts.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';
import { writeChosen } from './chosen.js';
import { basic, placed } from './testing/scenario.js';
import { viewFor } from './view.js';

const blast = () => written('Test Blast', 'Sorcery', '{X}{R}', 'Test Blast deals X damage to any target.');
const lands = (n: number) => Array.from({ length: n }, (_, i) => basic('Mountain', 'Peak ' + i));
const open = (t: PlayTable): Prompt => { const p = t.sc.state.pending?.prompts[0]; if (!p) throw new Error('nothing is asked'); return p; };
const begin = (t: PlayTable): Prompt => { t.d.act(0, { t: 'cast', obj: t.sc.id('Test Blast'), face: 'front' }); return open(t); };
const botSays = (t: PlayTable) => decide(viewFor(t.sc.state, t.sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.5 });

describe('the question for X has a maximum (CR 107.3a)', () => {
  it('it is what the lands and the pool can pay beyond the rest of the cost', () => {
    expect(begin(playTable({ pools: ['', ''], hands: [[blast()], []], battlefield: [[...lands(5)], []] })).body).toStrictEqual({ k: 'x', max: 4 });
    expect(begin(playTable({ pools: ['GG', ''], hands: [[blast()], []], battlefield: [[...lands(3)], []] })).body).toStrictEqual({ k: 'x', max: 4 });
    expect(begin(playTable({ pools: ['', ''], hands: [[blast()], []], battlefield: [[...lands(1)], []] })).body).toStrictEqual({ k: 'x', max: 0 });
  });

  it('more than that is refused, and the most can be paid', () => {
    const t = playTable({ pools: ['', ''], hands: [[blast()], []], battlefield: [[...lands(5)], []] });
    const p = begin(t);
    expect(t.d.refuse(0, { t: 'answer', prompt: p.id, answer: { k: 'x', x: 5 } })).toMatch(/at most 4/);
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'x', x: 4 } });
    t.settle(aimAt([1]));
    expect(t.life(1)).toBe(36);
    expect(t.sc.state.zones.stack).toStrictEqual([]);
  });

  it('a cost reduction in force counts', () => {
    const helper = written('Test Mentor', 'Creature — Wizard', '{1}', 'Sorcery spells you cast cost {2} less to cast.', { pt: '1/1' });
    expect(begin(playTable({ pools: ['', ''], hands: [[blast()], []], battlefield: [[...lands(3), helper], []] })).body).toStrictEqual({ k: 'x', max: 4 });
  });

  it('a large cost reduction counts in full, not only its first 20', () => {
    const scholar = written('Test Scholar', 'Creature — Wizard', '{1}{U}', 'Instants and sorceries you cast cost {1} less to cast for each +1/+1 counter on Test Scholar.', { pt: '1/1' });
    const t = playTable({ pools: ['R', ''], hands: [[blast()], []], battlefield: [[placed(scholar, { counters: { '+1/+1': 30 } })], []] });
    const p = begin(t);
    expect(p.body).toStrictEqual({ k: 'x', max: 30 });
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'x', x: 30 } });
    t.settle(aimAt([1]));
    expect(t.life(1)).toBe(10);
  });

  it('a reduction for spells that target the chosen player counts when the spell can be aimed at that player (CR 601.2f)', () => {
    const rival = () => written('Marked Rival', 'Artifact', '{2}', 'As Marked Rival enters the battlefield, choose a player.\nSpells you cast that target the chosen player cost {1} less to cast.');
    const table = (): PlayTable => {
      const t = playTable({ pools: ['R', ''], hands: [[blast()], []], battlefield: [[rival()], []] });
      writeChosen(t.sc.find('Marked Rival'), { player: 1 });
      return t;
    };
    const t = table();
    const p = begin(t);
    expect(p.body).toStrictEqual({ k: 'x', max: 1 });
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'x', x: 1 } });
    t.settle(aimAt([1]));
    expect(t.life(1)).toBe(39);
    expect(t.sc.find('Test Blast').zone).toBe('graveyard');
    // Aimed elsewhere the reduction is not there: the payment has no proposal, and the cast can be taken back.
    const u = table();
    u.d.act(0, { t: 'answer', prompt: begin(u).id, answer: { k: 'x', x: 1 } });
    u.d.act(0, { t: 'answer', prompt: open(u).id, answer: { k: 'targets', chosen: [[{ player: 0 }]] } });
    expect(open(u).body).toMatchObject({ k: 'pay', plan: null });
    u.d.act(0, { t: 'cancel' });
    expect(u.sc.find('Test Blast').zone).toBe('hand');
  });
});

describe('the computer player and X', () => {
  it('announces what it can pay, and the game goes on to the end of the spell', () => {
    const t = playTable({ pools: ['', ''], hands: [[blast()], []], battlefield: [[...lands(4)], []] });
    begin(t);
    const a = botSays(t);
    expect(a).toStrictEqual({ t: 'answer', prompt: open(t).id, answer: { k: 'x', x: 3 } });
    t.d.act(0, a!);
    for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.seat === 0; i++) t.d.act(0, botSays(t)!);
    t.settle();
    expect(t.sc.find('Test Blast').zone).toBe('graveyard');
  });

  it('with nothing to pay X with it takes the spell back rather than cast it for nothing', () => {
    const t = playTable({ pools: ['', ''], hands: [[blast()], []], battlefield: [[...lands(1)], []] });
    begin(t);
    expect(botSays(t)).toStrictEqual({ t: 'cancel' });
    // Also when it has made so many moves this turn that it otherwise takes defaults.
    const tired = Object.assign(newMemory(), { stopsSet: true, turn: t.sc.state.turn.number, moves: 500 });
    expect(decide(viewFor(t.sc.state, t.sc.lib, 0), tired, { level: 'steady', own: () => undefined, dice: () => 0.5 })).toStrictEqual({ t: 'cancel' });
  });
});
