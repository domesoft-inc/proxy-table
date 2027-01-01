// Requirements of a creature for which only some blocks cost something (CR 509.1c), and "as though it weren't blocked" of one that assigns no combat damage (CR 510.1).
import { describe, expect, it } from 'vitest';
import { waitingOn } from './engine.js';
import type { Prompt } from './prompts.js';
import { aimAt, fight, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const toll = readCard('Test Toll', 'Creature — Ogre', '{3}', "Test Toll can't be blocked unless defending player pays {3} for each creature they control that's blocking it.", '3/3');
const rat = creature('Test Rat', '{1}', 1, 1);
const zealot = readCard('Test Zealot', 'Creature — Soldier', '{1}', 'Test Zealot blocks each combat if able.', '1/4');

describe('a creature that has to block, where blocking one of the attackers costs mana', () => {
  /** Up to the question which creatures block. */
  const asked = (mine: typeof rat[]): { t: PlayTable; p: Prompt } => {
    const t = playTable({ battlefield: [mine, [zealot, ...['One', 'Two', 'Three'].map((n) => basic('Forest', n))]] });
    for (let i = 0; i < 60; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p?.body.k === 'blockers') return { t, p };
      if (p?.body.k === 'attackers') t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: mine.map((c) => ({ id: t.sc.id(c.card.name), target: { player: 1 } })) } });
      else t.d.pass(waitingOn(t.sc.state)[0]!.seat);
    }
    throw new Error('nobody was asked to block');
  };
  const block = (t: PlayTable, p: Prompt, ...names: string[]) => ({ t: 'answer' as const, prompt: p.id, answer: { k: 'blockers' as const, blocks: names.map((n) => ({ id: t.sc.id('Test Zealot'), attackers: [t.sc.id(n)] })) } });
  it('has to block the one that is free; the other may be blocked and paid for instead', () => {
    const { t, p } = asked([toll, rat]);
    expect(p.body).toMatchObject({ options: [{ must: true }] });
    expect(p.default).toMatchObject({ blocks: [{ attackers: [t.sc.id('Test Rat')] }] });
    expect(t.d.refuse(1, block(t, p))).toContain('if able');
    t.d.act(1, block(t, p, 'Test Rat'));
    expect(t.sc.state.turn.combat?.blockers.length).toBe(1);
    const u = asked([toll, rat]);
    u.t.d.act(1, block(u.t, u.p, 'Test Toll'));
const pay = u.t.sc.state.pending!.prompts[0]!;
    if (pay.body.k !== 'pay') throw new Error('not asked to pay');
    u.t.d.act(1, { t: 'answer', prompt: pay.id, answer: { k: 'pay', plan: pay.body.plan } });
    expect([u.t.sc.state.turn.combat?.attackers.find((a) => a.id === u.t.sc.id('Test Toll'))?.blocked, u.t.sc.state.zones.battlefield.filter((id) => u.t.sc.state.objects[id]!.status.tapped && u.t.sc.state.objects[id]!.controller === 1).length]).toStrictEqual([true, 3]);
  });
  it('need not block when every block costs', () => {
    const { t, p } = asked([toll]);
    expect(p.default).toMatchObject({ blocks: [] });
    t.d.act(1, block(t, p));
    expect(t.sc.state.turn.combat?.blockers).toStrictEqual([]);
  });
});

it.each([[true, 40], [false, 35]])('a blocked creature that assigns no combat damage is not asked about: %s', (none, life) => {
  const worm = readCard('Test Worm', 'Creature — Wurm', '{G}', "You may have Test Worm assign its combat damage as though it weren't blocked.", '5/5');
  const calm = readCard('Test Calm', 'Instant', '{0}', 'Target creature assigns no combat damage this turn.');
  const t = playTable({ hands: [[calm], []], battlefield: [[worm], [creature('Test Big', '{1}', 0, 9)]] });
  if (none) t.cast(0, 'Test Calm', aimAt(['Test Worm']));
  fight(t, [['Test Worm', 1]], [['Test Big', 'Test Worm']], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect([t.life(1), t.sc.find('Test Big').damage, t.asked.some((p) => p.body.k === 'yesNo')]).toStrictEqual([life, 0, !none]);
});
