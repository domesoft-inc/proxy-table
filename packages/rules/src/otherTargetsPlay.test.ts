// "~ deals 4 damage to any target and 3 damage to each of up to two other targets" (CR 115.3, 120.1,
// 601.2c): each amount has its own targets, and nothing can be chosen twice. An attacker whose
// planeswalker is gone goes on attacking and deals no combat damage (CR 506.4c, 510.1c).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import type { Answer, Prompt } from './prompts.js';
import type { Target } from './state.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const maw = () => written('Test Maw', 'Legendary Creature — Dragon', '{4}{R}{R}{R}', 'Flying\nWhenever Test Maw attacks, Test Maw deals 4 damage to any target and 3 damage to each of up to two other targets.', { pt: '7/7' });
const bear = (name: string) => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const walker = () => placed(written('Test Walker', 'Legendary Planeswalker — Walker', '{3}', '[+1]: You gain 1 life.', { loyalty: '3' }), { counters: { loyalty: 3 } });
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Mountain', 'Spare Mountain ' + i));
const damageOf = (events: readonly GameEvent[]) => events.flatMap((e) => (e.e.k === 'damage' ? [e.e] : []));

/** The Maw attacks; the targets prompt is answered by aim (which may be refused first: the reason is kept). */
function attack(t: PlayTable, at: Target, aim: (p: Prompt) => Answer, refusedFirst?: Answer): { events: GameEvent[]; refused: string | null; stillAttacking: boolean } {
  const events: GameEvent[] = [];
  let refused: string | null = null;
  let stillAttacking = false;
  for (let i = 0; i < 300; i++) {
    const state = t.sc.state;
    if (state.turn.step === 'combatDamage') stillAttacking = state.turn.combat?.attackers.some((a) => a.id === t.sc.id('Test Maw')) ?? false;
    if (state.turn.step === 'main2' && state.zones.stack.length === 0 && !state.pending) break;
    const waiting = waitingOn(state)[0];
    if (!waiting) break;
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('no default');
    if (fallback.t !== 'answer') { events.push(...t.d.act(waiting.seat, fallback).events); continue; }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    let answer: Answer = fallback.answer;
    if (prompt.body.k === 'attackers') answer = { k: 'attackers', attacks: [{ id: t.sc.id('Test Maw'), target: at }] };
    if (prompt.body.k === 'targets') {
      t.asked.push(prompt);
      if (refusedFirst) refused = t.d.refuse(waiting.seat, { t: 'answer', prompt: prompt.id, answer: refusedFirst });
      answer = aim(prompt);
    }
    events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer }).events);
  }
  return { events, refused, stillAttacking };
}
const table = (): PlayTable => playTable({ battlefield: [[maw()], [bear('Test Bear A'), bear('Test Bear B'), walker()]], libraries: [deck(), deck()] });

describe('"4 damage to any target and 3 damage to each of up to two other targets"', () => {
  it('reads whole, as two amounts with their own targets', () => {
    const a = maw().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('Whenever ~ attacks, ~ deals 4 damage to any target. ~ deals 3 damage to each of up to two other targets.');
  });

  it('4 to the first target and 3 to each of the two others; the same target twice is refused', () => {
    const t = table();
    const a = { obj: t.sc.id('Test Bear A') };
    const b = { obj: t.sc.id('Test Bear B') };
    const { events, refused } = attack(t, { player: 1 }, () => ({ k: 'targets', chosen: [[{ player: 1 }], [a, b]] }), { k: 'targets', chosen: [[a], [a, b]] });
    expect(refused).not.toBeNull();
    const prompt = t.asked.find((p) => p.body.k === 'targets')!;
    expect(prompt.body.k === 'targets' ? prompt.body.reqs.map((r) => [r.what, r.min, r.max, r.apart ?? false]) : []).toStrictEqual([['any', 1, 1, false], ['any', 0, 2, true]]);
    const dealt = damageOf(events).filter((e) => !e.combat).map((e) => ['player' in e.to ? 'player ' + e.to.player : e.to.obj === a.obj ? 'A' : 'B', e.n]);
    expect(dealt).toStrictEqual([['player 1', 4], ['A', 3], ['B', 3]]);
    // 4 from the ability and 7 in combat.
    expect(t.life(1)).toBe(29);
    expect(t.sc.find('Test Bear A').zone).toBe('graveyard');
    expect(t.sc.find('Test Bear B').zone).toBe('graveyard');
  });

  it('the other targets may be left out', () => {
    const t = table();
    const { events } = attack(t, { player: 1 }, () => ({ k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear A') }], []] }));
    expect(damageOf(events).filter((e) => !e.combat)).toHaveLength(1);
    expect(t.sc.find('Test Bear B').zone).toBe('battlefield');
  });

  it('when the planeswalker it attacks dies to the ability, it goes on attacking and deals no combat damage', () => {
    const t = table();
    const { events, stillAttacking } = attack(t, { obj: t.sc.id('Test Walker') }, () => ({ k: 'targets', chosen: [[{ obj: t.sc.id('Test Walker') }], []] }));
    expect(t.sc.find('Test Walker').zone).toBe('graveyard');
    expect(stillAttacking).toBe(true);
    expect(damageOf(events).filter((e) => e.combat)).toStrictEqual([]);
    expect(t.life(1)).toBe(40);
  });
});

describe('two amounts with "it" as the source', () => {
  it('keep it for both: after the first damage "it" is not what was damaged (StepIR keepIt)', () => {
    const pyre = (text: string) => written('Test Pyre', 'Enchantment', '{R}', text).extra.map((a) => [a.conf, isAutomatic(a)]);
    expect(pyre('Whenever another creature you control enters, it deals 4 damage to target creature and 3 damage to any other target.')).toStrictEqual([['understood', true]]);
    const card = readCard('Test Pyre', 'Enchantment', '{R}', 'Whenever another creature you control enters, it deals 4 damage to target creature and 3 damage to any other target.');
    const t = playTable({ hands: [[creature('Test Imp', '{0}', 1, 1)], []], battlefield: [[card], [creature('Test Ox', '{1}', 9, 9), creature('Test Yak', '{1}', 9, 9)]] });
    const events = t.cast(0, 'Test Imp', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ox') }], [{ obj: t.sc.id('Test Yak') }]] } : undefined));
    expect([t.sc.find('Test Ox').damage, t.sc.find('Test Yak').damage]).toStrictEqual([4, 3]);
    expect(JSON.stringify(events.filter((e) => e.e.k === 'damage')).split(t.sc.id('Test Imp')).length).toBeGreaterThan(2);
    // One amount, and the source by its name, read as before.
    expect(pyre('Whenever another creature you control enters, it deals 4 damage to target creature.')).toStrictEqual([['understood', true]]);
    expect(pyre('Whenever another creature you control enters, Test Pyre deals 4 damage to target creature and 3 damage to any other target.')).toStrictEqual([['understood', true]]);
  });
});
