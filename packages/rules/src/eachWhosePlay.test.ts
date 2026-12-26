// "{X}: Destroy each nonland permanent with mana value X whose controller was dealt combat damage
// by this creature this turn. Activate only once each turn." (CR 107.3, 202.3, 510.2), from
// invented card text.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { Seat } from './state.js';
import { aimAt, fight, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const wyrm = (): CardSpec => {
  const card = written('Test Steelwyrm', 'Artifact Creature — Dragon', '{6}', 'Flying\n{2}: This creature gets +1/+0 until end of turn.\n{X}: Destroy each nonland permanent with mana value X whose controller was dealt combat damage by this creature this turn. Activate only once each turn.', { pt: '5/5' });
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const perm = (name: string, cost: string): CardSpec => written(name, 'Artifact', cost, '');
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const mana = (t: PlayTable, seat: Seat, n: number): void => { for (let i = 0; i < n; i++) t.sc.state.players[seat]!.pool.push({ type: 'C', snow: false, source: null, restriction: null }); };
const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const table = (): PlayTable => playTable({
  players: 3,
  battlefield: [
    [wyrm(), perm('My Two', '{2}')],
    [perm('Their Two', '{2}'), perm('Their Other Two', '{1}{U}'), perm('Their Three', '{3}'), basic('Island', 'Their Island'), written('Their Wall', 'Creature — Wall', '{1}{W}', 'Defender, reach', { pt: '0/7' })],
    [perm('Third Two', '{2}')],
  ],
});

describe('each permanent with mana value X whose controller was dealt combat damage by the source', () => {
  it('says the line back', () => {
    expect(explainAbility(wyrm().extra[2]!)).toBe('{X}: Destroy each nonland permanent with mana value X whose controller was dealt combat damage by ~ this turn. Activate only once each turn.');
  });

  it('exactly X, only of the player it dealt combat damage to, never a land; once each turn', () => {
    const t = table();
    fight(t, [['Test Steelwyrm', 1]]);
    expect(t.life(1)).toBe(35);
    mana(t, 0, 4);
    t.activate(0, 'Test Steelwyrm', 2, x(2));
    expect(zones(t, 'Their Two', 'Their Other Two', 'Their Wall')).toStrictEqual(['graveyard', 'graveyard', 'graveyard']);
    expect(zones(t, 'Their Three', 'Their Island', 'Third Two', 'My Two', 'Test Steelwyrm')).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'battlefield', 'battlefield']);
    // CR 602.5b: only once each turn.
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Steelwyrm'), ability: 2 })).not.toBe('');
  });

  it('X is 0: a land is still not destroyed, and a permanent with no mana cost is', () => {
    const t = playTable({ battlefield: [[wyrm()], [perm('Their Zero', ''), perm('Their Two', '{2}'), basic('Island', 'Their Island')]] });
    fight(t, [['Test Steelwyrm', 1]]);
    t.activate(0, 'Test Steelwyrm', 2, x(0));
    expect(zones(t, 'Their Zero', 'Their Two', 'Their Island')).toStrictEqual(['graveyard', 'battlefield', 'battlefield']);
  });

  it('no combat damage to a player this turn: it may be activated, and does nothing', () => {
    const t = table();
    // Blocked: the damage goes to the Wall, not to its controller.
    fight(t, [['Test Steelwyrm', 1]], [['Their Wall', 'Test Steelwyrm']]);
    expect(t.life(1)).toBe(40);
    mana(t, 0, 2);
    t.activate(0, 'Test Steelwyrm', 2, x(2));
    expect(zones(t, 'Their Two', 'Their Other Two', 'Third Two')).toStrictEqual(['battlefield', 'battlefield', 'battlefield']);
    expect(t.sc.state.players[0]!.pool).toHaveLength(0);
  });

  it('who controls the permanent as the ability resolves is what counts', () => {
    const t = table();
    fight(t, [['Test Steelwyrm', 1]]);
    // Seat 1 gets control of a permanent after the damage was dealt.
    t.sc.find('Third Two').controller = 1;
    mana(t, 0, 2);
    t.activate(0, 'Test Steelwyrm', 2, x(2));
    expect(zones(t, 'Third Two')).toStrictEqual(['graveyard']);
  });

  it('the source destroyed in response: the ability still knows whom it dealt combat damage to (CR 608.2h)', () => {
    const snuff = written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[], [snuff]], battlefield: [[wyrm(), perm('My Two', '{2}')], [perm('Their Two', '{2}'), perm('Their Three', '{3}')]] });
    fight(t, [['Test Steelwyrm', 1]]);
    mana(t, 0, 2);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Steelwyrm'), ability: 2 });
    while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: x(2)(p, t) ?? p.default }); }
    t.d.pass(0);
    t.sc.state.players[1]!.pool.push({ type: 'B', snow: false, source: null, restriction: null });
    t.cast(1, 'Test Snuff', aimAt(['Test Steelwyrm']));
    expect(zones(t, 'Test Steelwyrm', 'Their Two', 'Their Three', 'My Two')).toStrictEqual(['graveyard', 'graveyard', 'battlefield', 'battlefield']);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
  });
});
